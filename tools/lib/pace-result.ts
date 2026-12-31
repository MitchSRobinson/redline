import fs from 'node:fs';
import path from 'node:path';
import type { LevelInfo } from '../../src/levels/index.ts';
import { autoplay } from '../../src/sim/autoplay.ts';
import { v3 } from '../../src/sim/math.ts';
import { FLOATS, Run, SAMPLE_HZ } from '../../src/sim/run.ts';
import { playTape } from '../../src/sim/verify.ts';
import type { Route, Runner } from './pace-run.ts';
import { MAY_FALL, type Worth, judge, seedsFrom } from './pace-try.ts';

/** What tools/pace makes of the best routes it has found for a level: a tape, a log and a row of its table. */

const ROOT = path.resolve(import.meta.dirname, '../..');
/** The last word: unsteady runs that no route has been judged by before. */
const FRESH = seedsFrom(1e9, 150);
/** A run without mistakes that is this much faster than what counts is too good to go by. */
const TOO_GOOD = 0.99;
/** Metres off the clean line that are worth a look, and the share of its length that nobody should get away with. */
const FAR = 7;
const SHORT = 0.8;

export interface Result {
	id: string;
	/** Milliseconds: the clean run, the tape that was there (0 if none or it no longer works), the one there now. */
	clean: number;
	before: number;
	now: number;
	/** Share of unsteady runs of the best route that get to the exit. 0 if no route is good enough. */
	safe: number;
	/** What somebody should know. */
	notes: string[];
}

export function finish(info: LevelInfo, runner: Runner, routes: readonly Route[]): Result {
	const { id } = info;
	const clean = autoplay(info);
	const kept = path.join(ROOT, 'tools/red', `${id}.tape`);
	const before = fs.existsSync(kept) ? (playTape(info, new Uint8Array(fs.readFileSync(kept)))?.ms ?? 0) : 0;
	const result: Result = { id, clean: clean.ms, before, now: before, safe: 0, notes: [] };
	const judged = routes
		.map(route => ({ route, worth: judge(runner, route, FRESH) }))
		.filter((r): r is { route: Route; worth: Worth } => r.worth !== null && r.worth.safe >= 1 - MAY_FALL)
		.sort((a, b) => a.worth.cost - b.worth.cost);
	if (!judged.length) {
		result.notes.push(`no route that ${100 - MAY_FALL * 100} % of unsteady runs survive`);
		return result;
	}
	const { route, worth } = judged[0];
	result.safe = worth.safe;
	const seed = worth.clean < worth.counts * TOO_GOOD ? nearest(runner, route, worth.counts) : 0;
	// once more, for the record
	runner.run(route, seed);
	const { level, tape: written } = runner.session;
	const tape = written.bytes();
	const played = playTape(info, tape);
	if (played?.ms !== level.ms) throw new Error(`${id}: the tape does not give the run it was made of`);
	const odd = oddities(clean, played);
	const out = path.join(ROOT, 'build/pace');
	fs.mkdirSync(out, { recursive: true });
	fs.writeFileSync(path.join(out, `${id}.log`), [...odd.absurd, ...odd.notes, ...runner.log, ''].join('\n'));
	fs.writeFileSync(path.join(out, `${id}.tape`), tape);
	if (before && played.ms >= before) {
		if (played.ms > before) result.notes.push(`found ${secs(played.ms)} s this time, so the old one stays`);
		return result;
	}
	result.now = played.ms;
	result.notes.push(...odd.notes);
	if (!odd.absurd.length) {
		fs.writeFileSync(kept, tape);
		return result;
	}
	result.now = before;
	result.notes.push(
		...odd.absurd,
		`so ${secs(played.ms)} s was NOT kept: it may be a hole in the level. If it is fair:  cp build/pace/${id}.tape tools/red/`,
	);
	return result;
}

/** The unsteady run whose time is nearest to the one that counts. */
function nearest(runner: Runner, route: Route, ms: number): number {
	const off = (seed: number) => {
		const end = runner.run(route, seed);
		return typeof end === 'string' ? Infinity : Math.abs(end.ms - ms);
	};
	return FRESH.map(seed => ({ seed, off: off(seed) })).sort((a, b) => a.off - b.off)[0].seed;
}

interface Played {
	checks: readonly number[];
	recording: ArrayLike<number>;
}

/** Does it do what the level was built for? Whatever the search finds, players will find too. */
function oddities(clean: Played, fast: Played): { absurd: string[]; notes: string[] } {
	const absurd: string[] = [];
	const notes: string[] = [];
	// the rules allow it, but it may be worth making the line wider
	const missed = clean.checks.flatMap((c, i) => (c >= 0 && fast.checks[i] < 0 ? [i + 1] : []));
	if (missed.length) notes.push(`goes past checkpoint ${missed.join(' and ')} without touching it`);
	const share = distance(fast.recording) / distance(clean.recording);
	if (share < SHORT) absurd.push(`is only ${Math.round(share * 100)} % as far as the clean run`);
	const line = new Run(clean.recording);
	const own = new Run(fast.recording);
	let most = 0;
	let where = 0;
	const p = v3();
	for (let i = 0; i < own.count; i++) {
		own.posAt(i / SAMPLE_HZ, p);
		let least = Infinity;
		for (let k = 0; k < line.count; k++) {
			const [x, y, z] = [0, 1, 2].map(j => line.data[k * FLOATS + j]);
			least = Math.min(least, p.distanceTo(v3(x, y, z)));
		}
		if (least > most) [most, where] = [least, i / SAMPLE_HZ];
	}
	if (most > FAR) notes.push(`${most.toFixed(0)} m off the clean line at ${where.toFixed(1)} s: a shortcut?`);
	return { absurd, notes };
}

function distance(recording: ArrayLike<number>): number {
	const r = new Run(recording);
	let sum = 0;
	for (let i = 1; i < r.count; i++) sum += r.posAt(i / SAMPLE_HZ).distanceTo(r.posAt((i - 1) / SAMPLE_HZ));
	return sum;
}

const secs = (ms: number) => (ms / 1000).toFixed(3);

export function report(results: readonly Result[]) {
	const row = (...cells: string[]) => console.log(cells.map((c, i) => (i ? c.padStart(11) : c.padEnd(9))).join(''));
	row('level', 'clean', 'red before', 'red now', 'gain', 'safe');
	for (const r of results) {
		const time = (ms: number) => (ms ? secs(ms) : '-');
		const gain = r.now ? `${((1 - r.now / r.clean) * 100).toFixed(1)} %` : '-';
		row(r.id, time(r.clean), time(r.before), time(r.now), gain, r.safe ? `${Math.round(r.safe * 100)} %` : '-');
		for (const note of r.notes) console.log(`    -> ${note}`);
	}
	console.log('gain: over the clean run. safe: how many unsteady runs of the best route get to the exit.');
	const better = results.filter(r => r.now !== r.before).map(r => r.id);
	if (better.length) console.log(`New tapes in tools/red. To go by them:  tools/check ${better.join(' ')} --record`);
	else console.log('Nothing faster than the tapes that are there.');
}
