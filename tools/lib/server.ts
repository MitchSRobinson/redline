// Does the server judge as it should? node tools/lib/server.ts. tools/check runs this.
// Everything is tried on the boards in memory, and once more on a Postgres that runs in here.
// "neon" adds the real thing, and leaves nothing behind there. The top of tools/board says how to get its address:
//   node --env-file=build/boards.env tools/lib/server.ts neon
import { execFile, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';
import { isCode, newCode, server, withTail } from '../../server/handler.ts';
import { MemoryStore } from '../../server/memory.ts';
import { tidyName } from '../../server/names.ts';
import { type Judging, PostgresStore, SHARES, type Store, storeFrom, TAPES } from '../../server/store.ts';
import { boardKey } from '../../server/versions.ts';
import { LARGEST } from '../../src/game/api.ts';
import { LEVELS, SERIES } from '../../src/levels/index.ts';
import { autoplay } from '../../src/sim/autoplay.ts';
import { silent } from '../../src/sim/host.ts';
import { Session } from '../../src/sim/session.ts';
import { playSeries, playTape, revOf, revOfAll } from '../../src/sim/verify.ts';
import { openPostgres, urlAt } from './postgres.ts';
import { playThrough, shared as ready } from './shared.ts';
import { built, openSite, ROOT, serveWith } from './site.ts';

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

/** Where a run came, without whose it is: tools/lib/accounts.ts looks at that. */
const placed = (j: Awaited<ReturnType<Store['judge']>>) =>
	typeof j === 'string' ? j : { rank: j.rank, best: j.best, total: j.total };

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

/** A run as a person may start it: the stick a little off the middle, then a long look around. */
function lateRun() {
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
	return autoplay(level!, false, session);
}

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

	const late = lateRun();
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
	const put = async (on: string, id: string, ms: number, more: Partial<Judging> = {}) => {
		const run = (++made).toString(16).padStart(16, '0');
		return placed(await store.judge({ on, id, ms, run, name: '', tapes: [`tape ${id} ${ms}`], splits: [], ...more }));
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
	const places = (await Promise.all(crowd)).map(j => (typeof j === 'string' ? j : j.total));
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

/** Runs that are shared with a link. */
async function tryShares(store: Store) {
	const handle = server(store);
	const from = elsewhere();
	const [ann, bob] = [newRunner(), newRunner()];
	const sent = (who: typeof ann, tape: Uint8Array, name = '') => {
		return { token: who.token, name, board: level!.id, rev, tapes: [text(tape)] };
	};
	const find = (code: string) => ask(handle, query('shared', { c: code }), undefined, elsewhere());
	const gone = async (code: string, what: string) => {
		const a = await find(code);
		same([a.status, a.said, a.cache], [404, { error: 'gone' }, 'no-store'], what);
	};
	// whoever is still there from before has sent the same runs
	for (const b of [level!.id, `series:${series?.id}`])
		for (const { id } of (await store.board(boardKey(b), 100)).rows) await store.forget(id);
	/** The codes whose pages are out of date, and the boards. */
	const told: string[] = [];
	const boards: string[] = [];
	store.changed = more => {
		told.push(...(more.codes ?? []));
		boards.push(...(more.boards ?? []));
	};
	const news = (wanted: string[], what: string) => same(told.splice(0).sort(), wanted.toSorted(), what);
	const moved = (times: number, what: string) => same(boards.splice(0), Array(times).fill(boardKey(level!.id)), what);

	const both = await Promise.all([1, 2].map(() => ask(handle, 'share', sent(ann, slow.tape, 'ann'), from)));
	const { code } = both[0].said;
	ok(/^[2-9b-df-hj-km-np-tv-z]{12}$/.test(code), `a run has a code: ${code}`);
	const wanted = { code, id: ann.id, name: 'ANN', ms: slow.ms };
	same(
		both.map(a => [a.said, a.cache]),
		Array(2).fill([wanted, 'no-store']),
		'the same one for two who share it at once',
	);
	const place = await ask(handle, query('rank', { ...on, p: ann.id }), undefined, from);
	same([place.said.rank, place.said.total], [0, 0], 'sharing a run puts it on no board');
	const run = { code, board: level!.id, rev, id: ann.id, name: 'ANN', ms: slow.ms, tapes: [text(slow.tape)] };
	const got = await find(code);
	same([got.status, got.said], [200, run], 'whoever has the code gets all that a race needs');
	ok(got.cache.includes('s-maxage=3600'), 'and the edge keeps it for an hour');

	const stolen = [await ask(handle, 'share', sent(bob, slow.tape), from)];
	stolen.push(await ask(handle, 'run', sent(bob, slow.tape), from));
	same(
		stolen.map(a => [a.status, a.said]),
		Array(2).fill([409, { error: 'copied' }]),
		'nobody else can share it, or send it to the board',
	);
	moved(0, 'nor is any board told of it');
	const own = await ask(handle, 'run', sent(ann, slow.tape, 'ANN'), from);
	same([own.said.rank, own.said.ms], [1, slow.ms], 'but its runner can');
	const again = await ask(handle, 'share', sent(ann, slow.tape, 'ANN'), from);
	same(again.said, wanted, 'and gets the same code when it is on the board');
	await ask(handle, 'run', sent(ann, fast, 'ANN'), from);
	moved(2, 'the board is told of a first run, and of a better one');
	same((await find(code)).said.ms, slow.ms, 'it is still there when its runner is faster');
	const best = await ask(handle, 'share', sent(ann, fast, 'ANN'), from);
	same([best.said.ms, best.said.code !== code], [fastest, true], 'and that run has a code of its own');
	const early = await ask(handle, 'run', sent(bob, lateRun().tape, 'BOB'), from);
	const other = await ask(handle, 'share', sent(ann, lateRun().tape), from);
	same([early.status, other.said], [200, { error: 'copied' }], 'a run that somebody has sent is theirs to share');

	const pages = [code, best.said.code];
	news(pages, 'each is told once, by sharing it');
	boards.length = 0;
	await ask(handle, 'name', { token: ann.token, name: 'Dr. No' }, from);
	same((await find(code)).said.name, 'DR. NO', 'a shared run has the name that its runner has now');
	news(pages, 'and whoever keeps the page is told');
	moved(1, 'or the board');
	await ask(handle, 'run', sent(ann, slow.tape, 'LATER'), from);
	same((await find(code)).said.name, 'LATER', 'also if the name came along with a run');
	news(pages, 'which is told too');
	moved(1, 'even if that is no best');
	await ask(handle, 'share', sent(ann, slow.tape), elsewhere());
	same((await find(code)).said.name, ann.called, 'or with sharing one');
	news(pages, 'and that');
	await ask(handle, 'name', { token: ann.token, name: '' }, from);
	news([], 'the same name again is no news');
	boards.length = 0;
	await ask(handle, 'run', sent(ann, slow.tape), from);
	moved(0, 'nor is a worse run');

	const all = await store.shares(ann.id);
	same([all.total, all.rows.map(r => r.code)], [2, [code, best.said.code]], 'the owner sees what a runner shares');
	same([await store.unshare(best.said.code), await store.unshare('x')], [true, false], 'and can end one of them');
	await gone(best.said.code, 'which is then gone');
	news([best.said.code], 'as is told');
	same((await find(code)).status, 200, 'and the other is not');

	await ask(handle, 'forget', { token: ann.token }, elsewhere());
	await gone(code, 'of a runner who leaves, no shared run is left');
	news([code], 'and that is told');
	moved(1, 'with the board they were on');
	const back = await ask(handle, 'share', sent(ann, slow.tape), elsewhere());
	ok(back.status === 200 && back.said.code !== code, 'if they come back, the same run has another code');
	await gone(code, 'and the old one stays dead');
	await ask(handle, 'forget', { token: ann.token }, elsewhere());
	const freed = await ask(handle, 'share', sent(bob, slow.tape, 'BOB'), elsewhere());
	same(freed.status, 200, 'a run that nobody has any more may be shared by someone new');
	await ask(handle, 'forget', { token: bob.token }, elsewhere());

	// leaving and sharing at once: whatever comes of it, leaving once more ends it all
	const half: unknown[] = [];
	for (let n = 0; n < 5; n++) {
		const shared = [slow.tape, fast].map(t => ask(handle, 'share', sent(ann, t), elsewhere()));
		const [, ...said] = await Promise.all([ask(handle, 'forget', { token: ann.token }, elsewhere()), ...shared]);
		half.push(...said.filter(a => a.status !== 200).map(a => a.said));
		await store.forget(ann.id);
		for (const a of said) if (await store.shared(a.said.code)) half.push('still there');
	}
	same(half, [], 'whoever leaves while sharing is in the way of nothing, and can leave for good');
	told.length = 0;

	if (series) {
		const tapes = playThrough(series.levels, true)!;
		const splits = playSeries(series.levels, tapes)!.runs.map(r => r.ms);
		const about = { board: `series:${series.id}`, rev: revOfAll(series.levels) };
		const body = { token: bob.token, name: '', ...about, tapes: tapes.map(text) };
		const { said } = await ask(handle, 'share', body, elsewhere());
		const ms = splits.reduce((a, b) => a + b, 0);
		const wanted = { code: said.code, ...about, id: bob.id, name: bob.called, ms, splits, tapes: body.tapes };
		same((await find(said.code)).said, wanted, 'a series run is shared with what each level took');
		await store.forget(bob.id);
	}

	// how many one runner can share. The store does not look at tapes
	const who = (n: number) => n.toString(16).padStart(16, '5');
	const put = (n: number, id = who(1), more: Partial<Judging> = {}) => {
		const run = { on: 'many:1', id, name: '', ms: 1000 + n, run: `many ${id} ${n}`, tapes: ['tape'], splits: [] };
		return store.share({ ...run, ...more }, `${id} ${n}`);
	};
	await put(0, who(2));
	for (let n = 0; n < SHARES; n++) {
		await put(n);
		// PGlite's clock counts milliseconds
		if (n < 3) await new Promise(done => setTimeout(done, 2));
	}
	same(await put(0), { code: `${who(1)} 0`, id: who(1), name: '' }, 'sharing a run once more keeps its code');
	told.length = 0;
	await put(SHARES);
	const left = await Promise.all([0, 1, 2, SHARES].map(async n => (await store.shared(`${who(1)} ${n}`))?.ms));
	same(left, [1000, undefined, 1002, 1000 + SHARES], 'after a hundred, the one that was shared longest ago ends');
	news([`${who(1)} 1`, `${who(1)} ${SHARES}`], 'which is told');
	same((await store.shares(who(1))).total, SHARES, 'so there are a hundred');
	same((await store.shared(`${who(2)} 0`))?.ms, 1000, 'and nobody else has lost any');
	await Promise.all([1, 2].map(n => store.forget(who(n))));
	const alike = { on: 'many:1', run: 'the same' };
	const crowd = await Promise.all([1, 2, 3, 4, 5].map(n => put(0, who(n), alike)));
	same(crowd.filter(s => s !== 'copied').length, 1, 'of five who share one run at once, one can');
	await Promise.all([1, 2, 3, 4, 5].map(n => store.forget(who(n))));
	store.changed = () => {};

	// a day's worth, which counts on through the minutes
	const mail = elsewhere();
	const { now } = Date;
	const noon = Math.ceil(now() / 86_400_000) * 86_400_000 + 43_200_000;
	const turns: boolean[] = [];
	for (const [hours, times] of [
		[0, 60],
		[5, 40],
		[11, 1],
		[13, 100],
	]) {
		Date.now = () => noon + hours * 3_600_000;
		turns.push(await store.allow(mail.from, 'shared', 100, { minutes: 1440, times }));
		await store.allow(mail.from, 'read', 1);
	}
	Date.now = now;
	same(turns, [true, true, false, true], 'a limit for a day lasts until the day is over');
	await store.allow(mail.from, 'shared', 1, { minutes: 1440, times: 5_000_000 });
	const much = await ask(handle, 'share', sent(ann, slow.tape), mail);
	same([much.status, much.said], [429, { error: 'busy' }], 'five megabytes a day from one address are enough');
	same((await store.shares(ann.id)).total, 0, 'and more is not kept');
	const near = await ask(handle, 'share', sent(ann, slow.tape), { from: '2001:db8:1:1::9' });
	same(near.status, 200, 'anywhere else there is room');
	await store.forget(ann.id);
	await store.allow('2001:db8:1', 'shared', 1, { minutes: 1440, times: 5_000_000 });
	const wide = await ask(handle, 'share', sent(ann, slow.tape), { from: '2001:db8:1:2::9' });
	same(wide.status, 429, 'but not at another address of the same network');
}

/** When there is no room for more shared runs. `fill` takes all but a few bytes of it. */
async function tryFull(store: Store, fill: (left: number) => Promise<unknown>) {
	const handle = server(store);
	const [ann, bob] = [newRunner(), newRunner()];
	const sent = (who: typeof ann) => ({ token: who.token, name: '', board: level!.id, rev, tapes: [text(slow.tape)] });
	const { code } = (await ask(handle, 'share', sent(ann), elsewhere())).said;
	await fill(text(fast).length - 1);
	const full = await ask(handle, 'share', { ...sent(bob), tapes: [text(fast)] }, elsewhere());
	same([full.status, full.said], [507, { error: 'full' }], 'without room no other run can be shared');
	same((await store.shares(bob.id)).total, 0, 'nor is anything kept of it');
	const old = await ask(handle, 'share', sent(ann), elsewhere());
	same(old.said.code, code, 'one that is there already can, and stays');
	await fill(text(fast).length);
	const fits = await ask(handle, 'share', { ...sent(bob), tapes: [text(fast)] }, elsewhere());
	same(fits.status, 200, 'until there is room again');
	for (const { id } of [ann, bob]) await store.forget(id);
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
	// a page that says nothing of accounts
	page.document = { documentElement: { dataset: {} } };
	const { fetch } = globalThis;
	/** Holds back what the server says to one kind of request. */
	let slowly = '';
	let letGo = () => {};
	/** What the edge still shows, whatever has come since. */
	let edge: Response | null = null;
	/** A kind of request whose answers get lost on the way back. */
	let lost = '';
	const asked: string[] = [];
	page.fetch = async (what: string, init: RequestInit) => {
		asked.push(what);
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
		['done', [0, 0, 0], false],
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

	// a run is being shared while another tab asks to be forgotten
	const mine = { board: a.l.id, rev: revOf(a.l), tapes: [a.run.tape] };
	slowly = '/api/share';
	const sharing = online.share(mine);
	await new Promise(done => setTimeout(done, 50));
	const going = other.forgetMe();
	await new Promise(done => setTimeout(done, 50));
	letGo();
	await Promise.all([sharing, going]);
	slowly = '';
	asked.length = 0;
	same(
		[(await store.shares()).total, await online.share(mine), asked],
		[0, { error: 'silent' }, []],
		'a run that is shared meanwhile goes too, and with ONLINE off none is sent',
	);
	settings.online = true;
	lost = '/api/share';
	const nothing = await online.share(mine);
	lost = '';
	const once = (await online.share(mine)) as { code: string };
	same([nothing, isCode(once.code)], [{ error: 'waiting' }, true], 'without an answer it says so, and then it works');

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
	const share = (what: string, change: object, error = 'invalid', status = 400) =>
		refuse(`shared: ${what}`, status, error, 'share', { ...good, ...change });
	await share('an old version of a level', { rev: '0000000000000' }, 'stale', 409);
	await share('a token that is none', { token: id });
	await share('a name with a script in it', { name: '<script>' }, 'name');
	await share('a tape that ends too early', { tapes: [text(fast.subarray(0, fast.length / 2))] });
	await share('a tape that is too large', { tapes: [text(new Uint8Array(LARGEST + 1))] }, 'invalid', 413);
	await refuse('a run shared by GET', 405, 'invalid', 'share');
	await refuse('a code that nobody has', 404, 'gone', query('shared', { c: newCode() }));
	await refuse('a code that is none', 404, 'gone', query('shared', { c: "' or 1=1" }));
	await refuse('a shared run without a code', 400, 'invalid', 'shared');
	await refuse('one with a question to get around the cache', 400, 'invalid', query('shared', { c: '2', x: 1 }));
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
	same([said.rank, (await store.shares(id)).total], [0, 0], 'none of this has put anyone on a board, or been shared');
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
	await limit(6, 'six to share', 'share', bad);
	await limit(60, 'sixty questions', query('board', on));
	await limit(60, 'sixty for shared runs', query('shared', { c: withTail('2'.repeat(9)) }));
	await limit(5, 'five changes', 'name', { token, name: 'ANN' });

	// the same home, whether its zeros are written out or not
	const asks = async (address: (n: number) => string) => {
		const all = [];
		for (let n = 1; n <= 20; n++) all.push(await ask(handle, 'share', bad, { from: address(n) }));
		return all.filter(a => a.status !== 429).length;
	};
	for (const home of ['2001:db8:5:6:', '2001:db8:', '2001:db8:7:'])
		ok((await asks(n => `${home}:${n}`)) <= 12, `all addresses of ${home}:/64 count as one`);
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
	const shared = await fetch(`${url}share`, { method: 'POST', headers, body }).then(a => a.json() as any);
	const called = JSON.stringify({ token, name: 'ANN' });
	const named = await fetch(`${url}name`, { method: 'POST', headers, body: called });
	const found = await fetch(url + query('shared', { c: shared.code })).then(a => a.json() as any);
	same([named.status, found.ms, found.name], [200, fastest, 'ANN'], 'a shared run, whose runner takes a name');
	await tryPages(site.url, shared.code, (what, more) =>
		fetch(url + what, { method: 'POST', headers, body: JSON.stringify({ token, ...more }) }),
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

/** The pages of shared runs, and their pictures. `tell` the server something as the one who shares the run with this code. */
async function tryPages(url: string, code: string, tell: (what: string, more?: object) => Promise<Response>) {
	const open = async (code: string) => {
		const a = await fetch(`${url}race/${code}`);
		const html = await a.text();
		const [, run = ''] = html.match(/<script id="race" type="application\/json">(.*?)<\/script>/s) ?? [];
		const [, words = ''] = html.match(/<div class="race".*?>(.*?)<\/div>/s) ?? [];
		return { status: a.status, kept: a.headers.get('x-nextjs-cache'), html, words, run: run && JSON.parse(run) };
	};
	const draw = async (code: string) => {
		const a = await fetch(`${url}race/${code}/picture.png`);
		const bytes = Buffer.from(await a.arrayBuffer());
		const is = a.status === 200 && [a.headers.get('content-type'), bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
		return { status: a.status, kept: a.headers.get('x-nextjs-cache'), is, bytes };
	};
	const first = await open(code);
	const [, picture] = first.html.match(/<meta property="og:image" content="(.*?)"/) ?? [];
	same(
		[first.status, first.words.includes('>ANN<'), first.run.tapes, first.html.includes('content="noindex"')],
		[200, true, [text(fast)], true],
		'a shared run has a page with all of it, which is not to be listed',
	);
	same(picture, `https://redline-parkour.vercel.app/race/${code}/picture.png`, 'that says where its picture is');
	const drawn = await draw(code);
	same([drawn.status, drawn.is], [200, ['image/png', 1200, 630]], 'and there it is');
	same([(await open(code)).kept, (await draw(code)).kept], ['HIT', 'HIT'], 'both are kept');
	await tell('name', { name: 'ANNABEL' });
	const [renamed, redrawn] = [await open(code), await draw(code)];
	ok(
		renamed.words.includes('>ANNABEL<') && renamed.run.name === 'ANNABEL' && !redrawn.bytes.equals(drawn.bytes),
		'until the runner takes another name',
	);
	await tell('forget');
	const gone = await open(code);
	same(
		[gone.status, gone.words.includes('GONE'), gone.run, (await draw(code)).status, gone.html.includes('ANNABEL')],
		[200, true, null, 404, false],
		'or is forgotten: then the page says that it is gone',
	);

	const rude = await open(ready.rude.code);
	ok(!/<img src=x/.test(rude.html) && rude.run.name === ready.rude.name, 'a name is never a piece of the page');
	const changed = await open(ready.changed.code);
	ok(changed.words.includes('IT HAS CHANGED') && changed.words.includes('0:13.427'), 'a changed level says so');
	const whole = await open(ready.series.code);
	same([whole.run.tapes.length, whole.run.splits.length], [5, 5], 'a series has five tapes, and five times');

	const odd = await Promise.all(['x', '%3Cscript%3E', code.toUpperCase()].map(open));
	ok(
		odd.every(a => a.status === 200 && a.words.includes('GONE')),
		'what is no code leads to the same page',
	);
}

/**
 * The same with a database behind the published server, which may be slow, and is used by others too. `query` looks into
 * it, and `late` holds an answer back.
 */
async function tryKept({ url, late, asked }: Awaited<ReturnType<typeof openPostgres>>, query: Query) {
	const site = await serveWith(built(), url);
	const post = async (what: string, body: object) => {
		const headers = { 'content-type': 'application/json', 'x-real-ip': elsewhere().from };
		const a = await fetch(`${site.url}api/${what}`, { method: 'POST', headers, body: JSON.stringify(body) });
		return { status: a.status, said: (await a.json()) as any };
	};
	/** Somebody of this name shares a run. Each needs one of their own. */
	const runs = LEVELS.filter(l => fs.existsSync(path.join(RED, `${l.id}.tape`)));
	const share = async (name: string) => {
		const { token, id } = newRunner();
		const l = runs.shift()!;
		const tapes = [text(fs.readFileSync(path.join(RED, `${l.id}.tape`)))];
		const { said } = await post('share', { token, name, board: l.id, rev: revOf(l), tapes });
		const open = async () => {
			const a = await fetch(`${site.url}race/${said.code}`);
			const html = await a.text();
			return html.includes(name) ? name : html.includes('GONE') ? 'GONE' : a.status;
		};
		const picture = () => fetch(`${site.url}race/${said.code}/picture.png`).then(a => a.status);
		return { token, id, code: said.code as string, open, picture };
	};

	const ann = await share('ANN');
	same([await ann.open(), await ann.open()], ['ANN', 'ANN'], 'a race page with a database behind it');
	const bob = await share('BOB');
	const cat = await share('CAT');
	const dan = await share('DAN');
	await Promise.all([ann, bob, cat, dan].map(r => r.open()));

	await Promise.all([
		(async () => {
			late.push({ words: 'for update', about: bob.id, ms: 5600 });
			const first = await post('forget', { token: bob.token });
			same([first.status, await bob.open()], [503, 'GONE'], 'a page goes although the answer of the database got lost');
		})(),
		(async () => {
			late.push({ words: 'set name = ', about: cat.id, ms: 5600 });
			const first = await post('name', { token: cat.token, name: 'KIM' });
			const now = await fetch(`${site.url}race/${cat.code}`).then(a => a.text());
			same([first.status, now.includes('KIM'), now.includes('>CAT<')], [503, true, false], 'so does an old name');
		})(),
		(async () => {
			const ivy = await share('IVY');
			late.push({ words: 'select board as on', about: ivy.code, ms: 1500 });
			const opening = ivy.open();
			await new Promise(done => setTimeout(done, 400));
			const left = await post('forget', { token: ivy.token });
			same([left.status, await opening], [200, 'IVY'], 'a runner leaves while their page is being made');
			let now;
			for (let n = 0; n < 20 && (now = await ivy.open()) !== 'GONE'; n++)
				await new Promise(done => setTimeout(done, 500));
			same(now, 'GONE', 'which then does not stay');
		})(),
	]);

	// whoever makes codes up is in nobody's way
	asked.length = 0;
	const made = await Promise.all(
		Array.from({ length: 100 }, () => fetch(`${site.url}race/${newCode()}`).then(a => a.status)),
	);
	same(
		[[...new Set(made)], asked.length <= 1],
		[[200], true],
		`a hundred codes that are made up are ${asked.length} questions to the database`,
	);
	const fay = await share('FAY');
	same([await fay.open(), await fay.picture()], ['FAY', 200], 'and a link that was made here still works');

	// somebody else has changed the database, and the page does not hear of it. Dan's is told for the second time by now
	await new Promise(done => setTimeout(done, 1500));
	await dan.open();
	same(await dan.picture(), 200, 'a picture is kept too');
	await query(`delete from redline_dev.shared where code = '${dan.code}'`);
	same(await dan.open(), 'DAN', 'a run that the owner takes away is there for a while');
	// its secret was another one then: a new password for the database
	const old = withTail('b'.repeat(9), 'an older secret');
	await query(`update redline_dev.shared set code = '${old}' where code = '${fay.code}'`);
	for (let n = 0; n < 2; n++) {
		site.later();
		await new Promise(done => setTimeout(done, 300));
	}
	same([await dan.open(), await dan.picture()], ['GONE', 404], 'but after eight days nobody gets to see it');
	const html = await fetch(`${site.url}race/${old}`).then(a => a.text());
	ok(html.includes('FAY'), 'a code from before the secret was another one works as well');
	await query('drop schema redline_dev cascade');
	site.close();
}

async function tryStore(store: Store) {
	await tryRuns(store);
	await trySeries(store);
	await tryRanks(store);
	await tryShares(store);
	await tryNonsense(store);
	await tryLimits(store);
}

type Query = (text: string) => Promise<Record<string, any>[]>;
type Make = (stage: string, kind?: typeof PostgresStore) => PostgresStore;

const FILL = { on: 'fill:1', id: 'f'.repeat(16), name: '', ms: 1, run: 'fill', splits: [] };

/** What only a database can get wrong. `query` looks into it, past the store. */
async function tryPostgres(make: Make, stage: string, query: Query) {
	const store = make(stage);
	const schema = `redline_${stage}`;
	const first = await Promise.all(Array.from({ length: 8 }, () => make(stage).rank('first:1', 'a'.repeat(16))));
	same(first, Array(8).fill({ rank: 0, best: 0, total: 0 }), 'eight at once find no tables, and make them');
	await tryStore(store);

	const who = (n: number) => n.toString(16).padStart(16, 'c');
	let made = 0;
	const put = async (on: string, id: string, ms: number, name = '', by = store) => {
		const run = (++made).toString(16).padStart(16, 'd');
		return placed(await by.judge({ on, id, ms, run, name, tapes: [`tape ${ms}`], splits: [1, 2] }));
	};

	// three boards, seventy runners who get better, change their names and leave, forty things at a time
	const crowd = Array.from({ length: 70 }, (_, n) => n);
	const todo: (() => Promise<unknown>)[] = crowd.flatMap(n => [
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

	// the same with shared runs, with a board or without
	const sharing = crowd.slice(0, 40).flatMap(n => [
		...[1, 2, 3].map(r => async () => {
			const run = { on: `crowd:${r % 2}`, id: who(n), name: '', ms: r, run: `${n} ${r}`, tapes: ['t'], splits: [] };
			await store.share(run, `${n} ${r}`);
		}),
		() => store.forget(who(n)),
		() => put('crowd:0', who(n), 900),
		() => store.share({ ...FILL, id: who(n), tapes: ['t'] }, `fill ${n}`),
	]);
	// some come back at the end
	const back = [1, 2, 3].map(n => async () => {
		await store.forget(who(n));
		await store.share(
			{ on: 'crowd:0', id: who(n), name: '', ms: 1, run: `back ${n}`, tapes: ['t'], splits: [] },
			`back ${n}`,
		);
	});
	todo.push(...sharing, ...back);
	await Promise.all(Array.from({ length: 40 }, some));
	const held = await query(`select count(distinct run)::int as runs, count(*)::int as rows from ${schema}.shared`);
	ok(held[0].runs === held[0].rows && held[0].rows > 0, 'many who share and leave at once: no run is shared twice');
	await Promise.all(crowd.slice(0, 40).map(n => store.forget(who(n))));
	const remains = await query(`select code from ${schema}.shared where runner like 'cccc%'`);
	same(remains, [], 'and nothing is left of who has left');

	// others send the run of somebody who is leaving at that moment
	const odd: unknown[] = [];
	for (let n = 0; n < 8; n++) {
		const run = (++made).toString(16).padStart(16, 'd');
		const copy = { on: 'leave:1', ms: 900, run, name: '', tapes: ['tape'], splits: [] };
		await store.judge({ ...copy, id: who(400) });
		const copies = [1, 2, 3, 4].map(i => store.judge({ ...copy, id: who(400 + i) }));
		const [, ...said] = await Promise.all([store.forget(who(400)), ...copies]);
		odd.push(...said.filter(j => j !== 'copied' && j !== 'out' && !(j.rank > 0 && j.best === 900)));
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

	// shared runs, here in previews
	const lent = (n: number, name: string) =>
		store.share({ ...FILL, id: who(n), name, run: `lent ${n}`, tapes: ['tape'] }, `lent ${n}`);
	for (const [n, name] of [
		[310, 'KEEPS'],
		[311, 'ENDS'],
		[312, 'SHARES'],
	] as const)
		await lent(n, name);
	const since = (table: string, days: number, which: string) =>
		query(`update ${schema}.${table} set seen = now() - interval '${days} days' where ${which}`);
	await since('names', 9, `name in ('KEEPS', 'ENDS', 'SHARES')`);
	await since('shared', 6, `code = 'lent 310'`);
	await since('shared', 8, `code = 'lent 311'`);
	same(await store.shared('lent 311'), null, 'in a preview a shared run is gone after a week');
	await put('old:5', who(304), 700, '', make(stage));
	const sharers = await query(`select name, code from ${schema}.names left join ${schema}.shared using (runner)
		where name in ('KEEPS', 'ENDS', 'SHARES') order by name`);
	same(
		sharers,
		[
			{ name: 'KEEPS', code: 'lent 310' },
			{ name: 'SHARES', code: 'lent 312' },
		],
		'the name of who shares a run is kept without any board, and no longer than that',
	);
	await tryFull(store, async left => {
		await store.forget(FILL.id);
		const { bytes } = await store.shares();
		await store.share({ ...FILL, tapes: ['tape'] }, 'fill');
		await query(`update ${schema}.shared set bytes = ${store.room - bytes - left} where code = 'fill'`);
	});
	await store.forget(FILL.id);

	// the next change: a column that is missing, which eight find out at once
	class Next extends PostgresStore {
		protected override steps() {
			return {
				...super.steps(),
				colour: [this.sql`alter table ${this.tables.names} add column colour text default 'red'`],
			};
		}
		async colours() {
			return (await this.ask(this.sql`select distinct colour from ${this.tables.names}`))[0];
		}
	}
	/** Another branch, whose previews use the same tables and know nothing of colours. */
	class Other extends PostgresStore {
		protected override steps() {
			return {
				...super.steps(),
				size: [this.sql`alter table ${this.tables.names} add column size text default 'small'`],
			};
		}
		async sizes() {
			return (await this.ask(this.sql`select distinct size from ${this.tables.names}`))[0];
		}
	}
	const next = make(stage, Next) as Next;
	const colours = await Promise.all(Array.from({ length: 8 }, () => next.colours()));
	same(colours, Array(8).fill([{ colour: 'red' }]), 'eight at once find a column missing, and add it');
	same(await (make(stage, Other) as Other).sizes(), [{ size: 'small' }], 'another branch still gets a step of its own');
	const taken = await query(`select step from ${schema}.steps order by step`);
	same(
		taken.map(t => t.step),
		['accounts', 'boards', 'colour', 'shared runs', 'size'],
		'each step has been taken once',
	);
	await lent(313, 'BEFORE');
	await put('old:6', who(313), 700, 'BEFORE');
	same((await store.shares(who(313))).total, 1, 'and a server from before that goes on as it did');
	await store.forget(who(313));

	const asked = await query(`select * from ${schema}.asked`);
	ok(asked.length > 0 && !JSON.stringify(asked).includes('10.1.'), 'no address is kept as it is');
	await query(`update ${schema}.asked set minute = (extract(epoch from now()) / 60)::int - 3`);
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

/** The last commit whose server made its tables without counting the steps: what runs for everyone before race links do. */
const BEFORE = 'd9e81bf';

/** The server from before race links: its database as it left it, and both of them at work on it. */
async function tryHistory(url: string, query: Query) {
	const file = path.join(ROOT, `build/store-before-${process.pid}.ts`);
	let Before: typeof PostgresStore;
	try {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, execFileSync('git', ['show', `${BEFORE}:server/store.ts`], { cwd: ROOT }));
		({ PostgresStore: Before } = await import(file));
	} finally {
		fs.rmSync(file, { force: true });
	}
	// production, where shared runs stay
	const schema = 'redline_production';
	const old = new Before(url, 'production');
	const who = (n: number) => n.toString(16).padStart(16, 'e');
	let made = 0;
	const run = (on: string, n: number, ms: number, name = '') => {
		return { on, id: who(n), ms, run: `run ${++made}`, name, tapes: [`tape ${ms}`], splits: [ms] };
	};
	const first = run('a:1', 1, 500, 'ANN');
	await old.judge(first);
	await old.judge(run('a:1', 2, 600, 'BOB'));
	await old.judge(run('b:1', 2, 700, 'BOB'));
	await old.allow('10.0.0.1', 'run', 9);
	const all = () =>
		Promise.all(
			['boards', 'names', 'bests', 'sent', 'asked'].map(t => query(`select * from ${schema}.${t} t order by t::text`)),
		);
	const before = JSON.stringify(await all());
	const tables = async () => (await query(`select tablename from pg_tables where schemaname = '${schema}'`)).length;
	same(await tables(), 5, 'the server from before has five tables');

	// eight new servers find out at once that there is more to have, while the old one goes on
	const news = Array.from({ length: 8 }, () => new PostgresStore(url, 'production'));
	const reading = news.map(async (s, n) => (n % 2 ? await s.shared('x') : (await s.board('a:1', 9)).total));
	const place = old.rank('a:1', who(2));
	same(
		[await Promise.all(reading), (await place).rank],
		[[2, null, 2, null, 2, null, 2, null], 2],
		'eight new ones read its boards, and add what is missing',
	);
	same(await tables(), 10, 'five more');
	same(JSON.stringify(await all()), before, 'and everything that was there is as it was');
	const [store] = news;
	same(
		(await store.judge(first)) !== 'copied' && (await store.rank('a:1', who(1))).best,
		500,
		'and goes on from there',
	);

	// the old one on the new tables
	const shared = { ...run('a:1', 1, 900, 'ANN'), run: 'shared' };
	await store.share(shared, 'ann');
	await store.share(run('a:1', 3, 901, 'CAT'), 'cat');
	same(await old.judge(run('a:1', 3, 450, 'CATO')), { rank: 1, best: 450, total: 3 }, 'the old one judges');
	same((await store.shared('cat'))?.name, 'CATO', 'and what it calls a runner counts for what they share');
	await old.rename(who(1), 'ANNA');
	same((await store.shared('ann'))?.name, 'ANNA', 'so does what it renames them');
	same(
		[(await old.board('a:1', 9)).total, (await old.tapes('a:1', who(3), 450))?.tapes],
		[3, ['tape 450']],
		'it reads',
	);
	const day = { minutes: 1440, times: 7 };
	await store.allow('10.0.0.2', 'shared', 9, day);
	await new Before(url, 'production').allow('10.0.0.2', 'read', 9);
	same(await store.allow('10.0.0.2', 'shared', 9, day), false, 'it leaves alone what is counted by the day');
	await old.forget(who(1));
	same(await store.shared('ann'), null, 'and when it forgets a runner, what they have shared is gone as well');

	// more than a year
	await query(`update ${schema}.shared set seen = now() - interval '400 days'`);
	await query(`update ${schema}.names set seen = now() - interval '400 days'`);
	await query(`update ${schema}.boards set seen = now() - interval '400 days' where board <> 'b:1'`);
	await new PostgresStore(url, 'production').judge(run('b:1', 4, 800));
	same((await query(`select board from ${schema}.boards`)).length, 1, 'boards that nobody runs on end');
	same((await store.shared('cat'))?.name, 'CATO', 'but not a shared run in production, or the name of its runner');
	await query(`drop schema ${schema} cascade`);

	// and the other way round: a new database that the old one is the first to use, and the new one
	await new Before(url, 'trial_a').judge(first);
	await new PostgresStore(url, 'trial_a').share(run('a:1', 1, 900), 'a');
	await new PostgresStore(url, 'trial_b').judge(first);
	same((await new Before(url, 'trial_b').board('a:1', 9)).total, 1, 'either may be the first to use a database');
}

/** tools/board, on the boards of development. */
async function tryTool(url: string) {
	const store = new PostgresStore(url, 'dev');
	const handle = server(store);
	const { token, id } = newRunner();
	const body = { token, name: 'ANN', board: level!.id, rev, tapes: [text(slow.tape)] };
	const { code } = (await ask(handle, 'share', body)).said;
	const [, board] = [(await ask(handle, 'run', { ...body, tapes: [text(fast)] })).status, level!.id];
	const other = (await ask(handle, 'share', { ...body, tapes: [text(fast)] })).said.code;
	// with postgres.ts it finds the database of this process
	const args = ['--import', path.join(ROOT, 'tools/lib/postgres.ts'), path.join(ROOT, 'tools/board')];
	const tool = (...what: string[]) =>
		new Promise<string>(done => {
			const env = { ...process.env, DATABASE_URL: url };
			execFile(process.execPath, [...args, ...what], { env }, (_, out, err) => done(out + err));
		});
	const says = async (what: string[], wanted: RegExp[], why: string) => {
		const said = await tool(...what);
		const missing = wanted.filter(w => !w.test(said));
		ok(!missing.length, missing.length ? `${why}: no ${missing.join()} in ${said}` : why);
	};
	await says([board], [/1 runners/, /ANN/], 'tools/board shows a board');
	const mine = [/^ANN$/m, /1 of 1 {2}tape/, new RegExp(code), new RegExp(other), /shares 2 runs, 0\.0 MB/];
	await says(['show', id], mine, 'a runner, with what they share');
	await says(['shared'], [new RegExp(`${code}.* ${id} {2}ANN`), /shares 2 runs, 0\.0 of 50 MB/], 'all that is shared');
	await says(['unshare', code], [/ENDED/, /DOES NOT KNOW/], 'and ends one shared run, which it cannot tell anybody');
	same([await store.shared(code), (await store.shared(other))?.ms], [null, fastest], 'and no other');
	await says(['unshare', code], [/no run/], 'which it can do once');
	await says(['remove', id], [/REMOVED/], 'it removes a runner');
	same([await store.shared(other), (await store.rank(boardKey(board), id)).rank], [null, 0], 'wholly');

	// somebody with an account, and a guest who has become part of it
	const [home, away] = [newRunner().id, newRunner().id];
	await store.join({ google: 'a', name: 'EVE', session: 'a', id: home });
	await store.judge({ on: boardKey(board), id: away, ms: 9000, run: 'away', name: '', tapes: ['t'], splits: [] });
	await store.me({ session: 'a', id: away });
	const account = /account since 20\d\d-\d\d-\d\d, signed in on 1 browsers, with 1 guests/;
	await says(['accounts'], [new RegExp(`${home} {2}EVE`), /, with 1 guests/, /^1 accounts/m], 'it lists accounts');
	await says(['show', home], [/^EVE$/m, account, /1 of 1 {2}tape/], 'says who has one');
	await says(['show', away], [new RegExp(`${away} is now ${home}`), /^EVE$/m, account], 'and who is part of one');
	await says(['remove', away], [/REMOVED/], 'and removes a runner with their account');
	same((await store.accounts()).total, 0, 'of which nothing is left');
	await says(['show', home], [/on no board/], 'nor of the runner');
}

const local = await openPostgres();
try {
	tryNames();
	// by itself, because it measures time
	await tryAway();
	await tryWeb();
	const memory = new MemoryStore();
	await tryStore(memory);
	await tryFull(memory, async left => {
		await memory.forget(FILL.id);
		const { bytes } = await memory.shares();
		await memory.share({ ...FILL, tapes: ['x'.repeat(memory.room - bytes - left)] }, 'fill');
	});
	await tryClient();
	console.log('  on Postgres:');
	const look: Query = async text => (await local.db.query(text)).rows as Record<string, any>[];
	await tryPostgres((stage, kind = PostgresStore) => new kind(local.url, stage), 'preview', look);
	await tryHistory(local.url, look);
	await tryTool(local.url);
	await tryKept(local, look);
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
			await tryPostgres((name, kind = PostgresStore) => new kind(url, name), stage, query);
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
ok(!/[0-9a-f]{16}|RUNNER/.test(logged.join()), `no runner is in the log: ${new Set(logged).size} kinds of lines`);
await local.close();
const where = `in memory and on Postgres${process.argv.includes('neon') ? ', here and at Neon' : ''}`;
console.log(`SERVER            ${failed ? `${failed} FAILED,` : 'ok '} ${passed + failed} checks, ${where}`);
process.exit(failed ? 1 : 0);
