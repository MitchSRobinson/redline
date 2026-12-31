import { Vector3, clamp } from './math.ts';
import type { LevelInfo } from '../levels/index.ts';
import type { Host } from './host.ts';
import { type Death, Level } from './level.ts';
import { State, TICK } from './player.ts';
import { Run, SAMPLE_HZ, sample } from './run.ts';
import { Tape, round } from './tape.ts';

/**
 * One attempt at a level, stepped in fixed ticks: the level, the run being recorded, and the hunter.
 * The game, the replay-recording autopilot, the checks and the server that judges runs all drive this same class.
 *
 * Nothing at all happens before the first move or jump, so it does not matter how long you wait. From then on the clock
 * never stops, not even for a fall.
 */
export class Session {
	readonly level: Level;
	/** What the player did, which proves the time. */
	tape = new Tape();
	/** The runner has not been back on their feet for a single tick since the last fall. */
	private fresh = true;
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

	/**
	 * Flow, 0..1, that the runner starts with: what was left of it at the end of the level before, in a series run. The
	 * game builds a level before it knows, so it may be set later: it counts from the next restart().
	 */
	flow: number;

	constructor(info: LevelInfo, host: Host, { red = false, flow = 0 } = {}) {
		this.level = new Level(info.build, host, red);
		this.flow = this.level.player.flow = flow;
		this.before.copy(this.level.player.pos);
	}

	/**
	 * What the next level of a series run starts with. It ties the five together: runs made one at a time start without
	 * any, so they only pass for a series run if each of them ends without any, which no fast run does.
	 */
	get flowLeft(): number {
		return Math.floor(this.level.player.flow * 100) / 100;
	}

	/** Advance by one tick of TICK seconds. */
	step(dt = TICK) {
		const { level } = this;
		const { player, clock } = level;
		this.before.copy(player.pos);
		this.timeBefore = level.time;
		this.hunterBefore = this.hunterAt;
		clock.before = clock.time;
		if (level.down > 0) {
			this.lie(dt);
			return;
		}
		if (player.state === State.FROZEN) return;
		if (level.over) {
			// through the exit: carry on into the slow motion, with nothing left to win or lose
			player.tick(dt);
			return;
		}
		if (level.ticks === 0) {
			round(player);
			if (!player.inJump && !player.inMove.x && !player.inMove.y) return;
		}
		// the world is wide awake from the first step on
		if (level.ticks === 0) clock.speed = 1;
		this.tape.note(player);
		this.fresh = false;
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

	/** Down after a fall, until it is time to stand at the checkpoint again. */
	private lie(dt: number) {
		const { level } = this;
		level.ticks++;
		this.record(dt);
		if (--level.down > 0) return;
		this.respawn();
		level.onBack();
	}

	/** Back to the last checkpoint, by choice. False if there is nothing to give up. */
	giveUp(why: Death = 'self'): boolean {
		const { level } = this;
		if (this.fresh || level.over || level.down > 0) return false;
		this.tape.giveUp();
		level.kill(why);
		return true;
	}

	private record(dt: number) {
		const { level } = this;
		this.topSpeed = Math.max(this.topSpeed, level.player.speed);
		if (level.ticks === 0) return;
		this.recordIn -= dt;
		if (this.recordIn <= 0) {
			this.recordIn += 1 / SAMPLE_HZ;
			const s = sample(level.player, level.parity);
			this.recording.push(...s);
			this.recordedWorld.push(level.clock.time);
			if (level.hasHunter) this.trail.push(...s);
		}
		if (level.hasHunter && level.down === 0) this.chase(dt);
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
		this.level.player.flow = this.flow;
		this.tape = new Tape();
		this.recording.length = 0;
		this.recordedWorld.length = 0;
		this.topSpeed = 0;
		this.recordIn = 0;
		this.settle();
	}

	/** Stand at the last checkpoint. */
	respawn() {
		this.level.respawn();
		this.settle();
	}

	/** After the runner has been put somewhere else. */
	private settle() {
		this.fresh = true;
		this.before.copy(this.level.player.pos);
		this.timeBefore = this.level.time;
		this.trail.length = 0;
		this.trailTime = 0;
		this.hunterAt = this.hunterBefore = -1;
		this.hunt = 0;
	}
}
