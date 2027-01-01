import { LEVELS, SERIES, firstOf, levelId } from '../levels/index.ts';
import { TIMES } from '../levels/times.ts';
import type { LevelInfo } from '../levels/series.ts';
import { Run } from '../sim/run.ts';
import { playSeries } from '../sim/verify.ts';
import type { RaceSent, Row } from './api.ts';
import { get } from './get.ts';
import { type Standings, boardOf, myId, myTapes, tapesBehind } from './online.ts';
import { type Place, runOf } from './places.ts';
import { fromText, keepTapes, record, revOfBoard, seriesBoard, tapesOf } from './records.ts';
import { save, settings } from './settings.ts';

/**
 * Whom you race. The echo and the fastest run we know of ship with the game (public/ghosts). Your own best, the record
 * and anyone else on a board are tapes, played back here.
 */

/** Someone to race on a level: the ghost you see, and when it got where. */
export interface Rival {
	/** BEST, ECHO, REDLINE, RECORD, or what a runner is called. */
	name: string;
	/** Milliseconds, the official time and at each checkpoint: -1 for one they never passed. */
	ms: number;
	checks: readonly number[];
	run: Run;
}

/** Fetch each file once, unless it failed. */
function fetched(name: (id: string) => string) {
	const runs = new Map<number, Promise<Run>>();
	return (level: number): Promise<Run> => {
		let run = runs.get(level);
		if (!run) {
			run = get(`/ghosts/${name(levelId(level))}`)
				.then(b => new Run(new Float32Array(b)))
				.catch(error => {
					console.warn('playing without a ghost:', error);
					runs.delete(level);
					return new Run();
				});
			runs.set(level, run);
		}
		return run;
	};
}

/**
 * The echo, the clean run of a level: the film behind the menu, the line on Q, and the ghost until there is a better one.
 * If it cannot be fetched the run is empty, and the level can be played all the same.
 */
export const ghost = fetched(id => `${id}.run`);
const fetchRed = fetched(id => `${id}.red.run`);

/** The fastest runs we know of, and somebody from the board, of the levels where somebody asked for them. */
const reds = new Map<number, Run>();
const tops = new Map<number, { name: string; ms: number; tapes: Uint8Array[] }>();

export function echoOf(level: number, run: Run): Rival {
	const { ms, checks } = TIMES[levelId(level)]?.echo ?? { ms: 0, checks: [] };
	return { name: 'ECHO', ms, checks, run };
}

function redOf(level: number): Rival | null {
	const run = reds.get(level);
	const times = TIMES[levelId(level)]?.red;
	return run && times ? { name: 'REDLINE', ...times, run } : null;
}

/** Tapes played back, by what is on them. It takes some milliseconds each, so the last few are kept. */
const played = new Map<string, Rival[] | null>();
const KEPT = 8;

/** Seconds that the start of a series run waits for somebody from the boards. */
const WAIT = 1.5;

/** Whom to race in a series run, level by level, as the settings have it. Null for the echo of each. */
export async function seriesRivals(series: number): Promise<Rival[] | null> {
	const { ghost } = settings;
	if (ghost === 'echo') return null;
	if (ghost === 'red') return redsOf(series);
	const board = seriesBoard(series);
	const late = new Promise<null>(done => setTimeout(done, WAIT * 1000, null));
	if (ghost === 'record') {
		const top = save.enabled && (await Promise.race([someoneOn(board, rows => rows[0]), late]));
		return top || bestOfSeries(series);
	}
	const mine = record(board)?.ms;
	const own = async () => {
		if (mine) await Promise.race([needMine(board), late]);
		return bestOfSeries(series);
	};
	if (ghost !== 'auto' || !mine) return own();
	// the nearest one ahead, as on a level
	const total = (who: 'echo' | 'red') =>
		SERIES[series].levels.reduce((n, l) => n + (TIMES[l.id]?.[who].ms ?? Infinity), 0);
	const known = faster(mine, [
		{ ms: total('echo'), get: () => null },
		{ ms: total('red'), get: () => redsOf(series) },
	])[0];
	const nearer = (rows: readonly Placed[]) =>
		faster(
			mine,
			rows.filter(r => r.tape && r.ms >= (known?.ms ?? 0)),
		)[0];
	const someone = save.enabled && (await Promise.race([someoneOn(board, nearer), late]));
	return someone || (known ? known.get() : own());
}

/** The fastest runs we know of, of all the levels of a series. */
async function redsOf(series: number): Promise<Rival[] | null> {
	const levels = SERIES[series].levels.map((_, i) => firstOf(series) + i);
	await Promise.all(levels.map(needRed));
	const all = levels.map(redOf);
	return all.every(r => r !== null) ? all : null;
}

/** The player's best run may have been run in another browser: then its ghost comes from the board. */
async function needMine(board: string) {
	const mine = record(board);
	if (!save.enabled || !mine?.ghost || tapesOf(board)) return;
	const tapes = await myTapes(board, mine.ms);
	if (tapes) keepTapes(board, mine.ms, tapes === 'none' ? null : tapes);
}

type Placed = Standings['rows'][number];
/** The first row, unless the server knows of somebody ahead who is not on this board yet. */
const isRecord = (row: Placed, rows: readonly Placed[]) => row === rows[0] && (row.rank ?? 1) === 1;

async function someoneOn(
	board: string,
	choose: (rows: readonly Placed[]) => Placed | undefined,
): Promise<Rival[] | null> {
	const rows = (await boardOf(board))?.rows ?? [];
	const row = choose(rows);
	return row?.tape ? behind(board, isRecord(row, rows) ? { ...row, name: RECORD } : row) : null;
}

/** Fetch the fastest run we know of, if it is not here yet. */
async function needRed(level: number) {
	const run = await fetchRed(level);
	if (run.count) reds.set(level, run);
}

/** Someone's runs of some levels, one after the other. Null if the tapes do not work, or there are none. */
function play(key: string, name: string, levels: readonly LevelInfo[], tapes: () => Uint8Array[] | null) {
	const known = played.get(key);
	if (known !== undefined) return known;
	const from = tapes();
	// they may still come
	if (!from) return null;
	const runs = playSeries(levels, from)?.runs;
	const rivals = runs?.map(r => ({ name, ms: r.ms, checks: r.checks, run: new Run(r.recording) })) ?? null;
	played.set(key, rivals);
	for (const old of played.keys()) if (played.size > KEPT) played.delete(old);
	return rivals;
}

/** The player's best run of a level, or null. */
export function best(level: number): Rival | null {
	const { id } = LEVELS[level];
	const mine = record(id);
	return mine && (play(`${id} ${mine.rev} ${mine.ms}`, 'BEST', [LEVELS[level]], () => tapesOf(id))?.[0] ?? null);
}

/** The player's best run of a series, level by level, or null. */
export function bestOfSeries(series: number): Rival[] | null {
	const board = seriesBoard(series);
	const mine = record(board);
	return mine && play(`${board} ${mine.rev} ${mine.ms}`, 'BEST', SERIES[series].levels, () => tapesOf(board));
}

/** The levels behind a board. */
function levelsOf(board: string): readonly LevelInfo[] {
	const { series, level } = runOf(board)!;
	return level === undefined ? SERIES[series!].levels : [LEVELS[level]];
}
/** What a result says of whom you raced: YOU BEAT YOURSELF. */
const called = ({ id, name }: { id: string; name: string }) => (id === myId() ? 'YOURSELF' : name);

/** Whoever is behind a row of a board, level by level. Null if their tapes cannot be had. */
export async function behind(board: string, row: Row): Promise<Rival[] | null> {
	const tapes = await tapesBehind(board, row);
	return tapes && play(`${board} ${row.id} ${row.ms}`, called(row), levelsOf(board), () => tapes);
}

/** A run of somebody's that has an address, for a race against it. */
export interface Challenge {
	/** Its address, and the level or series it is about. */
	place: Place;
	/** Its runner, level by level. Null if it cannot be raced: it left no ghost, or the level has changed since. */
	rivals: Rival[] | null;
}

/**
 * The run that this page was made for: it is in the page, so that nothing has to be asked for. Null if it was shared and is
 * gone, and undefined on a page that is about something else.
 */
export function challenge(): Challenge | null | undefined {
	const text = document.getElementById('race')?.textContent;
	const run = text && (JSON.parse(text) as RaceSent | null);
	if (!run) return text ? null : undefined;
	const { code, board, id, name, ms, tapes } = run;
	const place: Place = { ...runOf(board), at: 'race', name, ...(code ? { code } : { runner: id }) };
	const works = tapes.length > 0 && run.rev === revOfBoard(board);
	const key = `${board} ${code ?? `${id} ${ms}`}`;
	return { place, rivals: works ? play(key, called(run), levelsOf(board), () => tapes.map(fromText)) : null };
}

function topOf(level: number): Rival | null {
	const top = tops.get(level);
	return top
		? (play(`${levelId(level)} ${top.name} ${top.ms}`, top.name, [LEVELS[level]], () => top.tapes)?.[0] ?? null)
		: null;
}

/** The first on a board, whoever that is. */
const RECORD = 'RECORD';

/** Those who are faster than `ms`, the slowest first. */
const faster = <T extends { ms: number }>(ms: number, all: readonly (T | null | undefined)[]) =>
	all.filter((r): r is T => !!r && r.ms > 0 && r.ms < ms).sort((a, b) => b.ms - a.ms);

/** Whom to race on a level, as the settings have it, among those who are here by now. See invite(). */
export function rivalOn(level: number, run: Run): Rival {
	const echo = echoOf(level, run);
	const { ghost } = settings;
	if (ghost === 'echo') return echo;
	if (ghost === 'red') return redOf(level) ?? echo;
	if (ghost === 'best') return best(level) ?? echo;
	const top = topOf(level);
	if (ghost === 'record' && top?.name === RECORD) return top;
	// the nearest one ahead of you: there is always someone within reach
	const mine = record(levelId(level));
	if (!mine) return echo;
	return faster(mine.ms, [echo, redOf(level), top])[0] ?? best(level) ?? echo;
}

/**
 * Fetch whom the settings ask for. What comes with the game is worth waiting for. The record is not: it is there when it
 * is there, for the next attempt.
 */
export async function invite(level: number): Promise<void> {
	const { ghost } = settings;
	const id = levelId(level);
	const mine = record(id)?.ms ?? 0;
	const { echo, red } = TIMES[id] ?? {};
	const auto = ghost === 'auto' && mine > 0;
	// not while a script drives the game: the boards are not for it
	if (save.enabled && (ghost === 'record' || (auto && settings.online))) void inviteTop(level);
	const nearest = faster(mine, [echo, red])[0];
	if (ghost === 'red' || (auto && nearest === red)) await needRed(level);
	if (mine && (ghost === 'best' || (auto && !nearest)))
		await Promise.race([needMine(id), new Promise(done => setTimeout(done, WAIT * 1000))]);
}

/** The first on the board, or for AUTO the nearest one there who is faster than the player. */
async function inviteTop(level: number) {
	const id = levelId(level);
	const rows = (await boardOf(id))?.rows ?? [];
	let row: Placed | undefined = rows[0];
	if (settings.ghost === 'auto') {
		const mine = record(id)?.ms ?? 0;
		const { echo, red } = TIMES[id] ?? {};
		row = faster(
			mine,
			rows.filter(r => r.tape),
		)[0];
		// no need for a tape that nobody would race
		if (row && faster<{ ms: number }>(mine, [echo, red, row])[0] !== row) return;
	}
	if (!row?.tape) return;
	const name = isRecord(row, rows) ? RECORD : row.name;
	const had = tops.get(level);
	if (had?.ms === row.ms && had.name === name) return;
	const tapes = await tapesBehind(id, row);
	if (tapes) tops.set(level, { name, ms: row.ms, tapes });
}
