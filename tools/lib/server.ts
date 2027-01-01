// Does the server judge as it should? node tools/lib/server.ts. tools/check runs this.
// Everything is tried on the boards in memory, and once more on a Postgres that runs in here.
// "neon" adds the real thing, and leaves nothing behind there. The top of tools/board says how to get its address:
//   node --env-file=build/boards.env tools/lib/server.ts neon
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';
import { boardKey, server } from '../../server/handler.ts';
import { MemoryStore } from '../../server/memory.ts';
import { tidyName } from '../../server/names.ts';
import { type Judging, PostgresStore, type Store, storeFrom, TAPES } from '../../server/store.ts';
import { LARGEST } from '../../src/game/api.ts';
import { LEVELS, type LevelInfo, SERIES } from '../../src/levels/index.ts';
import { autoplay } from '../../src/sim/autoplay.ts';
import { silent } from '../../src/sim/host.ts';
import { Session } from '../../src/sim/session.ts';
import { playSeries, playTape, revOf, revOfAll } from '../../src/sim/verify.ts';
import { openPostgres, urlAt } from './postgres.ts';
import { openSite } from './site.ts';

const RED = path.resolve(import.meta.dirname, '../red');
let failed = 0;
let passed = 0;

function ok(good: boolean, what: string) {
	if (good) passed++;
	else failed++;
	console.log(`  ${good ? 'pass' : 'FAIL'}  ${what}`);
}
function same(got: unknown, wanted: unknown, what: string) {
	const good = JSON.stringify(got) === JSON.stringify(wanted);
	ok(good, good ? what : `${what}: got ${JSON.stringify(got)?.slice(0, 300)}, not ${JSON.stringify(wanted)}`);
}

// what the server writes in its log, to see that it keeps secrets
const logged: string[] = [];
console.error = (...words) => void logged.push(words.join(' '));

const text = (tape: Uint8Array) => Buffer.from(tape).toString('base64');
const newRunner = () => {
	const token = randomBytes(32).toString('hex');
	const id = createHash('sha256').update(token).digest('hex').slice(0, 16);
	return { token, id, called: `RUNNER ${id.slice(0, 4).toUpperCase()}` };
};

// --- runs to send ----------------------------------------------------------------

/** A level whose fastest run still works, as it is while levels are being changed. */
const level = LEVELS.find(l => {
	const file = path.join(RED, `${l.id}.tape`);
	return fs.existsSync(file) && playTape(l, fs.readFileSync(file)) && autoplay(l, true).won;
});
if (!level) throw new Error('no level has a run in tools/red that works: tools/check --record');
const fast = new Uint8Array(fs.readFileSync(path.join(RED, `${level.id}.tape`)));
const fastest = playTape(level, fast)!.ms;
const slow = autoplay(level, true);

/** The autopilot plays a series, with flow from one level to the next or without. Null if it falls. */
function playThrough(levels: readonly LevelInfo[], carry: boolean): Uint8Array[] | null {
	const tapes: Uint8Array[] = [];
	let flow = 0;
	for (const info of levels) {
		const session = new Session(info, silent, { flow });
		const run = autoplay(info, false, session);
		if (!run.won) return null;
		tapes.push(run.tape);
		flow = carry ? session.flowLeft : 0;
	}
	return tapes;
}
const series = SERIES.find(s => s.levels.length > 1 && playThrough(s.levels, true) && playThrough(s.levels, false));

// --- asking ------------------------------------------------------------------------

type Handle = (request: Request) => Promise<Response>;

async function ask(
	handle: Handle,
	what: string,
	body?: unknown,
	{ from = '10.0.0.1', headers = {}, method = '' } = {},
) {
	const answer = await handle(
		new Request(`http://x/api/${what}`, {
			method: method || (body === undefined ? 'GET' : 'POST'),
			headers: { 'x-real-ip': from, ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
			body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
		}),
	);
	const { status } = answer;
	return { status, cache: answer.headers.get('cache-control') ?? '', said: (await answer.json()) as any };
}

const rev = revOf(level);
const on = { b: level.id, rev };
const query = (what: string, questions: Record<string, string | number>) =>
	`${what}?${new URLSearchParams(questions as Record<string, string>)}`;

/** Another address for each part, so that they do not use up each other's share. */
let address = 0;
const elsewhere = () => ({ from: `10.1.0.${++address}` });

async function tryRuns(store: Store) {
	const handle = server(store);
	const from = elsewhere();
	const [ann, bob] = [newRunner(), newRunner()];
	const sent = (who: typeof ann, tape: Uint8Array, name = '') => {
		return { token: who.token, name, board: level!.id, rev, tapes: [text(tape)] };
	};
	same((await ask(handle, query('board', on), undefined, from)).said, { total: 0, rows: [] }, 'a board starts empty');

	const first = await ask(handle, 'run', sent(ann, slow.tape, ' ann '), from);
	const wanted = { id: ann.id, name: 'ANN', ms: slow.ms, rank: 1, best: slow.ms, total: 1 };
	same(first.said, wanted, 'a run is judged by its tape');
	same(first.cache, 'no-store', 'and nobody keeps the answer');
	const copied = await ask(handle, 'run', sent(bob, slow.tape), from);
	same([copied.status, copied.said], [409, { error: 'copied' }], 'the same run from someone else is refused');
	const better = await ask(handle, 'run', sent(ann, fast, 'ANN'), from);
	same(better.said, { ...wanted, ms: fastest, best: fastest }, 'a better run takes its place');
	const worse = await ask(handle, 'run', sent(ann, slow.tape, 'ANN'), from);
	same(worse.said, { ...wanted, best: fastest }, 'a worse one afterwards changes nothing');
	const old = await ask(handle, 'run', sent(bob, slow.tape), from);
	same(old.said.error, 'copied', 'and nobody else can send it, though it is no longer the best');

	const board = await ask(handle, query('board', on), undefined, from);
	const row = { id: ann.id, name: 'ANN', ms: fastest, tape: true };
	same(board.said, { total: 1, rows: [row] }, 'the board shows the best run, once');
	ok(/^public, max-age=5, s-maxage=60, stale-while-revalidate=300$/.test(board.cache), 'and may be kept at the edge');
	const place = await ask(handle, query('rank', { ...on, p: ann.id }), undefined, from);
	same([place.said, place.cache], [{ rank: 1, ms: fastest, total: 1 }, 'no-store'], 'a runner has a rank');
	const nobody = await ask(handle, query('rank', { ...on, p: bob.id }), undefined, from);
	same(nobody.said, { rank: 0, ms: 0, total: 1 }, 'and someone who is not on the board has none');
	const tape = await ask(handle, query('tape', { ...on, p: ann.id, ms: fastest }), undefined, from);
	same(tape.said, { name: 'ANN', ms: fastest, tapes: [text(fast)] }, 'the tape of a run can be had');
	ok(tape.cache.includes('s-maxage=3600'), 'and is kept at the edge for an hour');
	const gone = await ask(handle, query('tape', { ...on, p: ann.id, ms: slow.ms }), undefined, from);
	same([gone.status, gone.cache], [404, 'no-store'], 'but not that of an older best');

	// a run as a person may start it: the stick a little off the middle, then a long look around
	const session = new Session(level!, silent);
	const { player } = session.level;
	for (let n = 0; n < 60; n++) {
		player.inMove.x = 0.003;
		session.step();
	}
	same(session.level.ticks, 0, 'a stick that has barely moved does not start the clock');
	player.inMove.y = 0.02;
	for (let n = 0; n < 8 * 60 * 120; n++) {
		session.step();
		player.inMove.x = player.inMove.y = 0;
	}
	const late = autoplay(level!, false, session);
	const { said: judged } = await ask(handle, 'run', sent(bob, late.tape), from);
	same([late.won, judged.ms], [true, late.ms], 'a run of more than eight minutes is judged too');
	await ask(handle, 'forget', { token: bob.token }, from);

	// names
	const me = elsewhere();
	const named = await ask(handle, 'name', { token: ann.token, name: 'Dr. No' }, me);
	same(named.said, { id: ann.id, name: 'DR. NO' }, 'a runner is called something else');
	const now = await ask(handle, query('board', on), undefined, from);
	same(now.said.rows[0].name, 'DR. NO', 'also on the board');
	const plain = await ask(handle, 'name', { token: ann.token, name: '' }, me);
	same(plain.said.name, ann.called, 'and without a name, by the first letters of the id');
	const rude = await ask(handle, 'name', { token: ann.token, name: '<b>hi</b>' }, me);
	same([rude.status, rude.said], [400, { error: 'name' }], 'a piece of a page is not a name');

	// leaving
	const left = await ask(handle, 'forget', { token: ann.token }, me);
	same([left.status, left.said], [200, {}], 'a runner leaves');
	const after = await ask(handle, query('board', on), undefined, from);
	same(after.said, { total: 0, rows: [] }, 'and is on no board');
	const lost = await ask(handle, query('tape', { ...on, p: ann.id, ms: fastest }), undefined, from);
	same(lost.status, 404, 'nor are their tapes there');
	const again = await ask(handle, 'run', sent(bob, slow.tape), from);
	same([again.said.rank, again.said.total], [1, 1], 'so their old run may come from someone new');
}

async function trySeries(store: Store) {
	if (!series) return ok(false, 'no series that the autopilot can play from start to end');
	const handle = server(store);
	const from = elsewhere();
	const { levels } = series;
	const board = `series:${series.id}`;
	const asked = { b: board, rev: revOfAll(levels) };
	const send = (tapes: Uint8Array[]) => {
		const { token } = newRunner();
		return ask(handle, 'run', { token, name: '', board, rev: asked.rev, tapes: tapes.map(text) }, from);
	};
	const tapes = playThrough(levels, true)!;
	const played = playSeries(levels, tapes)!;
	const { said } = await send(tapes);
	same([said.ms, said.rank], [played.ms, 1], `a series run is judged as one: ${board}`);
	const { rows } = (await ask(handle, query('board', asked), undefined, from)).said;
	const splits = played.runs.map(r => r.ms);
	same(rows?.[0]?.splits, splits, 'and the board says what each level took');
	same(
		splits.reduce((a, b) => a + b, 0),
		rows?.[0]?.ms,
		'which add up to the total',
	);
	const back = await ask(handle, query('tape', { ...asked, p: said.id, ms: said.ms }), undefined, from);
	same(back.said.tapes, tapes.map(text), 'and has a tape for each');
	const stitched = await send(playThrough(levels, false)!);
	same([stitched.status, stitched.said], [400, { error: 'invalid' }], 'runs made one at a time are not a series run');
	const short = await send(tapes.slice(1));
	same(short.said, { error: 'invalid' }, 'nor are some of the levels');
	const mixed = await send([...tapes].reverse());
	same(mixed.said, { error: 'invalid' }, 'nor all of them in another order');
}

/** Fills boards with runs that only the store sees, as it does not look at tapes. */
async function tryRanks(store: Store) {
	let made = 0;
	const put = (on: string, id: string, ms: number, more: Partial<Judging> = {}) => {
		const run = (++made).toString(16).padStart(16, '0');
		return store.judge({ on, id, ms, run, name: '', tapes: [`tape ${id} ${ms}`], splits: [], ...more });
	};
	const who = (n: number) => n.toString(16).padStart(16, 'a');

	const ties = 'ties:1';
	await put(ties, who(1), 5000);
	same(
		await put(ties, who(2), 5000),
		{ rank: 2, best: 5000, total: 2 },
		'among equal times, whoever was first is ahead',
	);
	same(await put(ties, who(1), 5000), { rank: 1, best: 5000, total: 2 }, "a runner's own equal time changes nothing");
	same(await put(ties, who(3), 4999), { rank: 1, best: 4999, total: 3 }, 'a millisecond is enough');
	same(await put(ties, who(2), 4999), { rank: 2, best: 4999, total: 3 }, 'and whoever gets there later is behind');
	const long = 3_000_000;
	await put(ties, who(4), long);
	same((await store.rank(ties, who(4))).best, long, 'the longest time there is stays exact');

	const full = 'full:1';
	for (let n = 1; n <= TAPES; n++) await put(full, who(n), 1000 + n);
	const has = async () => (await store.board(full, 100)).rows.map(r => r.tape);
	const last = await put(full, who(51), 2000);
	same(last, { rank: 51, best: 2000, total: 51 }, 'a runner comes 51st');
	same(await has(), [...Array(TAPES).fill(true), false], 'and pushes out no tape, nor is theirs kept');
	same(await store.tapes(full, who(51), 2000), null, 'so it cannot be had');
	await put(full, who(51), 1000);
	same(await has(), [...Array(TAPES).fill(true), false], 'once they are first, the 50th loses its tape');
	same((await store.tapes(full, who(51), 1000))?.tapes, [`tape ${who(51)} 1000`], 'and theirs is there');
	same(await store.tapes(full, who(50), 1050), null, 'that one is gone');
	await put(full, who(30), 999);
	same(await has(), [...Array(TAPES).fill(true), false], 'getting better among the first pushes nobody out');
	const crowd = Array.from({ length: 60 }, (_, n) => put(full, who(100 + n), 3000 + (n % 7)));
	const places = (await Promise.all(crowd)).map(j => (j === 'copied' ? j : j.total));
	same(places.toSorted(), Array.from({ length: 60 }, (_, n) => 52 + n).toSorted(), 'sixty at once are all counted');
	const { rows, total } = await store.board(full, 100);
	same([rows.length, total], [100, 111], 'a board shows the first hundred of them');
	ok(
		rows.every((r, i) => !i || rows[i - 1].ms <= r.ms),
		'in order',
	);

	// one run, sent by many at once
	const race = Array.from({ length: 10 }, (_, n) => put('race:1', who(n), 700, { run: 'f'.repeat(16) }));
	const won = (await Promise.all(race)).filter(j => j !== 'copied').length;
	same(won, 1, 'of ten who send the same run at once, one is judged');

	// a board of an older version is forgotten too
	const [one, two] = [boardKey('run'), 'run:0ld'];
	const gone = who(200);
	await put(one, gone, 800, { name: 'GONE', run: 'e'.repeat(16) });
	await put(one, gone, 700, { name: 'GONE' });
	await put(two, gone, 700, { name: 'GONE' });
	await put(one, who(201), 900);
	await store.forget(gone);
	const where = [await store.rank(one, gone), await store.rank(two, gone)].map(r => r.rank);
	same(where, [0, 0], 'a runner is forgotten on every board');
	same(
		(await store.board(one, 100)).rows.filter(r => r.id === gone || r.name === 'GONE'),
		[],
		'by name too',
	);
	// while they leave, a run of theirs comes in on a board that is new
	await Promise.all([store.forget(gone), ...[1, 2, 3].map(n => put(`new:${n}`, gone, 700))]);
	await store.forget(gone);
	const late = await Promise.all([1, 2, 3].map(n => store.rank(`new:${n}`, gone)));
	same(
		late.map(r => r.rank),
		[0, 0, 0],
		'on boards that came meanwhile too, and also when the name is gone already',
	);
	const reused = await put(one, who(202), 800, { run: 'e'.repeat(16) });
	ok(reused !== 'copied', 'and nothing is left of any run they have sent');
	await store.rename(gone, 'BACK');
	await put(two, gone, 700);
	same((await store.board(two, 100)).rows[0].name, '', 'a name is not kept for someone who is on no board');
}

/** The game's own side of it, src/game/online.ts, with a browser that is only pretended. */
async function tryClient() {
	const store = new MemoryStore({ patient: true });
	const handle = server(store);
	const kept = new Map<string, string>();
	const page = globalThis as any;
	page.localStorage = {
		getItem: (k: string) => kept.get(k) ?? null,
		setItem: (k: string, v: string) => void kept.set(k, v),
		removeItem: (k: string) => void kept.delete(k),
	};
	const { fetch } = globalThis;
	/** Holds back what the server says to one kind of request. */
	let slowly = '';
	let letGo = () => {};
	/** What the edge still shows, whatever has come since. */
	let edge: Response | null = null;
	/** A kind of request whose answers get lost on the way back. */
	let lost = '';
	page.fetch = async (what: string, init: RequestInit) => {
		if (edge && what.startsWith('/api/board')) return edge.clone();
		const answer = await handle(new Request(`http://x${what}`, { ...init, signal: null }));
		if (slowly && what.startsWith(slowly)) await new Promise<void>(done => (letGo = done));
		if (lost && what.startsWith(lost)) throw new Error('lost');
		return answer;
	};
	const { keep, record } = await import('../../src/game/records.ts');
	const { settings } = await import('../../src/game/settings.ts');
	const online = await import('../../src/game/online.ts');
	const again = '../../src/game/online.ts?tab';
	const other = (await import(again)) as typeof online;

	const [a, b, c, d] = LEVELS.map(l => ({ l, run: autoplay(l) })).filter(({ run }) => run.won);
	for (const { l, run } of [a, b]) keep(l.id, run.ms, [run.tape]);
	const said = await Promise.all([online.send(a.l.id), other.send(b.l.id)]);
	const ids = said.map(s => s.state === 'judged' && s.judged.id);
	ok(!!ids[0] && ids[0] === ids[1], `two tabs that send their first run at once are one runner (${ids})`);

	// one more best run turns up while the server is asked to forget
	keep(c.l.id, c.run.ms, [c.run.tape]);
	slowly = '/api/forget';
	const leaving = online.forgetMe();
	await new Promise(done => setTimeout(done, 50));
	const others = [online.sendAll(), other.sendAll()];
	await new Promise(done => setTimeout(done, 50));
	letGo();
	const left = await leaving;
	await Promise.all([...others, online.sendAll(), other.sendAll()]);
	const total = async (id: string, version: string) =>
		(await ask(handle, query('board', { b: id, rev: version }))).said.total;
	const on = await Promise.all([a, b, c].map(({ l }) => total(l.id, revOf(l))));
	same(
		[left, on, settings.online],
		[true, [0, 0, 0], false],
		'nothing is sent while a runner is being forgotten, or after, by any tab',
	);
	slowly = '';
	settings.online = true;
	await online.sendAll();
	const back = await Promise.all([a, b, c].map(({ l }) => total(l.id, revOf(l))));
	same([back, record(a.l.id)?.sent], [[1, 1, 1], true], 'until they come back, with all they have');

	// a run arrives, but the answer to it does not. Somebody else is faster before it is sent again
	keep(d.l.id, d.run.ms, [d.run.tape]);
	lost = '/api/run';
	await online.send(d.l.id);
	lost = '';
	edge = await handle(new Request(`http://x/api/${query('board', { b: d.l.id, rev: revOf(d.l) })}`));
	const winner = { name: '', ms: d.run.ms - 50, run: 'f'.repeat(16), tapes: ['x'], splits: [] };
	await store.judge({ on: boardKey(d.l.id), id: 'b'.repeat(16), ...winner });
	const second = await online.send(d.l.id);
	const seen = await online.boardOf(d.l.id, true);
	same(
		[second.state === 'judged' && second.judged.rank, seen?.total, seen?.rows.map(r => r.rank)],
		[2, 2, [2]],
		'a board from before somebody faster came still says the right rank',
	);
	edge = null;

	// a page from before the last deployment is still open
	const newer = { ms: 5, rev: 'newer' };
	const all = JSON.parse(kept.get('redline.records')!);
	kept.set('redline.records', JSON.stringify({ ...all, [c.l.id]: newer }));
	keep(c.l.id, c.run.ms - 1, [c.run.tape]);
	same(JSON.parse(kept.get('redline.records')!)[c.l.id], newer, 'an old page leaves the records of a newer one alone');
	page.fetch = fetch;
}

async function tryNonsense(store: Store) {
	const handle = server(store);
	const { token, id } = newRunner();
	const good = { token, name: '', board: level!.id, rev, tapes: [text(fast)] };
	const refuse = async (what: string, status: number, error: string, path: string, body?: unknown, more = {}) => {
		const a = await ask(handle, path, body, { ...elsewhere(), ...more });
		same([a.status, a.said, a.cache], [status, { error }, 'no-store'], what);
	};
	const runs = (what: string, change: object, error = 'invalid', status = 400) =>
		refuse(what, status, error, 'run', { ...good, ...change });

	await runs('an old version of a level is stale', { rev: '0000000000000' }, 'stale', 409);
	await runs('a board that does not exist', { board: 'nowhere' });
	await runs('a board named like a piece of JavaScript', { board: '__proto__' });
	await runs('a board that is a list', { board: [level!.id] });
	await runs('a version that is a number', { rev: 5 });
	await runs('no token', { token: undefined });
	await runs('a short token', { token: 'abc' });
	await runs('a token in capitals', { token: token.toUpperCase().replace(/^\d/, 'A') });
	await runs('a token with a line behind it', { token: `${token}\n` });
	await runs('no name', { name: undefined });
	await runs('a name that is an object', { name: {} });
	await runs('a name with a script in it', { name: '<script>' }, 'name');
	await runs('no tapes', { tapes: [] });
	await runs('tapes that are a text', { tapes: text(fast) });
	await runs('two tapes for a level', { tapes: [text(fast), text(fast)] });
	await runs('a tape that is not base64', { tapes: ['<<<>>>'] });
	await runs('a tape with something between its letters', { tapes: [text(fast).replace(/^..../, '$& ')] });
	await runs('a tape of nothing', { tapes: [''] });
	await runs('a tape that ends too early', { tapes: [text(fast.subarray(0, fast.length / 2))] });
	await runs('a tape with something behind it', { tapes: [text(Uint8Array.from([...fast, 0]))] });
	await runs('a tape of noise', { tapes: [text(Uint8Array.from([1, ...randomBytes(5000)]))] });
	// stand still for longer than anyone may, after one step
	const forever = Uint8Array.from([1, 0, 32, 127, 254, 255, 255, 255, 255, 1, 128]);
	await runs('a tape that never ends', { tapes: [text(forever)] });
	await runs('a tape that is too large', { tapes: [text(new Uint8Array(LARGEST + 1))] }, 'invalid', 413);
	await refuse('a body that is too large', 413, 'invalid', 'run', { ...good, more: 'x'.repeat(LARGEST * 8) });
	await refuse('a body that is not JSON', 400, 'invalid', 'run', '{"token":');
	await refuse('a body that is a list', 400, 'invalid', 'run', [good]);
	await refuse('a body that is null', 400, 'invalid', 'run', 'null');
	await refuse('a body of nesting', 400, 'invalid', 'run', '['.repeat(300_000));
	await refuse('a form', 415, 'invalid', 'run', 'a=1', {
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
	});
	await refuse('a run by GET', 405, 'invalid', 'run');
	await refuse('a board by POST', 405, 'invalid', 'board', {});
	await refuse('something else', 404, 'invalid', 'toString');
	await refuse('nothing at all', 404, 'invalid', '');
	await refuse('a board without a version', 400, 'invalid', query('board', { b: level!.id }));
	await refuse('an old board', 409, 'stale', query('board', { ...on, rev: 'x' }));
	await refuse('a board with a question to get around the cache', 400, 'invalid', query('board', { ...on, x: 1 }));
	await refuse('a question asked twice', 400, 'invalid', `${query('board', on)}&rev=x`);
	await refuse('a rank for something that is no runner', 400, 'invalid', query('rank', { ...on, p: '*' }));
	await refuse('a tape at a time that is none', 400, 'invalid', query('tape', { ...on, p: id, ms: '1e3' }));
	await refuse('a name without a token', 400, 'invalid', 'name', { name: 'ANN' });
	await refuse('forgetting nobody', 400, 'invalid', 'forget', {});
	await refuse('forgetting with a large body', 413, 'invalid', 'forget', { token, more: 'x'.repeat(2000) });
	const { said } = await ask(handle, query('rank', { ...on, p: id }), undefined, elsewhere());
	same(said.rank, 0, 'none of this has put anyone on a board');
}

async function tryLimits(store: Store) {
	const handle = server(store);
	const { token } = newRunner();
	const bad = { token, name: '', board: level!.id, rev, tapes: ['AQ=='] };
	const count = async (what: string, body?: unknown) => {
		const from = elsewhere();
		for (let n = 0; n < 70; n++) {
			const a = await ask(handle, what, body, from);
			if (a.status !== 429) continue;
			const other = await ask(handle, what, body, elsewhere());
			return [n, a.said, other.status !== 429];
		}
		return 'no limit';
	};
	// a new minute may begin in the middle of it, and the count with it
	const limit = async (most: number, what: string, path: string, body?: unknown) => {
		const wanted = [most, { error: 'busy' }, true];
		let got = await count(path, body);
		if (JSON.stringify(got) !== JSON.stringify(wanted)) got = await count(path, body);
		same(got, wanted, what);
	};
	await limit(12, 'twelve runs a minute from one address', 'run', bad);
	await limit(60, 'sixty questions', query('board', on));
	await limit(5, 'five changes', 'name', { token, name: 'ANN' });
}

function tryNames() {
	const id = '7f3a000000000000';
	const wanted: [string, string | null][] = [
		['', ''],
		['   ', ''],
		[' neon ', 'NEON'],
		['a b.c-d_9', 'A B.C-D_9'],
		['RUNNER 7F3A', ''],
		['RUNNER 0000', null],
		['AB', null],
		['A'.repeat(17), null],
		['TWO  SPACES', null],
		['ÄÖÜ', null],
		['A\nBC', null],
		['admin', null],
		['4DM1N', null],
		['A.D.M.I.N', null],
		['THE MODERATORS', null],
		['ADMIN 2', null],
		['MODEST', 'MODEST'],
		['N1GG3R', null],
		['XX N.I.G.G.A XX', null],
		['F4G', null],
		['SCUNTHORPE', 'SCUNTHORPE'],
		['RACCOON', 'RACCOON'],
		['SPICY', 'SPICY'],
		['x'.repeat(100_000), null],
	];
	const wrong = wanted.filter(([name, tidy]) => tidyName(name, id) !== tidy);
	const got = wrong.map(([name]) => `${name.slice(0, 20)} gives ${JSON.stringify(tidyName(name, id))}`);
	same(got, [], `${wanted.length} names`);
}

/** Without a database the game must hear so at once. */
async function tryAway() {
	const quiet = http.createServer(() => {}).listen(0, '127.0.0.1');
	const spent = http.createServer((_, r) => r.writeHead(402).end('the quota of compute time is used up'));
	const broken = http.createServer((_, r) => r.end('<html>'));
	// which repeats what it was asked, as an error of Postgres may
	const chatty = http.createServer((q, r) => {
		const message = `no such thing: ${q.headers['neon-connection-string']}`;
		r.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ message, code: '42601' }));
	});
	const all = [quiet, spent, broken, chatty];
	await Promise.all(all.slice(1).map(s => new Promise<void>(done => s.listen(0, '127.0.0.1', done).unref())));
	const secret = 'the-secret-of-the-database';
	const { token } = newRunner();
	const run = { token, name: '', board: level!.id, rev, tapes: [text(fast)] };
	const stores: [string, Store | null][] = [
		['no database', null],
		['one that cannot be reached', new PostgresStore(`postgresql://runner:${secret}@127.0.0.1:1/boards`, 'dev')],
		['one that never answers', new PostgresStore(urlAt(quiet, secret), 'dev')],
		['one that has had enough for this month', new PostgresStore(urlAt(spent, secret), 'dev')],
		['one that says something else', new PostgresStore(urlAt(broken, secret), 'dev')],
		['one that says too much', new PostgresStore(urlAt(chatty, secret), 'dev')],
		['the same by its other name', new PostgresStore(urlAt(chatty, secret).replace('ql:', ':'), 'dev')],
		['one whose address is none', storeFrom({ DATABASE_URL: `postgresql//${secret}` })],
	];
	await Promise.all(
		stores.map(async ([what, store]) => {
			const from = performance.now();
			const handle = server(store);
			const both = await Promise.all([ask(handle, 'run', run), ask(handle, query('board', on))]);
			const quick = performance.now() - from < 7000;
			const got = both.map(a => [a.status, a.said, a.cache]);
			same([...got, quick], [...Array(2).fill([503, { error: 'off' }, 'no-store']), true], what);
		}),
	);
	const boom = new Proxy({}, { get: () => () => Promise.reject(new Error('a bug')) }) as Store;
	const bug = await ask(server(boom), 'run', run);
	same([bug.status, bug.said], [500, { error: 'off' }], 'a bug says nothing about itself');
	ok(!logged.some(l => l.includes(token) || l.includes(secret)), 'and no secret is in the log');
	for (const s of all) s.closeAllConnections();
	for (const s of all) s.close();
}

/** Over a real connection: the server as it is published, with Next.js in front of it. */
async function tryWeb() {
	const site = await openSite();
	const url = `${site.url}api/`;
	const { token } = newRunner();
	const body = JSON.stringify({ token, name: '', board: level!.id, rev, tapes: [text(fast)] });
	const headers = { 'content-type': 'application/json' };
	const run = await fetch(`${url}run`, { method: 'POST', headers, body });
	same(((await run.json()) as any).ms, fastest, 'a run over HTTP');
	const board = await fetch(url + query('board', on));
	const marks = ['x-content-type-options', 'cache-control', 'x-powered-by'].map(h => board.headers.get(h));
	same(
		[((await board.json()) as any).total, ...marks],
		[1, 'nosniff', 'public, max-age=5, s-maxage=60, stale-while-revalidate=300', null],
		'a board, which the edge may keep',
	);
	const all = { b: `series:${SERIES[0].id}`, rev: revOfAll(SERIES[0].levels) };
	const both = [query('board', all), query('board', all).replace('%3A', ':')].map(
		async q => (await fetch(url + q)).status,
	);
	same(await Promise.all(both), [200, 200], 'the board of a series, however its address is written');
	const nonsense: [string, string, number][] = [
		['GET', '', 404],
		['GET', 'board/', 404],
		['GET', 'board/more', 404],
		['POST', 'nothing', 404],
		['GET', `${query('board', on)}&_rsc=1`, 400],
		['HEAD', query('board', on), 405],
		['PUT', 'run', 405],
		['OPTIONS', 'run', 405],
	];
	for (const [method, what, status] of nonsense) {
		const a = await fetch(url + what, { method });
		const said = method === 'HEAD' ? '' : '{"error":"invalid"}';
		same(
			[a.status, a.headers.get('cache-control'), await a.text()],
			[status, 'no-store', said],
			`${method} /api/${what}`,
		);
	}
	// 20 MB that do not say how many they are
	let sent = 0;
	const flood = new ReadableStream({
		pull(c) {
			if (++sent > 200) c.close();
			else c.enqueue(new Uint8Array(100_000).fill(32));
		},
	});
	const refused = await fetch(`${url}run`, { method: 'POST', headers, body: flood, duplex: 'half' } as RequestInit)
		.then(r => r.status)
		.catch(() => 'cut off');
	ok(refused === 413 || refused === 'cut off', `a flood is refused: ${refused}`);
	ok(sent < 150, `long before it is over: after ${sent} of 200 pieces`);
	site.close();
}

async function tryStore(store: Store) {
	await tryRuns(store);
	await trySeries(store);
	await tryRanks(store);
	await tryNonsense(store);
	await tryLimits(store);
}

type Query = (text: string) => Promise<Record<string, any>[]>;

/** What only a database can get wrong. `query` looks into it, past the store. */
async function tryPostgres(make: (stage: string) => Store, stage: string, query: Query) {
	const store = make(stage);
	const schema = `redline_${stage}`;
	const first = await Promise.all(Array.from({ length: 8 }, () => make(stage).rank('first:1', 'a'.repeat(16))));
	same(first, Array(8).fill({ rank: 0, best: 0, total: 0 }), 'eight at once find no tables, and make them');
	await tryStore(store);

	const who = (n: number) => n.toString(16).padStart(16, 'c');
	let made = 0;
	const put = (on: string, id: string, ms: number, name = '', by = store) => {
		const run = (++made).toString(16).padStart(16, 'd');
		return by.judge({ on, id, ms, run, name, tapes: [`tape ${ms}`], splits: [1, 2] });
	};

	// three boards, seventy runners who get better, change their names and leave, forty things at a time
	const crowd = Array.from({ length: 70 }, (_, n) => n);
	const todo = crowd.flatMap(n => [
		...[0, 1, 2].map(b => () => put(`crowd:${b}`, who(n), 2000 + ((n * 37 + b) % 71))),
		...[2, 1, 0].map(b => () => put(`crowd:${b}`, who(n), 1000 + ((n * 53 + b) % 71), 'LATER')),
		...(n % 5 === 0 ? [() => store.forget(who(n)), () => store.rename(who(n), 'ANN')] : []),
	]);
	const some = async () => {
		for (let next = todo.shift(); next; next = todo.shift()) await next();
	};
	await Promise.all(Array.from({ length: 40 }, some));
	const halves =
		await query(`select runner from ${schema}.bests where runner not in (select runner from ${schema}.names)
		union all select runner from ${schema}.names where runner not in (select runner from ${schema}.bests)
		union all select runner from ${schema}.sent s where not exists
			(select from ${schema}.bests b where b.board = s.board and b.runner = s.runner)`);
	same(halves, [], 'whoever left in the middle of it has left altogether, or is wholly back');
	const gone = crowd.filter(n => n % 5 === 0);
	await Promise.all(gone.map(n => store.forget(who(n))));
	const boards = await Promise.all([0, 1, 2].map(b => store.board(`crowd:${b}`, 100)));
	same(
		boards.map(({ total, rows }) => [total, rows.length, rows.every(r => r.ms < 2000 && r.splits.length === 2)]),
		Array(3).fill([56, 56, true]),
		'of many who come, get better and leave at once, the right ones are left',
	);
	ok(
		boards.every(({ rows }) => rows.every((r, i) => (i < TAPES ? true : !r.tape)) && rows.some(r => r.tape)),
		'only the first fifty have their tapes',
	);
	const ranks = await Promise.all(boards[0].rows.map(r => store.rank('crowd:0', r.id)));
	same(
		ranks.map(r => r.rank),
		boards[0].rows.map((_, i) => i + 1),
		'and every rank is the place on the board',
	);
	const left = `(${gone.map(n => `'${who(n)}'`).join()})`;
	const traces = await query(`select runner from ${schema}.bests where runner in ${left}
		union all select runner from ${schema}.sent where runner in ${left}
		union all select runner from ${schema}.names where runner in ${left}`);
	same(traces, [], 'there is nothing anywhere of those who left');
	const nameless = await query(`select runner from ${schema}.bests where runner not in
		(select runner from ${schema}.names)`);
	same(nameless, [], 'and everyone else has their name');

	// others send the run of somebody who is leaving at that moment
	const odd: unknown[] = [];
	for (let n = 0; n < 8; n++) {
		const run = (++made).toString(16).padStart(16, 'd');
		const copy = { on: 'leave:1', ms: 900, run, name: '', tapes: ['tape'], splits: [] };
		await store.judge({ ...copy, id: who(400) });
		const copies = [1, 2, 3, 4].map(i => store.judge({ ...copy, id: who(400 + i) }));
		const [, ...said] = await Promise.all([store.forget(who(400)), ...copies]);
		odd.push(...said.filter(j => j !== 'copied' && !(j.rank > 0 && j.best === 900)));
		await Promise.all([1, 2, 3, 4].map(i => store.forget(who(400 + i))));
	}
	same(odd, [], 'and are told that it is copied, or where they are with it');

	// two boards at once that are too old, each run on by someone who was only on the other
	for (let n = 0; n < 5; n++) {
		const [x, y] = [`cross:${n}x`, `cross:${n}y`];
		await Promise.all([put(x, who(501), 500, 'X'), put(y, who(502), 500, 'Y'), put(x, who(503), 600, 'Z')]);
		await put(y, who(503), 600, 'Z');
		await query(`update ${schema}.names set seen = now() - interval '9 days' where name in ('X', 'Y', 'Z')`);
		await query(`update ${schema}.boards set seen = now() - interval '9 days' where board in ('${x}', '${y}')`);
		await Promise.all([put(x, who(502), 500, 'Y', make(stage)), put(y, who(501), 500, 'X', make(stage))]);
	}
	await put('cross:end', who(504), 500, '', make(stage));
	const crossed = await query(`select name from ${schema}.names where name in ('X', 'Y', 'Z') order by name`);
	same(crossed, [{ name: 'X' }, { name: 'Y' }], 'two old boards that start afresh at once leave no name behind');

	// time passes
	const age = (on: string, days: number) =>
		query(`update ${schema}.boards set seen = now() - interval '${days} days' where board = '${on}'`);
	await put('old:1', who(300), 500, 'OLD');
	await put('old:1', who(301), 600, 'BOTH');
	await put('old:2', who(301), 600, 'BOTH');
	await query(`update ${schema}.names set seen = now() - interval '8 days' where name in ('OLD', 'BOTH')`);
	await age('old:1', 6);
	same((await store.board('old:1', 9)).total, 2, 'a board is there for a week after its last run');
	const late = { on: 'old:1', ms: 400, run: '9'.repeat(16), name: '', tapes: ['tape'], splits: [] };
	await put('old:4', who(304), 400);
	await store.judge({ ...late, on: 'old:4', id: who(304), ms: 300 });
	await age('old:4', 6);
	same(await store.judge({ ...late, on: 'old:4', id: who(305), ms: 300 }), 'copied', 'a copy is refused');
	const [{ days }] = await query(`select extract(day from now() - seen)::int as days from ${schema}.boards
		where board = 'old:4'`);
	same(days, 6, 'and does not count as a run on the board');
	await age('old:1', 8);
	const empty = [await store.board('old:1', 9), await store.rank('old:1', who(300))];
	same(
		empty,
		[
			{ total: 0, rows: [] },
			{ rank: 0, best: 0, total: 0 },
		],
		'and then no longer',
	);
	same(await store.tapes('old:1', who(300), 500), null, 'nor are its tapes');
	same(
		await put('old:1', who(302), 700, '', make(stage)),
		{ rank: 1, best: 700, total: 1 },
		'the next run on it starts it afresh',
	);
	const rest = await query(`select name from ${schema}.names where name in ('OLD', 'BOTH')`);
	same(rest, [{ name: 'BOTH' }], 'and only names that are still on a board are kept');
	const bits = await query(`select board from ${schema}.sent where runner = '${who(300)}'`);
	same(bits, [], 'with nothing left of the old runs');
	await age('old:2', 8);
	await put('old:3', who(303), 700, '', make(stage));
	const swept = await query(`select board from ${schema}.boards where board = 'old:2'`);
	same(swept, [], 'a run on one board takes away the others that are too old');

	const asked = await query(`select * from ${schema}.asked`);
	ok(asked.length > 0 && !JSON.stringify(asked).includes('10.1.'), 'no address is kept as it is');
	await query(`update ${schema}.asked set minute = minute - 2`);
	await make(stage).allow('10.1.9.9', 'read', 9);
	same(
		(await query(`select * from ${schema}.asked`)).length,
		1,
		'nor how often it has asked, for more than two minutes',
	);

	// two minutes at once: requests overtake each other
	const { now } = Date;
	const start = now();
	const turns = [];
	for (const minute of [0, 1, 0, 1, 2]) {
		Date.now = () => start + minute * 60_000;
		turns.push(await store.allow('10.1.9.8', 'read', 1));
	}
	// and one is refused while the next minute begins
	const answers = [];
	for (const minute of [2, 3]) {
		Date.now = () => start + minute * 60_000;
		answers.push(store.allow(`10.1.9.${8 - (minute - 2)}`, 'read', 1));
	}
	turns.push(...(await Promise.all(answers)), await store.allow('10.1.9.8', 'read', 1));
	Date.now = now;
	same(turns, [true, true, false, false, true, false, true, true], 'each minute is counted by itself');
}

const local = await openPostgres();
try {
	tryNames();
	// by itself, because it measures time
	await tryAway();
	await tryWeb();
	await tryStore(new MemoryStore());
	await tryClient();
	console.log('  on Postgres:');
	const look: Query = async text => (await local.db.query(text)).rows as Record<string, any>[];
	await tryPostgres(stage => new PostgresStore(local.url, stage), 'preview', look);
	if (process.argv.includes('neon')) {
		const url = process.env.DATABASE_URL;
		if (!url) throw new Error('neon needs DATABASE_URL');
		console.log('  on Neon:');
		// next to the real boards, in a schema of its own, and gone afterwards
		const stage = `trial_${Date.now()}`;
		const sql = neon(url);
		// what the driver says may have the password in it
		const query: Query = text =>
			sql.query(text).catch(e => {
				throw new Error(`Neon refused: ${e.code ?? 'no answer'}`);
			});
		try {
			await tryPostgres(name => new PostgresStore(url, name), stage, query);
		} finally {
			await query(`drop schema if exists redline_${stage} cascade`);
			const kept = await query(`select nspname from pg_namespace where nspname = 'redline_${stage}'`);
			same(kept, [], 'nothing of this trial is left');
		}
	}
} catch (e) {
	failed++;
	console.log(`  FAIL  ${e instanceof Error ? e.stack : e}`);
}
await local.close();
const where = `in memory and on Postgres${process.argv.includes('neon') ? ', here and at Neon' : ''}`;
console.log(`SERVER            ${failed ? `${failed} FAILED,` : 'ok '} ${passed + failed} checks, ${where}`);
process.exit(failed ? 1 : 0);
