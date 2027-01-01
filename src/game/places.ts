import { LEVELS, SERIES, firstOf } from '../levels/index.ts';

/** A screen that has an address. The server has a page for each, and the game opens where that page says. */
export interface Place {
	/** At `play` a level or a series is run, paused or just finished. */
	at: 'title' | 'series' | 'play' | 'board' | 'settings';
	/** Which series it is about, and which level: none if it is about all of them, as one run. */
	series?: number;
	level?: number;
	/** The row that is selected there. It is not part of the address. */
	row?: number;
}

/** All of them: title, settings, and those of each series and each level. */
export const PLACES: readonly Place[] = [
	{ at: 'title' },
	{ at: 'settings' },
	...SERIES.flatMap(({ levels }, series) => [
		{ at: 'series' as const, series },
		...[undefined, ...levels.map((_, i) => firstOf(series) + i)].flatMap(level => [
			{ at: 'play' as const, series, level },
			{ at: 'board' as const, series, level },
		]),
	]),
];

export function pathOf({ at, series, level }: Place): string {
	if (at === 'settings') return '/settings';
	if (series === undefined) return '/';
	if (level !== undefined) return `/play/${LEVELS[level].id}${at === 'board' ? '/board' : ''}`;
	return `/series/${SERIES[series].id}${at === 'board' ? '/board' : at === 'play' ? '/run' : ''}`;
}

/** What a tab, a bookmark or the history calls it. */
export function titleOf({ at, series, level }: Place): string {
	if (at === 'settings') return 'SETTINGS / REDLINE';
	if (series === undefined) return 'REDLINE';
	const { name } = level === undefined ? SERIES[series] : LEVELS[level];
	const what = level === undefined ? `SERIES ${series + 1} ${name}` : `${String(level + 1).padStart(2, '0')} ${name}`;
	const how = at === 'board' ? ' BOARD' : at === 'play' && level === undefined ? ' RUN' : '';
	return `${what}${how} / REDLINE`;
}

const byPath = new Map(PLACES.map(p => [pathOf(p), p]));
/** The place behind an address, or the title. */
export const placeAt = (path: string): Place => byPath.get(path.replace(/(.)\/$/, '$1')) ?? { at: 'title' };
