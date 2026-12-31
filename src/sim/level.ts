import { UP, Vector3, along, v3 } from './math.ts';
import { LevelBuilder, type Place } from './builder.ts';
import { Clock } from './clock.ts';
import type { Host } from './host.ts';
import { Player, State } from './player.ts';
import { Bar, type Check, Flip, Zip } from './things.ts';

export type Death = 'fall' | 'black' | 'hunted' | 'self' | 'test' | 'stuck' | 'locked';

/** A level being played: the clock, checkpoints, cores, parity, falling and finishing. */
export class Level extends LevelBuilder {
	readonly host: Host;
	readonly clock = new Clock();
	readonly player: Player;
	onDied: (why: Death) => void = () => {};
	onWon: () => void = () => {};
	onCheckpoint: (c: Check) => void = () => {};

	/** Seconds since the first step. */
	time = 0;
	deaths = 0;
	over = false;
	/** Jumps so far; Flip pieces are solid on odd or even. */
	parity = 0;
	/** Where a fall puts you back: the start, then the last checkpoint. */
	spawn: Place;
	/** Where the autopilot picks up its route after a fall. */
	spawnNode = 0;
	private spawnParity = 0;
	private flips: Flip[] = [];

	constructor(build: (b: LevelBuilder) => void, host: Host) {
		super();
		this.host = host;
		build(this);
		this.spawn = this.start;
		this.player = new Player(this.space, this.clock);
		for (const t of this.things) t.level = this;
		this.player.zips = this.things.filter(t => t instanceof Zip);
		this.player.bars = this.things.filter(t => t instanceof Bar);
		this.flips = this.things.filter(t => t instanceof Flip);
		for (const f of this.flips) f.sync(true);
		this.exit.refresh(true);
		this.player.did.push(what => {
			if (what === 'jump' || what === 'walljump') this.jumped();
		});
		this.player.place(this.start.pos, this.start.yaw);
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
		this.host.sound('checkpoint', -10);
		this.host.trick('CHECKPOINT');
		this.onCheckpoint(c);
	}

	respawn() {
		this.parity = this.spawnParity;
		for (const t of this.things) t.reset?.();
		for (const f of this.flips) f.sync(true);
		this.player.place(this.spawn.pos, this.spawn.yaw);
	}

	/** Everything back to how it was before the first step. */
	restart() {
		this.time = 0;
		this.deaths = 0;
		this.over = false;
		this.clock.reset();
		this.spawn = this.start;
		this.spawnNode = 0;
		this.spawnParity = 0;
		this.coresLeft = this.cores.length;
		for (const t of this.things) t.rewind?.();
		this.exit.refresh(true);
		this.respawn();
	}

	kill(why: Death) {
		if (this.over || this.player.state === State.FROZEN) return;
		this.deaths++;
		this.onDied(why);
	}

	finish(centre: Vector3, yaw: number) {
		if (this.over) return;
		this.over = true;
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
		// the clock starts with your first step
		if (this.time > 0 || p.speed >= 0.3 || p.state !== State.GROUND) {
			this.time += dt;
			const { y } = p.pos;
			const deep = p.velocity.y < -22 && y < p.lastGroundY - 11;
			if (y < this.minY - 7 || y < p.lastGroundY - 24 || (deep && !this.groundBelow())) {
				this.kill('fall');
				return;
			}
		}
		for (const t of this.things) t.tick?.(dt);
	}

	private groundBelow(): boolean {
		const { pos } = this.player;
		return this.space.ray(along(pos, UP, 0.3), along(pos, UP, -26)) !== null;
	}
}
