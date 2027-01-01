import { pathOf, runOf } from '../../src/game/places.ts';
import { clock } from '../../src/game/settings.ts';
import { LEVELS, SERIES } from '../../src/levels/index.ts';

/** What the public pages say of boards, runners and times. */

/** The board at an address: wire, or series/air. */
export const boardAt = (on: readonly string[]) => on.join(':');

/** Where the run that somebody has on a board can be raced. */
export const racePage = (board: string, runner: string) => pathOf({ ...runOf(board)!, at: 'race', runner });

export function about(board: string) {
	const { series = 0, level } = runOf(board)!;
	const { name, tagline } = level === undefined ? SERIES[series] : LEVELS[level];
	return {
		name,
		tagline,
		/** As a level has one in the game: 01. S1 for all of a series. */
		number: level === undefined ? `S${series + 1}` : String(level + 1).padStart(2, '0'),
		/** The levels of a series run. */
		parts: level === undefined ? SERIES[series].levels : [],
		series,
		level,
	};
}

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}S`}`;
export const runners = (n: number) => count(n, 'RUNNER');
export const boards = (n: number) => count(n, 'BOARD');

/** What a series run took in each level, in a line. It is a short one, so no minutes where there are none. */
export const splitsIn = (splits: readonly number[]) => splits.map(ms => clock(ms).replace(/^0:/, '')).join(' / ');

/** How wide a name is, in letters: a W takes the place of more than one. It sets its own size by that, so that it fits. */
export const lettersOf = (name: string) => ({ '--letters': name.replaceAll(/[WM]/g, '$&.').length }) as object;
