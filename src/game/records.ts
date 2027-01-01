import { LEVELS, SERIES } from '../levels/index.ts';
import { type Medal, goalsOf, goalsOfSeries, medalFor } from '../levels/medals.ts';
import { revOf, revOfAll } from '../sim/verify.ts';
import { runOf } from './places.ts';
import { save, settings } from './settings.ts';

/**
 * The player's best times and the tapes that prove them, kept in the browser. A record belongs to a board: a level's id,
 * or `series:<id>` for five levels run as one. When a level changes, what was run on it before no longer counts.
 */
export interface RecordOf {
	/** Milliseconds. */
	ms: number;
	/** The version of the level it was run on: see revOf(). */
	rev: string;
	/** What each level of a series run took. */
	splits?: number[];
	/** The server has judged it. */
	sent?: boolean;
	/** It was run through somebody's link while the series was not open. So the level does not count as finished. */
	visit?: boolean;
}

/** Levels finished in a series before the next series opens. */
export const TO_OPEN = 3;

const KEY = 'redline.records';
const tapeKey = (board: string) => `redline.tape.${board}`;
let records: Record<string, RecordOf> = {};
/** The version of each record in the browser when this page last read or wrote it. */
const seen = new Map<string, string>();
/** The tapes of best runs from this visit: a private window has nowhere to keep them, and they can be sent all the same. */
const fresh = new Map<string, Tapes>();
interface Tapes {
	rev: string;
	ms: number;
	tapes: string[];
}

export const seriesBoard = (series: number) => `series:${SERIES[series].id}`;
const revs = new Map<string, () => string>([
	...LEVELS.map(l => [l.id, () => revOf(l)] as const),
	...SERIES.map((s, i) => [seriesBoard(i), () => revOfAll(s.levels)] as const),
]);
/** The version of the level or series behind a board, or '' if there is no such board. */
export const revOfBoard = (board: string) => revs.get(board)?.() ?? '';

/** All that is kept, also of boards that only a newer version of this page knows. */
function read(): Record<string, RecordOf> {
	try {
		return (JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}) as Record<string, RecordOf>;
	} catch {
		// a private window or a damaged save: start fresh
		return {};
	}
}

export function loadRecords() {
	records = Object.fromEntries(Object.entries(read()).filter(([b, r]) => revs.has(b) && r?.ms > 0));
	for (const [board, { rev }] of Object.entries(records)) seen.set(board, rev);
	const finished = Object.keys(records).filter(b => !records[b].visit);
	settings.finished = [...new Set([...settings.finished, ...finished])];
}

/** The best run on a board, if it was run on the level as it is now. */
export function record(board: string): RecordOf | null {
	const r = records[board];
	return r && r.rev === revOfBoard(board) ? r : null;
}

/** Keep a run if it is the best so far. True if it is. */
export function keep(board: string, ms: number, tapes: readonly Uint8Array[], splits?: number[]): boolean {
	const old = record(board);
	if (old && old.ms <= ms) return false;
	const visit = !isOpen(runOf(board)!.series!);
	const mine: RecordOf = { ms, rev: revOfBoard(board), ...(splits && { splits }), ...(visit && { visit }) };
	records[board] = mine;
	const proof: Tapes = { rev: mine.rev, ms, tapes: tapes.map(toText) };
	fresh.set(board, proof);
	if (!save.enabled) return true;
	// another tab may have written since this one read
	const kept = read();
	const theirs = kept[board];
	if (theirs && theirs.rev === mine.rev && theirs.ms <= ms) return true;
	// a newer version of this page has been here: what this one makes only counts until it is closed
	if (theirs && theirs.rev !== mine.rev && theirs.rev !== seen.get(board)) return true;
	try {
		// the tape first, since a time without its proof is worth nothing: without room for both, the old ones stay
		const before = localStorage.getItem(tapeKey(board));
		localStorage.setItem(tapeKey(board), JSON.stringify(proof));
		try {
			localStorage.setItem(KEY, JSON.stringify({ ...kept, [board]: mine }));
			seen.set(board, mine.rev);
		} catch {
			if (before === null) localStorage.removeItem(tapeKey(board));
			else localStorage.setItem(tapeKey(board), before);
		}
	} catch {
		// no room: the time counts until the page is closed
	}
	return true;
}

/** The server has seen the best run on a board, unless a better one has come since. */
export function markSent(board: string, ms: number) {
	const best = record(board);
	if (!best || best.ms !== ms) return;
	best.sent = true;
	if (!save.enabled) return;
	try {
		const kept = read();
		if (kept[board]?.ms === ms && kept[board].rev === best.rev)
			localStorage.setItem(KEY, JSON.stringify({ ...kept, [board]: best }));
	} catch {
		// it is sent once more, which does no harm
	}
}

/** The server knows nothing of this player any more: if they come back, their best runs are to be sent again. */
export function forgetSent() {
	for (const r of Object.values(records)) delete r.sent;
	try {
		const kept = read();
		for (const r of Object.values(kept)) delete r?.sent;
		localStorage.setItem(KEY, JSON.stringify(kept));
	} catch {
		// for this visit only
	}
}

/** Boards with a best run that the server has not seen. */
export const unsent = () => Object.keys(records).filter(b => record(b) && !record(b)!.sent);

/** The tapes of the best run on a board, one per level, or null. */
export function tapesOf(board: string): Uint8Array[] | null {
	const best = record(board);
	const fits = (t: Tapes | null | undefined) => !!t && !!best && t.rev === best.rev && t.ms === best.ms;
	try {
		let kept = fresh.get(board);
		if (!fits(kept)) kept = JSON.parse(localStorage.getItem(tapeKey(board)) ?? 'null') as Tapes;
		return fits(kept) ? kept!.tapes.map(fromText) : null;
	} catch {
		return null;
	}
}

export const medalOfLevel = (index: number): Medal | null =>
	medalFor(record(LEVELS[index].id)?.ms ?? 0, goalsOf(LEVELS[index]));
export const medalOfSeries = (series: number): Medal | null =>
	medalFor(record(seriesBoard(series))?.ms ?? 0, goalsOfSeries(SERIES[series]));

/** All that was ever run on this level was through a link. For a series run there is no such thing as finished. */
export const isVisit = ({ board, parts }: { board: string; parts?: unknown }): boolean =>
	!parts && !!record(board)?.visit && !settings.finished.includes(board);

/** Levels of a series that have been finished at all, whatever has become of the time. */
export const finishedIn = (series: number) =>
	SERIES[series].levels.filter(l => settings.finished.includes(l.id)).length;

/** A series opens when enough of the one before it is finished. All of its levels are open then. */
export const isOpen = (series: number): boolean =>
	settings.allOpen ||
	series === 0 ||
	finishedIn(series) > 0 ||
	SERIES[series].levels.some(l => settings.opened.includes(l.id)) ||
	(isOpen(series - 1) && finishedIn(series - 1) >= TO_OPEN);

export function toText(bytes: Uint8Array): string {
	let text = '';
	for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
	return btoa(text);
}

export const fromText = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));
