import { seeded } from '../../src/sim/math.ts';
import { type Known, changed, cross } from './pace-change.ts';
import { type Goal, LONGEST, type Route, type Runner, goalsAlong } from './pace-run.ts';
import { type Worth, judge, seedsFrom } from './pace-try.ts';

/** How tools/pace looks for faster routes: grow() makes one, improve() works on it. */

/** Unsteady runs that each change is judged by. Each search has others, or it would only learn to dodge these. */
const RUNS = 10;
const GROW_RUNS = 6;
const seedsOf = (seed: number, count: number) => seedsFrom(1000 + seed * RUNS, count);

/** A route this much slower, as a share, may still be followed at first: it may lead to a faster one. */
const WANDER = 0.004;
/** Points that are worked on together, how often, and how many of them are then left behind. */
const REACH = 5;
const TRIES = 30;
const STRIDE = 2;

/** While growing: how many seconds back from the goal changes reach, */
const BACK = 4;
/** how many ways of getting to a goal are kept, how many of those are tried again for the next one at least, */
const WAYS = 8;
const AGAIN = 3;
/** and how much longer than planned to look when none of them gets further, before going back to another goal. */
const PATIENCE = 1.5;
/** Growing may take this much longer, as a share, if it has not got to the exit in time: else it was all for nothing. */
const LATE = 0.3;

export function known(runner: Runner, route: Route, goal?: Goal): Known | null {
	const attempt = runner.run(route, 0, LONGEST, goal);
	if (typeof attempt === 'string') return null;
	return { route, attempt: { ...attempt, recording: [...attempt.recording] } };
}

/** A way of getting to a goal. */
interface Way {
	now: Known;
	worth: Worth;
	runner: Runner;
}

/**
 * Build a route up from the start: first the fastest way to where the clean run is after one second, then after two,
 * and so on. Changing a whole route never finds these where hazards keep time: whoever is faster at the start comes to
 * the next one at the wrong moment, and falls, before the rest has had a chance to be changed too.
 * Where nothing gets further, being fast so far was a mistake, and it goes back some goals to try again.
 * Null if it has not got to the exit when the time is up.
 */
export function grow(first: Runner, start: Route, time: number, seed: number): Route | null {
	const clean = known(first, start);
	if (!clean) return null;
	const random = seeded(seed);
	const seeds = seedsOf(seed, GROW_RUNS);
	// the last one is the exit
	const goals = [...goalsAlong(clean.attempt), undefined];
	const end = performance.now() + time;
	/** The ways there were before each goal. */
	const before: Omit<Way, 'worth'>[][] = [[{ now: clean, runner: first }]];
	let stuck = 0;
	for (let i = 0; i < goals.length;) {
		const ways = before[i];
		const goal = goals[i];
		const began = performance.now();
		if (began > end + time * LATE) return null;
		const slice = Math.max(end - began, time * LATE * 0.3) / (goals.length - i);
		const next: Way[] = [];
		/** Try a route that starts like a way there is. */
		const keep = (route: Route, runner: Runner, rival?: Worth) => {
			const worth = judge(runner, route, seeds, rival?.cost, rival, goal);
			if (worth) next.push({ now: known(runner, route, goal)!, worth, runner });
		};
		for (const [k, { now, runner }] of ways.entries()) if (k < AGAIN || !next.length) keep(now.route, runner);
		while (!next.length && performance.now() < began + slice * PATIENCE) {
			const { now, runner } = ways[Math.floor(random() * ways.length)];
			keep(changed(now, random, runner.from, now.attempt.when.length), runner);
		}
		if (!next.length) {
			i = Math.max(i - 1 - ++stuck, 0);
			continue;
		}
		next.sort((a, b) => b.worth.cost - a.worth.cost);
		while (performance.now() < began + slice) {
			const { now, runner, worth } = next[next.length - 1];
			keep(changed(now, random, runner.from, now.attempt.when.length), runner, worth);
		}
		// what lies far enough back stays as it is from here on
		before[++i] = next
			.slice(-WAYS)
			.reverse()
			.map(({ now, runner }) => {
				const { when, time } = now.attempt;
				const from = when.findIndex(t => t > time - BACK);
				return { now, runner: runner.after(from, now.route, seeds) };
			});
	}
	return before[goals.length][0].now.route;
}

/** Change a route again and again, and keep what is faster. Goes along it a few points at a time. */
export function improve(first: Runner, start: Route, others: readonly Route[], time: number, seed: number) {
	const random = seeded(seed);
	const seeds = seedsOf(seed, RUNS);
	const began = performance.now();
	const spent = () => (performance.now() - began) / time;
	const mates = others.map(r => known(first, r)).filter(k => k !== null);
	let now = known(first, start);
	let worth = now && judge(first, start, seeds);
	let best = start;
	let least = worth?.cost ?? Infinity;
	let runner = first;
	let from = Math.floor(random() * start.points.length);
	let tries = 0;
	const attempt = (next: Route) => {
		tries++;
		const most = worth!.cost + least * WANDER * Math.max(1 - spent() * 1.5, 0) * random() ** 2;
		const judged = judge(runner, next, seeds, most, worth!);
		if (!judged) return;
		now = known(runner, next)!;
		worth = judged;
		if (worth.cost >= least) return;
		least = worth.cost;
		best = next;
	};
	while (now && worth && spent() < 1) {
		if (from >= now.route.points.length) {
			// from the start again, but first see what the others are good at
			runner = first;
			from = 1;
			for (let i = 0; i < TRIES && mates.length && spent() < 1; i++)
				attempt(cross(now, mates[Math.floor(random() * mates.length)], random));
		}
		runner = runner.after(from, now.route, seeds);
		for (let i = 0; i < TRIES && spent() < 1; i++) attempt(changed(now, random, from, from + REACH));
		from += STRIDE;
	}
	return { route: best, tries };
}
