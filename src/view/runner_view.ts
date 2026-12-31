import { Matrix4, NodeMaterial, type Object3D, type PerspectiveCamera } from 'three/webgpu';
import {
	Fn,
	attribute,
	cameraPosition,
	cameraProjectionMatrix,
	cameraViewMatrix,
	dot,
	float,
	max,
	mix,
	fwidth,
	normalize,
	positionGeometry,
	positionLocal,
	pow,
	select,
	smoothstep as fade,
	step,
	uniform,
	varying,
	vec3,
	vec4,
} from 'three/tsl';
import { settings } from '../game/settings.ts';
import { TAU, Vector3, clamp, ease, lerp, smoothstep, wrapAngle } from '../sim/math.ts';
import { type Move, type Player, State, TICK } from '../sim/player.ts';
import type { Frame } from './frame.ts';
import { type Kit, PAINTS, type Paint } from './kit.ts';
import { Puppet } from './puppet.ts';
import { ARM_PARTS, Arm, LEG_PARTS, Leg, addCloseUps, footPath } from './rig.ts';
import { type Float, type Vec3, red, shade, skyColor } from './shading.ts';
import { CASTS } from './shadow.ts';
import { world } from './world.ts';

/** Height of the eyes above the feet. */
const EYE = 1.66;
/** Seconds the camera takes to turn over in a roll. */
const FLIP = 0.5;
const SIDES = [1, -1] as const;

/** A weight on a spring: `k` pulls it back, `c` brakes it. Solved exactly, so it is the same at any frame rate. */
class Spring {
	x = 0;
	v = 0;
	private readonly a: number;
	private readonly w: number;

	constructor(k: number, c: number) {
		this.a = c / 2;
		this.w = Math.sqrt(k - (c * c) / 4);
	}

	step(dt: number): number {
		const { a, w, x, v } = this;
		const e = Math.exp(-a * dt);
		const s = Math.sin(w * dt);
		const c = Math.cos(w * dt);
		const b = (v + a * x) / w;
		this.x = e * (x * c + b * s);
		this.v = e * (v * c - (x * w + a * b) * s);
		return this.x;
	}

	stop() {
		this.x = this.v = 0;
	}
}

const j = new Vector3();

/**
 * A place that keeps up with its target exactly, so that a hand stays put on what it holds. When the target is swapped
 * for another it glides over instead of jumping, and carries the speed it had. With no time to do so, it jumps.
 */
class Glide {
	readonly now = new Vector3();
	private readonly off = new Vector3();
	private readonly slip = new Vector3();
	private readonly speed = new Vector3();

	follow(target: Vector3, swapped: boolean, rate: number, dt: number) {
		const { now, off, slip, speed } = this;
		if (!dt) {
			now.copy(target);
			off.set(0, 0, 0);
			slip.set(0, 0, 0);
			speed.set(0, 0, 0);
			return;
		}
		if (swapped) {
			off.subVectors(now, target);
			slip.copy(speed).clampLength(0, 5);
		}
		const keep = Math.exp(-rate * dt);
		j.copy(slip).addScaledVector(off, rate).multiplyScalar(dt);
		off.add(j).multiplyScalar(keep);
		slip.addScaledVector(j, -rate).multiplyScalar(keep);
		speed.copy(now);
		now.addVectors(target, off);
		speed.subVectors(now, speed).divideScalar(dt);
	}
}

/** What a hand is asked to do, seen from the chest: x right, y up, -z ahead. */
class HandPose {
	readonly pos = new Vector3();
	/** Where the fingers point, and where the palm looks. */
	readonly fingers = new Vector3();
	readonly palm = new Vector3();
	/** x: how closed the hand is. y: how far the fingers are spread. */
	readonly grip = new Vector3();
	readonly shoulder = new Vector3();
	/** Where the elbow points. */
	readonly pole = new Vector3();
	/** How fast it gets there. */
	rate = 30;
	/** Poses with the same name blend into each other by themselves; between different ones the hand glides. */
	name = '';
}

const HAND_PARTS = ['pos', 'fingers', 'palm', 'grip', 'shoulder', 'pole'] as const;

class HandGlide {
	readonly want = new HandPose();
	readonly arm: Arm;
	readonly shoulder = new Glide();
	readonly pole = new Glide();
	private readonly pos = new Glide();
	private readonly fingers = new Glide();
	private readonly palm = new Glide();
	private readonly grip = new Glide();
	private was = '';

	constructor(arm: Arm) {
		this.arm = arm;
	}

	follow(dt: number) {
		const { want, arm } = this;
		const swapped = want.name !== this.was;
		this.was = want.name;
		want.fingers.normalize();
		want.palm.normalize();
		for (const part of HAND_PARTS) this[part].follow(want[part], swapped, want.rate, dt);
		arm.pos.copy(this.pos.now);
		arm.fingers.copy(this.fingers.now);
		arm.palm.copy(this.palm.now);
		arm.curl = clamp(this.grip.now.x, 0, 1);
		arm.spread = this.grip.now.y;
	}
}

class FootGlide {
	readonly pos = new Vector3();
	readonly toe = new Vector3();
	/** Where the knee points. */
	readonly knee = new Vector3();
	rate = 60;
	name = '';
	readonly leg: Leg;
	private readonly posGlide = new Glide();
	private readonly toeGlide = new Glide();
	private readonly kneeGlide = new Glide();
	private was = '';

	constructor(leg: Leg) {
		this.leg = leg;
	}

	follow(hips: Matrix4, hip: Vector3, dt: number) {
		const swapped = this.name !== this.was;
		this.was = this.name;
		this.posGlide.follow(this.pos, swapped, this.rate, dt);
		this.toeGlide.follow(this.toe.normalize(), swapped, this.rate, dt);
		this.leg.pos.copy(this.posGlide.now);
		this.leg.toe.copy(this.toeGlide.now);
		this.kneeGlide.follow(this.knee, swapped, this.rate, dt);
		this.leg.apply(hips, hip, this.kneeGlide.now);
	}
}

// the body's parts, in this order: two arms, two legs, torso, pelvis, head
const LEGS = ARM_PARTS.length * 2;
const TORSO = LEGS + LEG_PARTS.length * 2;
const PELVIS = TORSO + 1;
const HEAD = PELVIS + 1;

// scratch
const v = new Vector3();
const u = new Vector3();
const n = new Vector3();
const side = new Vector3();
const ahead = new Vector3();
const eyeAt = new Vector3();
const head = new Vector3();
const pace = new Vector3();
const m = new Matrix4();
const facing = new Matrix4();

/**
 * What the runner sees of itself: the camera with its springs, the arms, and the legs. The view turns exactly with the
 * mouse; everything else here only leans, dips and sways around that.
 */
export class RunnerView {
	readonly object: Object3D;
	/** 0..1, how much speed smears the edges of the picture. */
	rush = 0;
	/** 0..1, how hard the picture is hit right now. */
	punch = 0;

	private readonly player: Player;
	private readonly camera: PerspectiveCamera;
	private readonly body: Body;
	private readonly parts: Matrix4[];
	private readonly hands: HandGlide[];
	private readonly feet: FootGlide[];
	private readonly chest = new Matrix4();
	private readonly unchest = new Matrix4();
	private readonly hips = new Matrix4();

	/** Height of the eyes now, and what is left of a sudden step in the floor. */
	private eye = EYE;
	private stepEase = 0;
	private lastFloor = 0;
	/** Seconds since the feet came down. */
	private stood = 0;
	private dip = new Spring(210, 19);
	private nod = new Spring(190, 18);
	private tilt = new Spring(150, 16);
	/** How far the head runs ahead of the body, or behind, when the body changes speed. */
	private readonly lag = [new Spring(401, 40), new Spring(226, 30), new Spring(401, 40)];
	private readonly lagInput = new Vector3();
	private readonly velocity = new Vector3();
	/** The arms hang behind when the body speeds up, seen from the chest. */
	private readonly drag = [new Spring(130, 15), new Spring(130, 15), new Spring(130, 15)];
	private simTime = 0;
	private fresh = true;

	private roll = 0;
	/** 0..1 through a forward roll, or -1. */
	private flip = -1;
	private trauma = 0;
	private hit = 0;
	private kick = 0;
	private kickSmooth = 0;
	private fov = settings.fov;
	private bob = 0;
	private speed = 0;
	/** Smoothed acceleration, m/s²: lean into a sprint, rock back when it is cut short. */
	private push = 0;
	private lastYaw = 0;
	private yawRate = 0;
	private pitchExtra = 0;
	/** The hand that goes on the ledge in a vault. Alternates, so vaults do not all lean the same way. */
	private vaultSide = 1;
	private readonly offWall = new Vector3();
	/** 1 for each direction in which the runner can see the sky, see `feelSky`. */
	private readonly sky = [1, 1, 1, 1, 1];
	private skyTurn = 0;
	private readonly swing = new Vector3();

	constructor(player: Player, kit: Kit, camera: PerspectiveCamera) {
		this.player = player;
		this.camera = camera;
		this.body = bodyOf(kit);
		this.object = this.body.puppet;
		const { parts } = this.body.puppet;
		this.parts = parts;
		this.hands = SIDES.map((s, i) => new HandGlide(new Arm(parts, i * ARM_PARTS.length, s)));
		this.feet = SIDES.map((_, i) => new FootGlide(new Leg(parts, LEGS + i * LEG_PARTS.length)));
		player.did.push((what, amount) => this.react(what, amount));
	}

	setVisible(on: boolean) {
		this.object.visible = on;
	}

	/** Add camera shake, 0..1. */
	shake(amount: number) {
		this.trauma = Math.min(this.trauma + amount, 1);
	}

	/** Start afresh, after the runner was put somewhere else. */
	snap() {
		for (const s of [this.dip, this.nod, this.tilt, ...this.lag, ...this.drag]) s.stop();
		this.eye = EYE;
		this.stepEase = this.roll = this.trauma = this.hit = this.kick = this.kickSmooth = this.pitchExtra = this.push = 0;
		this.flip = -1;
		this.offWall.set(0, 0, 0);
		this.lastYaw = this.player.yaw;
		this.yawRate = 0;
		this.fresh = true;
	}

	/** Every step, jump and trick pushes the springs. */
	private react(what: Move, a: number) {
		const { dip, nod, tilt } = this;
		switch (what) {
			case 'step':
				dip.v -= 0.1;
				break;
			case 'jump':
				dip.v += 0.7;
				nod.v += 0.5;
				this.kick += 1.5;
				break;
			case 'slidejump':
				nod.v += 0.9;
				this.kick += 2 + a * 1.6;
				this.trauma += 0.08;
				break;
			case 'walljump':
				dip.v += 0.8;
				nod.v += 0.7;
				this.kick += 3;
				this.trauma += 0.1;
				break;
			case 'land':
				dip.v -= clamp(a * 0.14, 0.3, 2.1);
				nod.v -= clamp(a * 0.085, 0.1, 1.2);
				this.trauma += clamp((a - 9) * 0.03, 0, 0.3);
				break;
			case 'land_hard':
				dip.v -= 4.4;
				nod.v -= 3.4;
				this.trauma += 0.65;
				this.hit = 0.5;
				break;
			case 'roll':
				this.flip = 0;
				this.trauma += 0.12;
				break;
			case 'slide':
				nod.v -= 0.6;
				tilt.v += 0.5;
				this.kick += 4;
				break;
			case 'wallrun':
				tilt.v -= this.player.wallSide() * 0.5;
				this.kick += 2;
				break;
			case 'vault':
				this.vaultSide = -this.vaultSide;
				dip.v += 0.35;
				nod.v -= 0.9;
				tilt.v += this.vaultSide * 0.75;
				this.kick += 1.5 + a * 3.5;
				break;
			case 'mantle':
				nod.v -= 1.1;
				tilt.v += 0.4;
				break;
			case 'spring':
				dip.v -= 1.6;
				nod.v += 1.2;
				this.kick += 7;
				break;
			case 'zip':
			case 'swing':
				dip.v -= 0.9;
				this.kick += 2;
				break;
			case 'bump':
				nod.v -= 1;
				this.trauma += 0.3;
				break;
			case 'climb':
				nod.v += 0.8;
				break;
			case 'glass':
				this.trauma += 0.22;
				this.hit = 0.65;
				this.kick += 5;
				break;
		}
		this.trauma = Math.min(this.trauma, 1);
	}

	/** Call once a frame, after the simulation. Moves the camera. */
	update(f: Frame) {
		const { player: p, camera } = this;
		const dt = Math.max(f.dt, 0.0005);
		// after being put somewhere else, the body takes its pose at once
		const settle = this.fresh ? 0 : dt;
		const { state } = p;
		const grounded = state === State.GROUND || state === State.SLIDE;
		const was = this.speed;
		this.speed = lerp(this.speed, p.speed, ease(8, dt));
		const gained = grounded && p.rolling <= 0 && !this.fresh ? (this.speed - was) / dt : 0;
		this.push = lerp(this.push, clamp(gained, -18, 18), ease(7, dt));
		const run = clamp(this.speed / 9, 0, 1.25);
		const stride = p.stride - (1 - f.alpha) * TICK * strideRate(p);

		this.dip.step(dt);
		this.nod.step(dt);
		this.tilt.step(dt);

		// the setting turns every motion that is not the player's own down, not only the bob
		const lively = Math.min(settings.bob, 1);
		// bob: the head drops on every step and swings over the foot that carries it
		const bobbing = (state === State.GROUND && p.rolling <= 0) || state === State.WALL;
		this.bob = lerp(this.bob, bobbing ? run : 0, ease(9, dt));
		const bob = this.bob * settings.bob;
		const still = 1 - clamp(run * 3, 0, 1);
		const breath = Math.sin(f.time * 1.7) * still;
		const bobY = (Math.abs(Math.sin(stride)) - 0.62) * 0.062 * bob + breath * 0.006;
		const bobX = Math.cos(stride) * 0.026 * bob;
		const bobPitch = Math.sin(stride * 2 + 0.6) * 0.0042 * bob + Math.cos(f.time * 1.7) * still * 0.0012;
		const bobRoll = Math.cos(stride) * 0.0068 * bob;

		// lean into turns, against sidesteps, and away from a wall
		const turned = wrapAngle(p.yaw - this.lastYaw) / dt;
		this.lastYaw = p.yaw;
		this.yawRate = lerp(this.yawRate, clamp(turned, -7, 7), ease(9, dt));
		const cos = Math.cos(p.yaw);
		const sin = Math.sin(p.yaw);
		const sideways = p.velocity.x * cos - p.velocity.z * sin;
		let lean = clamp(this.yawRate * 0.013, -0.075, 0.075) * run - clamp(sideways * 0.0045, -0.03, 0.03);
		if (state === State.WALL) {
			const beside = -(p.wallN.x * cos - p.wallN.z * sin);
			lean =
				clamp(beside, -1, 1) *
				0.255 *
				smoothstep(0, 0.12, p.stateTime) *
				(1 - 0.35 * smoothstep(1.4, 2.1, p.stateTime));
		} else if (state === State.SLIDE) {
			lean += 0.055;
		} else if (state === State.ZIP) {
			lean += Math.sin(f.time * 3.1) * 0.02;
		}
		this.roll = lerp(this.roll, lean * lively, ease(state === State.WALL ? 10 : 8, dt));

		// a forward roll turns the whole view over, or only nods it
		let spin = 0;
		if (this.flip >= 0) {
			this.flip += dt / FLIP;
			if (this.flip >= 1) this.flip = -1;
			else spin = settings.roll ? -TAU * smoothstep(0, 1, this.flip) : -0.5 * lively * Math.sin(this.flip * Math.PI);
		}

		this.trauma = Math.max(this.trauma - dt * 1.7, 0);
		const shake = this.trauma * this.trauma * 0.018 * lively;
		const t = f.time;
		const shakeX = (Math.sin(t * 71) + Math.sin(t * 113)) * shake;
		const shakeY = (Math.sin(t * 83) + Math.sin(t * 97)) * shake;
		const shakeZ = Math.sin(t * 61) * shake;

		let extra = 0;
		if (state === State.SWING) extra = -p.barAngle * 0.28 * lively;
		else if (state === State.CLIMB) extra = 0.1;
		// a glance at the edge that the hands go to
		else if (state === State.SCRIPT && p.scripted!.t < 0.5) extra = p.scripted!.kind === 'mantle' ? -0.16 : -0.09;
		this.pitchExtra = lerp(this.pitchExtra, extra, ease(11, dt));
		const yaw = p.yaw + shakeY;
		const pitch =
			p.pitch + this.nod.x * 0.3 * lively + bobPitch + shakeX + this.pitchExtra - this.push * 0.0022 * lively;

		this.follow(f, dt, grounded);
		v.set(0, 0, 0);
		if (state === State.WALL) v.copy(p.wallN).multiplyScalar(0.12);
		else if (state === State.CLIMB) v.copy(p.wallN).multiplyScalar(0.18);
		this.offWall.lerp(v, ease(12, dt));
		head.copy(eyeAt).add(this.offWall);
		head.x += cos * bobX;
		head.z -= sin * bobX;
		// in a roll the head goes round the body, closest to the ground when it is upside down
		head.y += bobY + this.dip.x * 0.17 * lively - (settings.roll ? (1 - Math.cos(spin)) * 0.13 : 0);

		camera.position.copy(head);
		camera.rotation.set(pitch, yaw, this.roll + bobRoll + this.tilt.x * 0.16 * lively + shakeZ, 'YXZ');
		if (spin) camera.rotateX(spin);

		this.kick *= Math.exp(-5 * dt);
		this.kickSmooth = lerp(this.kickSmooth, this.kick, ease(20, dt));
		const fast = smoothstep(4.5, 16, state === State.ZIP ? p.velocity.length() : this.speed);
		this.fov = lerp(this.fov, settings.fov + fast * (6 + 16 * lively) + (state === State.SLIDE ? 4 : 0), ease(6, dt));
		camera.fov = this.fov + this.kickSmooth * lively;
		camera.updateProjectionMatrix();
		camera.updateMatrixWorld();
		this.hit *= Math.exp(-4 * dt);
		this.punch = clamp(this.hit + this.kick * 0.022, 0, 1) * lively;
		this.rush = smoothstep(9, 16, p.velocity.length());

		this.placeBody(yaw, pitch);
		for (let i = 0; i < 2; i++) this.moveArm(i, SIDES[i], f, stride, run, settle);
		for (let i = 0; i < 2; i++) this.moveLeg(i, SIDES[i], stride, run, settle);
		this.placeTrunk();
		this.body.shown.value = this.flip >= 0 ? LEGS : HEAD;
		this.feelSky(dt);
	}

	/** Under a roof or beside a wall less light reaches the body. Looks one way each frame. */
	private feelSky(dt: number) {
		const { sky } = this;
		const i = this.skyTurn++ % sky.length;
		// straight up, and four ways aslant
		const round = (i * TAU) / 4;
		const out = i < 4 ? 5 : 0;
		v.set(Math.cos(round) * out, i < 4 ? 6 : 10, Math.sin(round) * out).add(head);
		sky[i] = this.player.ray(head, v) ? 0 : 1;
		const open = 0.4 + 0.12 * (sky[0] + sky[1] + sky[2] + sky[3] + sky[4]);
		this.body.open.value = lerp(this.body.open.value, open, ease(7, dt));
	}

	/**
	 * Put the head, `eyeAt`, over the feet. The head has momentum of its own: at a steady speed it sits exactly over the
	 * body, and a sudden change (a landing, a kick-off, a vault) carries it on for a moment.
	 */
	private follow(f: Frame, dt: number, grounded: boolean) {
		const { player: p, lagInput, velocity } = this;
		const { state } = p;
		// steps in the floor are eased out
		const rise = f.runner.y - this.lastFloor;
		this.lastFloor = f.runner.y;
		this.stood = grounded ? this.stood + dt : 0;
		if (this.fresh) this.stepEase = 0;
		else if (this.stood > dt + TICK && Math.abs(rise) > Math.max(p.speed * dt * 1.2, 0.03)) this.stepEase -= rise;
		const before = this.eye + this.stepEase;
		this.stepEase *= Math.exp(-14 * dt);
		let height = EYE;
		if (state === State.SLIDE) height = 0.74;
		else if (p.rolling > 0) height = 0.86;
		else if (p.low) height = 0.9;
		else if (state === State.ZIP || state === State.SWING) height = state === State.ZIP ? 1.7 : 1.56;
		this.eye = lerp(this.eye, height, ease(height < this.eye ? 16 : 11, dt));
		const above = this.eye + this.stepEase;

		// how fast the runner goes by the game's own time, which slows down for a moment on big hits
		const now = f.session.level.time + f.alpha * TICK;
		const passed = now - this.simTime;
		this.simTime = now;
		pace.subVectors(f.runner, lagInput).divideScalar(passed > 1e-5 ? passed : dt);
		pace.y += (above - before) / dt;
		const jumped = f.runner.distanceToSquared(lagInput) > 9;
		lagInput.copy(f.runner);
		if (this.fresh || jumped) {
			this.fresh = false;
			for (const s of this.lag) s.stop();
			pace.copy(p.velocity);
			velocity.copy(pace);
		}
		const { lag, drag } = this;
		v.subVectors(velocity, pace);
		velocity.copy(pace);
		lag[0].v += v.x;
		lag[1].v += v.y;
		lag[2].v += v.z;
		const cos = Math.cos(p.yaw);
		const sin = Math.sin(p.yaw);
		drag[0].v += clamp(v.x * cos - v.z * sin, -9, 9) * 0.07;
		drag[1].v += clamp(v.y, -12, 12) * 0.09;
		drag[2].v += clamp(v.z * cos + v.x * sin, -9, 9) * 0.07;
		eyeAt.set(lag[0].step(dt), lag[1].step(dt), lag[2].step(dt));
		const far = eyeAt.length();
		if (far > 1e-4) eyeAt.multiplyScalar((0.36 * Math.tanh(far / 0.36)) / far);
		this.swing.set(soft(drag[0].step(dt)), soft(drag[1].step(dt)), soft(drag[2].step(dt)));
		eyeAt.add(f.runner);
		eyeAt.y += above;
	}

	/** Where the chest and hips are. Hands and feet are posed relative to them. */
	private placeBody(yaw: number, pitch: number) {
		const { chest, hips, camera, swing } = this;
		facing.makeRotationY(yaw);
		if (this.flip >= 0) {
			chest.copy(camera.matrixWorld);
			hips.copy(chest).multiply(m.makeTranslation(0, -0.5, 0.12));
			chest.setPosition(v.copy(swing).applyMatrix4(facing).add(head));
		} else {
			// the arms come only part of the way when you look up or down
			chest.makeRotationY(yaw - clamp(this.yawRate * 0.009, -0.05, 0.05));
			chest.multiply(m.makeRotationX(pitch * (pitch > 0 ? 0.8 : 0.62)));
			chest.multiply(m.makeRotationZ(this.roll * 0.7));
			chest.setPosition(v.copy(swing).applyMatrix4(facing).add(head));
			hips.copy(facing).multiply(m.makeRotationZ(this.roll * 0.9));
			v.set(0, -0.8, this.player.state === State.SLIDE ? 0.1 : 0.16).applyMatrix4(facing);
			hips.setPosition(v.add(eyeAt));
		}
		this.unchest.copy(chest).invert();
	}

	/** Torso, pelvis and head. The head is only seen as part of the shadow. */
	private placeTrunk() {
		const { parts, chest, hips, camera } = this;
		// the models look along +z
		parts[PELVIS].copy(hips).multiply(m.makeRotationY(Math.PI));
		u.setFromMatrixPosition(hips);
		v.set(0, -0.2, 0.08).applyMatrix4(chest).sub(u).normalize();
		n.set(0, 0, -1).transformDirection(hips);
		n.addScaledVector(v, -n.dot(v)).normalize();
		side.crossVectors(v, n);
		parts[TORSO].makeBasis(side, v, n).setPosition(u.addScaledVector(v, 0.1));
		parts[HEAD].copy(camera.matrixWorld).multiply(m.makeRotationY(Math.PI));
		parts[HEAD].multiply(m.makeTranslation(0, -0.12, -0.08));
	}

	/** A point in the world, or a direction, seen from the chest. */
	private toChest(p: Vector3): Vector3 {
		return p.applyMatrix4(this.unchest);
	}
	private aimChest(d: Vector3): Vector3 {
		return d.transformDirection(this.unchest);
	}

	private moveArm(i: number, s: 1 | -1, f: Frame, stride: number, run: number, dt: number) {
		const { player: p } = this;
		const hand = this.hands[i];
		const w = hand.want;
		const { pos, fingers, palm, grip, pole } = w;
		const { state } = p;
		w.shoulder.set(s * 0.2, -0.235, 0.05);
		pole.set(s * 0.75, -0.9, 0.35);

		// running, down to standing ready with the hands just in view
		const fore = Math.cos(stride) * s; // forward while the leg on the same side is behind
		const k = clamp(run * 1.5, 0, 1);
		w.name = 'run';
		w.rate = 34;
		pos.set(
			s * lerp(0.27, 0.235 - 0.075 * Math.max(fore, 0), k),
			lerp(-0.33 + Math.sin(f.time * 1.7 + s * 0.4) * 0.005, -0.345 + 0.135 * fore + 0.03 * Math.abs(fore), k),
			lerp(-0.42, -0.31 - 0.19 * fore, k),
		);
		fingers.set(s * lerp(-0.3, -0.18, k), lerp(0.12, 0.55 + 0.35 * fore, k), -1);
		palm.set(-s, lerp(-0.55, 0.05, k), lerp(-0.1, 0.15, k));
		grip.set(lerp(0.33, 0.8, k), lerp(0.4, 0, k), 0);

		switch (state) {
			case State.AIR: {
				const falling = clamp(-p.velocity.y / 14, 0, 1);
				const rising = clamp(p.velocity.y / 8, 0, 1);
				w.name = 'air';
				w.rate = 16;
				pos.set(
					s * (0.36 + 0.12 * falling),
					-0.27 + 0.1 * rising + 0.16 * falling + Math.sin(f.time * 9 + s * 1.4) * 0.05 * falling,
					-0.4 - 0.05 * rising + Math.cos(f.time * 9 + s) * 0.05 * falling,
				);
				fingers.set(s * 0.35, 0.3 - 0.2 * falling, -1);
				palm.set(-s * 0.25, -1, -0.1);
				grip.set(0.16, 1, 0);
				break;
			}
			case State.SLIDE:
				w.name = 'slide';
				w.rate = 23;
				if (s < 0) {
					// held out low, over the floor
					pos.set(-0.45, -0.36, -0.42);
					fingers.set(-0.75, -0.25, -0.6);
					palm.set(0.1, -1, -0.1);
					grip.set(0.12, 0.9, 0);
				} else {
					pos.set(0.27, -0.2, -0.44);
					fingers.set(-0.3, 0.45, -1);
					palm.set(-0.5, -0.8, 0);
					grip.set(0.35, 0.4, 0);
				}
				break;
			case State.WALL:
				if (s === p.wallSide()) {
					w.name = 'wall';
					w.rate = 40;
					// pressed on the wall, and lifted a little to reach ahead again
					const tap = Math.sin(stride);
					const lift = 0.05 * Math.max(Math.cos(stride), 0);
					ahead.copy(p.velocity).normalize();
					pos.copy(p.handPoint).sub(p.pos).add(f.runner);
					pos.addScaledVector(ahead, 0.48 + 0.08 * tap).addScaledVector(p.wallN, 0.018 + lift);
					pos.y += 0.54 + 0.05 * tap;
					this.toChest(pos);
					fingers.copy(ahead).multiplyScalar(0.8);
					fingers.y += 1;
					this.aimChest(fingers);
					this.aimChest(palm.copy(p.wallN).negate());
					grip.set(0.05, 0.9, 0);
				}
				break;
			case State.CLIMB: {
				// hand over hand: down while it holds the wall, off the wall on the way up
				const beat = stride + (s > 0 ? Math.PI : 0);
				w.name = 'climb';
				w.rate = 40;
				pos.set(s * 0.19 * Math.cos(p.yaw), EYE - 0.02 + 0.19 * Math.sin(beat), -s * 0.19 * Math.sin(p.yaw));
				pos.add(p.pos).sub(p.handPoint);
				pos.addScaledVector(p.wallN, 0.02 + 0.06 * Math.max(Math.cos(beat), 0) - pos.dot(p.wallN));
				pos.add(p.handPoint).sub(p.pos).add(f.runner);
				this.toChest(pos);
				this.aimChest(fingers.set(0, 1, 0).addScaledVector(p.wallN, 0.1));
				this.aimChest(palm.copy(p.wallN).negate());
				grip.set(0.08, 0.7, 0);
				pole.set(s, -0.6, 0.4);
				break;
			}
			case State.SCRIPT: {
				const way = p.scripted!;
				const both = way.kind === 'mantle';
				w.name = 'vault';
				w.rate = 50;
				pole.set(s, -0.2, 0.6);
				if (both || s === this.vaultSide) {
					ahead.copy(way.v).normalize();
					side.set(-ahead.z, 0, ahead.x).normalize();
					pos.copy(p.handPoint).addScaledVector(side, s * (both ? 0.24 : 0.14));
					pos.y += 0.015;
					this.toChest(pos);
					fingers.copy(ahead).addScaledVector(side, -s * 0.25);
					fingers.y -= 0.1;
					this.aimChest(fingers);
					this.aimChest(palm.set(0, -1, 0));
					grip.set(way.t < 0.8 ? 0.1 : 0.4, 0.6, 0);
					if (pos.z > -0.05) {
						w.name = 'let go';
						w.rate = 24;
						pos.set(s * 0.3, -0.42, -0.1);
					}
				} else {
					pos.set(s * 0.4, -0.16, -0.36);
					fingers.set(s * 0.4, 0.4, -1);
					palm.set(0, -1, 0);
					grip.set(0.25, 0.5, 0);
				}
				break;
			}
			case State.ZIP:
				w.name = 'zip';
				ahead.copy(p.velocity).normalize();
				side.set(-ahead.z, 0, ahead.x).normalize();
				if (s > 0) {
					// a fist round the wire, a little way ahead
					w.rate = 50;
					w.shoulder.set(0.25, -0.24, 0.03);
					pole.set(0.7, -1, 0.1);
					fingers.copy(side).multiplyScalar(-0.35);
					fingers.y += 0.94;
					palm.copy(side).multiplyScalar(-0.94);
					palm.y -= 0.35;
					pos.copy(p.handPoint).sub(p.pos).add(f.runner).addScaledVector(ahead, 0.44);
					pos.addScaledVector(fingers, -0.09).addScaledVector(palm, -0.026);
					this.toChest(pos);
					this.aimChest(fingers);
					this.aimChest(palm);
					grip.set(0.95, 0, 0);
				} else {
					// the other arm rides the wind
					w.rate = 14;
					pos.set(-0.42 - 0.02 * Math.sin(f.time * 2.3), -0.27 + 0.03 * Math.sin(f.time * 3.1), -0.42);
					fingers.set(-0.45, 0.25 + 0.08 * Math.sin(f.time * 4.3), -1);
					palm.set(0.1, -1, -0.25);
					grip.set(0.14, 1, 0);
				}
				break;
			case State.SWING: {
				w.name = 'swing';
				w.rate = 50;
				w.shoulder.set(s * 0.27, -0.16, 0.02);
				pole.set(s, -0.4, 0);
				if (p.bar) {
					const { axis } = p.bar;
					const across = axis.x * Math.cos(p.yaw) - axis.z * Math.sin(p.yaw);
					pos.copy(p.handPoint).addScaledVector(axis, s * 0.22 * Math.sign(across));
				}
				this.toChest(pos);
				pos.y -= 0.08;
				pos.z += 0.03;
				// once the bar has gone by, the arms stay up beside the head
				const gone = smoothstep(-0.5, -0.14, pos.z);
				pos.x = lerp(pos.x, s * 0.25, gone);
				pos.y = lerp(pos.y, Math.max(pos.y, 0.4), gone);
				pos.z = Math.min(pos.z, -0.14);
				pole.z = 0.6 * gone;
				fingers.set(0, 0.9, -0.3);
				palm.set(0, -0.2, -1);
				grip.set(0.92, 0, 0);
				break;
			}
			default:
				if (p.rolling > 0) {
					// hands to the ground first, then in to the chest, then out again
					w.rate = 30;
					if (this.flip >= 0 && this.flip < 0.25) {
						w.name = 'reach';
						pos.set(s * 0.19, -0.13, -0.48);
						fingers.set(-s * 0.25, 0.5, -0.5);
						palm.set(0, -0.6, -1);
						grip.set(0.1, 0.7, 0);
					} else if (this.flip >= 0 && this.flip < 0.7) {
						w.name = 'tuck';
						pos.set(s * 0.13, -0.3, -0.24);
						fingers.set(-s * 0.8, 0.5, -0.4);
						palm.set(0, -0.2, 1);
						grip.set(0.7, 0, 0);
					}
				} else if (p.low) {
					w.name = 'low';
					pos.set(s * 0.28, -0.4, -0.32);
					grip.x = 0.3;
				}
		}
		hand.follow(dt);
		// a shoulder comes forward for what the arm cannot reach
		const shoulder = hand.shoulder.now;
		v.subVectors(hand.arm.pos, shoulder);
		const short = v.length() - 0.55;
		u.copy(shoulder);
		if (short > 0) u.addScaledVector(v.normalize(), Math.min(short, 0.15));
		hand.arm.apply(this.chest, u, hand.pole.now);
	}

	private moveLeg(i: number, s: 1 | -1, stride: number, run: number, dt: number) {
		const { player: p } = this;
		const foot = this.feet[i];
		const { pos, toe, knee } = foot;
		const { state } = p;
		// which way the feet go, seen from the hips
		const cos = Math.cos(p.yaw);
		const sin = Math.sin(p.yaw);
		ahead.set(p.velocity.x * cos - p.velocity.z * sin, 0, p.velocity.z * cos + p.velocity.x * sin);
		if (ahead.lengthSq() > 1) ahead.normalize();
		else ahead.set(0, 0, -1);
		const a = stride + (s > 0 ? 0 : Math.PI);
		const low = this.eye - 0.8 - 0.86;

		foot.name = 'run';
		foot.rate = 70;
		knee.set(0, 0.25, -1);
		if (run < 0.12) {
			foot.name = 'stand';
			foot.rate = 25;
			pos.set(s * 0.11, -0.87 + low, 0.02 * s);
			toe.set(s * 0.12, 0, -1);
		} else {
			const lifted = Math.max(Math.sin(a), 0);
			footPath(u, a, 0.16 + 0.36 * run, 0.1 + 0.3 * run);
			pos.set(s * 0.085, u.y + low, 0).addScaledVector(ahead, -u.z);
			// running backwards, the toes still point ahead
			toe.copy(ahead);
			if (ahead.z > 0.3) toe.negate();
			toe.y = -0.7 * lifted * Math.max(Math.cos(a + 0.7), 0) + 0.3 * Math.max(-Math.cos(a), 0);
		}
		switch (state) {
			case State.AIR:
			case State.SWING:
			case State.ZIP: {
				const lead = (p.foot === 0) === s > 0 ? 1 : -1;
				const falling = clamp(-p.velocity.y / 12, 0, 1);
				foot.name = 'air';
				foot.rate = 18;
				pos.set(s * 0.1, -0.56 - 0.2 * falling + 0.05 * lead, -0.34 * lead - 0.1 - 0.14 * falling);
				toe.set(0, -0.35 + 0.3 * falling, -1);
				break;
			}
			case State.SLIDE:
				foot.name = 'slide';
				foot.rate = 23;
				pos.set(s * 0.13, s > 0 ? 0.12 : 0.1, s > 0 ? -0.86 : -0.5);
				toe.set(0, 0.9, -0.5);
				knee.set(s * 0.35, 1, 0);
				break;
			case State.SCRIPT:
				foot.name = 'vault';
				foot.rate = 27;
				pos.set(-this.vaultSide * 0.26 + s * 0.09, -0.4, -0.36 - 0.1 * s);
				toe.set(-this.vaultSide * 0.3, 0.1, -1);
				break;
			case State.CLIMB:
				foot.name = 'climb';
				pos.set(s * 0.1, -0.62 + 0.16 * Math.sin(a), -0.34);
				toe.set(0, 0.8, -0.5);
				break;
			default:
				if (p.rolling > 0) {
					foot.name = 'roll';
					foot.rate = 40;
					pos.set(s * 0.1, -0.3, -0.36);
				}
		}
		foot.follow(this.hips, v.set(s * 0.1, 0, 0), dt);
	}
}

/** Large offsets level off at 9 cm. */
const soft = (x: number) => 0.09 * Math.tanh(x / 0.09);

/** Radians of stride per second, to place this frame between two ticks. */
function strideRate(p: Player): number {
	if (p.state === State.CLIMB) return 13;
	const running = (p.state === State.GROUND && p.rolling <= 0) || p.state === State.WALL;
	return running ? (p.speed / (1.15 + 0.135 * Math.max(p.speed, 3))) * Math.PI : 0;
}

/** Deeper than the red of a path, so that a glove on a red wall still shows. */
const RED_CLOTH = vec3(0.34, 0.006, 0.005);

interface Body {
	puppet: Puppet;
	/** How many parts the camera sees, counted from the first. The rest only cast a shadow. */
	shown: { value: number };
	/** 0..1, how much light reaches it from the sky. */
	open: { value: number };
}

const bodies = new WeakMap<Kit, Body>();

/** The body is made once and lent to each level's view, as its shader takes a while to prepare. */
function bodyOf(kit: Kit): Body {
	let body = bodies.get(kit);
	if (!body) bodies.set(kit, (body = makeBody(kit)));
	return body;
}

/** The runner's own surfaces: a dark suit, red gloves and shoes, white soles. */
function makeBody(kit: Kit): Body {
	const shown = uniform(HEAD);
	const open = uniform(1);
	const paint = (p: Vec3, n: Vec3) => {
		const material = new NodeMaterial();
		const color = varying(attribute('paint', 'float')) as unknown as Float;
		const part = varying(attribute('part', 'float')) as unknown as Float;
		const local = varying(positionGeometry) as Vec3;
		material.fragmentNode = Fn(() => {
			const normal = normalize(n).toVar();
			const is = (kind: Paint) =>
				step(PAINTS.indexOf(kind) - 0.5, color).mul(step(color, PAINTS.indexOf(kind) + 0.5)) as unknown as Float;
			const isRed = is('red').toVar();
			// a thin red line runs down the outside of each sleeve
			const line = fade(0.0036, fwidth(local.x).add(0.0036), local.x.abs())
				.oneMinus()
				.mul(step(local.z, 0))
				.mul(is('grey'))
				.mul(step(part, LEGS - 0.5));
			// gloves have a black grip on the inside, and creases where the fingers bend
			const inHand = step(1.5, part.mod(ARM_PARTS.length)).mul(step(part, LEGS - 0.5));
			const grip = fade(0.001, 0.0022, local.z).mul(inHand);
			const crease = fade(0.0045, 0.001, local.y.abs())
				.mul(step(2.5, part.mod(ARM_PARTS.length)))
				.mul(inHand);
			const dark = mix(vec3(0.011, 0.0125, 0.016), vec3(0.024, 0.025, 0.028), is('black'));
			const base = mix(mix(dark, vec3(0.86), is('white')), RED_CLOTH, max(isRed, line)).toVar();
			base.assign(mix(base, vec3(0.012), grip.mul(isRed)));
			base.mulAssign(crease.mul(0.6).oneMinus());
			const view = normalize(cameraPosition.sub(p));
			const edge = pow(dot(normal, view).clamp(0, 1).oneMinus(), 3);
			const rim = skyColor(normal).mul(edge).mul(0.12);
			// looked up a little toward the sun, so the body's own shadow does not fall on its arms
			const at = p.add(world.sunDir.mul(0.75)) as Vec3;
			const glow = rim.add(red.mul(isRed).mul(0.02)) as Vec3;
			return vec4(shade({ color: base as unknown as Vec3, normal, position: at, rough: float(1), glow, open }), 1);
		})();
		return material;
	};
	const puppet = new Puppet(kit, [...addCloseUps(kit), 'head'], paint);
	puppet.layers.enable(CASTS);
	// draw only what the camera should see, with the arms in front of the world, so a hand never sinks into a wall
	const part = attribute('part', 'float') as unknown as Float;
	(puppet.material as NodeMaterial).vertexNode = Fn(() => {
		// by now this is the place in the world that the puppet gave it
		const clip = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(positionLocal, 1)).toVar();
		clip.z.mulAssign(select(part.lessThan(LEGS), 0.1, 1));
		return select(part.lessThan(shown), clip, vec4(2, 2, 2, 1));
	})();
	return { puppet, shown, open };
}
