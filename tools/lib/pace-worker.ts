import { parentPort } from 'node:worker_threads';
import { LEVELS } from '../../src/levels/index.ts';
import { finish } from './pace-result.ts';
import { type Route, Runner, openLevel } from './pace-run.ts';
import { grow, improve } from './pace-search.ts';
import { type Worth, judge, seedsFrom } from './pace-try.ts';

/** One thread of tools/pace. It is given a route, makes it faster for a while and hands it back. */

export interface Job {
	level: number;
	route: Route;
	/** Other good routes on this level, to take pieces from. */
	others: Route[];
	/** Build it up from the start, instead of changing it as a whole. */
	grow: boolean;
	/** Milliseconds to spend. */
	time: number;
	/** A different one gives different tries. */
	seed: number;
}

/** At the end: choose from these, best first, and make a tape of it. */
export interface Last {
	level: number;
	routes: Route[];
}

export interface Found {
	route: Route;
	/** Judged by runs that every route of this level is judged by. Null if it does not work at all. */
	worth: Worth | null;
	tries: number;
}

const JUDGES = seedsFrom(1, 40);

const runners = new Map<number, Runner>();

function runnerFor(level: number): Runner {
	const runner = runners.get(level) ?? new Runner(openLevel(LEVELS[level]));
	runners.set(level, runner);
	return runner;
}

function search(job: Job): Found {
	const runner = runnerFor(job.level);
	const { route, others, time, seed } = job;
	if (!job.grow) {
		const better = improve(runner, route, others, time, seed);
		return { ...better, worth: judge(runner, better.route, JUDGES) };
	}
	const grown = grow(runner, route, time, seed);
	return { route: grown ?? route, worth: grown && judge(runner, grown, JUDGES), tries: 0 };
}

parentPort!.on('message', (job: Job | Last) =>
	parentPort!.postMessage('routes' in job ? finish(LEVELS[job.level], runnerFor(job.level), job.routes) : search(job)),
);
