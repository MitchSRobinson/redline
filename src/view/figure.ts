import {
	BufferAttribute,
	BufferGeometry,
	Group,
	IcosahedronGeometry,
	Matrix4,
	Mesh,
	NodeMaterial,
	Quaternion,
	Vector3,
	Vector4,
	type Object3D,
} from 'three/webgpu';
import {
	Fn,
	attribute,
	cameraPosition,
	dot,
	exp,
	float,
	floor,
	fract,
	max,
	mix,
	normalLocal,
	normalize,
	positionLocal,
	pow,
	reflect,
	sin,
	smoothstep,
	step,
	uniform,
	uniformArray,
	varying,
	vec2,
	vec3,
	vec4,
} from 'three/tsl';
import { TAU, clamp, ease, lerp, seeded, smoothstep as smooth, wrapAngle } from '../sim/math.ts';
import { State } from '../sim/player.ts';
import { type Run, newPose } from '../sim/run.ts';
import type { Kit } from './kit.ts';
import { cloudNoise } from './noise.ts';
import { Puppet } from './puppet.ts';
import { ARM_PARTS, Arm, LEG_PARTS, Leg } from './rig.ts';
import { type Float, type Vec3, type Vec4, hash, hazed, red, shade, skyColor } from './shading.ts';
import { CASTS } from './shadow.ts';
import { world } from './world.ts';

/**
 * The runner seen from outside: the echo you race, the thing that hunts you, and the star of the films. A figure is
 * posed from a recorded run, so all three move exactly like you did.
 *
 * It lives in its own space, feet at the origin, facing -z. Every state has a pose: a function that says where the hips,
 * hands and feet want to be. The figure eases from one to the next, which is what gives it weight.
 */

/** Knobs of crystal where two segments meet, each on the part whose top it sits at, and how thick. */
const KNOBS: readonly (readonly [part: number, size: number])[] = [
	[3, 0.066],
	[4, 0.05],
	[3 + ARM_PARTS.length, 0.066],
	[4 + ARM_PARTS.length, 0.05],
	[3 + 2 * ARM_PARTS.length, 0.092],
	[4 + 2 * ARM_PARTS.length, 0.07],
	[3 + 2 * ARM_PARTS.length + LEG_PARTS.length, 0.092],
	[4 + 2 * ARM_PARTS.length + LEG_PARTS.length, 0.07],
];
const NAMES = [
	...['torso', 'pelvis', 'head'],
	...[...ARM_PARTS, ...ARM_PARTS, ...LEG_PARTS, ...LEG_PARTS],
	...KNOBS.map(() => 'knob'),
];
const [TORSO, PELVIS, HEAD] = [0, 1, 2];
const ARMS = 3;
const LEGS = ARMS + 2 * ARM_PARTS.length;
const FIRST_KNOB = LEGS + 2 * LEG_PARTS.length;
/** Right, then left. */
const SIDES = [1, -1] as const;

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
/** Height of the ankle over the sole, and of the hips when standing. */
const ANKLE = 0.095;
const HIPS = 0.93;

const pose = newPose();

/** Where everything wants to be this frame. Hands are relative to their shoulder, feet to their hip joint. */
const want = {
	hips: HIPS,
	/** Bend of the back, and of the whole body: forward is positive. */
	pitch: 0,
	tilt: 0,
	/** Tilt to the left. */
	lean: 0,
	/** Turn of the shoulders to the left; the hips turn the other way. */
	twist: 0,
	/** How far the feet are to the right of the body's middle. */
	aside: 0,
	/** Turn of a roll, radians. */
	spin: 0,
	curl: 0.3,
	hands: [new Vector3(), new Vector3()],
	fingers: [new Vector3(), new Vector3()],
	palms: [new Vector3(), new Vector3()],
	feet: [new Vector3(), new Vector3()],
	toes: [new Vector3(), new Vector3()],
};

// --- running -------------------------------------------------------------------

/** A foot in the air, from push-off to touchdown: how far ahead of the hip, how high, and the pitch of its toes. */
type Key = readonly [ahead: number, high: number, toes: number];
const SPRINT: readonly Key[] = [
	[-0.38, -0.02, -0.3],
	[-0.52, 0.12, -0.95],
	[-0.66, 0.37, -1.4],
	[-0.4, 0.56, -1.25],
	[0.1, 0.5, -0.7],
	[0.46, 0.38, -0.2],
	[0.6, 0.17, 0.12],
	[0.42, 0, 0.12],
	[0.26, -0.02, 0],
];
const JOG: readonly Key[] = [
	[-0.18, -0.02, -0.2],
	[-0.32, 0.06, -0.6],
	[-0.4, 0.2, -0.85],
	[-0.22, 0.29, -0.7],
	[0.03, 0.24, -0.35],
	[0.21, 0.15, -0.05],
	[0.3, 0.06, 0.12],
	[0.25, 0, 0.1],
	[0.12, -0.02, 0],
];

/** A smooth curve through the keys; t runs from 0 at the second to 1 at the last but one. */
function curve(keys: readonly Key[], t: number, k: number): number {
	const x = clamp(t, 0, 1) * (keys.length - 3);
	const i = Math.min(Math.floor(x), keys.length - 4);
	const f = x - i;
	const [a, b, c, d] = [keys[i][k], keys[i + 1][k], keys[i + 2][k], keys[i + 3][k]];
	return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
}

const foot = { ahead: 0, high: 0, toes: 0 };

/**
 * Where a running foot is. `u` is 0..1 through its stride, from one touchdown to the next. It stays planted only while
 * the body passes over it, so at speed both feet are off the ground most of the time.
 */
function stride(u: number, speed: number) {
	const sprint = smooth(3, 8.5, speed);
	const [a, b] = [curve(JOG, 0, 0), curve(JOG, 1, 0)];
	const back = lerp(a, SPRINT[1][0], sprint);
	const front = lerp(b, SPRINT[7][0], sprint);
	// Player takes steps this long
	const planted = clamp((front - back) / (2 * (1.15 + 0.135 * Math.max(speed, 3))), 0.12, 0.5);
	if (u < planted) {
		const t = u / planted;
		const lift = clamp((t - 0.4) / 0.6, 0, 1) ** 1.6;
		foot.ahead = lerp(front, back, t);
		foot.high = lerp(0.06, 0.12, sprint) * lift;
		foot.toes = 0.12 * Math.max(1 - t * 4, 0) - lerp(0.6, 0.95, sprint) * lift;
		return;
	}
	const t = (u - planted) / (1 - planted);
	const at = (k: number) => lerp(curve(JOG, t, k), curve(SPRINT, t, k), sprint);
	foot.ahead = at(0);
	foot.high = at(1);
	foot.toes = at(2);
}

function running(speed: number, phase: number) {
	const run = clamp(speed / 9, 0, 1.25);
	const moving = smooth(0.4, 2.5, speed);
	// the middle of the right foot's time on the ground
	const beat = phase - Math.PI - 0.1 * TAU;
	want.hips = HIPS + 0.08 * (1 - moving) - 0.035 * run - Math.cos(2 * beat) * 0.034 * run;
	want.pitch = 0.08 + 0.17 * run;
	want.twist = Math.sin(beat - 0.2) * 0.24 * Math.min(run, 1);
	want.curl = 0.34;
	SIDES.forEach((s, i) => {
		const u = (((phase - Math.PI + (s > 0 ? 0 : Math.PI)) / TAU) % 1) + 1;
		stride(u % 1, speed);
		// hips are 0.04 above the joint
		const ground = ANKLE - (want.hips - 0.04);
		want.feet[i].set(
			lerp(s * 0.05, -s * 0.045, moving * Math.min(run, 1)),
			ground + foot.high * moving,
			-foot.ahead * moving,
		);
		want.toes[i].set(s * 0.1, Math.sin(foot.toes * moving), -Math.cos(foot.toes * moving));
		// the arm goes forward as its leg goes back: 1 in front of the chin, -1 behind the hip
		const w = Math.sin(beat - 0.25) * s;
		const ahead = Math.max(w, 0);
		want.hands[i].set(
			s * (0.08 - 0.13 * ahead + 0.03 * Math.max(-w, 0)),
			-0.35 + 0.22 * w * w + 0.14 * w,
			-0.07 - 0.3 * w,
		);
		want.hands[i].lerp(rest.set(s * 0.07, -0.5, -0.05), 1 - smooth(1, 5, speed));
		want.fingers[i].set(-s * 0.1 * ahead, 0.1 + 0.7 * w, -1).lerp(rest.set(0, -1, -0.15), 1 - smooth(1, 5, speed));
		want.palms[i].set(-s, 0, 0.1);
	});
}
const rest = new Vector3();

// --- everything else ---------------------------------------------------------------

/** In the air. `lead` is the side whose knee is in front, `vy` the vertical speed, `t` seconds since take-off. */
function flying(vy: number, lead: number, t: number) {
	const up = smooth(-1, 6, vy);
	const down = smooth(-2, -9, vy);
	const plunge = smooth(-11, -17, vy);
	want.hips = HIPS + 0.03 * up;
	want.pitch = 0.16 + 0.12 * down - 0.1 * up;
	want.lean = -lead * 0.07 * down;
	want.twist = lead * lerp(0.26, -0.12, down);
	want.curl = 0.2;
	SIDES.forEach((s, i) => {
		const front = s === lead;
		if (front) {
			// this knee drives up, then the foot reaches for the ground
			want.feet[i].set(0.02 * s, lerp(-0.52, -0.46, up), -0.38).lerp(rest.set(0.04 * s, -0.74, -0.36), down);
			want.toes[i].set(0, lerp(-0.5, 0.15, down), -1);
			want.hands[i]
				.set(s * 0.38, -0.1, 0.06)
				.lerp(rest.set(s * 0.3, 0.02, 0.2), up)
				.lerp(rest.set(s * 0.46, -0.04, 0.12), down);
		} else {
			want.feet[i].set(0.03 * s, -0.62, lerp(0.4, 0.52, up)).lerp(rest.set(0.05 * s, -0.56, 0.3), down);
			want.toes[i].set(0, lerp(-1.6, -1.1, down), -1);
			want.hands[i]
				.set(s * 0.3, 0.06, -0.34)
				.lerp(rest.set(s * 0.1, 0.24, -0.4), up)
				.lerp(rest.set(s * 0.32, -0.2, -0.32), down);
		}
		// a long fall: the arms go round
		const a = t * 9 + (front ? 0 : 2.2);
		want.hands[i].lerp(rest.set(s * 0.42, 0.12 + Math.sin(a) * 0.3, Math.cos(a) * 0.3), plunge);
		want.fingers[i].set(s * 0.8, front ? 0.3 : -0.1, -0.5);
		want.palms[i].set(0, -1, -0.3);
	});
}

function sliding() {
	want.hips = 0.27;
	want.pitch = -0.72;
	want.twist = -0.3;
	want.lean = 0.1;
	want.curl = 0.15;
	want.hands[0].set(0.2, 0.0, -0.46);
	want.hands[1].set(-0.3, -0.4, 0.22);
	want.fingers[0].set(0.2, 0.35, -1);
	want.fingers[1].set(-0.5, -0.45, 0.6);
	want.feet[0].set(0.02, -0.12, -0.86);
	want.feet[1].set(0.1, 0.0, -0.42);
	want.toes[0].set(0.1, 1, -0.35);
	want.toes[1].set(-0.2, 0.45, -1);
	for (const p of want.palms) p.set(0, -1, 0);
}

/** Along a wall. `side` is 1 when it is on the right. */
function onWall(side: number, speed: number, phase: number) {
	running(speed, phase);
	want.lean = side * 0.4;
	want.aside = side * 0.16;
	want.pitch *= 0.8;
	const i = side > 0 ? 0 : 1;
	want.hands[i].set(side * 0.4, 0.24, -0.2 + Math.sin(phase) * 0.06);
	want.fingers[i].set(side * 0.25, 0.8, -0.6);
	want.palms[i].set(side, -0.1, 0);
	want.hands[1 - i].x -= side * 0.16;
	want.hands[1 - i].y += 0.05;
}

function climbing(phase: number) {
	want.hips = 0.95;
	want.pitch = -0.04;
	want.twist = Math.cos(phase) * 0.16;
	want.curl = 0.2;
	SIDES.forEach((s, i) => {
		const w = Math.cos(phase) * s;
		want.hands[i].set(-s * 0.02, 0.32 + 0.22 * w, -0.27);
		want.fingers[i].set(0, 1, -0.2);
		want.palms[i].set(0, 0, -1);
		want.feet[i].set(0, -0.58 - 0.26 * w, -0.3 + 0.06 * w);
		want.toes[i].set(0, 0.9, -0.5);
	});
}

/** Over or onto something: weight on the left hand, legs tucked past it. */
function vaulting() {
	want.hips = 0.86;
	want.pitch = 0.5;
	want.lean = -0.26;
	want.twist = 0.24;
	want.curl = 0.1;
	want.hands[0].set(0.3, -0.12, 0.12);
	want.hands[1].set(-0.06, -0.5, -0.16);
	want.fingers[0].set(0.6, 0, 0.3);
	want.fingers[1].set(-0.3, -0.25, -1);
	want.palms[0].set(0, -1, 0);
	want.palms[1].set(0, -1, 0);
	want.feet[0].set(0.22, -0.34, -0.46);
	want.feet[1].set(0.24, -0.46, -0.06);
	want.toes[0].set(0.35, 0.1, -1);
	want.toes[1].set(0.3, -0.7, -1);
}

/** Up onto a ledge: both hands push down on it while one knee comes up. */
function mantling() {
	want.hips = 0.84;
	want.pitch = 0.62;
	want.twist = 0.12;
	want.curl = 0.1;
	SIDES.forEach((s, i) => {
		want.hands[i].set(s * 0.1, -0.46, -0.26);
		want.fingers[i].set(-s * 0.35, -0.2, -1);
		want.palms[i].set(0, -1, 0);
	});
	want.feet[0].set(0, -0.36, -0.34);
	want.feet[1].set(0, -0.78, 0.2);
	want.toes[0].set(0, -0.2, -1);
	want.toes[1].set(0, -1.4, -1);
}

/** Hanging from both hands: a wire, or a bar `angle` radians past straight down. */
function hanging(angle: number, wire: boolean, t: number) {
	want.hips = wire ? 1.02 : 0.95;
	want.tilt = wire ? 0.1 + Math.sin(t * 5) * 0.04 : -angle;
	want.pitch = wire ? 0.05 : -angle * 0.25;
	want.curl = 0.95;
	SIDES.forEach((s, i) => {
		want.hands[i].set(-s * 0.1, 0.56, -0.03);
		want.fingers[i].set(0, 1, 0);
		want.palms[i].set(0, 0, -1);
		if (wire) {
			want.feet[i].set(0, s > 0 ? -0.8 : -0.62, s > 0 ? 0.12 : 0.24);
			want.toes[i].set(0, -1, -0.35);
		} else {
			// the legs trail on the way down and lead on the way up
			want.feet[i].set(0, -0.76, 0.02 - angle * 0.42 - 0.05 * s);
			want.toes[i].set(0, -0.7, -1);
		}
	});
}

/** Head over heels, `done` 0..1. */
function rolling(done: number) {
	want.hips = 0.42;
	want.pitch = 1.1;
	want.spin = smooth(-0.15, 1.1, done) * TAU;
	want.curl = 0.3;
	SIDES.forEach((s, i) => {
		want.hands[i].set(-s * 0.04, -0.3, -0.24);
		want.fingers[i].set(-s * 0.4, -0.5, -1);
		want.palms[i].set(0, 0, 1);
		want.feet[i].set(0, -0.22, -0.3);
		want.toes[i].set(0, -0.5, -1);
	});
}

// --- the figure --------------------------------------------------------------------

export type Look = 'echo' | 'hunter' | 'actor';

const space = new Matrix4();
const local = new Matrix4();
const back = new Quaternion();
const hips = new Quaternion();
const skull = new Quaternion();
const turn = new Quaternion();
/** The models face +z. */
const about = new Quaternion().setFromAxisAngle(Y, Math.PI);
const one = new Vector3(1, 1, 1);
const hip = new Vector3();
const at = new Vector3();
const hand = new Vector3();
const pole = new Vector3();
const moved = new Vector3();

export class Figure {
	readonly object: Object3D = new Group();
	/** The middle of the chest, in the world. */
	readonly chest = new Vector3();
	private readonly parts: Matrix4[];
	private readonly arms: Arm[];
	private readonly legs: Leg[];
	private readonly opacity = uniform(1);
	/** How far the ends of the hair hang behind the head. */
	private readonly hair = uniform(new Vector3());
	private readonly hairSpeed = new Vector3();
	/** Which way it goes, metres per second, smoothed. */
	private readonly motion = uniform(new Vector3());
	private readonly dust: Dust | null;

	// where the body is, easing toward what the pose wants
	private readonly last = new Vector3(NaN);
	private lastHead = new Vector3();
	private yaw = 0;
	private bank = 0;
	private hips = HIPS;
	private hipSpeed = 0;
	private pitch = 0;
	private tilt = 0;
	private lean = 0;
	private twist = 0;
	private aside = 0;
	private state: State = State.GROUND;
	private rolled = false;
	/** Seconds since the pose changed. */
	private since = 9;
	private lead = 1;
	private lastVy = 0;

	constructor(kit: Kit, look: Look) {
		const paint = look === 'actor' ? solid : look === 'echo' ? ghost(this.opacity) : dark;
		kit.models.set('knob', new IcosahedronGeometry(1));
		const puppet = new Puppet(kit, NAMES, paint);
		if (look !== 'actor') puppet.geometry = copies(puppet.geometry, look === 'echo' ? 3 : 4);
		puppet.layers.mask = look === 'actor' ? 1 | (1 << CASTS) : 1;
		const m = puppet.material as NodeMaterial;
		const strand = step(1.5, attribute('part', 'float'))
			.mul(step(attribute('part', 'float'), 2.5))
			.mul(smoothstep(0.1, 0.24, positionLocal.z.negate()));
		const still = m.positionNode as Vec3;
		m.positionNode = still.add(this.hair.mul(strand));
		if (look === 'hunter') m.positionNode = smoke(m.positionNode as Vec3, this.motion);
		if (look === 'echo') m.positionNode = outlined(m.positionNode as Vec3, puppet.facing);
		this.parts = puppet.parts;
		this.arms = SIDES.map((s, i) => new Arm(this.parts, ARMS + i * ARM_PARTS.length, s));
		this.legs = SIDES.map((_, i) => new Leg(this.parts, LEGS + i * LEG_PARTS.length));
		this.dust = look === 'hunter' ? new Dust() : null;
		this.object.add(puppet);
		if (this.dust) this.object.add(this.dust.mesh);
	}

	get visible(): boolean {
		return this.object.visible;
	}
	set visible(on: boolean) {
		this.object.visible = on;
	}

	/** How solid the echo is, 0..1. */
	fade(k: number) {
		this.opacity.value = k;
	}

	/** Pose it as it was t seconds into the run. `dt` is how long ago the last pose was. */
	seek(run: Run, t: number, dt: number) {
		if (!run.poseAt(t, pose)) {
			this.visible = false;
			return;
		}
		moved.subVectors(pose.pos, this.last);
		// back at a checkpoint, or a new film: no easing across the gap
		const cut = !(moved.lengthSq() < 9);
		this.last.copy(pose.pos);
		if (cut) {
			moved.set(0, 0, 0);
			this.since = 9;
			this.yaw = pose.yaw;
			this.state = pose.state;
			this.bank = this.hipSpeed = 0;
		}
		this.choose(dt);
		this.ease(cut, dt);
		this.place(cut, dt);
		this.motion.value.lerp(moved.multiplyScalar(dt > 0 ? 1 / dt : 0), cut ? 1 : ease(8, dt));
		this.dust?.follow(run, t);
	}

	/** Fill in `want` for what the runner is doing. */
	private choose(dt: number) {
		const p = pose;
		this.since += dt;
		if (p.state !== this.state || p.rolling !== this.rolled) {
			const landed = this.state === State.AIR && (p.state === State.GROUND || p.state === State.SLIDE);
			if (landed) this.hipSpeed -= clamp(-this.lastVy * 0.24, 0, 3.4);
			// take off from the foot that is on the ground
			if (p.state === State.AIR) this.lead = Math.sin(p.stride) > 0 ? 1 : -1;
			this.state = p.state;
			this.rolled = p.rolling;
			this.since = 0;
		}
		this.lastVy = p.vy;
		want.tilt = want.lean = want.twist = want.aside = want.spin = 0;
		switch (p.state) {
			case State.AIR:
				flying(p.vy, this.lead, this.since);
				break;
			case State.SLIDE:
				sliding();
				break;
			case State.WALL:
				onWall(p.aux, p.speed, p.stride);
				break;
			case State.CLIMB:
				climbing(p.stride);
				break;
			case State.SCRIPT:
				if (p.speed > 5) vaulting();
				else mantling();
				break;
			case State.ZIP:
			case State.SWING:
				hanging(p.aux, p.state === State.ZIP, this.since);
				break;
			default:
				running(p.speed, p.stride);
		}
		if (p.rolling) rolling(p.aux);
	}

	/** Move the body and limbs toward `want`. A stride is followed closely once the runner is in it. */
	private ease(cut: boolean, dt: number) {
		const k = cut ? 1 : ease(13, dt);
		const steps = (this.state === State.GROUND || this.state === State.WALL) && !this.rolled;
		const quick = cut ? 1 : ease(this.rolled ? 40 : steps ? 14 + 110 * smooth(0.02, 0.3, this.since) : 15, dt);

		const turned = wrapAngle(pose.yaw - this.yaw);
		this.yaw += turned * (cut ? 1 : ease(18, dt));
		const curving = cut || dt <= 0 ? 0 : clamp((turned / Math.max(dt, 1 / 120)) * pose.speed * 0.006, -0.3, 0.3);
		this.bank = lerp(this.bank, steps ? curving : 0, ease(6, dt));

		// the hips ride on a spring, so a landing sinks in and comes back up
		if (cut) this.hips = want.hips;
		this.hipSpeed += ((want.hips - this.hips) * 420 - this.hipSpeed * 27) * Math.min(dt, 0.03);
		this.hips = clamp(this.hips + this.hipSpeed * Math.min(dt, 0.03), 0.2, 1.1);

		this.pitch = lerp(this.pitch, want.pitch, k);
		this.tilt = lerp(this.tilt, want.tilt, cut ? 1 : ease(24, dt));
		this.lean = lerp(this.lean, want.lean, k);
		this.aside = lerp(this.aside, want.aside, k);
		this.twist = lerp(this.twist, want.twist, quick);
		this.reach = quick;
	}
	/** Share of the way hands and feet go this frame. */
	private reach = 1;

	/** Write the matrices of all parts. */
	private place(cut: boolean, dt: number) {
		const { twist, pitch } = this;
		space.makeRotationFromQuaternion(
			turn
				.setFromAxisAngle(Y, this.yaw)
				.multiply(hips.setFromAxisAngle(Z, this.lean + this.bank))
				.multiply(back.setFromAxisAngle(X, -this.tilt)),
		);
		space.setPosition(at.set(this.aside, 0, 0).applyAxisAngle(Y, this.yaw).add(pose.pos));

		back.setFromAxisAngle(X, -pitch - want.spin).multiply(turn.setFromAxisAngle(Y, twist));
		hips
			.setFromAxisAngle(X, -pitch * 0.4 - want.spin)
			.multiply(turn.setFromAxisAngle(Y, -twist * 0.55))
			.multiply(turn.setFromAxisAngle(Z, twist * 0.22));
		hip.set(0, this.hips, 0);
		// a roll turns about the middle of the body, not about the hips
		if (want.spin) hip.y = 0.4;
		if (want.spin) hip.add(at.set(0, -0.2, 0.05).applyQuaternion(back));

		this.set(PELVIS, hip, hips);
		this.set(TORSO, hip, back);
		at.set(0, 0.51, 0).applyQuaternion(back).add(hip);
		skull.setFromAxisAngle(X, -pitch * 0.25 - want.spin - (want.spin ? 1.2 : 0));
		if (!want.spin) skull.multiply(turn.setFromAxisAngle(Y, twist * 0.12));
		this.set(HEAD, at, skull);
		this.swayHair(cut, dt);

		SIDES.forEach((s, i) => {
			at.set(s * 0.21, 0.36, 0)
				.applyQuaternion(back)
				.add(hip);
			hand.copy(want.hands[i]);
			if (want.spin) hand.applyQuaternion(back);
			this.arms[i].blend(hand.add(at), want.fingers[i], want.palms[i], want.curl, 0.25, this.reach);
			this.arms[i].apply(space, at, pole.set(s * 0.55, -0.5, 1));

			at.set(s * 0.1, -0.04, 0)
				.applyQuaternion(hips)
				.add(hip);
			hand.copy(want.feet[i]);
			if (want.spin) hand.applyQuaternion(back);
			pole.set(s * 0.06, 0.1, -1);
			if (want.spin) pole.applyQuaternion(back);
			this.legs[i].blend(hand.add(at), want.toes[i], this.reach);
			this.legs[i].apply(space, at, pole);
		});
		KNOBS.forEach(([part, size], i) => {
			this.parts[FIRST_KNOB + i].copy(this.parts[part]).scale(at.setScalar(size));
		});
		this.chest.set(0, 0.3, 0).applyQuaternion(back).add(hip).applyMatrix4(space);
	}

	private set(part: number, position: Vector3, rotation: Quaternion) {
		local.compose(position, turn.multiplyQuaternions(rotation, about), one);
		this.parts[part].multiplyMatrices(space, local);
	}

	/** The hair swings after the head on a loose spring. */
	private swayHair(cut: boolean, dt: number) {
		at.setFromMatrixPosition(this.parts[HEAD]);
		const sway = this.hair.value;
		if (cut || dt <= 0) {
			this.lastHead.copy(at);
			if (cut) sway.set(0, 0, 0);
			return;
		}
		const h = Math.min(dt, 0.03);
		hand.subVectors(at, this.lastHead).divideScalar(dt).multiplyScalar(-0.0075);
		this.lastHead.copy(at);
		hand.y -= 0.012;
		this.hairSpeed.addScaledVector(hand.sub(sway), 190 * h).multiplyScalar(Math.exp(-11 * h));
		sway.addScaledVector(this.hairSpeed, h).clampLength(0, 0.14);
	}
}

// --- what they are made of -----------------------------------------------------------

/** Each facet of a crystal has its own shade, 0..1, and a slope across it as if seen through to the other side. */
const facets = Fn(([p]: [Vec3]) => {
	const n = varying(normalLocal) as Vec3;
	const cell = floor(n.mul(9).add(0.5)).toVar();
	const own = hash(cell.xy.add(cell.z.mul(7.7)).add(23.1)).toVar();
	const lean = vec3(hash(cell.yz.add(3.3)), hash(cell.zx.add(9.1)), own).sub(0.5);
	const across = sin(dot(p, lean).mul(38).add(own.mul(6)))
		.mul(0.5)
		.add(0.5);
	return vec2(own, across);
});

const local3 = varying(positionLocal) as Vec3;

/** The film star: solid red crystal. Hands, shoes and hair burn brighter. */
function solid(p: Vec3, n: Vec3): NodeMaterial {
	const m = new NodeMaterial();
	m.fragmentNode = Fn(() => {
		const f = facets(local3).toVar();
		const jag = vec3(f.x, f.y, f.x.mul(7.3).fract()).sub(0.5);
		const facing = normalize(normalize(n).add(jag.mul(0.2))).toVar() as Vec3;
		const view = normalize(cameraPosition.sub(p)).toVar();
		const graze = dot(normalize(n), view).abs().min(1).oneMinus().toVar();
		const rim = pow(graze, 3).toVar();
		const paint = varying(attribute('paint', 'float')) as Float;
		const bright = step(0.5, paint).mul(step(paint, 1.5)).toVar();
		const stone = f.x.mul(0.6).add(f.y.mul(0.4)).pow(1.5).mul(0.36).add(0.1);
		const color = red.mul(mix(stone, float(0.62), bright)) as Vec3;
		// the sky in its facets, the sun off them, and the sun through the stone
		const mirror = reflect(view.negate(), facing).toVar() as Vec3;
		const sky = skyColor(mirror)
			.mul(vec3(1, 0.12, 0.07))
			.mul(rim.mul(0.75).add(0.05));
		const glint = pow(max(dot(mirror, world.sunDir), 0), 36).mul(0.9);
		const through = pow(max(dot(view, world.sunDir).negate(), 0), 3).mul(f.y.mul(0.35).add(0.06));
		const glow = red
			.mul(f.y.mul(0.03).add(bright.mul(0.2)).add(through))
			.add(sky)
			.add(world.sunColor.mul(vec3(1, 0.34, 0.22)).mul(glint)) as Vec3;
		return vec4(shade({ color, normal: facing, position: p, rough: float(1), glow }), 1);
	})();
	return m;
}

/** Share of what lies at p that the haze lets through. */
const clear = Fn(([p]: [Vec3]) => {
	const d = p.distance(cameraPosition);
	return exp(d.mul(world.hazeDensity).negate().mul(d.mul(0.004).add(0.6)));
});

/**
 * The echo: a body of dark red glass with a thin pale line around it, or it would be lost in front of a red wall. The
 * first copy of its geometry only marks how near it is, so that one limb does not show through another. The last is the
 * line: a little fatter, and behind the others.
 */
function ghost(opacity: Float) {
	return (p: Vec3, n: Vec3): NodeMaterial => {
		const m = new NodeMaterial();
		m.transparent = true;
		m.fragmentNode = Fn(() => {
			const copy = varying(attribute('copy', 'float')) as Float;
			const f = facets(local3).toVar();
			const view = normalize(cameraPosition.sub(p));
			const rim = pow(dot(normalize(n), view).abs().min(1).oneMinus(), 2).toVar();
			const glass = mix(vec3(0.1, 0.002, 0.002), vec3(0.5, 0.012, 0.008), f.x.mul(0.6).add(f.y.mul(0.4)));
			const body = mix(glass, vec3(0.95, 0.03, 0.012), smoothstep(0.1, 0.6, rim));
			const color = mix(body, vec3(1, 0.82, 0.78), step(1.5, copy));
			return vec4(color, opacity.mul(clear(p)).mul(step(0.5, copy)));
		})();
		return m;
	};
}

/** Moves the last copy of the echo out by about a pixel, and back behind the body, so only its rim shows. */
function outlined(p: Vec3, n: Vec3) {
	return Fn(() => {
		const line = step(1.5, attribute('copy', 'float')).toVar();
		const far = p.distance(cameraPosition).toVar();
		const wide = p.add(n.mul(max(far.mul(0.0017), 0.009)));
		const behind = cameraPosition.add(wide.sub(cameraPosition).mul(float(0.4).div(far).add(1)));
		return mix(p, behind, line);
	})();
}

/** The same geometry several times in one draw. `copy` counts them from 0. */
function copies(g: BufferGeometry, times: number): BufferGeometry {
	const out = new BufferGeometry();
	for (const name in g.attributes) {
		const a = g.attributes[name] as BufferAttribute;
		const all = new Float32Array(a.array.length * times);
		for (let i = 0; i < times; i++) all.set(a.array, i * a.array.length);
		out.setAttribute(name, new BufferAttribute(all, a.itemSize));
	}
	const { count } = g.attributes.position;
	const copy = Float32Array.from({ length: count * times }, (_, i) => Math.floor(i / count));
	out.setAttribute('copy', new BufferAttribute(copy, 1));
	return out;
}

/** The hunter's copies are torn away behind it and upward, in tongues, further each. They move on world time. */
function smoke(p: Vec3, motion: Vec3) {
	return Fn(() => {
		const copy = attribute('copy', 'float') as Float;
		const q = p
			.mul(4.1)
			.add(vec3(0, world.wtime.mul(-7), copy.mul(1.7)))
			.toVar();
		const lick = sin(q.x.add(q.y).add(sin(q.z.mul(1.7)).mul(1.3)))
			.mul(
				sin(
					q.z
						.mul(1.3)
						.sub(q.y.mul(0.7))
						.add(sin(q.x.mul(2.1))),
				),
			)
			.mul(0.5)
			.add(0.5)
			.toVar();
		const blown = motion.mul(-0.018).add(vec3(0, 0.05, 0));
		return p.add(blown.mul(lick.mul(1.1).add(0.35)).mul(copy));
	})();
}

/** The hunter: a hole in the world, with a cold edge, burning black. */
function dark(p: Vec3, n: Vec3): NodeMaterial {
	const m = new NodeMaterial();
	m.transparent = true;
	m.fragmentNode = Fn(() => {
		const copy = varying(attribute('copy', 'float')) as Float;
		const body = step(copy, 0.01).toVar();
		const view = normalize(cameraPosition.sub(p));
		const edge = dot(normalize(n), view).abs().min(1).toVar();
		const rim = pow(edge.oneMinus(), 6);
		// smoke is thin at its edges and full of holes, more so further out
		const wisps = cloudNoise(vec2(p.x.add(p.z).mul(1.7), p.y.mul(0.8).sub(world.wtime.mul(1.3))));
		const torn = smoothstep(copy.mul(0.1).add(0.1), copy.mul(0.1).add(0.5), wisps).mul(smoothstep(0, 0.75, edge));
		const alpha = mix(torn.mul(copy.mul(-0.17).add(1.1)), float(1), body)
			.min(1)
			.toVar();
		alpha.lessThan(0.02).discard();
		const color = vec3(0.002, 0.0025, 0.0035).add(vec3(0.17, 0.24, 0.34).mul(rim).mul(body)) as Vec3;
		// the fog hides less of it than of anything else
		return vec4(mix(color, hazed(color, p), 0.5), alpha);
	})();
	return m;
}

const SPECKS = 240;
const TRAIL = 16;
/** Seconds of its path that hang in the air behind the hunter. */
const LINGER = 1.6;

/** Black dust that comes off the hunter and hangs where it ran. Where each speck is depends only on the time. */
class Dust {
	readonly mesh: Mesh;
	/** Where the hunter's middle was, newest first. */
	private readonly trail = Array.from({ length: TRAIL }, () => new Vector4());
	private readonly now = uniform(0);

	constructor() {
		const rand = seeded(9);
		const position: number[] = [];
		const seed: number[] = [];
		const where = new Vector3();
		for (let i = 0; i < SPECKS; i++) {
			const s = [rand(), rand(), rand(), rand()];
			for (let k = 0; k < 3; k++) {
				where.randomDirection().multiplyScalar(0.5 + rand() * 0.5);
				position.push(where.x, where.y, where.z);
				seed.push(...s);
			}
		}
		const g = new BufferGeometry();
		g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
		g.setAttribute('seed', new BufferAttribute(new Float32Array(seed), 4));
		const m = new NodeMaterial();
		m.side = 2;
		const s = attribute('seed', 'vec4') as Vec4;
		const trail = uniformArray(this.trail, 'vec4');
		m.positionNode = Fn(() => {
			// each speck is shed, drifts, shrinks, and is shed again
			const age = fract(s.x.add(this.now.div(LINGER))).toVar();
			const k = age.mul(TRAIL - 1).toVar();
			const i = floor(k).toInt();
			const near = trail.element(i) as unknown as Vec4;
			const from = mix(near, trail.element(i.add(1)) as unknown as Vec4, fract(k)).toVar() as Vec4;
			const spread = vec3(s.y.sub(0.5).mul(0.5), s.z.sub(0.5).mul(1.5), s.w.sub(0.5).mul(0.5));
			const drift = vec3(s.w.sub(0.5), s.y.mul(0.9).add(0.1), s.z.sub(0.5)).mul(age.mul(0.9));
			const size = age
				.oneMinus()
				.mul(smoothstep(0, 0.08, age))
				.mul(s.w.mul(s.y).mul(0.11).add(0.02))
				.mul(from.w);
			return from.xyz.add(spread).add(drift).add(positionLocal.mul(size));
		})();
		m.fragmentNode = vec4(
			mix(vec3(0.006), hazed(vec3(0.006) as Vec3, varying(m.positionNode as Vec3) as Vec3), 0.6),
			1,
		);
		this.mesh = new Mesh(g, m);
		this.mesh.frustumCulled = false;
		this.mesh.matrixAutoUpdate = false;
	}

	follow(run: Run, t: number) {
		this.now.value = t;
		this.trail.forEach((v, i) => {
			const then = t - (i / (TRAIL - 1)) * LINGER;
			run.posAt(Math.max(then, 0), at);
			v.set(at.x, at.y + 0.95, at.z, then > 0 ? 1 : 0);
		});
	}
}
