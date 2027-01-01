import { LEVELS, SERIES, firstOf } from '../levels/index.ts';

/** A screen that has an address. The server has a page for each, and the game opens where that page says. */
export interface Place {
	/** At `play` a level or a series is run, paused or just finished. So it is at `race`, against a run that was shared. */
	at: 'title' | 'series' | 'play' | 'board' | 'settings' | 'race';
	/** Which series it is about, and which level: none if it is about all of them, as one run. */
	series?: number;
	level?: number;
	/** The row that is selected there. It is not part of the address. */
	row?: number;
	/** At `race`: which shared run, and whose. */
	code?: string;
	name?: string;
}

/** All but the races: title, settings, and those of each series and each level. */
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

export function pathOf({ at, series, level, code }: Place): string {
	if (at === 'race') return `/race/${code}`;
	if (at === 'settings') return '/settings';
	if (series === undefined) return '/';
	if (level !== undefined) return `/play/${LEVELS[level].id}${at === 'board' ? '/board' : ''}`;
	return `/series/${SERIES[series].id}${at === 'board' ? '/board' : at === 'play' ? '/run' : ''}`;
}

/** What a tab, a bookmark or the history calls it. */
export function titleOf(place: Place): string {
	const { at, series, level, name } = place;
	if (at === 'settings') return 'SETTINGS / REDLINE';
	if (series === undefined) return 'REDLINE';
	const how = at === 'board' ? ' BOARD' : at === 'play' && level === undefined ? ' RUN' : '';
	return `${at === 'race' ? `RACE ${name} ON ` : ''}${courseAt(place)}${how} / REDLINE`;
}

/** The level or the series it is about, with its number. */
export const courseAt = ({ series = 0, level }: Place) =>
	level === undefined ? `SERIES ${series + 1} ${SERIES[series].name}` : `${two(level)} ${LEVELS[level].name}`;
const two = (i: number) => String(i + 1).padStart(2, '0');

const byPath = new Map(PLACES.map(p => [pathOf(p), p]));
/** The place behind an address, or the title. Whose run is raced is for the page to say. */
export function placeAt(path: string): Place {
	const [, code] = /^\/race\/([^/]+)\/?$/.exec(path) ?? [];
	return code ? { at: 'race', code } : (byPath.get(path.replace(/(.)\/$/, '$1')) ?? { at: 'title' });
}

/** Where a board's level or series is run. Undefined if there is no such board any more. */
export const runOf = (board: string) => byBoard.get(board);
const byBoard = new Map(
	PLACES.filter(p => p.at === 'play').map(p => [
		p.level === undefined ? `series:${SERIES[p.series!].id}` : LEVELS[p.level].id,
		p,
	]),
);
