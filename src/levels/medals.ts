import type { LevelInfo, Series } from './series.ts';
import { TIMES } from './times.ts';

/** From the least to the most. REDLINE is what Trackmania calls the author medal. */
export const MEDALS = ['BRONZE', 'SILVER', 'GOLD', 'REDLINE'] as const;
export type Medal = (typeof MEDALS)[number];

/** The most each medal of a level may take, against its echo: the autopilot's clean run. */
const LEVEL = { BRONZE: 1.6, SILVER: 1.25, GOLD: 1.06 };
/** REDLINE goes by the fastest run we know of, and leaves a person this much more. It is never slower than the echo. */
const HUMAN = 1.03;
/** Five in a row is harder than each by itself: this much more than the sum. */
const SERIES = { BRONZE: 1.05, SILVER: 1.05, GOLD: 1.04, REDLINE: 1.03 };

/** Milliseconds each medal takes at most. */
export type Goals = Readonly<Record<Medal, number>>;

/** Null for a level that has not been recorded yet: tools/check --record. */
export function goalsOf(level: LevelInfo): Goals | null {
	const t = TIMES[level.id];
	if (!t) return null;
	return {
		BRONZE: tidy(t.echo.ms * LEVEL.BRONZE),
		SILVER: tidy(t.echo.ms * LEVEL.SILVER),
		GOLD: tidy(t.echo.ms * LEVEL.GOLD),
		REDLINE: Math.min(tidy(t.red.ms * HUMAN), t.echo.ms),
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
