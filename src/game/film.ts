import { type Vector3, flatDistance } from '../sim/math.ts';
import { State, TICK } from '../sim/player.ts';
import { FLOATS, type Run, SAMPLE_HZ } from '../sim/run.ts';
import type { Session } from '../sim/session.ts';

/**
 * Makes the level take part in a film: panes break, cores burst and the exit opens as the filmed runner passes. It
 * drives the same pieces the game does, so films look like the run did.
 */
export class Film {
	private readonly session: Session;
	private readonly run: Run;
	private at = 0;
	/** The sample of the run that was played last. */
	private sample = 0;

	constructor(session: Session, run: Run) {
		this.session = session;
		this.run = run;
		this.rewind();
	}

	private rewind() {
		this.at = 0;
		this.sample = 0;
		this.session.restart();
		this.session.level.player.freeze(true);
	}

	/** Move the level on to `time` seconds into the run, `dt` after the last call. */
	follow(time: number, dt: number) {
		const { level } = this.session;
		if (time < this.at) this.rewind();
		this.at = time;
		this.catchUp(Math.min(this.run.count - 1, Math.floor(time * SAMPLE_HZ)));
		level.clock.before = level.clock.time;
		const { player } = level;
		const from = player.pos.clone();
		this.run.posAt(time, player.pos);
		if (dt > 0) player.velocity.subVectors(player.pos, from).divideScalar(Math.max(dt, TICK));
		if (player.velocity.length() > 40) player.velocity.set(0, 0, 0);
		const world = this.run.worldAt(time);
		if (world !== null) level.clock.time = world;
		else if (!this.run.downAt(time)) level.clock.tick(this.run.paceAt(time), dt);
		player.onFloor = Math.floor(this.run.data[this.sample * FLOATS + 5]) === State.GROUND;
		for (const t of level.things) {
			if (t.kind === 'mover') t.early?.(dt);
			else if (t.kind === 'glass' || t.kind === 'crumble') t.tick?.(dt);
			else if (t.kind === 'core' && near(player.pos, t.pos)) t.tick();
			else if (t.kind === 'spring' && t.since < 5) t.since += dt;
			else if (t.kind === 'check' && t.holds(player.pos)) for (const core of level.cores) core.safe = core.taken;
		}
	}

	/** What else happened up to sample `now`: a fall mends what was broken, and jumps swap the flip pieces. */
	private catchUp(now: number) {
		const { level } = this.session;
		let fell = false;
		while (this.sample < now) if (this.run.brokenAt(++this.sample)) fell = true;
		if (fell) {
			for (const t of level.things) t.reset?.();
			level.countCores();
		}
		const parity = this.run.parityAt(this.sample);
		if (parity === level.parity) return;
		level.parity = parity;
		for (const t of level.things) if (t.kind === 'flip') t.sync(true);
	}
}

const near = (a: Vector3, b: Vector3) => flatDistance(a, b) < 2.2 && Math.abs(a.y + 1 - b.y) < 2.5;
