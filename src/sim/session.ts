import { Vector3, clamp } from './math.ts';
import type { LevelInfo } from '../levels/index.ts';
import type { Host } from './host.ts';
import { Level } from './level.ts';
import { State, TICK } from './player.ts';
import { Run, SAMPLE_HZ, sample } from './run.ts';

/**
 * One attempt at a level, stepped in fixed ticks: the level, the run being recorded, and the hunter.
 * The game, the replay-recording autopilot and the checks all drive this same class.
 */
export class Session {
	readonly level: Level;
	/** This run so far, FLOATS numbers per sample. */
	readonly recording: number[] = [];
	/** World time at each sample of it. */
	readonly recordedWorld: number[] = [];
	topSpeed = 0;
	/** The runner's place one tick ago, so that drawing can fall between ticks. */
	readonly before = new Vector3();

	// the hunter runs your own trail
	readonly trail: number[] = [];
	readonly hunter = new Run(this.trail);
	/** Seconds into the trail that the hunter is, or -1 while it has not appeared. */
	hunterAt = -1;
	/** The level's time and the hunter's one tick ago, for the same reason as `before`. */
	timeBefore = 0;
	hunterBefore = -1;
	/** How near the hunter is, 0..1. */
	hunt = 0;
	private trailTime = 0;
	private recordIn = 0;
	private readonly hunterPos = new Vector3();

	constructor(info: LevelInfo, host: Host) {
		this.level = new Level(info.build, host);
		this.before.copy(this.level.player.pos);
	}

	/** Advance by one tick of TICK seconds. */
	step(dt = TICK) {
		const { level } = this;
		const { player, clock } = level;
		this.before.copy(player.pos);
		this.timeBefore = level.time;
		this.hunterBefore = this.hunterAt;
		clock.before = clock.time;
		if (player.state === State.FROZEN) return;
		if (level.over) {
			// through the exit: carry on into the slow motion, with nothing left to win or lose
			player.tick(dt);
			return;
		}
		for (const t of level.things) t.early?.(dt);
		if (this.dead()) return;
		this.record(dt);
		if (this.dead()) return;
		player.tick(dt);
		level.tick(dt);
	}

	private dead(): boolean {
		return this.level.player.state === State.FROZEN;
	}

	private record(dt: number) {
		const { level } = this;
		this.topSpeed = Math.max(this.topSpeed, level.player.speed);
		if (level.time <= 0) return;
		this.recordIn -= dt;
		if (this.recordIn <= 0) {
			this.recordIn += 1 / SAMPLE_HZ;
			const s = sample(level.player, level.parity);
			this.recording.push(...s);
			this.recordedWorld.push(level.clock.time);
			if (level.hasHunter) this.trail.push(...s);
		}
		if (level.hasHunter) this.chase(dt);
	}

	/** The hunter closes in: 1.9 s behind at first, down to 1.2. */
	private chase(dt: number) {
		this.trailTime += dt;
		const delay = Math.max(1.2, 1.9 - this.trailTime * 0.018);
		if (this.trailTime <= delay + 0.1) return;
		this.hunterAt = this.trailTime - delay;
		const distance = this.hunter.posAt(this.hunterAt, this.hunterPos).distanceTo(this.level.player.pos);
		this.hunt = clamp(1 - distance / 24, 0, 1);
		if (distance < 1) this.level.kill('hunted');
	}

	/** Start the level over. */
	restart() {
		this.level.restart();
		this.recording.length = 0;
		this.recordedWorld.length = 0;
		this.topSpeed = 0;
		this.recordIn = 0;
		this.settle();
	}

	/** Back to the last checkpoint. */
	respawn() {
		this.level.respawn();
		this.settle();
	}

	/** After the runner has been put somewhere else. */
	private settle() {
		this.before.copy(this.level.player.pos);
		this.timeBefore = this.level.time;
		this.trail.length = 0;
		this.trailTime = 0;
		this.hunterAt = this.hunterBefore = -1;
		this.hunt = 0;
	}
}
