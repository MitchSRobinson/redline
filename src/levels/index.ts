import air from './air/index.ts';
import clock from './clock/index.ts';
import fan from './fan/index.ts';
import footwork from './footwork/index.ts';
import parity from './parity/index.ts';
import redline from './redline/index.ts';
import type { LevelInfo, Series } from './series.ts';
import walls from './walls/index.ts';

export type { LevelInfo, Series } from './series.ts';

/**
 * The series, in order. Each has a folder with its levels, and lists them in its index.ts. The fan levels stay last,
 * under all the main ones.
 */
export const SERIES: readonly Series[] = [footwork, walls, air, parity, clock, redline, fan];

/** All levels, in order. A level's index is its place in here. */
export const LEVELS: readonly LevelInfo[] = SERIES.flatMap(s => s.levels);

/** Level files are named by id. */
export const levelId = (i: number) => LEVELS[i].id;

/** The series a level is in, and its place in there, both counted from 0. */
export function placeOf(index: number): { series: number; at: number } {
	let first = 0;
	for (let s = 0; s < SERIES.length; first += SERIES[s++].levels.length)
		if (index < first + SERIES[s].levels.length) return { series: s, at: index - first };
	throw new Error(`there is no level ${index}`);
}

/** The index of the first level of a series. */
export const firstOf = (series: number) => LEVELS.indexOf(SERIES[series].levels[0]);

/** Levels as the tools are told about them, by number from 1 or by id: ['3', 'wire']. Everything if none are named. */
export function chosen(args: readonly string[]): number[] {
	const named = args.filter(a => !a.startsWith('--'));
	if (!named.length) return LEVELS.map((_, i) => i);
	return named.map(a => {
		const i = /^\d+$/.test(a) ? Number(a) - 1 : LEVELS.findIndex(l => l.id === a);
		if (!LEVELS[i]) throw new Error(`there is no level ${a}. There are: ${LEVELS.map(l => l.id).join(' ')}`);
		return i;
	});
}
