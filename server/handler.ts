import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { Board, NameKept, Rank, Refusal, RunJudged, RunShared, SharedRun, TapeSent } from '../src/game/api.ts';
import { LARGEST, LONGEST } from '../src/game/api.ts';
import { LEVELS, type LevelInfo, SERIES } from '../src/levels/index.ts';
import { type Played, playSeries, revOf, revOfAll } from '../src/sim/verify.ts';
import { defaultName, tidyName } from './names.ts';
import { Away, type Judging, type News, type Store, sizeOf } from './store.ts';

/**
 * The server: src/game/api.ts says what it is asked and what it answers. Whatever comes in may be made up, so all of it
 * is checked, the cheap things first. A time is never taken from anyone: it comes from playing the tape.
 */

/** Rows of a board. */
const ROWS = 100;
/** Requests a minute from one address, by kind. */
const MOST = { run: 12, read: 60, change: 5, share: 6 };
/** Letters of tapes that may be shared from one address in a day: some four hundred runs, or ninety series. */
const A_DAY = 5_000_000;
/** Bytes of a request: five tapes in base64 and what is around them, or a token and a name. */
const LARGEST_RUN = Math.ceil(LARGEST / 3) * 4 * 5 + 1000;
const LARGEST_CHANGE = 1000;
/** What tools/board tells may be about a hundred shared runs, and boards of older versions. */
const LARGEST_NEWS = 50_000;
/** Seconds that the clock of whoever runs tools/board may be off, and that somebody could send the same again. */
const APART = 120;

/** At the edge a board is as good as new for a minute, and shown for five more while a new one is fetched. */
const FOR_A_MOMENT = 'public, max-age=5, s-maxage=60, stale-while-revalidate=300';
/** A tape never changes, since its time or its code is in the address, but its runner may want to be forgotten. */
const FOR_AN_HOUR = 'public, max-age=60, s-maxage=3600';

/** What a shared run is named with: no letters that look alike, and no vowels, so that none of it is a word. */
const LETTERS = '23456789bcdfghjkmnpqrstvwxyz';
/** The last three letters follow from the others and the secret of the store, so nobody else can make them up. */
export function withTail(code: string, secret = ''): string {
	const tail = createHmac('sha256', secret).update(code).digest().subarray(0, 3);
	return code + Array.from(tail, n => LETTERS[n % LETTERS.length]).join('');
}
/** Made up, so that nobody can tell who or what is behind it, or find others. */
export const newCode = (secret = '') =>
	withTail(Array.from({ length: 9 }, () => LETTERS[randomInt(LETTERS.length)]).join(''), secret);
/** It could be a code. */
export const isCode = (code: string) => /^[a-z0-9]{12}$/.test(code);
/** It was made here. Those from before the secret was another one were too, so this is no reason to refuse a code. */
export const isOurs = (code: string, secret: string) => isCode(code) && withTail(code.slice(0, 9), secret) === code;

/** What there is to be the best at, and the version of it that counts. */
const BOARDS = new Map<string, { rev: string; levels: readonly LevelInfo[] }>([
	...LEVELS.map(l => [l.id, { rev: revOf(l), levels: [l] }] as const),
	...SERIES.map(s => [`series:${s.id}`, { rev: revOfAll(s.levels), levels: s.levels }] as const),
]);
export const boardNames = () => [...BOARDS.keys()];
/** What the store calls the present version of a board. */
export const boardKey = (board: string) => `${board}:${BOARDS.get(board)?.rev}`;

/** Ends a request with an error. */
class Refused extends Error {
	readonly status: number;
	readonly why: Refusal['error'];
	constructor(status: number, why: Refusal['error']) {
		super(why);
		this.status = status;
		this.why = why;
	}
}
const invalid = (status = 400) => new Refused(status, 'invalid');

function json(body: object, cache = 'no-store', status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'cache-control': cache,
			'x-content-type-options': 'nosniff',
			...(status === 429 && { 'retry-after': '60' }),
		},
	});
}

/** The body as an object. It is never held in memory beyond `most` bytes, whatever its length is said to be. */
async function bodyOf(request: Request, most: number): Promise<Record<string, unknown>> {
	if (!/^application\/json\s*(;|$)/i.test(request.headers.get('content-type') ?? '')) throw invalid(415);
	if (Number(request.headers.get('content-length') ?? 0) > most) throw invalid(413);
	if (!request.body) throw invalid();
	const parts: Uint8Array[] = [];
	let size = 0;
	const reader = request.body.getReader();
	for (;;) {
		const { done, value } = await reader.read().catch(() => {
			throw invalid();
		});
		if (done) break;
		size += value.length;
		if (size > most) throw invalid(413);
		parts.push(value);
	}
	try {
		const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
		if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
	} catch {
		// not JSON
	}
	throw invalid();
}

/** The questions of a GET: exactly these. Anything more would only get around the cache at the edge. */
function questions(url: URL, ...names: string[]): string[] {
	const asked = names.map(n => url.searchParams.get(n) ?? '');
	const plain = new URLSearchParams(names.map((n, i) => [n, asked[i]])).toString();
	const same = (text: string) => text.replace(/%3a/gi, ':');
	if (same(url.search) !== `?${same(plain)}`) throw invalid();
	return asked;
}

/** The runner a token belongs to. online.ts makes the same id. */
function runnerOf(token: unknown): string {
	if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw invalid();
	return createHash('sha256').update(token).digest('hex').slice(0, 16);
}

function nameFor(name: unknown, id: string): string {
	if (typeof name !== 'string') throw invalid();
	const tidy = tidyName(name, id);
	if (tidy === null) throw new Refused(400, 'name');
	return tidy;
}

function boardFor(board: unknown, rev: unknown) {
	const found = typeof board === 'string' && BOARDS.get(board);
	if (!found || typeof rev !== 'string') throw invalid();
	if (rev !== found.rev) throw new Refused(409, 'stale');
	return { on: `${board}:${rev}`, levels: found.levels };
}

const idFor = (id: string) => {
	if (!/^[0-9a-f]{16}$/.test(id)) throw invalid();
	return id;
};

function tapesFor(tapes: unknown, count: number): Uint8Array[] {
	if (!Array.isArray(tapes) || tapes.length !== count) throw invalid();
	return tapes.map(text => {
		if (typeof text !== 'string' || !text) throw invalid();
		if (text.length > Math.ceil(LARGEST / 3) * 4) throw invalid(413);
		const bytes = Buffer.from(text, 'base64');
		// Buffer skips whatever is not base64
		if (bytes.toString('base64') !== text) throw invalid();
		if (bytes.length > LARGEST) throw invalid(413);
		return new Uint8Array(bytes);
	});
}

/**
 * Names a run by where the runner went, so that a tape that is only written down in another way counts as the same.
 */
function runName(runs: readonly Played[]): string {
	const hash = createHash('sha256');
	for (const { ms, recording } of runs) hash.update(Float64Array.of(ms)).update(Float64Array.from(recording));
	return hash.digest('hex').slice(0, 16);
}

/**
 * The visitor's address. On Vercel nobody can make these up. Of the longer kind a home has many, which begin with the same
 * four groups, and whoever rents a server may have all that begin with the same three.
 */
function addressOf(request: Request, groups = 4): string {
	const { headers } = request;
	const address = headers.get('x-real-ip') || (headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
	if (address.includes('.')) return address;
	// :: stands for as many groups of 0 as are missing
	const [front, back] = address.split('::').map(part => part.split(':').filter(Boolean));
	const zeros = back ? Array(Math.max(8 - front.length - back.length, 0)).fill('0') : [];
	return [...front, ...zeros, ...(back ?? [])].slice(0, groups).join(':');
}

/** Refuses whoever asks too often. */
async function count(store: Store, request: Request, kind: keyof typeof MOST) {
	if (!(await store.allow(addressOf(request), kind, MOST[kind]))) throw new Refused(429, 'busy');
}

/** The run that a request is about, played from its tapes. */
async function played(store: Store, request: Request, kind: 'run' | 'share'): Promise<Judging> {
	const body = await bodyOf(request, LARGEST_RUN);
	const id = runnerOf(body.token);
	const { on, levels } = boardFor(body.board, body.rev);
	const name = nameFor(body.name, id);
	const tapes = tapesFor(body.tapes, levels.length);
	await count(store, request, kind);
	// a level is a series of one
	const played = playSeries(levels, tapes, LONGEST);
	if (!played) throw invalid();
	return {
		on,
		id,
		name,
		ms: played.ms,
		run: runName(played.runs),
		tapes: tapes.map(t => Buffer.from(t).toString('base64')),
		splits: String(body.board).startsWith('series:') ? played.runs.map(r => r.ms) : [],
	};
}

async function run(store: Store, request: Request): Promise<Response> {
	const run = await played(store, request, 'run');
	const judged = await store.judge(run);
	if (judged === 'copied') throw new Refused(409, 'copied');
	const { id, name, ms } = run;
	return json({ id, name: name || defaultName(id), ms, ...judged } satisfies RunJudged);
}

async function share(store: Store, request: Request): Promise<Response> {
	const run = await played(store, request, 'share');
	const day = { minutes: 24 * 60, times: sizeOf(run.tapes) };
	if (!(await store.allow(addressOf(request, 3), 'shared', A_DAY, day))) throw new Refused(429, 'busy');
	const shared = await store.share(run, newCode(store.secret));
	if (shared === 'copied') throw new Refused(409, 'copied');
	if (shared === 'full') {
		// for the owner: tools/board shared says whose they are
		console.error('no room for more shared runs');
		throw new Refused(507, 'full');
	}
	const { id, name, ms } = run;
	return json({ code: shared.code, id, name: name || defaultName(id), ms } satisfies RunShared);
}

/** A shared run, for the page of a race as well. Null if there is none by this code, or no longer. */
export async function sharedRun(store: Store, code: string): Promise<SharedRun | null> {
	const kept = isCode(code) ? await store.shared(code) : null;
	if (!kept) return null;
	const { on, id, name, ms, splits, tapes } = kept;
	const at = on.lastIndexOf(':');
	const board = { board: on.slice(0, at), rev: on.slice(at + 1) };
	return { code, ...board, id, name: name || defaultName(id), ms, ...(splits.length > 0 && { splits }), tapes };
}

async function shared(store: Store, request: Request, url: URL): Promise<Response> {
	const [code] = questions(url, 'c');
	// no need to ask the database about something that is no code
	if (isCode(code)) await count(store, request, 'read');
	const run = await sharedRun(store, code);
	if (!run) throw new Refused(404, 'gone');
	return json(run, FOR_AN_HOUR);
}

async function board(store: Store, request: Request, url: URL): Promise<Response> {
	const { on } = boardFor(...(questions(url, 'b', 'rev') as [string, string]));
	await count(store, request, 'read');
	const { total, rows } = await store.board(on, ROWS);
	const shown = rows.map(({ id, name, ms, splits, tape }) => {
		return { id, name: name || defaultName(id), ms, ...(splits.length > 0 && { splits }), tape };
	});
	return json({ total, rows: shown } satisfies Board, FOR_A_MOMENT);
}

async function rank(store: Store, request: Request, url: URL): Promise<Response> {
	const [b, rev, p] = questions(url, 'b', 'rev', 'p');
	const { on } = boardFor(b, rev);
	const id = idFor(p);
	await count(store, request, 'read');
	const place = await store.rank(on, id);
	return json({ rank: place.rank, ms: place.best, total: place.total } satisfies Rank);
}

async function tape(store: Store, request: Request, url: URL): Promise<Response> {
	const [b, rev, p, time] = questions(url, 'b', 'rev', 'p', 'ms');
	const { on } = boardFor(b, rev);
	const id = idFor(p);
	if (!/^[1-9]\d{0,7}$/.test(time)) throw invalid();
	const ms = Number(time);
	await count(store, request, 'read');
	const kept = await store.tapes(on, id, ms);
	// the runner has got better since, or has left, or is no longer among the first
	if (!kept) throw invalid(404);
	return json({ name: kept.name || defaultName(id), ms, tapes: kept.tapes } satisfies TapeSent, FOR_AN_HOUR);
}

async function rename(store: Store, request: Request): Promise<Response> {
	const body = await bodyOf(request, LARGEST_CHANGE);
	const id = runnerOf(body.token);
	const name = nameFor(body.name, id);
	await count(store, request, 'change');
	await store.rename(id, name);
	return json({ id, name: name || defaultName(id) } satisfies NameKept);
}

async function forget(store: Store, request: Request): Promise<Response> {
	const id = runnerOf((await bodyOf(request, LARGEST_CHANGE)).token);
	await count(store, request, 'change');
	await store.forget(id);
	return json({});
}

/**
 * Only somebody who has the address of the database can say this. The key is not that address itself, and what is meant for
 * one stage is worth nothing to another.
 */
function proofOf({ secret, stage }: Store, at: number, news: News): string {
	const key = createHmac('sha256', secret).update('tools/board').digest();
	return createHmac('sha256', key)
		.update(JSON.stringify([stage, at, news]))
		.digest('hex');
}

/** What tools/board sends after it has changed something by itself. */
export function signed(store: Store, news: News) {
	const at = Math.floor(Date.now() / 1000);
	return { at, news, proof: proofOf(store, at, news) };
}

/** POST /api/told: tools/board has changed something, and pages are kept here that do not know it yet. */
async function told(store: Store, request: Request): Promise<Response> {
	const { at, news, proof } = await bodyOf(request, LARGEST_NEWS);
	// without a secret anyone could say so
	if (!store.secret || typeof at !== 'number' || !news || typeof proof !== 'string') throw invalid();
	const wanted = Buffer.from(proofOf(store, at, news));
	const got = Buffer.from(proof);
	if (got.length !== wanted.length || !timingSafeEqual(got, wanted)) throw invalid(403);
	if (Math.abs(Date.now() / 1000 - at) > APART) throw invalid(403);
	store.changed(news);
	return json({});
}

const ANSWERS: Record<string, ['GET' | 'POST', (store: Store, request: Request, url: URL) => Promise<Response>]> = {
	run: ['POST', run],
	board: ['GET', board],
	rank: ['GET', rank],
	tape: ['GET', tape],
	share: ['POST', share],
	shared: ['GET', shared],
	name: ['POST', rename],
	forget: ['POST', forget],
	told: ['POST', told],
};

/** The server with these boards behind it, or null if there are none: then every answer is that they are away. */
export function server(store: Store | null): (request: Request) => Promise<Response> {
	return async function handle(request) {
		try {
			const url = new URL(request.url);
			const what = /^\/api\/([a-z]+)$/.exec(url.pathname)?.[1] ?? '';
			if (!Object.hasOwn(ANSWERS, what)) throw invalid(404);
			const [method, answer] = ANSWERS[what];
			if (request.method !== method) throw invalid(405);
			if (!store) throw new Refused(503, 'off');
			return await answer(store, request, url);
		} catch (e) {
			if (e instanceof Refused) return json({ error: e.why } satisfies Refusal, 'no-store', e.status);
			// never the request: it has the runner's token in it
			if (e instanceof Away) console.error(`the database is away: ${e.message}`);
			else console.error('unexpected:', e instanceof Error ? e.stack : typeof e);
			return json({ error: 'off' } satisfies Refusal, 'no-store', e instanceof Away ? 503 : 500);
		}
	};
}
