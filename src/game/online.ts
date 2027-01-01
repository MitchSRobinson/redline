import type {
	Board,
	ForgetSent,
	NameKept,
	NameSent,
	Rank,
	Refusal,
	Row,
	RunJudged,
	RunSent,
	RunShared,
	TapeSent,
} from './api.ts';
import { forgetSent, fromText, markSent, record, revOfBoard, tapesOf, toText, unsent } from './records.ts';
import { catchUp, save, settings, storeSettings } from './settings.ts';

/**
 * The boards. The game plays the same without them: whatever goes wrong here is an answer, never an error, and a best
 * run that could not be sent waits in the records until it can.
 */

/** What came of sending a run. waiting: no connection, so it is sent next time. off: the player wants none of this. */
export type Standing =
	| { state: 'sending' }
	/** first: this runner has not been told yet what they are called on the boards. */
	| { state: 'judged'; judged: RunJudged; first?: boolean }
	| { state: 'refused'; error: Refusal['error'] }
	| { state: 'waiting' }
	| { state: 'off' }
	/** Not a best, so there was nothing to send. */
	| { state: 'slower' };

/** Seconds that a board is shown again without asking. */
const KEEP = 20;
/** Milliseconds that the edge may go on showing a board from before a run: see FOR_A_MOMENT in server/handler.ts. */
const BEHIND = 370_000;
const PATIENCE = 12_000;
/** The server keeps the tapes of so many. */
const TAPES = 50;
const KEY = 'redline.runner';

const boards = new Map<string, { at: number; board: Promise<Standings | null> }>();
interface Runner {
	token: string;
	id: string;
	/** The player has seen the name that goes with it. */
	met?: boolean;
}
let runner: Runner | null = null;
/** What the server said of this player's runs during this visit. The edge may show an older board for some minutes. */
const mine = new Map<string, { judged: RunJudged; splits?: number[]; at: number }>();
/** It is in the browser's storage. If it is no longer there, another tab has had it forgotten. */
let stored = false;
/** FORGET ME is on its way: nothing else may leave until it has been answered. */
let leaving = false;
/** Runs on their way. */
const sending = new Set<Promise<unknown>>();

/** What has been told to the server and not been answered yet. */
const telling = new Set<Promise<unknown>>();
/** Milliseconds that somebody who wants to go to another page waits for that. */
const NO_LONGER = 4000;

/** All that was sent has been answered, or it takes too long: what is left is sent the next time the game opens. */
export const settled = () =>
	Promise.race([Promise.allSettled([...sending, ...telling]), new Promise(done => setTimeout(done, NO_LONGER))]);

function ask<T>(path: string, body?: object): Promise<T | Refusal | null> {
	const answer = answerTo<T>(path, body);
	if (body) {
		telling.add(answer);
		void answer.finally(() => telling.delete(answer));
	}
	return answer;
}

async function answerTo<T>(path: string, body?: object): Promise<T | Refusal | null> {
	// OFF means that nothing is sent, not even a question. Except this one
	if ((!settings.online || leaving) && path !== 'forget') return null;
	try {
		const answer = await fetch(`/api/${path}`, {
			signal: AbortSignal.timeout(PATIENCE),
			...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
		});
		// a plain file server answers with a page
		if (!answer.headers.get('content-type')?.includes('json')) return null;
		return (await answer.json()) as T | Refusal;
	} catch {
		return null;
	}
}

const refused = (a: unknown): a is Refusal => typeof a === 'object' && a !== null && 'error' in a;
const about = (board: string, more: Record<string, string | number> = {}) =>
	new URLSearchParams({ b: board, rev: revOfBoard(board), ...more } as Record<string, string>).toString();

/** Who this browser is to the server. Made up the first time it is needed, and only once if two runs are sent at once. */
let making: Promise<Runner> | null = null;
async function me(): Promise<Runner> {
	const kept = keptRunner();
	if (kept) {
		stored = true;
		return (runner = kept);
	}
	if (forgotten()) runner = making = null;
	// one tab at a time, or two would become two runners, and the browser would only remember one
	return (making ??= navigator.locks ? navigator.locks.request(KEY, makeRunner) : makeRunner());
}

function keptRunner(): Runner | null {
	try {
		const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Runner | null;
		return kept?.token && kept.id ? kept : null;
	} catch {
		return null;
	}
}

const forgotten = () => stored && !keptRunner();

async function makeRunner(): Promise<Runner> {
	const theirs = keptRunner();
	stored = theirs !== null;
	if (theirs) return (runner = theirs);
	const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
	const token = hex(crypto.getRandomValues(new Uint8Array(32)));
	const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
	// the server makes the same id from the token: see server/
	runner = { token, id: hex(new Uint8Array(hash)).slice(0, 16) };
	keepRunner();
	return runner;
}

function keepRunner() {
	if (!save.enabled) return;
	try {
		localStorage.setItem(KEY, JSON.stringify(runner));
		stored = true;
	} catch {
		// a runner for this visit only
	}
}

/** A result has told the player their name on the boards, so the next one need not. */
export function introduced() {
	if (!runner || runner.met || forgotten()) return;
	runner.met = true;
	keepRunner();
}

/** The public id, or '' before the first run has been sent. */
export function myId(): string {
	return (runner ?? keptRunner())?.id ?? '';
}

/** The name on the boards. */
export const myName = () => settings.name || (myId() ? `RUNNER ${myId().slice(0, 4).toUpperCase()}` : 'RUNNER');

/** The first 100 of a board, or null if it cannot be had. */
export async function boardOf(board: string, fresh = false): Promise<Standings | null> {
	if (!settings.online) return null;
	const known = boards.get(board);
	if (known && !fresh && performance.now() - known.at < KEEP * 1000) return known.board;
	const got = ask<Board>(`board?${about(board)}`).then(a => (a && !refused(a) ? withMe(board, a) : null));
	boards.set(board, { at: performance.now(), board: got });
	void got.then(b => b ?? boards.delete(board));
	return got;
}

/** A board as it is shown. `rank` is set where that is not simply the place in the list. */
export interface Standings extends Board {
	rows: (Row & { rank?: number })[];
}

/** A board with the player on it where they belong, if it is from before their last run. */
function withMe(board: string, { total, rows: all }: Board): Standings {
	const a = { total, rows: all.map(r => (r.id === myId() ? { ...r, name: myName() } : r)) };
	const { judged, splits, at: since = 0 } = mine.get(board) ?? {};
	if (!judged || forgotten() || performance.now() - since > BEHIND) return a;
	const { id, best: ms, rank } = judged;
	const place = a.rows.findIndex(r => r.id === id && r.ms <= ms);
	// the board has this run and nobody less ahead of it than the server knew of: it is no older than the answer
	if (place >= 0 && (a.rows[place].ms < ms || place + 1 >= rank)) return a;
	const rows: Standings['rows'] = a.rows.filter(r => r.id !== id);
	// after those with the same time
	const at = place >= 0 ? place : rows.filter(r => r.ms <= ms).length;
	rows.splice(at, 0, { id, name: myName(), ms, ...(splits && { splits }), tape: rank <= TAPES });
	// others may be missing from it too: the server has said how many are ahead
	const missing = Math.max(rank - 1 - at, 0);
	for (let i = at; missing && i < rows.length; i++) rows[i] = { ...rows[i], rank: i + 1 + missing };
	return { total: Math.max(a.total, judged.total), rows: rows.slice(0, 100) };
}

/** Where this runner stands on a board. rank is 0 if they do not. Null if it cannot be had. */
export async function rankOn(board: string): Promise<Rank | null> {
	if (!myId()) return null;
	const a = await ask<Rank>(`rank?${about(board, { p: myId() })}`);
	return a && !refused(a) ? a : null;
}

/** The tapes behind a row of a board, one per level. */
export async function tapesBehind(board: string, row: Row): Promise<Uint8Array[] | null> {
	if (!row.tape) return null;
	const a = await ask<TapeSent>(`tape?${about(board, { p: row.id, ms: row.ms })}`);
	return a && !refused(a) ? a.tapes.map(fromText) : null;
}

/** Any number of runs may be on their way, from all the tabs, but none while a runner is being forgotten. */
const alone = <T>(mode: LockMode, what: () => Promise<T>): Promise<T> =>
	navigator.locks ? navigator.locks.request('redline.runs', { mode }, what) : what();

/** Something of this runner's leaves, unless they are being forgotten. */
function leave<T>(what: () => Promise<T>): Promise<T> {
	const run = alone('shared', what);
	sending.add(run);
	return run.finally(() => sending.delete(run));
}

/** Send the best run on a board, if it has not been sent. */
export const send = (board: string): Promise<Standing> => leave(() => deliver(board));

async function deliver(board: string): Promise<Standing> {
	catchUp();
	if (!settings.online || !save.enabled) return { state: 'off' };
	const best = record(board);
	const tapes = tapesOf(board);
	if (!best || !tapes || best.sent) return { state: 'slower' };
	const { token } = await me();
	// whoever this browser cannot remember could never be taken off the boards again
	if (!stored) return { state: 'off' };
	const run: RunSent = { token, name: settings.name, board, rev: best.rev, tapes: tapes.map(toText) };
	const a = await ask<RunJudged>('run', run);
	if (await tooLate(token)) return { state: 'off' };
	if (!a) return { state: 'waiting' };
	if (refused(a)) {
		// these will not change by asking again
		if (a.error === 'invalid' || a.error === 'copied') markSent(board, best.ms);
		return a.error === 'off' || a.error === 'busy' ? { state: 'waiting' } : { state: 'refused', error: a.error };
	}
	markSent(board, best.ms);
	mine.set(board, { judged: a, splits: best.splits, at: performance.now() });
	boards.delete(board);
	return { state: 'judged', judged: a, first: !runner?.met };
}

/** They were forgotten in another tab, while something of theirs was on its way: then that has to go as well. */
async function tooLate(token: string): Promise<boolean> {
	if (!forgotten()) return false;
	await ask('forget', { token } satisfies ForgetSent);
	return true;
}

/** Why a run has no link. silent: the player wants nothing sent. waiting: no connection. */
export type Unshared = Refusal['error'] | 'silent' | 'waiting';

/** Have the server keep a run, whatever it is worth, for whoever has its link. The code of that, or why there is none. */
export const share = (run: Pick<RunSent, 'board' | 'rev'> & { tapes: readonly Uint8Array[] }) =>
	leave(async (): Promise<{ code: string } | { error: Unshared }> => {
		catchUp();
		if (!settings.online) return { error: 'silent' };
		if (!save.enabled) return { error: 'off' };
		const { token } = await me();
		// as with the boards: it could never be taken back
		if (!stored) return { error: 'off' };
		const { board, rev, tapes } = run;
		const sent: RunSent = { token, name: settings.name, board, rev, tapes: tapes.map(toText) };
		const a = await ask<RunShared>('share', sent);
		if (await tooLate(token)) return { error: 'silent' };
		return a ?? { error: 'waiting' };
	});

/** Send every best run that is still waiting. Call when the game opens, and when the player turns ONLINE on. */
export async function sendAll() {
	for (const board of unsent()) {
		if (!settings.online) return;
		if ((await send(board)).state === 'waiting') return;
	}
}

/** Be called something else, everywhere. Null if there is no connection: it then goes along with the next run. */
export async function rename(name: string): Promise<NameKept | Refusal | null> {
	const { token } = await me();
	const a = await ask<NameKept>('name', { token, name } satisfies NameSent);
	if (refused(a) && a.error === 'name') return a;
	settings.name = name;
	boards.clear();
	return a;
}

/** Take this runner off every board. True if the server did. The records in the browser stay. */
export async function forgetMe(): Promise<boolean> {
	leaving = true;
	try {
		// or a run that is on its way would bring them back
		await Promise.allSettled(sending);
		return await alone('exclusive', forget);
	} finally {
		leaving = false;
	}
}

async function forget(): Promise<boolean> {
	const { token } = await me();
	const a = await ask<object>('forget', { token } satisfies ForgetSent);
	if (!a || refused(a)) return false;
	// saved before any other tab may send again
	settings.online = false;
	storeSettings();
	runner = making = null;
	stored = false;
	mine.clear();
	forgetSent();
	boards.clear();
	try {
		localStorage.removeItem(KEY);
	} catch {
		// it was for this visit only
	}
	return true;
}
