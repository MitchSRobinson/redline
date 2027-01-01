import { TAU, UP, Vector3, along, clamp, cos, flat, flatDistance, mod, smoothstep, turned, v3, yawed } from './math.ts';
import { Body } from './physics.ts';
import { RADIUS, type Player } from './player.ts';
import type { Level } from './level.ts';

/**
 * The interactive pieces of a level, one class each. LevelBuilder has the function that places each one, and
 * src/view/things.ts draws them. Red helps you, black kills you. All motion is a function of the world clock, so it
 * stops when you stop.
 *
 * A piece may have: `early(dt)`, run before the runner moves; `tick(dt)`, run after; `reset()`, run after a fall;
 * `rewind()`, run when the level starts over, for what a fall leaves alone.
 */

const quatOf = (yaw: number) => turned(UP, yaw);

export abstract class Thing {
	abstract readonly kind: string;
	level!: Level;
	readonly pos: Vector3;
	/** Counterclockwise seen from above, radians. Forward is -Z at 0. */
	yaw: number;

	constructor(pos: Vector3, yaw: number) {
		this.pos = pos.clone();
		this.yaw = yaw;
	}

	/** Before the runner moves. */
	early?(dt: number): void;
	/** After the runner moved. */
	tick?(dt: number): void;
	/** After a fall. */
	reset?(): void;
	/** The level starts over: undo what survives a fall. */
	rewind?(): void;

	/** A point in this piece's own frame. */
	toLocal(p: Vector3): Vector3 {
		return yawed(p.clone().sub(this.pos), -this.yaw);
	}
}

/** True if any part of the runner is within `pad` of a box. */
export function nearBox(pos: Vector3, yaw: number, half: Vector3, p: Player, pad: number): boolean {
	const h = p.height;
	for (const y of [RADIUS, h / 2, h - RADIUS]) {
		const l = yawed(v3(p.pos.x - pos.x, p.pos.y + y - pos.y, p.pos.z - pos.z), -yaw);
		const dx = Math.max(Math.abs(l.x) - half.x, 0);
		const dy = Math.max(Math.abs(l.y) - half.y, 0);
		const dz = Math.max(Math.abs(l.z) - half.z, 0);
		if (dx * dx + dy * dy + dz * dz < pad * pad) return true;
	}
	return false;
}

/** A red core to run through. Taking the last one opens the exit. */
export class Core extends Thing {
	readonly kind = 'core';
	/** A bigger one is caught from further away. Left out it is 1, which keeps the boards of levels without: see revOf(). */
	readonly size?: number;
	taken = false;
	/** A checkpoint was reached with it. Without one, a fall puts it back: falling is never a way home. */
	safe = false;

	constructor(pos: Vector3, yaw: number, size?: number) {
		super(pos, yaw);
		this.size = size;
	}

	override tick = () => {
		if (this.taken) return;
		const { size = 1 } = this;
		const p = this.level.player;
		const y = p.pos.y + (p.low ? 0.5 : 0.95);
		if (Math.abs(y - this.pos.y) < 1.75 * size && flatDistance(p.pos, this.pos) < 1.6 * size) this.take();
	};

	override reset = () => {
		this.taken = this.safe;
	};

	override rewind = () => {
		this.taken = this.safe = false;
	};

	private take() {
		const { level } = this;
		this.taken = true;
		level.host.burst({
			at: this.pos,
			extent: v3(0.3, 0.5, 0.3),
			count: 60,
			from: this.pos,
			push: level.player.velocity.clone().multiplyScalar(0.55),
			power: 5,
			size: 0.15,
		});
		level.coreTaken();
	}
}

/** The monolith. Grey and locked until every core is taken, then red, with a beam you can see from anywhere. */
export class Exit extends Thing {
	readonly kind = 'exit';
	open = false;
	done = false;
	/** Seconds until it may say LOCKED again. */
	private nag = 0;
	/** Where the runner was one tick ago, seen from here. */
	private last: Vector3 | null = null;

	refresh(first = false) {
		const open = this.level.coresLeft <= 0;
		if (open && !this.open && !first) {
			this.level.host.sound('gate', -3);
			this.level.host.burst({
				at: along(this.pos, UP, 2),
				extent: v3(0.8, 1.8, 0.3),
				yaw: this.yaw,
				count: 40,
				from: along(this.pos, UP, 2),
				push: v3(0, 3, 0),
				power: 5,
				size: 0.12,
			});
		}
		this.open = open;
	}

	override rewind = () => {
		this.done = false;
		this.nag = 0;
	};

	override reset = () => {
		this.last = null;
	};

	override tick = (dt: number) => {
		const { level } = this;
		const p = level.player;
		this.nag -= dt;
		if (!this.open && this.nag <= 0 && p.pos.distanceTo(this.pos) < 5) {
			this.nag = 3;
			level.host.sound('land_hard', -8, 0.7);
			level.host.hint(`LOCKED.   ${level.coresLeft} CORE${level.coresLeft === 1 ? '' : 'S'} LEFT`);
		}
		const from = this.last;
		const l = this.toLocal(p.pos);
		this.last = l;
		if (this.done || !this.open || share(l, l) !== 0) return;
		this.done = true;
		level.finish(along(this.pos, UP, 1.9), this.yaw, from ? share(from, l) : 1);
	};
}

/** Half the doorway of an exit, and how high its middle is above the runner's feet. */
const DOOR = v3(2.3, 3.3, 0.9);
const DOOR_Y = 1.4;

/** On the way from a to b, both seen from the exit: the share of it, 0..1, at which the doorway is entered. */
function share(a: Vector3, b: Vector3): number {
	let enter = 0;
	let leave = 1;
	for (const axis of ['x', 'y', 'z'] as const) {
		const from = a[axis] - (axis === 'y' ? DOOR_Y : 0);
		const by = b[axis] - a[axis];
		const half = DOOR[axis];
		if (by === 0) {
			if (Math.abs(from) >= half) return 1;
			continue;
		}
		const [t0, t1] = [(-half - from) / by, (half - from) / by];
		enter = Math.max(enter, Math.min(t0, t1));
		leave = Math.min(leave, Math.max(t0, t1));
	}
	return enter <= leave ? enter : 1;
}

/** A pane that breaks if you hit it fast enough and stops you if not. */
export class Glass extends Thing {
	readonly kind = 'glass';
	readonly size: Vector3;
	/** Speed that breaks it, m/s. */
	readonly need: number;
	readonly body: Body;
	broken = false;
	/** World time, place and speed of the hit that broke it. */
	brokenAt = 0;
	readonly hitPoint = v3();
	readonly hitVelocity = v3();
	private cooldown = 0;

	constructor(pos: Vector3, yaw: number, size: Vector3, need: number) {
		super(pos, yaw);
		this.size = size;
		this.need = need;
		this.body = new Body(pos, quatOf(yaw), size);
		this.body.nowall = true;
		this.body.glass = true;
	}

	/** Lies flat, to be fallen through. */
	get floor(): boolean {
		return this.size.y < this.size.x && this.size.y < this.size.z;
	}

	override tick = (dt: number) => {
		if (this.broken) return;
		this.cooldown -= dt;
		const p = this.level.player;
		const speed = p.velocity.length();
		if (speed < 3) return;
		const pad = RADIUS + 0.12 + speed * dt * 2;
		if (!nearBox(this.pos, this.yaw, this.body.half, p, pad)) return;
		const { x, y, z } = this.size;
		const { ax, ay, az } = this.body;
		const into = Math.abs(p.velocity.dot(z < x && z < y ? az : y < x ? ay : ax));
		if (into >= this.need || (speed >= this.need && into > this.need * 0.55)) {
			this.shatter(p.velocity);
		} else if (this.cooldown <= 0 && into > 3) {
			this.cooldown = 0.8;
			this.level.host.sound('wall_2', -2, 0.6);
			this.level.host.trick('TOO SLOW');
		}
	};

	private shatter(v: Vector3) {
		const { level, size } = this;
		this.broken = true;
		this.body.enabled = false;
		this.brokenAt = level.clock.time;
		this.hitPoint.copy(level.player.pos).addScaledVector(UP, 1);
		this.hitVelocity.copy(v);
		level.host.burst({
			at: this.pos,
			extent: this.body.half,
			yaw: this.yaw,
			count: clamp(Math.floor(size.x * size.y * 9 + size.x * size.z * 6), 50, 170),
			from: this.hitPoint.clone().addScaledVector(v, -0.06),
			push: v.clone().multiplyScalar(0.75),
			power: 4.5,
			size: 0.17,
		});
		level.host.sound(Math.random() < 0.5 ? 'shatter_0' : 'shatter_1', -1);
		level.host.hitstop(0.22, 0.07);
		level.player.addFlow(0.12, 'glass');
		level.player.emit('glass', v.length());
	}

	override reset = () => {
		this.broken = false;
		this.body.enabled = true;
		this.brokenAt = this.cooldown = 0;
	};
}

/** A platform drifting between a and b. */
export class Platform extends Thing {
	readonly kind = 'mover';
	readonly size: Vector3;
	readonly a: Vector3;
	readonly b: Vector3;
	readonly period: number;
	readonly phase: number;
	readonly body: Body;

	constructor(yaw: number, size: Vector3, a: Vector3, b: Vector3, period: number, phase: number) {
		super(a, yaw);
		this.size = size;
		this.a = a;
		this.b = b;
		this.period = period;
		this.phase = phase;
		this.pos.copy(this.at(0));
		this.body = new Body(this.pos, quatOf(yaw), size);
	}

	/** Where it is at world time t. */
	at(t: number, out = v3()): Vector3 {
		return out.lerpVectors(this.a, this.b, 0.5 - 0.5 * cos((t / this.period + this.phase) * TAU));
	}

	override early = (dt: number) => {
		this.at(this.level.clock.time, this.pos);
		this.body.moveTo(this.pos, dt);
	};

	override rewind = () => {
		this.at(0, this.pos);
		this.body.moveTo(this.pos, 1);
		this.body.velocity.set(0, 0, 0);
	};
}

export type HazardKind = 'slam' | 'slide' | 'spin' | 'still';

/**
 * Touch it and you die. slam: drops hard, rises slowly. slide: a to b and back. spin: about its own upright.
 * still: stays put.
 */
export class Hazard extends Thing {
	readonly kind = 'hazard';
	readonly move: HazardKind;
	readonly size: Vector3;
	readonly half: Vector3;
	readonly a: Vector3;
	readonly b: Vector3;
	readonly period: number;
	readonly phase: number;
	private readonly baseYaw: number;
	/** Where in the cycle it was last tick, to catch the moment a slam lands. */
	private last = 0;

	constructor(move: HazardKind, yaw: number, size: Vector3, a: Vector3, b: Vector3, period: number, phase: number) {
		super(a, yaw);
		this.move = move;
		this.size = size;
		this.half = size.clone().multiplyScalar(0.5);
		this.a = a;
		this.b = b;
		this.period = period;
		this.phase = phase;
		this.baseYaw = yaw;
		this.at(0, this.pos);
		this.last = this.cycle(0);
	}

	/** 0..1 through its cycle at world time t. */
	cycle(t: number): number {
		return mod(t / this.period + this.phase, 1);
	}

	/** Where it is at world time t. */
	at(t: number, out = v3()): Vector3 {
		if (this.move === 'spin' || this.move === 'still') return out.copy(this.a);
		const u = this.cycle(t);
		if (this.move === 'slide') return out.lerpVectors(this.a, this.b, 0.5 - 0.5 * cos(u * TAU));
		let k = 0;
		if (u < 0.1) k = (u / 0.1) * (u / 0.1) * (u / 0.1);
		else if (u < 0.28) k = 1;
		else if (u < 0.8) k = 1 - smoothstep(0.28, 0.8, u);
		return out.lerpVectors(this.a, this.b, k);
	}

	/** Which way it faces at world time t. */
	yawAt(t: number): number {
		return this.move === 'spin' ? this.baseYaw + (t / this.period + this.phase) * TAU : this.baseYaw;
	}

	override rewind = () => {
		this.last = this.cycle(0);
		this.at(0, this.pos);
		this.yaw = this.baseYaw;
	};

	override early = () => {
		const { level } = this;
		const t = level.clock.time;
		this.at(t, this.pos);
		this.yaw = this.yawAt(t);
		if (this.move === 'slam') {
			const u = this.cycle(t);
			if (this.last < 0.1 && u >= 0.1 && u < 0.5) {
				const d = this.pos.distanceTo(level.player.pos);
				if (d < 30) {
					level.host.sound('slam', -2 - d * 0.8, 1, 0.05, this.pos);
					level.host.shake(clamp(0.35 - d * 0.02, 0, 0.35));
				}
			}
			this.last = u;
		}
		if (nearBox(this.pos, this.yaw, this.half, level.player, RADIUS - 0.03)) level.kill('black');
	};
}

/** A platform that shakes, then falls, once you have landed on it. */
export class Crumble extends Thing {
	readonly kind = 'crumble';
	readonly size: Vector3;
	readonly delay: number;
	readonly body: Body;
	/** Seconds since it was landed on, or -1. */
	t = -1;

	constructor(pos: Vector3, yaw: number, size: Vector3, delay: number) {
		super(pos, yaw);
		this.size = size;
		this.delay = delay;
		this.body = new Body(pos, quatOf(yaw), size);
	}

	override tick = (dt: number) => {
		const { level, size } = this;
		if (this.t < 0) {
			const p = level.player;
			const l = this.toLocal(p.pos);
			if (
				p.onFloor &&
				Math.abs(l.x) < size.x / 2 + 0.3 &&
				Math.abs(l.z) < size.z / 2 + 0.3 &&
				l.y > size.y / 2 - 0.15 &&
				l.y < size.y / 2 + 0.25
			) {
				this.t = 0;
				level.host.sound('crumble', -6);
			}
			return;
		}
		this.t += dt;
		if (this.t < this.delay || !this.body.enabled) return;
		this.body.enabled = false;
		level.host.burst({
			at: this.pos,
			extent: this.body.half,
			yaw: this.yaw,
			count: 26,
			from: this.pos,
			push: v3(0, -2, 0),
			power: 2,
			size: 0.2,
			life: 2,
		});
	};

	override reset = () => {
		this.t = -1;
		this.body.enabled = true;
	};
}

/** Solid only while the level's jump parity matches `group`; an outline otherwise. */
export class Flip extends Thing {
	readonly kind = 'flip';
	readonly size: Vector3;
	readonly group: number;
	readonly body: Body;
	/** Solid now. It follows what the parity asks for once the runner is clear. */
	on = true;
	private want = true;

	constructor(pos: Vector3, yaw: number, size: Vector3, group: number) {
		super(pos, yaw);
		this.size = size;
		this.group = group;
		this.body = new Body(pos, quatOf(yaw), size);
	}

	sync(now = false) {
		this.want = this.level.parity % 2 === this.group;
		if (now) this.put(this.want);
	}

	private put(on: boolean) {
		this.on = on;
		this.body.enabled = on;
	}

	override tick = () => {
		if (this.want === this.on) return;
		// never materialise inside the runner
		if (this.want && nearBox(this.pos, this.yaw, this.body.half, this.level.player, RADIUS - 0.02)) return;
		this.put(this.want);
	};
}

/** A launch pad: `up` m/s, and at least `forward` m/s the way it points. */
export class Spring extends Thing {
	readonly kind = 'spring';
	readonly up: number;
	readonly forward: number;
	/** Seconds since it last threw the runner. */
	since = 9;

	constructor(pos: Vector3, yaw: number, up: number, forward: number) {
		super(pos, yaw);
		this.up = up;
		this.forward = forward;
	}

	override rewind = () => {
		this.since = 9;
	};

	override tick = (dt: number) => {
		this.since += dt;
		if (this.since < 0.5) return;
		const p = this.level.player;
		const l = this.toLocal(p.pos);
		if (Math.abs(l.x) >= 1.2 || Math.abs(l.z) >= 1.05 || l.y <= -0.3 || l.y >= 0.55 || p.velocity.y >= 6) return;
		this.since = 0;
		const v = flat(p.velocity);
		if (this.forward > 0.1) {
			const speed = Math.max(v.length(), this.forward);
			v.copy(yawed(v3(0, 0, -speed), this.yaw));
		}
		v.y = this.up;
		p.bounce(v);
	};
}

/** A wire from a to b. Player does the riding. */
export class Zip extends Thing {
	readonly kind = 'zip';
	readonly a: Vector3;
	readonly b: Vector3;

	constructor(a: Vector3, b: Vector3) {
		super(a, 0);
		this.a = a;
		this.b = b;
	}
}

/** A bar to swing on. Player does the swinging. */
export class Bar extends Thing {
	readonly kind = 'bar';
	readonly half: number;
	readonly axis: Vector3;

	constructor(pos: Vector3, yaw: number, half: number) {
		super(pos, yaw);
		this.half = half;
		this.axis = yawed(v3(1, 0, 0), yaw);
	}
}

/** A checkpoint line across the route. */
export class Check extends Thing {
	readonly kind = 'check';
	readonly half: Vector3;
	/** Cores that must be taken before it counts, so it never strands you past one. */
	readonly need: number;
	/** Where the autopilot picks up its route after a fall. */
	readonly node: number;
	hit = false;
	private warned = false;

	constructor(pos: Vector3, yaw: number, width: number, need: number, node: number) {
		super(pos, yaw);
		this.half = v3(width / 2, 3, 0.7);
		this.need = need;
		this.node = node;
	}

	/** Is a runner at this place in the gate? */
	holds(p: Vector3): boolean {
		const { half } = this;
		const l = this.toLocal(p);
		return Math.abs(l.x) < half.x && Math.abs(l.z) < half.z && l.y > -0.6 && l.y < half.y;
	}

	override rewind = () => {
		this.hit = false;
		this.warned = false;
	};

	override tick = () => {
		if (this.hit) return;
		const { level } = this;
		if (!this.holds(level.player.pos)) return;
		if (level.cores.slice(0, this.need).some(c => !c.taken)) {
			if (!this.warned) {
				this.warned = true;
				level.host.sound('hit', -10, 0.7);
				level.host.hint('YOU LEFT A CORE BEHIND.   {respawn}  TAKES YOU BACK');
			}
			return;
		}
		this.hit = true;
		level.checkpoint(this);
	};
}

/** An invisible gate that flashes words, once, and a hint, again after a fall: that is when it is needed. */
export class Say extends Thing {
	readonly kind = 'say';
	readonly words: readonly string[];
	readonly hint: string;
	private hit = false;
	/** It has been passed before. */
	private again = false;

	constructor(pos: Vector3, yaw: number, words: readonly string[], hint: string) {
		super(pos, yaw);
		this.words = words;
		this.hint = hint;
	}

	override rewind = () => {
		this.hit = this.again = false;
	};

	override reset = () => {
		this.again ||= this.hit;
		this.hit = false;
	};

	override tick = () => {
		if (this.hit) return;
		const l = this.toLocal(this.level.player.pos);
		if (Math.abs(l.x) >= 6 || Math.abs(l.z) >= 0.8 || Math.abs(l.y) >= 5) return;
		this.hit = true;
		if (!this.again) this.level.host.flash(this.words);
		if (this.hint) this.level.host.hint(this.hint);
	};
}

export type AnyThing = Core | Exit | Glass | Platform | Hazard | Crumble | Flip | Spring | Zip | Bar | Check | Say;
