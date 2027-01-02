import { LEVELS, SERIES } from '../levels/index.ts';
import { type Medal, goalsOf, goalsOfSeries, medalFor } from '../levels/medals.ts';
import { revOf, revOfAll } from '../sim/verify.ts';
import { runOf } from './places.ts';
import type { Account } from './api.ts';
import { catchUp, save, settings, told } from './settings.ts';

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
	/** It was run in another browser, and the board has its ghost: see needMine() in runs.ts. */
	ghost?: boolean;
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
	fresh.clear();
	seen.clear();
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
	// whose browser it is may have changed in another tab
	catchUp();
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
	write(board, { ...kept, [board]: mine }, proof);
	return true;
}

/** Store a run. The tape first, since a time without its proof is worth nothing: without room for both, the old ones stay. */
function write(board: string, all: Record<string, RecordOf>, proof: Tapes) {
	try {
		const before = localStorage.getItem(tapeKey(board));
		localStorage.setItem(tapeKey(board), JSON.stringify(proof));
		try {
			localStorage.setItem(KEY, JSON.stringify(all));
			seen.set(board, all[board].rev);
		} catch {
			if (before === null) localStorage.removeItem(tapeKey(board));
			else localStorage.setItem(tapeKey(board), before);
		}
	} catch {
		// no room: the time counts until the page is closed
	}
}

/**
 * What the boards have of somebody who is signed in. What was run in another browser is a record here as well, without a
 * tape. What was run here and is better stays, and is sent if it has not been. `all` is for somebody who has just signed in:
 * what they have here may be from before they deleted another account, and then the server does not know of it any more.
 */
export function adoptBests(bests: Account['bests'], all: boolean) {
	const kept = save.enabled ? read() : {};
	let changed = false;
	for (const [board, mine] of Object.entries(all ? records : {})) {
		if (!mine.sent || bests.some(b => b.board === board && b.ms <= mine.ms)) continue;
		unsend(board, mine, kept);
		changed = true;
	}
	for (const { board, rev, ms, splits, tape } of bests) {
		if (rev !== revOfBoard(board)) continue;
		const mine = record(board);
		const stored = kept[board];
		// another tab may have run better since this one read, or a newer version of this page have been here
		if (stored && (stored.rev === rev ? stored.ms < ms : stored.rev !== seen.get(board))) continue;
		if (mine && (mine.ms < ms || (mine.ms === ms && mine.sent))) continue;
		if (mine?.ms === ms) mine.sent = true;
		else {
			// what does not count as finished was only visited
			const visit = !board.startsWith('series:') && !settings.finished.includes(board);
			const ghost = tape && { ghost: true };
			records[board] = { ms, rev, ...(splits && { splits }), sent: true, ...ghost, ...(visit && { visit }) };
		}
		kept[board] = records[board];
		changed = true;
	}
	if (!changed || !save.enabled) return;
	try {
		localStorage.setItem(KEY, JSON.stringify(kept));
	} catch {
		// no room: they come again the next time
	}
}

/** The tapes of a best run that was run in another browser, from its board. Null if the board has them no longer. */
export function keepTapes(board: string, ms: number, tapes: readonly Uint8Array[] | null) {
	const mine = record(board);
	if (mine?.ms !== ms) return;
	delete mine.ghost;
	const proof = tapes && { rev: mine.rev, ms, tapes: tapes.map(toText) };
	if (proof) fresh.set(board, proof);
	const kept = read();
	if (proof && save.enabled && kept[board]?.ms === ms) write(board, { ...kept, [board]: mine }, proof);
}

const mineOnly = (key: string) => key === KEY || key.startsWith(tapeKey(''));
const aside = (whose: string) => `redline.away.${whose}.`;
const move = (from: string, to: string) => {
	const text = localStorage.getItem(from);
	if (text === null) return;
	// not both at once: there may be no room for that
	localStorage.removeItem(from);
	try {
		localStorage.setItem(to, text);
	} catch (e) {
		localStorage.setItem(from, text);
		throw e;
	}
};

/** Put the records and ghosts of an account away, for when it signs in here again. All of them, or it throws. */
export function putAway(whose: string) {
	const moved: string[] = [];
	try {
		for (const key of Object.keys(localStorage).filter(mineOnly)) {
			move(key, aside(whose) + key);
			moved.push(key);
		}
	} catch (e) {
		for (const key of moved) move(aside(whose) + key, key);
		throw e;
	}
}

/** Have them back. Where something better has been run here since, that stays. */
export function takeBack(whose: string) {
	const from = aside(whose);
	try {
		const kept = read();
		const away = (JSON.parse(localStorage.getItem(from + KEY) ?? 'null') ?? {}) as Record<string, RecordOf>;
		for (const [board, r] of Object.entries(away)) {
			const mine = kept[board];
			if (mine?.rev === r.rev ? mine.ms <= r.ms : mine?.rev === revOfBoard(board)) continue;
			localStorage.removeItem(tapeKey(board));
			move(from + tapeKey(board), tapeKey(board));
			localStorage.setItem(KEY, JSON.stringify(Object.assign(kept, { [board]: r })));
		}
		for (const key of Object.keys(localStorage)) if (key.startsWith(from)) localStorage.removeItem(key);
	} catch {
		// no room for the rest: it stays where it is
	}
	loadRecords();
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

/**
 * The boards do not have this run any more, so it is to be sent again. If it was run in another browser only that one can,
 * and here the time goes: it would keep every slower run from the boards.
 */
function unsend(board: string, mine: RecordOf, kept: Record<string, RecordOf>) {
	const ours = kept[board]?.ms === mine.ms;
	// what never was on a board can only be from here
	const elsewhere = mine.sent && record(board) && !tapesOf(board);
	delete mine.sent;
	if (ours) kept[board] = mine;
	if (!elsewhere) return;
	delete records[board];
	if (ours) delete kept[board];
}

/** The server knows nothing of this player any more: if they come back, their best runs are to be sent again. */
export function forgetSent() {
	const kept = read();
	for (const r of Object.values(kept)) delete r?.sent;
	for (const [board, mine] of Object.entries(records)) unsend(board, mine, kept);
	try {
		localStorage.setItem(KEY, JSON.stringify(kept));
	} catch {
		// for this visit only
	}
}

told.swapped.push(loadRecords);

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
