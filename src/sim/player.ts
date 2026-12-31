import {
	UP,
	Vector3,
	atan2,
	clamp,
	cos,
	cross,
	ease,
	exp,
	flat,
	flatLength,
	along,
	hypot,
	lerp,
	moveToward,
	pow,
	sin,
	smoothstep,
	turnToward,
	v3,
	yawed,
} from './math.ts';
import { type Body, Capsule, type Hit, type Space } from './physics.ts';
import type { Clock } from './clock.ts';
import type { Bar, Zip } from './things.ts';

/** Recorded runs store these as numbers: add new states at the end, never in between. */
export const State = {
	GROUND: 0,
	AIR: 1,
	SLIDE: 2,
	/** Running along a wall. */
	WALL: 3,
	/** Running straight up one. */
	CLIMB: 4,
	/** Vault, step-up or mantle: a fixed path from `scripted`. */
	SCRIPT: 5,
	ZIP: 6,
	SWING: 7,
	/** Not simulated: dead, finished, or behind a menu. */
	FROZEN: 8,
} as const;
export type State = (typeof State)[keyof typeof State];
export const STATE_NAMES = Object.keys(State);

// --- tuning -----------------------------------------------------------------
export const RADIUS = 0.34;
export const STAND_H = 1.8;
/** Capsule height when sliding, rolling or crouching. */
export const LOW_H = 0.95;
/** Sprint speed with no flow. */
export const TOP_BASE = 9.2;
/** Sprint speed in full flow. */
export const TOP_FLOW = 12.6;
/** Push off a standstill. It fades as you near top speed. */
const ACCEL = 24;
/** Braking with no input at a walk. A sprint takes longer to rein in: COAST. */
const STOP = 30;
const COAST = 17;
const JUMP_V = 7.9;
const GRAV_UP = 21;
const GRAV_DN = 25;
/** Gravity while rising with jump released. */
const GRAV_CUT = 44;
const TERMINAL = 42;
/** A jump still counts this long after leaving the edge. */
const COYOTE = 0.13;
/** And this long before landing. */
const BUFFER = 0.16;
/** Landing speed that breaks your stride: a drop of about 4.8 m. */
export const HARD_LAND = 15.5;
/** Landing speed worth a roll: a drop of about 2 m. Softer landings go straight into a slide. */
export const ROLL_FALL = 10;
/** Press crouch this close to landing to roll. */
const ROLL_WINDOW = 0.34;
export const ROLL_TIME = 0.52;
const SLIDE_BOOST = 2;
/** Extra speed for jumping out of a slide while it is still fast. */
const SLIDE_JUMP = 2.4;
/** Longest wall run. */
export const WALL_TIME = 2.1;
/** How far from the body a wall can be caught. */
const WALL_REACH = 0.6;
const WALL_JUMP_OUT = 7;
const WALL_JUMP_UP = 7.5;
const WALL_JUMP_BOOST = 0.8;
/** How long a wall kick keeps carrying toward the wall across from it. */
const KICK_TIME = 1.1;
const CLIMB_V = 8;
const CLIMB_TIME = 0.5;

/**
 * Everything the runner can do, as reported to `did`. The number that comes with it is a speed (steps, landings,
 * launches), except for `vault`, where 1 means perfectly timed, and `slidejump`, where it is the speed gained.
 */
export type Move =
	| 'step'
	| 'wallstep'
	| 'jump'
	| 'walljump'
	| 'land'
	| 'land_hard'
	| 'roll'
	| 'slide'
	| 'slidejump'
	| 'vault'
	| 'mantle'
	| 'wallrun'
	| 'climb'
	| 'zip'
	| 'zip_off'
	| 'swing'
	| 'spring'
	| 'bump'
	| 'glass';

/** The fixed path a vault, step-up or mantle follows. */
export interface Scripted {
	kind: 'vault' | 'stepup' | 'mantle';
	/** From and to. */
	a: Vector3;
	b: Vector3;
	/** Share of the way at which the edge is reached. */
	edge: number;
	/** Progress, 0..1, and how many seconds all of it takes. */
	t: number;
	T: number;
	/** Exit velocity. */
	v: Vector3;
	/** Over it and into the air, rather than onto it. */
	over: boolean;
}

interface Ledge {
	p: Vector3;
	n: Vector3;
	h: number;
	body: Body;
}

/**
 * The runner. A momentum-first state machine: every transition tries to keep the speed you earned, and every clean
 * trick raises `flow`, which raises the speed you are allowed to reach.
 *
 * Each state has a tick (ground, air, slide, ...) and most have a test that starts it (startWall, grabZip, tryLedge,
 * ...). Feedback is not in here: everything that happens is reported through `did`, and sound and camera react to that.
 *
 * Shorthand below: hv horizontal velocity, sp its length, d or w a flat unit direction, n a wall normal (pointing at
 * the runner), t along the wall or 0..1 progress, h a ray hit, l a ledge, o an origin. Vertical speeds are m/s up.
 */
export class Player extends Capsule {
	/** Called for every step, jump and trick. */
	readonly did: ((what: Move, amount: number) => void)[] = [];
	/** Called when the state changes. */
	onState: ((from: State, to: State) => void) | null = null;

	// input, written by the keyboard, a pad, a finger, the autopilot or a tape
	/** x right, y forward, length up to 1. */
	inMove = { x: 0, y: 0 };
	/** Jump was pressed. Cleared once read. */
	inJump = false;
	inJumpHeld = false;
	inCrouch = false;

	state: State = State.FROZEN;
	yaw = 0;
	pitch = 0;
	/** 0..1 */
	flow = 0;
	/** Horizontal, m/s. */
	speed = 0;
	/** Where the input points, in the world, length 0..1. */
	wish = v3();
	/** These two count down from COYOTE and BUFFER. */
	coyote = 0;
	jumpBuffer = 0;
	/** Seconds since crouch was pressed. */
	crouchEdge = 9;
	airTime = 0;
	/** Seconds in this state. */
	stateTime = 0;
	/** This flight began with a jump. */
	jumped = false;
	lastGroundY = 0;
	/** The capsule is short. */
	low = false;
	/** Seconds of roll left. */
	rolling = 0;
	slideDir = v3(0, 0, -1);
	wallN = v3();
	wallSpeed = 0;
	wallVy = 0;
	/** The move SCRIPT is playing. */
	scripted: Scripted | null = null;
	zip: Zip | null = null;
	/** 0..1 along the wire. */
	zipT = 0;
	zipV = 0;
	bar: Bar | null = null;
	/** 0 hangs straight down, positive is forward. */
	barAngle = 0;
	barSpin = 0;
	barDir = v3(0, 0, -1);
	/** Radians, two steps per turn. */
	stride = 0;
	foot = 0;
	/** What the hands are touching. */
	handPoint = v3();
	groundN = v3(0, 1, 0);

	zips: Zip[] = [];
	bars: Bar[] = [];

	private prevCrouch = false;
	// cooldowns: seconds until something is allowed again
	private slideCd = 0;
	private zipCd = 0;
	private lastZipCd = 0;
	private bumpCd = 0;
	private lastZip: Zip | null = null;
	/** The same face of the same wall cannot be run twice in one flight. */
	private lastWallN = v3();
	private lastWall: Body | null = null;
	private wallCoyote = 0;
	/** The way the last wall kick threw us, and how many seconds of its carry are left. */
	private kickN = v3();
	private kickTime = 0;
	/** Recent top speed: what a climb or mantle gives back, so that going up does not cost a run-up. */
	private carry = 0;
	/** Seconds since the last slide began. Tapping slide over and over earns nothing. */
	private slideRest = 9;
	/** One climb per flight. */
	private climbUsed = false;
	/** Offset from the wire or bar at the moment of the grab, eased away. */
	private grabOffset = v3();
	/** Where along the bar it was grabbed. */
	private barSide = v3();
	/** The last two tricks. */
	private combo: string[] = [];
	private comboTime = 0;
	private readonly clock: Clock;

	constructor(space: Space, clock: Clock) {
		super(space, RADIUS, STAND_H);
		this.clock = clock;
	}

	/**
	 * Stand here, as if nothing had happened before: a run may not depend on the attempts that came before it. So
	 * whatever a tick reads is set here. tools/check compares a used runner with a new one.
	 */
	override place(p: Vector3, yaw = 0) {
		super.place(p);
		this.wish.set(0, 0, 0);
		this.slideDir.set(0, 0, -1);
		this.wallN.set(0, 0, 0);
		this.wallSpeed = this.wallVy = 0;
		this.zipT = this.zipV = 0;
		this.barAngle = this.barSpin = 0;
		this.barDir.set(0, 0, -1);
		this.barSide.set(0, 0, 0);
		this.handPoint.set(0, 0, 0);
		this.grabOffset.set(0, 0, 0);
		this.groundN.set(0, 1, 0);
		this.lastWallN.set(0, 0, 0);
		this.kickN.set(0, 0, 0);
		this.comboTime = 0;
		this.yaw = yaw;
		this.pitch = 0;
		this.flow = 0;
		this.speed = 0;
		this.state = State.GROUND;
		this.stateTime = 0;
		this.airTime = 0;
		this.lastGroundY = p.y;
		this.lastWall = null;
		this.climbUsed = false;
		this.zip = null;
		this.bar = null;
		this.scripted = null;
		this.rolling = 0;
		this.jumpBuffer = 0;
		this.coyote = 0;
		this.wallCoyote = 0;
		this.kickTime = 0;
		this.carry = 0;
		this.slideRest = 9;
		this.crouchEdge = 9;
		this.jumped = false;
		this.inJump = false;
		this.combo.length = 0;
		this.stride = 0;
		this.foot = 0;
		this.slideCd = this.zipCd = this.lastZipCd = this.bumpCd = 0;
		this.lastZip = null;
		// a crouch still held from before does not count as pressed again
		this.prevCrouch = true;
		this.setLow(false);
	}

	freeze(on: boolean) {
		this.state = on ? State.FROZEN : State.GROUND;
		if (!on) return;
		this.velocity.set(0, 0, 0);
		this.speed = 0;
	}

	topSpeed(): number {
		return lerp(TOP_BASE, TOP_FLOW, this.flow);
	}

	lookDir(): Vector3 {
		return v3(-sin(this.yaw), 0, -cos(this.yaw));
	}

	/** Which side the wall is on, seen from where the runner is looking: +1 right, -1 left. */
	wallSide(): number {
		return Math.sign(-yawed(this.wallN, -this.yaw).x);
	}

	addFlow(a: number, what: string) {
		// variety pays: repeating the last two tricks is worth less
		if (this.combo.includes(what)) a *= 0.55;
		this.flow = clamp(this.flow + a, 0, 1);
		this.combo.push(what);
		this.comboTime = 2.5;
		if (this.combo.length > 2) this.combo.shift();
	}

	emit(what: Move, amount: number) {
		for (const f of this.did) f(what, amount);
	}

	// --- tick --------------------------------------------------------------------
	tick(dt: number) {
		if (this.state === State.FROZEN) return;
		this.wish.copy(yawed(v3(this.inMove.x, 0, -this.inMove.y), this.yaw)).clampLength(0, 1);
		if (this.inJump) {
			this.jumpBuffer = BUFFER;
			this.inJump = false;
		}
		if (this.inCrouch && !this.prevCrouch) this.crouchEdge = 0;
		this.prevCrouch = this.inCrouch;
		this.crouchEdge += dt;
		this.jumpBuffer -= dt;
		this.coyote -= dt;
		this.wallCoyote -= dt;
		this.kickTime -= dt;
		this.slideCd -= dt;
		this.slideRest += dt;
		this.zipCd -= dt;
		this.lastZipCd -= dt;
		this.bumpCd -= dt;
		this.stateTime += dt;
		this.rolling = Math.max(this.rolling - dt, 0);
		this.comboTime -= dt;
		if (this.comboTime < 0) this.combo.length = 0;

		const before = flatLength(this.velocity);
		const state = this.state;
		const from = this.pos.clone();
		this.runState(dt);
		// a grab or vault that began this tick still moves this tick, so momentum never hiccups
		if (this.state !== state && !this.frozen() && this.pos.distanceToSquared(from) < 1e-10) this.runState(dt);
		this.speed = flatLength(this.velocity);
		if (this.state !== State.CLIMB && this.state !== State.SCRIPT)
			this.carry = Math.max(this.speed, this.carry - 9 * dt);
		// running into something solid costs you
		const lost = before - this.speed;
		if ((this.state === State.GROUND || this.state === State.SLIDE) && lost > 4 && this.bumpCd <= 0 && this.onWall) {
			this.bumpCd = 0.4;
			this.flow = Math.max(this.flow - 0.35, 0);
			this.emit('bump', lost);
		}
		this.flowTick(dt);
		this.clock.tick(this.state !== State.SCRIPT ? this.velocity.length() : Math.max(this.speed, 7), dt);
	}

	private frozen(): boolean {
		return this.state === State.FROZEN;
	}

	private runState(dt: number) {
		switch (this.state) {
			case State.GROUND:
				return this.ground(dt);
			case State.AIR:
				return this.air(dt);
			case State.SLIDE:
				return this.slide(dt);
			case State.WALL:
				return this.wall(dt);
			case State.CLIMB:
				return this.climb(dt);
			case State.SCRIPT:
				return this.script(dt);
			case State.ZIP:
				return this.ride(dt);
			case State.SWING:
				return this.swing(dt);
		}
	}

	private flowTick(dt: number) {
		const t = this.state !== State.CLIMB && this.state !== State.SCRIPT ? this.speed : 9;
		if (t > TOP_BASE * 0.86) this.flow = Math.min(this.flow + 0.07 * dt, 1);
		else if (t < 5) this.flow = Math.max(this.flow - (t < 2 ? 0.55 : 0.28) * dt, 0);
	}

	private enter(s: State) {
		this.onState?.(this.state, s);
		this.state = s;
		this.stateTime = 0;
	}

	// --- helpers -----------------------------------------------------------------
	ray(a: Vector3, b: Vector3): Hit | null {
		return this.space.ray(a, b);
	}

	private setLow(on: boolean) {
		this.low = on;
		this.height = on ? LOW_H : STAND_H;
	}

	private canStand(): boolean {
		if (!this.low) return true;
		for (const [x, z] of FEET) {
			const o = v3(this.pos.x + x, this.pos.y + 0.5, this.pos.z + z);
			if (this.ray(o, v3(o.x, this.pos.y + STAND_H + 0.04, o.z))) return false;
		}
		return true;
	}

	private freeAt(feet: Vector3): boolean {
		return this.space.free(v3(feet.x, feet.y + 0.06, feet.z), RADIUS * 0.86, LOW_H);
	}

	private advanceStride(d: number, sound: 'step' | 'wallstep') {
		const old = this.stride;
		this.stride += (d / (1.15 + 0.135 * Math.max(this.speed, 3))) * Math.PI;
		if (Math.floor(old / Math.PI) !== Math.floor(this.stride / Math.PI)) {
			this.foot = 1 - this.foot;
			this.emit(sound, this.speed);
		}
	}

	/**
	 * Turn momentum toward `w` and work it up to `top`; carving costs a little, reversing costs a lot. The first steps
	 * are quick and the last metres per second take a while, so a full sprint is worth keeping. Speed above `top` fades
	 * slowly.
	 */
	private drive(hv: Vector3, w: Vector3, top: number, turn: number, dt: number): Vector3 {
		let sp = hv.length();
		const wl = w.length();
		if (wl < 0.1) return hv.setLength(moveToward(sp, 0, lerp(STOP, COAST, smoothstep(3, 9, sp)) * dt));
		const wd = w.clone().divideScalar(wl);
		const facing = clamp(wd.dot(this.lookDir()), -1, 1);
		top *= lerp(0.62, 1, smoothstep(-0.3, 0.72, facing)) * Math.min(wl, 1);
		if (sp < 0.4) return wd.multiplyScalar(Math.min(sp + 30 * dt, top));
		const d = hv.clone().divideScalar(sp);
		if (d.dot(wd) < -0.5) {
			const to = wd.multiplyScalar(top).sub(hv);
			const l = to.length();
			return hv.addScaledVector(to, l > 0 ? Math.min((40 * dt) / l, 1) : 0);
		}
		const nd = turnToward(d, wd, ease(turn, dt));
		sp -= sp * (1 - d.dot(nd)) * 1.2;
		if (sp < top) sp = Math.min(top, sp + (ACCEL * pow(1 - sp / top, 1.3) + 1.8 + 2.5 * this.flow) * dt);
		else sp = moveToward(sp, top, (0.5 + (sp - top) * 0.5) * dt);
		return nd.multiplyScalar(sp);
	}

	// --- ground ------------------------------------------------------------------
	private ground(dt: number) {
		this.coyote = COYOTE;
		this.climbUsed = false;
		this.lastWall = null;
		if (this.low && this.rolling <= 0 && !this.inCrouch && this.canStand()) this.setLow(false);
		const top = this.low && this.rolling <= 0 ? 4.2 : this.topSpeed();
		// the faster, the wider it carves
		const turn = lerp(15, 9, smoothstep(5, 12, flatLength(this.velocity)));
		const hv = this.drive(flat(this.velocity), this.wish, top, turn, dt);
		if (this.jumpBuffer > 0 && this.canStand()) {
			if (this.tryVault(true)) return;
			this.jump(hv);
			return;
		}
		const sp = hv.length();
		if (this.inCrouch && sp > 5.2 && this.slideCd <= 0 && this.rolling <= 0) {
			this.startSlide(hv);
			return;
		}
		if (this.inCrouch && this.rolling <= 0) this.setLow(true);
		if (sp > 4.6 && this.wish.dot(hv) / sp > 0.5 && this.tryVault(false)) return;
		this.velocity.copy(hv);
		if (!this.onFloor) this.velocity.y = -1;
		this.moveAndSlide(dt);
		if (this.onFloor) {
			this.groundN.copy(this.floorNormal);
			this.lastGroundY = this.pos.y;
			this.airTime = 0;
			if (this.rolling <= 0) this.advanceStride(sp * dt, 'step');
		} else {
			this.jumped = false;
			if (this.velocity.y < 0) this.velocity.y = Math.max(this.velocity.y, -2);
			this.enter(State.AIR);
		}
	}

	private jump(hv: Vector3) {
		this.jumpBuffer = 0;
		this.coyote = 0;
		this.wallCoyote = 0;
		this.jumped = true;
		this.airTime = 0;
		this.rolling = 0;
		const sp = hv.length();
		this.velocity.copy(hv);
		if (sp > 4 && sp < this.topSpeed() + 1.2) this.velocity.multiplyScalar((sp + 0.45) / sp);
		this.velocity.y = JUMP_V + this.platformVelocity.y * 0.6;
		this.setLow(false);
		this.enter(State.AIR);
		this.emit('jump', sp);
		this.moveAndSlide(TICK);
	}

	/** Thrown by a launch pad. */
	bounce(v: Vector3) {
		this.jumped = false;
		this.climbUsed = false;
		this.lastWall = null;
		this.airTime = 0;
		this.coyote = 0;
		this.rolling = 0;
		this.velocity.copy(v);
		this.setLow(false);
		this.enter(State.AIR);
		this.addFlow(0.08, 'spring');
		this.emit('spring', v.y);
	}

	// --- air ---------------------------------------------------------------------
	private air(dt: number) {
		this.airTime += dt;
		if (this.low && this.airTime > 0.05 && this.canStand()) this.setLow(false);
		const v = this.velocity;
		const g = v.y <= 0 ? GRAV_DN : this.jumped && !this.inJumpHeld && v.y > 2.5 ? GRAV_CUT : GRAV_UP;
		v.y = Math.max(v.y - g * dt, -TERMINAL);
		let hv = flat(v);
		const sp = hv.length();
		const steering = this.wish.length() > 0.1;
		if (steering) {
			const wd = this.wish.clone().normalize();
			if (sp > 3) {
				const d = hv.clone().divideScalar(sp);
				if (d.dot(wd) > -0.2) hv = turnToward(d, wd, ease(3.4, dt)).multiplyScalar(sp);
				else hv.addScaledVector(wd, 17 * dt);
				if (sp < 7) hv.addScaledVector(wd, 9 * dt);
			} else {
				hv.addScaledVector(wd, 17 * dt);
			}
			hv = this.reachWall(hv, dt);
		}
		v.x = hv.x;
		v.z = hv.z;
		if (this.jumpBuffer > 0) {
			if (this.coyote > 0) {
				this.jump(hv);
				return;
			}
			if (this.wallCoyote > 0) {
				this.wallJump();
				return;
			}
		}
		if (this.zipCd <= 0 && (this.grabZip() || this.grabBar())) return;
		if (this.startWall()) return;
		if (steering && v.y < 5.5 && this.tryLedge()) return;
		if (this.startClimb()) return;
		const impact = -v.y;
		this.moveAndSlide(dt);
		if (this.onFloor) this.land(impact);
	}

	private land(impact: number) {
		const hv = flat(this.velocity);
		this.lastGroundY = this.pos.y;
		const gap = this.airTime;
		this.airTime = 0;
		this.climbUsed = false;
		this.lastWall = null;
		this.jumped = false;
		this.velocity.y = 0;
		this.groundN.copy(this.floorNormal);
		this.enter(State.GROUND);
		if (impact > ROLL_FALL && (this.crouchEdge < ROLL_WINDOW || (this.inCrouch && impact > HARD_LAND))) {
			this.rolling = ROLL_TIME;
			this.setLow(true);
			const sp = hv.length();
			const d = sp > 1 ? hv.normalize() : this.lookDir();
			this.velocity.copy(d.multiplyScalar(Math.max(sp * 1.02, 7.5)));
			this.addFlow(0.14, 'roll');
			this.emit('roll', impact);
		} else if (impact > HARD_LAND) {
			this.velocity.copy(hv.multiplyScalar(0.32));
			this.flow = Math.max(this.flow - 0.45, 0);
			this.emit('land_hard', impact);
		} else {
			if (gap > 0.45) this.addFlow(0.035, 'gap');
			this.emit('land', impact);
		}
	}

	// --- slide -------------------------------------------------------------------
	private startSlide(hv: Vector3) {
		const s = hv.length();
		this.slideDir.copy(hv).normalize();
		const boost = SLIDE_BOOST * clamp((15.5 - s) / 3.5, 0, 1) * smoothstep(0.4, 0.85, this.slideRest);
		this.slideRest = 0;
		this.velocity.copy(this.slideDir).multiplyScalar(s + boost);
		this.setLow(true);
		this.enter(State.SLIDE);
		this.addFlow(0.07, 'slide');
		this.emit('slide', s);
	}

	private slide(dt: number) {
		this.coyote = COYOTE;
		let sp = flatLength(this.velocity);
		const roofed = !this.canStand();
		const slope = this.groundN.x * this.slideDir.x + this.groundN.z * this.slideDir.z; // positive downhill
		sp += slope * 30 * dt;
		sp -= (slope > 0.05 ? 2.6 : lerp(1.5, 7, smoothstep(0.25, 0.9, this.stateTime))) * dt;
		if (roofed) sp = Math.max(sp, 5.5);
		if (this.wish.length() > 0.1) {
			const w = this.wish.clone().normalize();
			if (this.slideDir.dot(w) > -0.5) this.slideDir.copy(turnToward(this.slideDir, w, ease(2.6, dt)));
		}
		this.velocity.copy(this.slideDir).multiplyScalar(Math.min(sp, 19));
		if (this.jumpBuffer > 0 && !roofed) {
			this.slideCd = 0.25;
			this.slideJump();
			return;
		}
		if (!roofed && (!this.inCrouch || sp < 3.6)) {
			this.slideCd = 0.28;
			this.enter(State.GROUND);
			if (!this.inCrouch) this.setLow(false);
		}
		this.moveAndSlide(dt);
		if (this.onWall && flatLength(this.velocity) > 1) this.slideDir.copy(flat(this.velocity).normalize());
		if (this.onFloor) {
			this.groundN.copy(this.floorNormal);
			this.lastGroundY = this.pos.y;
			this.airTime = 0;
		} else {
			this.jumped = false;
			this.enter(State.AIR);
		}
	}

	/** Best early, while the slide is still fast. A dying slide gives little, and so does one already flying. */
	private slideJump() {
		const sp = flatLength(this.velocity);
		const early = smoothstep(0, 0.1, this.stateTime) * lerp(1, 0.2, smoothstep(0.5, 1.1, this.stateTime));
		const gain = SLIDE_JUMP * early * clamp((17 - sp) / 5, 0, 1);
		this.jump(this.slideDir.clone().multiplyScalar(sp + gain));
		if (gain <= 1) return;
		this.addFlow(0.1, 'slidejump');
		this.emit('slidejump', gain);
	}

	// --- wall run ----------------------------------------------------------------
	/**
	 * Air control toward walls. After a kick, keep flying at the wall across from it even while looking straight ahead;
	 * otherwise drift onto a wall we are already closing in on. Looking away from the wall turns it off. Adds no speed.
	 */
	private reachWall(hv: Vector3, dt: number): Vector3 {
		const sp = hv.length();
		if (this.inCrouch || sp < 4) return hv;
		const w = this.wish.clone().normalize();
		const o = along(this.pos, UP, 1);
		let to: Vector3 | null = null;
		let want = 4.5;
		let pull = 16;
		if (this.kickTime > 0) {
			const n = this.kickN;
			if (w.dot(n) < -0.4) return hv;
			const pace = along(hv, n, -hv.dot(n));
			for (const ahead of [0.1, 0.4, 0.7]) {
				const from = along(o, pace, ahead);
				if (!runnable(this.ray(from, along(from, n, 8)))) continue;
				to = n;
				want = WALL_JUMP_OUT;
				pull = 40;
				break;
			}
		}
		if (!to) {
			const d = hv.clone().divideScalar(sp);
			const r = cross(d, UP);
			for (const side of [1, -1]) {
				const aslant = r.clone().multiplyScalar(side).addScaledVector(d, 0.6).normalize();
				const h = this.ray(o, along(o, aslant, 2.6));
				if (!runnable(h) || h.body === this.lastWall) continue;
				if (-d.dot(h.normal) <= 0.05 || w.dot(h.normal) >= 0) continue;
				to = flat(h.normal).normalize().negate();
				break;
			}
		}
		if (!to) return hv;
		const missing = want - hv.dot(to);
		return missing > 0 ? along(hv, to, Math.min(missing, pull * dt)).setLength(sp) : hv;
	}

	private startWall(): boolean {
		// crouch pressed in mid-air means "not this wall"; still held from a slide jump, it does not
		if (this.inCrouch && this.crouchEdge < this.airTime) return false;
		if (this.velocity.y < -14 || (this.jumped && this.airTime < 0.07)) return false;
		const hv = flat(this.velocity);
		const sp = hv.length();
		if (sp < 4 || this.wish.length() < 0.1) return false;
		const d = hv.clone().divideScalar(sp);
		const r = cross(d, UP);
		const o = along(this.pos, UP, 1);
		for (const side of [1, -1]) {
			let h = this.ray(o, along(o, r, side * (RADIUS + WALL_REACH)));
			if (!runnable(h)) {
				const ahead = r.clone().multiplyScalar(side).addScaledVector(d, 0.8).normalize();
				h = this.ray(o, along(o, ahead, RADIUS + WALL_REACH));
			}
			if (!runnable(h)) continue;
			const n = flat(h.normal).normalize();
			const at = (p: Vector3) => this.ray(along(p, n, 0.2), along(p, n, -0.2));
			// long enough to run on: not the end of a wall seen head on
			if (!at(along(h.point, along(d, n, -d.dot(n)).normalize(), 1.2))) continue;
			const into = -d.dot(n);
			if (into > 0.88 || into < -0.12) continue;
			if (h.body === this.lastWall && n.dot(this.lastWallN) > 0.9) continue;
			if (this.wish.clone().normalize().dot(n) > 0.45) continue;
			// needs height
			if (!at(along(h.point, UP, 0.4))) continue;
			// too close to the floor
			if (this.ray(along(this.pos, UP, 0.05), along(this.pos, UP, -0.35))) continue;
			if (along(hv, n, -hv.dot(n)).length() < 3.2) continue;
			this.wallN.copy(n);
			this.wallSpeed = Math.max(sp, 7.5);
			this.wallVy = clamp(this.velocity.y * 0.42, -1.2, 2.6) + 2.7;
			this.lastWallN.copy(n);
			this.lastWall = h.body;
			this.handPoint.copy(h.point);
			this.jumped = false;
			this.kickTime = 0;
			this.enter(State.WALL);
			this.addFlow(0.13, 'wallrun');
			this.emit('wallrun', this.wallSpeed);
			return true;
		}
		return false;
	}

	/** The way along the wall that the runner is already going. */
	private alongWall(): Vector3 {
		const t = cross(this.wallN, UP);
		return t.dot(this.velocity) < 0 ? t.negate() : t;
	}

	private wall(dt: number) {
		const reach = -(RADIUS + WALL_REACH + 0.25);
		const look = (up: number, ahead: number) => {
			const o = along(this.pos, this.alongWall(), ahead);
			o.y += up;
			return this.ray(o, along(o, this.wallN, reach));
		};
		// beside us, lower down, or a stride ahead: a wall caught by its near edge has not started beside us yet
		const h = look(0.95, 0) ?? look(0.35, 0) ?? look(0.95, 0.8);
		if (!h) {
			// off the far end: a last push, so the run carries on into the air
			this.velocity.y = Math.max(this.wallVy, 2);
			this.leaveWall();
			return;
		}
		this.wallN.copy(flat(h.normal).normalize());
		this.handPoint.copy(h.point);
		this.lastWall = h.body;
		this.lastWallN.copy(this.wallN);
		const t = this.alongWall();
		this.wallSpeed = moveToward(this.wallSpeed, Math.max(this.topSpeed() + 0.6, this.wallSpeed), 5 * dt);
		this.wallVy -= lerp(3.8, 14, clamp(this.stateTime / 1.6, 0, 1)) * dt;
		const gap = this.pos.clone().sub(h.point).dot(this.wallN) - RADIUS - 0.02;
		this.velocity.copy(t).multiplyScalar(this.wallSpeed);
		this.velocity.y = this.wallVy;
		this.velocity.addScaledVector(this.wallN, -clamp(gap * 14, -2, 5));
		if (this.jumpBuffer > 0) {
			this.wallJump();
			return;
		}
		if (this.crouchEdge < 0.05 || this.stateTime > WALL_TIME || this.wallVy < -7.5 || this.wish.dot(t) < -0.6) {
			this.leaveWall();
			return;
		}
		if (this.stateTime > 0.12 && this.wish.length() > 0.1 && this.tryLedge()) return;
		const impact = -this.velocity.y;
		this.moveAndSlide(dt);
		this.advanceStride(this.wallSpeed * dt, 'wallstep');
		if (this.onFloor) this.land(impact);
		else if (flatLength(this.velocity) < 3) this.leaveWall();
	}

	private leaveWall() {
		this.wallCoyote = 0.25;
		this.jumped = false;
		this.velocity.addScaledVector(this.wallN, -this.velocity.dot(this.wallN));
		this.airTime = 0;
		this.enter(State.AIR);
	}

	private wallJump() {
		const n = this.wallN;
		const t = this.alongWall();
		const sp = Math.max(flatLength(this.velocity), 7.5);
		const w = this.wish.length() > 0.1 ? this.wish.clone().normalize() : t;
		const out = w.dot(n);
		// along the wall, all your speed carries through; the further out you look, the more of it goes there
		const on = sp * lerp(1, clamp(w.dot(t) * 1.35, -0.6, 1), smoothstep(0.1, 0.35, out));
		const push = WALL_JUMP_OUT + 2.2 * Math.max(out, 0);
		const most = Math.max(sp + WALL_JUMP_BOOST * clamp((16 - sp) / 4, 0, 1), 8.5);
		const room = Math.sqrt(Math.max(most * most - push * push, 0));
		const hv = t.multiplyScalar(clamp(on, -room, room)).addScaledVector(n, push);
		this.kickN.copy(n);
		this.kickTime = KICK_TIME;
		this.velocity.set(hv.x, WALL_JUMP_UP, hv.z);
		this.jumpBuffer = 0;
		this.coyote = 0;
		this.wallCoyote = 0;
		this.jumped = true;
		this.airTime = 0;
		this.climbUsed = false;
		this.enter(State.AIR);
		this.addFlow(0.09, 'walljump');
		this.emit('walljump', sp);
		this.moveAndSlide(TICK);
	}

	// --- vertical run ------------------------------------------------------------
	private startClimb(): boolean {
		if (this.climbUsed || this.wish.length() < 0.1 || this.velocity.y < -9) return false;
		if (this.jumped && this.airTime < 0.05) return false;
		const o = along(this.pos, UP, 1.1);
		const w = this.wish.clone().normalize();
		const h = this.ray(o, along(o, w, RADIUS + 0.3));
		if (!h || Math.abs(h.normal.y) > 0.12 || -w.dot(h.normal) < 0.72 || h.body.glass) return false;
		this.wallN.copy(flat(h.normal).normalize());
		this.climbUsed = true;
		this.handPoint.copy(h.point);
		this.wallVy = Math.max(CLIMB_V, this.velocity.y * 0.6 + 3);
		this.enter(State.CLIMB);
		this.emit('climb', this.speed);
		return true;
	}

	private climb(dt: number) {
		const o = along(this.pos, UP, 0.7);
		const h = this.ray(o, along(o, this.wallN, -(RADIUS + 0.5)));
		if (h) this.handPoint.copy(h.point);
		this.wallVy -= 10.5 * dt;
		const steering = this.wish.length() > 0.1;
		if (this.jumpBuffer > 0) {
			const w = steering && this.wish.dot(this.wallN) > 0 ? this.wish.clone().normalize() : this.wallN;
			this.velocity.copy(this.wallN).multiplyScalar(5.2).addScaledVector(w, 3).clampLength(0, 8);
			this.velocity.y += 7.4;
			this.jumpBuffer = 0;
			this.jumped = true;
			this.airTime = 0;
			this.climbUsed = false;
			this.lastWallN.copy(this.wallN);
			this.lastWall = h?.body ?? null;
			this.enter(State.AIR);
			this.addFlow(0.08, 'kickoff');
			this.emit('walljump', 7);
			this.moveAndSlide(dt);
			return;
		}
		if (steering && this.tryLedge()) return;
		if (!h || this.stateTime > CLIMB_TIME || this.wallVy < 0.6 || !steering) {
			this.wallCoyote = 0.2;
			this.velocity.set(0, Math.max(this.wallVy, 0), 0);
			this.airTime = 0;
			this.jumped = false;
			this.enter(State.AIR);
			return;
		}
		this.velocity.copy(this.wallN).negate();
		this.velocity.y += this.wallVy;
		this.moveAndSlide(dt);
		const old = this.stride;
		this.stride += dt * 13;
		if (Math.floor(old / Math.PI) !== Math.floor(this.stride / Math.PI)) {
			this.foot = 1 - this.foot;
			this.emit('wallstep', 7);
		}
	}

	// --- vault & mantle ----------------------------------------------------------
	/** Find the lip of whatever is in front of us. */
	private ledge(dir: Vector3, reach: number, lowest: number, highest: number): Ledge | null {
		const f = this.pos;
		let hit: Hit | null = null;
		let hitY = 0;
		for (let y = 0.25; y <= highest - 0.05; y += 0.32) {
			const o = along(f, UP, y);
			const h = this.ray(o, along(o, dir, reach));
			if (h && Math.abs(h.normal.y) < 0.35 && -dir.dot(h.normal) > 0.55) {
				hit = h;
				hitY = y;
			}
		}
		if (!hit) return null;
		const n = flat(hit.normal).normalize();
		const e = hit.point;
		const a = v3(e.x - n.x * 0.16, f.y + highest + 0.25, e.z - n.z * 0.16);
		const t = this.ray(a, along(a, UP, -(highest + 0.2)));
		if (!t || t.normal.y < 0.8 || t.point.y < f.y + hitY - 0.06) return null;
		const h = t.point.y - f.y;
		if (h < lowest || h > highest) return null;
		return { p: v3(e.x, t.point.y, e.z), n, h, body: t.body };
	}

	private tryVault(pressed: boolean): boolean {
		const hv = flat(this.velocity);
		const sp = hv.length();
		if (sp < 3.5) return false;
		const d = hv.divideScalar(sp);
		const l = this.ledge(d, RADIUS + 0.22 + sp * (pressed ? 0.14 : 0.085), 0.42, 1.45);
		if (!l) return false;
		// how deep is it?
		let far = -1;
		for (let k = 0.35; k < 1.75; k += 0.2) {
			const p = along(l.p, d, k);
			p.y += 0.25;
			if (!this.ray(p, along(p, UP, -0.65))) {
				far = k;
				break;
			}
		}
		const over = far > 0;
		const to = along(l.p, d, over ? far + 0.34 : 0.62);
		to.y = l.p.y + (over ? 0.04 : 0.02);
		if (!this.freeAt(to)) return false;
		this.handPoint.copy(along(l.p, d, 0.18));
		const distance = hypot(to.x - this.pos.x, to.z - this.pos.z);
		const toEdge = hypot(l.p.x - this.pos.x, l.p.z - this.pos.z) - RADIUS * 0.6;
		this.scripted = {
			kind: over ? 'vault' : 'stepup',
			a: this.pos.clone(),
			b: to,
			edge: clamp(toEdge / Math.max(distance, 0.01), 0.12, 0.8),
			t: 0,
			T: distance / Math.max(sp, 6.5),
			v: d.clone().multiplyScalar(Math.max(sp * (pressed ? 1.06 : 1), 7.6)),
			over,
		};
		this.setLow(false);
		this.jumpBuffer = 0;
		this.jumped = false;
		this.enter(State.SCRIPT);
		this.addFlow(pressed ? 0.15 : 0.09, 'vault');
		this.emit('vault', pressed ? 1 : 0);
		return true;
	}

	private tryLedge(): boolean {
		let d = this.wish.clone().normalize();
		if (this.state === State.CLIMB) d = this.wallN.clone().negate();
		else if (this.state === State.WALL && -d.dot(this.wallN) < 0.86) d = flat(this.velocity).normalize();
		const hv = flat(this.velocity);
		const l = this.ledge(d, RADIUS + 0.2 + Math.max(hv.dot(d), 0) * 0.022, 0.3, 2.25);
		if (!l) return false;
		// let the arc finish first
		if (this.velocity.y > 1 && l.h > 1.3 && this.state !== State.CLIMB) return false;
		if (this.velocity.y > 0 && this.state === State.CLIMB && l.h > 2) return false;
		const to = along(l.p, l.n, -0.5);
		to.y += 0.02;
		if (!this.freeAt(to)) return false;
		const sp = Math.max(hv.length(), this.carry);
		this.handPoint.copy(along(l.p, l.n, -0.08));
		const quick = l.h < 1.25;
		const v = l.n.clone().multiplyScalar(-(quick ? Math.max(sp * 0.95, 6.8) : Math.max(sp * 0.85, 6.4)));
		if (quick && -d.dot(l.n) < 0.98) v.copy(d.clone().sub(l.n).setLength(v.length()));
		this.scripted = {
			kind: quick ? 'stepup' : 'mantle',
			a: this.pos.clone(),
			b: to,
			edge: 0.5,
			t: 0,
			T: quick ? 0.15 + 0.05 * l.h : 0.15 + 0.075 * l.h,
			v,
			over: false,
		};
		if (!quick) this.jumpBuffer = 0;
		this.jumped = false;
		this.velocity.set(0, 0, 0);
		this.enter(State.SCRIPT);
		this.addFlow(0.06, 'mantle');
		this.emit(quick ? 'vault' : 'mantle', 0);
		return true;
	}

	private script(dt: number) {
		const s = this.scripted!;
		s.t += dt / s.T;
		const t = Math.min(s.t, 1);
		const { a, b } = s;
		const p = v3();
		if (s.kind === 'mantle') {
			const u = 1 - pow(1 - clamp(t / 0.72, 0, 1), 2.2);
			const w = smoothstep(0.42, 1, t);
			p.set(lerp(a.x, b.x, w), lerp(a.y, b.y + 0.05, u) - 0.05 * smoothstep(0.7, 1, t), lerp(a.z, b.z, w));
		} else {
			const u = smoothstep(0, Math.max(s.edge, 0.3), t);
			const arc = s.over ? 0.16 * sin(t * Math.PI) : 0;
			p.set(lerp(a.x, b.x, t), lerp(a.y, b.y, u) + arc, lerp(a.z, b.z, t));
		}
		this.velocity.subVectors(p, this.pos).divideScalar(dt);
		this.pos.copy(p);
		if (t < 1) return;
		this.push(s.v.clone().multiplyScalar((s.t - 1) * s.T));
		this.velocity.copy(s.v);
		this.coyote = COYOTE;
		this.airTime = 0;
		this.climbUsed = false;
		this.lastWall = null;
		if (s.over) {
			this.velocity.y = 0.6;
			this.enter(State.AIR);
		} else {
			this.velocity.y = -0.5;
			this.enter(State.GROUND);
			this.lastGroundY = b.y;
		}
	}

	// --- wires & bars ------------------------------------------------------------
	private grabbed(state: State) {
		this.jumped = false;
		this.lastWall = null;
		this.climbUsed = false;
		this.enter(state);
	}

	private grabZip(): boolean {
		for (const z of this.zips) {
			if (z === this.lastZip && this.lastZipCd > 0) continue;
			const ab = z.b.clone().sub(z.a);
			const hand = along(this.pos, UP, 2.05);
			const t = clamp(hand.clone().sub(z.a).dot(ab) / ab.lengthSq(), 0, 1);
			const p = along(z.a, ab, t);
			if (t >= 0.94 || hypot(p.x - hand.x, p.z - hand.z) >= 1.3 || Math.abs(p.y - hand.y) >= 1.2) continue;
			this.zip = z;
			this.zipT = t;
			this.zipV = Math.max(this.velocity.dot(ab.normalize()), 7.5);
			this.grabOffset.copy(hand).sub(p);
			this.grabbed(State.ZIP);
			this.addFlow(0.12, 'zip');
			this.emit('zip', this.zipV);
			return true;
		}
		return false;
	}

	private ride(dt: number) {
		const { a, b } = this.zip!;
		const dir = b.clone().sub(a);
		const length = dir.length();
		dir.divideScalar(length);
		this.zipV = moveToward(this.zipV, 17, (6 + Math.max(-dir.y, 0) * 22) * dt);
		this.zipT += (this.zipV * dt) / length;
		this.handPoint.copy(along(a, dir, Math.min(this.zipT, 1) * length));
		this.velocity.copy(dir).multiplyScalar(this.zipV);
		this.pos.copy(this.handPoint).addScaledVector(this.grabOffset, exp(-10 * this.stateTime));
		this.pos.y -= 2.05;
		const jumping = this.jumpBuffer > 0;
		if (!jumping && this.zipT < 0.985 && !(this.inCrouch && this.crouchEdge < 0.1)) return;
		this.velocity.copy(flat(dir).setLength(this.zipV * 0.96));
		this.velocity.y = jumping ? 7.2 : 2;
		if (this.wish.length() > 0.1) this.velocity.add(this.wish.clone().normalize());
		this.lastZip = this.zip;
		this.lastZipCd = 1.6;
		this.zip = null;
		this.zipCd = 0.3;
		this.jumpBuffer = 0;
		this.airTime = 0;
		this.jumped = false;
		this.enter(State.AIR);
		this.emit('zip_off', this.zipV);
	}

	private grabBar(): boolean {
		for (const z of this.bars) {
			const rel = along(this.pos, UP, 1.85).sub(z.pos);
			const side = rel.dot(z.axis);
			if (Math.abs(side) > z.half) continue;
			rel.addScaledVector(z.axis, -side);
			if (rel.length() > 1) continue;
			const d = flat(this.velocity);
			d.addScaledVector(z.axis, -d.dot(z.axis));
			if (d.length() < 2) continue;
			this.bar = z;
			this.barDir.copy(d).normalize();
			this.barAngle = clamp(atan2(rel.dot(this.barDir), 1.9), -0.9, 0.4);
			this.barSpin = clamp(this.velocity.length() / 1.75, 4.2, 6.6);
			this.barSide.copy(z.axis).multiplyScalar(side);
			this.grabOffset.copy(this.pos).sub(this.barPos());
			this.grabbed(State.SWING);
			this.addFlow(0.13, 'swing');
			this.emit('swing', this.velocity.length());
			return true;
		}
		return false;
	}

	/** Where the feet hang at the current angle. */
	private barPos(): Vector3 {
		const p = this.bar!.pos.clone().add(this.barSide);
		p.addScaledVector(this.barDir, sin(this.barAngle) * 1.95);
		p.y -= cos(this.barAngle) * 1.95;
		return p;
	}

	private swing(dt: number) {
		this.barSpin -= ((GRAV_UP * 0.62) / 1.75) * sin(this.barAngle) * dt;
		this.barAngle += this.barSpin * dt;
		this.handPoint.copy(this.bar!.pos).add(this.barSide);
		const p = this.barPos().addScaledVector(this.grabOffset, exp(-12 * this.stateTime));
		this.velocity.subVectors(p, this.pos).divideScalar(dt);
		this.pos.copy(p);
		const jumping = this.jumpBuffer > 0;
		const over = this.barAngle > 1.05 || (this.barSpin < 1.2 && this.barAngle > 0.3);
		if (!over && !(jumping && this.barAngle > -0.25)) return;
		const v = clamp(Math.abs(this.barSpin) * 1.95, 8, 12.5);
		this.velocity.copy(this.barDir).multiplyScalar(v * 0.98);
		this.velocity.y = jumping ? 7.6 : 6.4;
		if (jumping) this.addFlow(0.05, 'swingjump');
		this.jumpBuffer = 0;
		this.bar = null;
		this.zipCd = 0.35;
		this.airTime = 0;
		this.jumped = false;
		this.enter(State.AIR);
		this.emit('walljump', v);
	}
}

/** Length of one simulation step, seconds. */
export const TICK = 1 / 120;

/** A wall you can run on. */
const runnable = (h: Hit | null): h is Hit => h !== null && Math.abs(h.normal.y) <= 0.12 && !h.body.nowall;

const FEET = [
	[0, 0],
	[0.24, 0.24],
	[-0.24, 0.24],
	[0.24, -0.24],
	[-0.24, -0.24],
];
