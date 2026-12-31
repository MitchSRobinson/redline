import { type Goal, LONGEST, type Route, type Runner } from './pace-run.ts';

/** What tools/pace thinks of a route. */

/** The time that counts is one that this share of unsteady runs make. */
const COUNTS = 0.7;
/** At the end this share of them may fall. */
export const MAY_FALL = 0.1;
/** While searching, falls beyond this share cost, in milliseconds for all of them falling. Few runs flatter a route. */
const FREE = 0.07;
const FALLING = 20000;
/** And each press costs a little, each other point less: what does not help is better left out. */
const EFFORT = 3;
const HEED = 1;
/** How many unsteady runs are enough to see that a change is no good, if it was slower in all of them. */
const FIRST = 3;

/** What a route is worth. Lower is better. */
export interface Worth {
	/** The time that COUNTS, milliseconds. */
	counts: number;
	/** That, with what falling and effort cost on top: what routes are compared by. */
	cost: number;
	/** Share of the unsteady runs that got to the exit. */
	safe: number;
	/** The run without any mistakes. */
	clean: number;
	/** What each unsteady run took, in the order of the seeds. */
	times: number[];
}

/**
 * Run a route again and again, each time a little differently, to see what somebody who is not a machine can expect
 * of it. Gives up, with null, as soon as it cannot be worth `most` or less, or does worse than `rival`, judged by the
 * same seeds, FIRST times out of FIRST.
 */
export function judge(
	runner: Runner,
	route: Route,
	seeds: readonly number[],
	most = Infinity,
	rival?: Worth,
	goal?: Goal,
): Worth | null {
	const effort = route.points.reduce((n, p) => n + (p.act === 'go' ? HEED : EFFORT), 0);
	const slack = rival ? Math.max(most - rival.cost, 0) : 0;
	most -= effort;
	const clean = runner.run(route, 0, Math.min(most, LONGEST), goal);
	if (typeof clean === 'string') return null;
	const times: number[] = [];
	const limit = clean.time * 1500;
	const rank = Math.ceil(seeds.length * COUNTS);
	const allowed = Math.floor(seeds.length * FREE);
	const fine = (fell: number) => (Math.max(fell - allowed, 0) / seeds.length) * FALLING;
	let slow = 0;
	let fell = 0;
	let behind = 0;
	for (const [i, seed] of seeds.entries()) {
		const end = runner.run(route, seed, Math.min(limit, most), goal);
		const ms = typeof end === 'string' ? Infinity : end.ms;
		times.push(ms);
		// whoever is that slow without having to be is lost
		if (end === 'fell' || (end === 'slow' && most > limit)) fell++;
		if (ms > most) slow++;
		if (rival && ms > rival.times[i] + slack) behind++;
		if (
			slow > seeds.length - rank ||
			clean.ms - clean.time * 20 + fine(fell) > most ||
			(behind > i && behind === FIRST)
		)
			return null;
	}
	const sorted = [...times].sort((a, b) => a - b);
	// with too many falls there is no such time: go by the slowest there is
	const counts = sorted[Math.min(rank, seeds.length - fell) - 1] ?? LONGEST;
	const cost = counts + fine(fell);
	return cost > most ? null : { counts, cost: cost + effort, safe: 1 - fell / seeds.length, clean: clean.ms, times };
}

export const seedsFrom = (first: number, count: number) => Array.from({ length: count }, (_, i) => first + i);
