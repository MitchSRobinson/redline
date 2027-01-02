import { LEVELS, SERIES, firstOf } from '../levels/index.ts';

/** A screen that has an address. The server has a page for each, and the game opens where that page says. */
export interface Place {
	/** At `play` a level or a series is run, paused or just finished. So it is at `race`, against somebody's run. */
	at: 'title' | 'series' | 'play' | 'board' | 'settings' | 'name' | 'race';
	/** Which series it is about, and which level: none if it is about all of them, as one run. */
	series?: number;
	level?: number;
	/** The row that is selected there. It is not part of the address. */
	row?: number;
	/** At `race`: which shared run, or else whose run on the board, and what they are called. */
	code?: string;
	runner?: string;
	name?: string;
}

/** All but the races: title, settings, the name of a new account, and those of each series and each level. */
export const PLACES: readonly Place[] = [
	{ at: 'title' },
	{ at: 'settings' },
	{ at: 'name' },
	...SERIES.flatMap(({ levels }, series) => [
		{ at: 'series' as const, series },
		...[undefined, ...levels.map((_, i) => firstOf(series) + i)].flatMap(level => [
			{ at: 'play' as const, series, level },
			{ at: 'board' as const, series, level },
		]),
	]),
];

export function pathOf({ at, series, level, code, runner }: Place): string {
	if (code) return `/race/${code}`;
	if (at === 'settings' || at === 'name') return `/${at}`;
	if (series === undefined) return '/';
	const more = at === 'board' ? '/board' : at === 'race' ? `/vs/${runner}` : '';
	if (level !== undefined) return `/play/${LEVELS[level].id}${more}`;
	return `/series/${SERIES[series].id}${at === 'play' ? '/run' : more}`;
}

/** What a tab, a bookmark or the history calls it. */
export function titleOf(place: Place): string {
	const { at, series, level, name } = place;
	if (at === 'settings') return 'SETTINGS / REDLINE';
	if (at === 'name') return 'YOUR NAME / REDLINE';
	if (series === undefined) return 'REDLINE';
	const how = at === 'board' ? ' BOARD' : at === 'play' && level === undefined ? ' RUN' : '';
	return `${at === 'race' && name ? `RACE ${name} ON ` : ''}${courseAt(place)}${how} / REDLINE`;
}

/** The level or the series it is about, with its number. */
export const courseAt = ({ series = 0, level }: Place) =>
	level === undefined ? `SERIES ${series + 1} ${SERIES[series].name}` : `${two(level)} ${LEVELS[level].name}`;
const two = (i: number) => String(i + 1).padStart(2, '0');

const byPath = new Map(PLACES.map(p => [pathOf(p), p]));
/** The place behind an address, or the title. Whose run is raced is for the page to say. */
export function placeAt(path: string): Place {
	const [, code] = /^\/race\/([^/]+)\/?$/.exec(path) ?? [];
	if (code) return { at: 'race', code };
	const [, what, id, runner] = /^\/(play|series)\/([^/]+)\/vs\/([^/]+)\/?$/.exec(path) ?? [];
	const on = what && runOf(what === 'play' ? id : `series:${id}`);
	if (on) return { ...on, at: 'race', runner };
	return byPath.get(path.replace(/(.)\/$/, '$1')) ?? { at: 'title' };
}

/** Where a board's level or series is run. Undefined if there is no such board any more. */
export const runOf = (board: string) => byBoard.get(board);
/** Every board there is: those of a series, and then those of its levels. */
export const boardList = (): string[] => [...byBoard.keys()];
const byBoard = new Map(
	PLACES.filter(p => p.at === 'play').map(p => [
		p.level === undefined ? `series:${SERIES[p.series!].id}` : LEVELS[p.level].id,
		p,
	]),
);
