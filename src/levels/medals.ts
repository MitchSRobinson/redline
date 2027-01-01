import type { LevelInfo, Series } from './series.ts';
import { TIMES } from './times.ts';

/** From the least to the most. REDLINE is what Trackmania calls the author medal. */
export const MEDALS = ['BRONZE', 'SILVER', 'GOLD', 'REDLINE'] as const;
export type Medal = (typeof MEDALS)[number];

/** BRONZE and SILVER go by the echo, the autopilot's clean run: this much of it at most. */
const LEVEL = { BRONZE: 1.5, SILVER: 1.12 };
/**
 * REDLINE goes by the fastest run we know of, and leaves a person this much more. That run slides, jumps and cuts corners
 * where the echo just runs, so GOLD lies between the two, this far up: it takes some of that, not all.
 */
const HUMAN = 1.08;
const GOLD = 0.65;
/** However close those two are, GOLD is this much easier than REDLINE. */
const APART = 1.03;
/** Five in a row is harder than each by itself: this much more than the sum. */
const SERIES = { BRONZE: 1.05, SILVER: 1.05, GOLD: 1.04, REDLINE: 1.03 };

/** Milliseconds each medal takes at most. */
export type Goals = Readonly<Record<Medal, number>>;

/** Null for a level that has not been recorded yet: tools/check --record. */
export function goalsOf(level: LevelInfo): Goals | null {
	const t = TIMES[level.id];
	if (!t) return null;
	const { echo, red } = t;
	const REDLINE = Math.min(tidy(red.ms * HUMAN), echo.ms);
	return {
		BRONZE: tidy(echo.ms * LEVEL.BRONZE),
		SILVER: tidy(echo.ms * LEVEL.SILVER),
		GOLD: tidy(Math.max(red.ms + (echo.ms - red.ms) * GOLD, REDLINE * APART)),
		REDLINE,
	};
}

export function goalsOfSeries(series: Series): Goals | null {
	const all = series.levels.map(goalsOf);
	const sum = (m: Medal) => tidy(all.reduce((n, g) => n + g![m], 0) * SERIES[m]);
	if (all.includes(null)) return null;
	return { BRONZE: sum('BRONZE'), SILVER: sum('SILVER'), GOLD: sum('GOLD'), REDLINE: sum('REDLINE') };
}

/** The best medal a time earns, or null. */
export const medalFor = (ms: number, goals: Goals | null): Medal | null =>
	goals && ms > 0 ? (MEDALS.findLast(m => ms <= goals[m]) ?? null) : null;

/** The next medal up, or null when there is none left. No time yet counts as the slowest. */
export function nextMedal(ms: number, goals: Goals | null): Medal | null {
	if (!goals) return null;
	return MEDALS.find(m => !(ms > 0) || ms > goals[m]) ?? null;
}

/** To a twentieth of a second, so that they are easy to remember. */
const tidy = (ms: number) => Math.ceil(ms / 50) * 50;
