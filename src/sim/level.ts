import { UP, Vector3, along, v3 } from './math.ts';
import { LevelBuilder, type Place } from './builder.ts';
import { Clock } from './clock.ts';
import type { Host } from './host.ts';
import { Player, State, TICK } from './player.ts';
import { Bar, Check, Flip, Zip } from './things.ts';

/** How many ticks a fall costs before the runner stands at the checkpoint again: 0.42 s. The clock does not wait. */
export const DOWN_TICKS = 50;

export type Death = 'fall' | 'black' | 'hunted' | 'self' | 'test' | 'stuck' | 'locked';

/** A level being played: the clock, checkpoints, cores, parity, falling and finishing. */
export class Level extends LevelBuilder {
	readonly host: Host;
	readonly clock = new Clock();
	readonly player: Player;
	onDied: (why: Death) => void = () => {};
	/** Standing at the checkpoint again. */
	onBack: () => void = () => {};
	onWon: () => void = () => {};
	onCheckpoint: (c: Check) => void = () => {};

	/** Ticks since the first step, those spent down included. */
	ticks = 0;
	/** Ticks until the runner stands again after a fall, or 0. */
	down = 0;
	/** The official time, in whole milliseconds, once it is over. */
	ms = 0;
	deaths = 0;
	over = false;
	/** Jumps so far; Flip pieces are solid on odd or even. */
	parity = 0;
	/** Where a fall puts you back: the start, then the last checkpoint. */
	spawn: Place;
	/** Where the autopilot picks up its route after a fall. */
	spawnNode = 0;
	/** When each checkpoint was reached, milliseconds, in the order they were built; -1 if it was not. */
	readonly reachedAt: number[];
	private spawnParity = 0;
	private flips: Flip[] = [];
	private readonly checks: Check[] = [];

	constructor(build: (b: LevelBuilder) => void, host: Host, red = false) {
		super(red);
		this.host = host;
		build(this);
		this.spawn = this.start;
		this.player = new Player(this.space, this.clock);
		for (const t of this.things) t.level = this;
		this.player.zips = this.things.filter(t => t instanceof Zip);
		this.player.bars = this.things.filter(t => t instanceof Bar);
		this.flips = this.things.filter(t => t instanceof Flip);
		this.checks = this.things.filter(t => t instanceof Check);
		this.reachedAt = this.checks.map(() => -1);
		for (const f of this.flips) f.sync(true);
		this.exit.refresh(true);
		this.player.did.push(what => {
			if (what === 'jump' || what === 'walljump') this.jumped();
		});
		this.player.place(this.start.pos, this.start.yaw);
	}

	/** Seconds since the first step. */
	get time(): number {
		return this.ticks * TICK;
	}

	coreTaken() {
		this.coresLeft--;
		this.host.sound('core', -2, 1 + 0.06 * (this.cores.length - this.coresLeft), 0);
		this.player.addFlow(0.15, 'core');
		this.host.hitstop(0.45, 0.06);
		this.host.corePop();
		this.exit.refresh();
		if (this.coresLeft === 0) this.host.flash(['OPEN']);
	}

	private jumped() {
		this.parity++;
		if (!this.flips.length) return;
		this.host.sound(`flip_${this.parity % 2}`, -7, 1, 0);
		for (const f of this.flips) f.sync();
	}

	checkpoint(c: Check) {
		this.spawn = { pos: c.pos, yaw: c.yaw };
		this.spawnParity = this.parity % 2;
		this.spawnNode = c.node;
		this.reachedAt[this.checks.indexOf(c)] = Math.floor(this.time * 1000 + 1e-6);
		for (const core of this.cores) core.safe = core.taken;
		this.host.sound('checkpoint', -10);
		this.host.trick('CHECKPOINT');
		this.onCheckpoint(c);
	}

	respawn() {
		this.down = 0;
		this.parity = this.spawnParity;
		for (const t of this.things) t.reset?.();
		this.countCores();
		for (const f of this.flips) f.sync(true);
		this.player.place(this.spawn.pos, this.spawn.yaw);
	}

	/** Everything back to how it was before the first step. */
	restart() {
		this.ticks = 0;
		this.ms = 0;
		this.deaths = 0;
		this.over = false;
		this.clock.reset();
		this.spawn = this.start;
		this.spawnNode = 0;
		this.spawnParity = 0;
		this.reachedAt.fill(-1);
		for (const t of this.things) t.rewind?.();
		this.respawn();
	}

	/** After cores have been put back. */
	countCores() {
		this.coresLeft = this.cores.filter(c => !c.taken).length;
		this.exit.refresh(true);
	}

	kill(why: Death) {
		if (this.over || this.player.state === State.FROZEN) return;
		this.deaths++;
		this.down = DOWN_TICKS;
		this.player.freeze(true);
		this.onDied(why);
	}

	/** Through the exit. `share` is how much of this tick it took to get there, 0..1. */
	finish(centre: Vector3, yaw: number, share = 1) {
		if (this.over) return;
		this.over = true;
		this.ms = Math.floor((this.ticks - 1 + share) * TICK * 1000 + 1e-6);
		const p = this.player;
		this.host.burst({
			at: centre,
			extent: v3(0.9, 1.9, 0.3),
			yaw,
			count: 210,
			from: along(p.pos, UP, 1).addScaledVector(p.velocity, -0.05),
			push: p.velocity.clone().multiplyScalar(0.8),
			power: 6.5,
			size: 0.24,
			life: 5,
		});
		this.onWon();
	}

	/** The rules, after the runner has moved. */
	tick(dt: number) {
		const p = this.player;
		if (this.over || p.state === State.FROZEN) return;
		this.ticks++;
		const { y } = p.pos;
		const deep = p.velocity.y < -22 && y < p.lastGroundY - 11;
		if (y < this.minY - 7 || y < p.lastGroundY - 24 || (deep && !this.groundBelow())) {
			this.kill('fall');
			return;
		}
		for (const t of this.things) t.tick?.(dt);
	}

	private groundBelow(): boolean {
		const { pos } = this.player;
		return this.space.ray(along(pos, UP, 0.3), along(pos, UP, -26)) !== null;
	}
}
