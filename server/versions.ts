import { LEVELS, type LevelInfo, SERIES } from '../src/levels/index.ts';
import { revOf, revOfAll } from '../src/sim/verify.ts';

/** What there is to be the best at, and the version of it that counts. */
export const BOARDS = new Map<string, { rev: string; levels: readonly LevelInfo[] }>([
	...LEVELS.map(l => [l.id, { rev: revOf(l), levels: [l] }] as const),
	...SERIES.map(s => [`series:${s.id}`, { rev: revOfAll(s.levels), levels: s.levels }] as const),
]);
export const boardNames = () => [...BOARDS.keys()];
/** What the store calls the present version of a board. */
export const boardKey = (board: string) => `${board}:${BOARDS.get(board)?.rev}`;

/** The same read the other way round. Null for an older version, or if there is no such board any more. */
export function boardAt(on: string) {
	const at = on.lastIndexOf(':');
	const [board, rev] = [on.slice(0, at), on.slice(at + 1)];
	return BOARDS.get(board)?.rev === rev ? { board, rev } : null;
}
