import type { LevelInfo } from '../levels/index.ts';
import { LevelBuilder } from './builder.ts';
import { silent } from './host.ts';
import { Vector3 } from './math.ts';
import { Body } from './physics.ts';
import { Session } from './session.ts';
import { MAX_TICKS, TapeReader } from './tape.ts';

/** Raise this when movement or the rules change on purpose: every board then starts afresh. */
export const SIM_VERSION = 1;

export interface Played {
	/** The official time, whole milliseconds. */
	ms: number;
	deaths: number;
	topSpeed: number;
	/** When each checkpoint was reached, milliseconds. */
	checks: number[];
	/** Flow for the next level of a series run. */
	flowLeft: number;
	/** The run as a ghost: see Run. */
	recording: number[];
}

/**
 * Play a tape on a new copy of its level. The game shows ghosts with it, and the server judges runs with it: the time
 * comes from here, never from whoever sent the tape. Null if the run does not end at the exit.
 */
export function playTape(info: LevelInfo, tape: Uint8Array, { flow = 0, maxTicks = MAX_TICKS } = {}): Played | null {
	try {
		const session = new Session(info, silent, { flow });
		const { level } = session;
		const reader = new TapeReader(tape);
		while (!level.over) {
			if (level.ticks >= maxTicks) return null;
			if (level.down === 0) {
				if (reader.givesUp()) session.giveUp();
				else if (!reader.play(level.player)) return null;
			}
			session.step();
			// a tape may not hold ticks on which nobody has started yet
			if (level.ticks === 0) return null;
		}
		// flow is what the runner had going through the exit, and nothing may come after it
		if (!reader.done) return null;
		return {
			ms: level.ms,
			deaths: level.deaths,
			topSpeed: session.topSpeed,
			checks: [...level.reachedAt],
			flowLeft: session.flowLeft,
			recording: session.recording,
		};
	} catch {
		return null;
	}
}

/** Play the tapes of a series run, each level starting with the flow left from the one before. Null if any fails. */
export function playSeries(levels: readonly LevelInfo[], tapes: readonly Uint8Array[], maxTicks = MAX_TICKS) {
	if (tapes.length !== levels.length) return null;
	const runs: Played[] = [];
	let flow = 0;
	for (const [i, level] of levels.entries()) {
		const run = playTape(level, tapes[i], { flow, maxTicks });
		if (!run) return null;
		runs.push(run);
		flow = run.flowLeft;
	}
	return { ms: runs.reduce((n, r) => n + r.ms, 0), runs };
}

const revs = new WeakMap<LevelInfo, string>();

/**
 * Names this version of a level: 13 letters and digits that change with any piece of it, and with SIM_VERSION. Times are
 * only compared within one version. Props, paint, words, light and the autopilot's route do not count.
 */
export function revOf(info: LevelInfo): string {
	let rev = revs.get(info);
	if (rev) return rev;
	const b = new LevelBuilder();
	info.build(b);
	const text: string[] = [`v${SIM_VERSION}`, b.hasHunter ? 'hunter' : '', b.minY.toFixed(3)];
	const say = (v: unknown) => {
		if (typeof v === 'number') text.push(v.toFixed(3));
		else if (typeof v === 'string') text.push(v);
		else if (typeof v === 'boolean') text.push(v ? 'y' : 'n');
		else if (v instanceof Vector3) text.push(...v.toArray().map(x => x.toFixed(3)));
		else if (v instanceof Body) for (const x of [v.pos, v.half, v.ax, v.ay, v.enabled, v.nowall, v.glass]) say(x);
	};
	say(b.start.pos);
	say(b.start.yaw);
	for (const { body } of b.solids) say(body);
	for (const t of b.things) {
		if (t.kind === 'say') continue;
		text.push(t.kind);
		// where a checkpoint picks up the autopilot's route is not a matter of play
		for (const [k, v] of Object.entries(t)) if (k !== 'node') say(v);
	}
	rev = hash(text.join(' ').replaceAll('-0.000', '0.000'));
	revs.set(info, rev);
	return rev;
}

/** The version of several levels run as one. */
export const revOfAll = (levels: readonly LevelInfo[]) => hash(levels.map(l => `${l.id} ${revOf(l)}`).join(' '));

/** A short name for a text (cyrb53). It tells versions apart; it keeps no secrets. */
function hash(text: string): string {
	let a = 0xdeadbeef;
	let b = 0x41c6ce57;
	for (let i = 0; i < text.length; i++) {
		const c = text.charCodeAt(i);
		a = Math.imul(a ^ c, 2654435761);
		b = Math.imul(b ^ c, 1597334677);
	}
	a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
	b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
	return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, '0');
}
