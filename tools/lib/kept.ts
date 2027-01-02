// Do the public pages see the boards as they are, and leave the database alone? node tools/lib/kept.ts. tools/check runs this.
// First what is kept by itself, with the cache of Next.js and boards of twenty thousand, in memory and on a Postgres that
// runs in here. Then the published server, with pages that are asked for over and over.
import { execFile } from 'node:child_process';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
// before anything else of Next.js
import 'next/dist/server/node-environment-baseline.js';
import fileSystemCache from 'next/dist/server/lib/incremental-cache/file-system-cache.js';
import { IncrementalCache } from 'next/dist/server/lib/incremental-cache/index.js';
import { signed, withTail } from '../../server/handler.ts';
import { Kept, ROWS, tagsOf } from '../../server/kept.ts';
import { MemoryStore } from '../../server/memory.ts';
import { type Judging, PostgresStore, type Store } from '../../server/store.ts';
import { boardKey, boardNames } from '../../server/versions.ts';
import type { RaceSent } from '../../src/game/api.ts';
import { boardPage } from '../../src/game/pages.ts';
import { clock } from '../../src/game/settings.ts';
import { LEVELS, SERIES } from '../../src/levels/index.ts';
import { autoplay } from '../../src/sim/autoplay.ts';
import { playTape, revOf } from '../../src/sim/verify.ts';
import { openPostgres } from './postgres.ts';
import { ROOT, built, openSite, serveWith } from './site.ts';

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
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));

// --- what is kept, by itself ------------------------------------------------------

// Node and TypeScript do not agree on what this file gives
const FileSystemCache = (fileSystemCache as unknown as { default: typeof fileSystemCache }).default;
/** Where Next.js keeps things, which here also says how large the pieces are. */
const sizes = new Map<string, number>();
let read = 0;
class Measured extends FileSystemCache {
	override async get(...args: Parameters<fileSystemCache['get']>) {
		const got = await super.get(...args);
		if (got) read += sizes.get(args[0]) ?? 0;
		return got;
	}
	override async set(...args: Parameters<fileSystemCache['set']>) {
		// as Vercel is sent it
		sizes.set(args[0], JSON.stringify(args[1]).length);
		await super.set(...args);
		// what is told within the same millisecond counts for what was before it
		await sleep(2);
	}
}

/** Another cache, in which there is nothing yet. */
function newCache() {
	// its memory is that of the whole process
	for (const key of sizes.keys()) (FileSystemCache as any).memoryCache.remove(key);
	sizes.clear();
	const how = {
		dev: false,
		minimalMode: false,
		flushToDisk: false,
		requestHeaders: {},
		previewProps: { previewModeId: 'none' },
	};
	const cache = new IncrementalCache({
		...how,
		prerenderManifest: { routes: {}, dynamicRoutes: {}, notFoundRoutes: [] },
		maxMemoryCacheSize: 500_000_000,
		CurCacheHandler: Measured,
	} as any);
	return ((globalThis as any).__incrementalCache = cache);
}

const BIG = 20_000;
const [big, other] = [LEVELS[0].id, LEVELS[1].id];
const wide = `series:${SERIES[0].id}`;
const who = (n: number) => createHash('sha256').update(`runner ${n}`).digest('hex').slice(0, 16);
/** Every seventh has no name of their own. */
const called = (n: number) => (n % 7 ? `RUNNER_UP ${n}`.padEnd(16, 'W').slice(0, 16) : '');

/** Boards with this many on them: the fastest is number 0, who is on all of them. */
type Fill = (store: Store, on: string, many: number, series: boolean) => Promise<void>;

const fillMemory: Fill = async (store, on, many, series) => {
	const { boards, names } = store as any;
	const runners = new Map();
	for (let n = 0; n < many; n++) {
		const ms = 10_000 + n * 3;
		const splits = series ? [1, 2, 3, 4, ms - 10] : [];
		runners.set(who(n), { ms, seq: n, splits, tapes: n < 50 ? [`tape ${n}`] : null, runs: [] });
		names.set(who(n), called(n));
	}
	boards.set(on, { seq: many, runners, sent: new Map() });
};

async function tryKept(what: string, make: () => Store, fill: Fill) {
	console.log(`  ${what}:`);
	const cache = newCache();
	const store = make();
	/** The questions that reach the store. */
	const asked: string[] = [];
	const counting = new Proxy(store, {
		get(_, name: keyof Store) {
			const it = store[name] as any;
			if (typeof it !== 'function') return it;
			return (...args: unknown[]) => {
				asked.push(name);
				return it.apply(store, args);
			};
		},
	});
	let quiet = false;
	store.changed = news => {
		if (!quiet) for (const tag of tagsOf(news)) void cache.revalidateTag(tag, { expire: 0 });
	};
	const questions = () => asked.splice(0).length;
	const kept = new Kept(counting);

	same(
		(await kept.page(big))!,
		{ total: 0, best: 0, found: 0, pages: 1, rows: [] },
		'a board that is empty has one page',
	);
	same([(await kept.overview()).length, await kept.runner(who(1))], [boardNames().length, null], 'and nobody is there');
	same(questions(), boardNames().length, 'each board is asked for once');
	await cache.revalidateTag(
		boardNames().flatMap(b => tagsOf({ boards: [boardKey(b)] })),
		{ expire: 0 },
	);

	for (const board of boardNames()) {
		const many = board === big || board === wide ? BIG : 150;
		await fill(store, boardKey(board), many, board.startsWith('series:'));
	}
	let from = performance.now();
	const first = (await kept.page(big))!;
	const took = performance.now() - from;
	same([first.total, first.pages, first.rows.length], [BIG, BIG / ROWS, ROWS], `a board of ${BIG}: its first page`);
	const row = { rank: 1, id: who(0), name: `RUNNER ${who(0).slice(0, 4).toUpperCase()}`, ms: 10_000 };
	same({ ...first.rows[0], medal: 0 }, { ...row, medal: 0, ghost: true, splits: [] }, 'with who is first');
	const whole = (await store.board(boardKey(big), BIG)).rows;
	// as on the first page, where a piece begins, and the last
	let right = true;
	for (const page of [1, 2, 20, 21, 22, 100, 199, 200]) {
		const { rows } = (await kept.page(big, page))!;
		right &&= rows.length === ROWS;
		right &&= rows.every((r, i) => r.rank === (page - 1) * ROWS + i + 1 && r.id === whole[r.rank - 1].id);
		right &&= rows.every(r => r.ms === whole[r.rank - 1].ms && r.ghost === whole[r.rank - 1].tape);
	}
	ok(right, 'every page has the right runners on it');
	const none = [0, -1, 1.5, NaN, Infinity, 201, 1e15].map(n => kept.page(big, n));
	same(await Promise.all([...none, kept.page('nowhere')]), Array(8).fill(null), 'and there are no others');
	same(questions(), 1, 'all of it with one question');

	const look = async (text: string, page = 1) => (await kept.search(big, text, page))!;
	const found = await look(' _up 12345 ');
	same([found.found, found.rows[0].rank, found.rows[0].name], [1, 12346, called(12345)], 'a search, by part of a name');
	same(
		[found.best, (await kept.page(big, 200))!.best],
		[10_000, 10_000],
		'which knows the best time, as every page does',
	);
	same((await look(row.name.toLowerCase())).rows.at(0)?.id, who(0), 'also of one who has not chosen any');
	const many = [await look('UP 1'), await look('UP 1', 2)];
	ok(many[0].found > 5000 && many[1].rows[0].rank > many[0].rows[99].rank, 'one that finds thousands has pages');
	same((await look('')).found, BIG, 'one for nothing is the board');
	const odd = ['<b>', "' or 1=1", 'X'.repeat(17), 'X'.repeat(100_000), '\u0000', 'NOBODY HERE'];
	same(
		await Promise.all(odd.map(t => look(t).then(a => a.found))),
		odd.map(() => 0),
		'and nonsense finds nobody',
	);
	same(await kept.search('nowhere', 'X'), null, 'on a board that there is');
	same(questions(), 0, 'without any question');

	// whoever comes to another server finds what the first has kept
	const second = new Kept(counting);
	read = 0;
	await second.page(big, 100);
	const page = read;
	read = 0;
	from = performance.now();
	await second.search(big, 'UP 1');
	const searched = performance.now() - from;
	const search = read;
	read = 0;
	await second.search(big, 'UP 2');
	const again = read;
	same(questions(), 0, 'another server need not ask either');
	const largest = Math.max(...sizes.values()) / 1000;
	ok(largest < 400, `no piece is larger than ${largest.toFixed()} KB`);
	const kb = (n: number) => `${(n / 1000).toFixed()} KB`;
	console.log(
		`  W     ${BIG} runners: read and kept in ${took.toFixed()} ms, a search by another server took ${searched.toFixed()} ms`,
	);
	console.log(`  W     a page reads ${kb(page)}, the first search ${kb(search)}, and the next ${kb(again)}`);

	await store.share(
		{ on: boardKey(big), id: who(3), name: called(3), ms: 9, run: 'a', tapes: ['a'], splits: [] },
		'new',
	);
	await store.share(
		{ on: `${big}:old`, id: who(3), name: called(3), ms: 8, run: 'b', tapes: ['a'], splits: [] },
		'old',
	);
	const third = new Kept(counting);
	from = performance.now();
	const runner = (await third.runner(who(3)))!;
	console.log(
		`  W     a runner's page by a server that has read nothing took ${(performance.now() - from).toFixed()} ms`,
	);
	same(
		[runner.name, runner.places.length, runner.places.every(p => p.rank === 4 && p.ghost && p.total >= 150)],
		[called(3), boardNames().length, true],
		'a runner has a place on every board',
	);
	ok(
		runner.places.at(-6)!.splits.length === 5 && Object.values(runner.medals).reduce((a, b) => a + b) > 0,
		'with medals, and what each level of a series took',
	);
	same(
		runner.shared.map(s => [s.ms, s.board, s.changed]).sort(),
		[
			[8, big, true],
			[9, big, false],
		],
		'and what they share, of older levels too',
	);
	same((await third.runner(who(149)))?.places.length, 36, 'the last of a small board too');
	same(
		(await third.runner(who(BIG - 1)))?.places.map(p => p.rank),
		[BIG, BIG],
		'and of a large one',
	);
	const over = await third.overview();
	same([over.length, over[0].total, over[0].first?.id], [36, BIG, who(0)], 'every board in one list');
	same(asked.splice(0).sort().join(), `${Array(34).fill('board').join()},board,links`, 'each was asked for once');

	// a thousand visits of each kind, made up or not
	const nobody = () => randomBytes(8).toString('hex');
	from = performance.now();
	for (let n = 0; n < 1000; n++) {
		const board = boardNames()[n % 36];
		const visitor = n % 2 ? third : second;
		await visitor.page(board, n % 9);
		await visitor.search(big, n % 3 ? `UP ${n}` : nobody().slice(0, 9));
		await visitor.runner(n % 2 ? who(n) : nobody());
		await visitor.runner(['', 'x', '../..', 'A'.repeat(16)][n % 4]);
		await visitor.ghost(board, n % 2 ? who(n % 150) : nobody());
	}
	const ghosts = asked.filter(a => a === 'tapes').length;
	same(
		[ghosts, questions() - ghosts],
		[36 * 50 > ghosts ? ghosts : 0, 0],
		`five thousand visits: ${ghosts} ghosts are asked for, and nothing else`,
	);
	console.log(`  W     they took ${((performance.now() - from) / 1000).toFixed(1)} s`);
	for (const n of [1, 3, 5]) await new Kept(counting).ghost(boardNames()[n], who(n));
	same(questions(), 0, 'and each of those once');
	same((await kept.ghost(other, who(7)))?.tapes, ['tape 7'], 'which is the run of this runner');
	same((await kept.ghost(other, who(60)))?.tapes, null, 'whoever is not among the first fifty has none');
	questions();

	// changes
	let made = 0;
	const run = (id: string, ms: number, name = ''): Judging => {
		return { on: boardKey(other), id, ms, name, run: `run ${++made}`, tapes: [`tape ${ms}`], splits: [] };
	};
	const at = async (by = second) => (await by.place(other, who(200)))?.rank ?? 0;
	same(await at(), 0, 'somebody is not on a board');
	await store.judge(run(who(200), 10_001, 'NEW'));
	same([await at(), await at(third), await at(kept)], [2, 2, 2], 'until they run there: every server knows');
	same(questions(), 1, 'after one question');
	await store.judge(run(who(200), 10_002, 'NEW'));
	same([await at(), questions()], [2, 0], 'a run that is no best changes nothing');
	same((await kept.ghost(other, who(200)))?.tapes, ['tape 10001'], 'theirs can be raced');
	same((await kept.ghost(other, who(49)))?.tapes, null, 'and who was fiftieth has no ghost any more');
	await store.judge(run(who(200), 10_002, 'NEWER'));
	const names = async () => [(await second.place(other, who(200)))?.name, (await third.runner(who(200)))?.name];
	same(await names(), ['NEWER', 'NEWER'], 'unless it brings another name');
	await store.rename(who(200), 'NEWEST');
	same(await names(), ['NEWEST', 'NEWEST'], 'or they take one');
	questions();
	await store.rename(who(200), 'NEWEST');
	same([await names(), questions()], [['NEWEST', 'NEWEST'], 0], 'the same name once more is no news');
	await kept.ghost(other, who(200));
	questions();
	const shared = run(who(200), 20_000, 'NEWEST');
	await store.share(shared, 'one');
	same(
		(await third.runner(who(200)))?.shared.map(s => s.code),
		['one'],
		'what they share is there at once',
	);
	await store.share(shared, 'two');
	await third.runner(who(200));
	same(questions(), 1, 'and sharing it again changes nothing');
	const link = async (code: string) => {
		const run = await third.race(code);
		return run && [run.name, run.ms, run.board, run.tapes];
	};
	const ours = withTail('q'.repeat(9), store.secret);
	await store.share({ ...shared, run: 'another' }, ours);
	same(await link(ours), ['NEWEST', 20_000, other, shared.tapes], 'the run behind a link is all there');
	questions();
	for (let n = 0; n < 1000; n++) await third.race(n % 2 ? ours : randomBytes(6).toString('hex'));
	same(questions(), 0, 'and a thousand links, half of them made up, are no question');
	await store.unshare(ours);
	same(await link(ours), null, 'it ends at once');
	await store.unshare('one');
	same((await third.runner(who(200)))?.shared, [], 'and gone when it ends');
	await store.forget(who(200));
	const after = [await at(), await third.runner(who(200)), (await kept.search(other, 'NEWEST'))?.found];
	same(after, [0, null, 0], 'whoever is forgotten is on none of the pages');
	// the fiftieth has their place back, not their tape
	same((await kept.place(other, who(49)))?.ghost, false, 'the ghost that was pushed out stays away');
	questions();

	// the site has not been told
	quiet = true;
	await store.judge(run(who(1), 9000));
	await kept.ghost(other, who(1));
	await store.judge(run(who(5), 8000));
	questions();
	for (let n = 0; n < 9; n++) await kept.ghost(other, who(5));
	ok(questions() <= 1, 'a ghost that only an old board knows of is asked for once, not by every visitor');
	quiet = false;
	await cache.revalidateTag(tagsOf({ boards: [boardKey(other)] }), { expire: 0 });
	same((await kept.ghost(other, who(5)))?.tapes, ['tape 8000'], 'and the right one once the board is new');

	// whoever read the board did not get to keep all of it
	const keep = cache.cacheHandler as unknown as Measured;
	const { set } = keep;
	await cache.revalidateTag(tagsOf({ boards: [boardKey(big)] }), { expire: 0 });
	let left = 3;
	keep.set = async (...args: Parameters<typeof set>) => (left-- > 0 ? set.apply(keep, args) : undefined);
	await new Kept(counting).page(big);
	keep.set = set;
	questions();
	const fourth = new Kept(counting);
	const [all, last] = [await fourth.search(big, 'UP'), await fourth.page(big, BIG / ROWS)];
	same(
		[all!.total, last!.rows.at(-1)?.id, questions()],
		[BIG - 1, whole.at(-1)!.id, 1],
		'what was lost is asked for again',
	);

	// nobody there to ask
	const away = new Kept(null);
	same((await away.page(big))?.total, BIG - 1, 'what is kept is there without the database');
	await cache.revalidateTag(tagsOf({ boards: [boardKey(big)] }), { expire: 0 });
	const word = await away.page(big).then(
		() => '',
		e => e.constructor.name,
	);
	same(word, 'Away', 'and nothing else is made up');
}

// --- the published server ---------------------------------------------------------

/** A level whose fastest run works, and another way through it that is slower. */
const RED = path.resolve(import.meta.dirname, '../red');
const level = LEVELS.find(l => {
	const file = path.join(RED, `${l.id}.tape`);
	return fs.existsSync(file) && playTape(l, fs.readFileSync(file)) && autoplay(l, true).won;
});
if (!level) throw new Error('no level has a run in tools/red that works: tools/check --record');
const tape = fs.readFileSync(path.join(RED, `${level.id}.tape`));
const [fast, slow] = [tape, autoplay(level, true).tape].map(t => Buffer.from(t).toString('base64'));
const fastest = playTape(level, tape)!.ms;
const slowest = autoplay(level, true).ms;

const newRunner = () => {
	const token = randomBytes(32).toString('hex');
	return { token, id: createHash('sha256').update(token).digest('hex').slice(0, 16) };
};
let address = 0;

async function tryPages(local: Awaited<ReturnType<typeof openPostgres>>) {
	console.log('  on the published server:');
	const { url, late, asked } = local;
	const site = await serveWith(built(), url);
	const store = new PostgresStore(url, 'dev');
	const post = async (what: string, body: object) => {
		const headers = { 'content-type': 'application/json', 'x-real-ip': `10.2.0.${++address}` };
		const a = await fetch(`${site.url}api/${what}`, { method: 'POST', headers, body: JSON.stringify(body) });
		return a.status;
	};
	const sent = (who: { token: string }, tape: string, name = '') => {
		return { token: who.token, name, board: level!.id, rev: revOf(level!), tapes: [tape] };
	};
	const open = async (where: string) => {
		const a = await fetch(site.url + where);
		const html = await a.text();
		const [, run = ''] = html.match(/<script id="race" type="application\/json">(.*?)<\/script>/s) ?? [];
		const [, words = ''] = html.match(/<div class="race".*?>(.*?)<\/div>/s) ?? [];
		return {
			status: a.status,
			html,
			robots: a.headers.get('x-robots-tag'),
			words,
			run: run ? (JSON.parse(run) as RaceSent | null) : null,
		};
	};
	/** Who is on a public page, and how often something is on it. */
	const on = async (where: string, what = '') => {
		const { status, html } = await open(where);
		if (what) return html.split(what).length - 1;
		return [status, ...Array.from(html.matchAll(/class="name" role="cell"><a [^>]*>(.*?)</g), ([, name]) => name)];
	};
	const board = `boards/${level!.id}`;
	const at = (id: string) => `play/${level!.id}/vs/${id}`;
	const see = async (id: string) => {
		const { run } = await open(at(id));
		return run && [run.name, run.ms, run.tapes.length];
	};
	const questions = () => asked.splice(0).length;

	const [ann, bob, cat] = [newRunner(), newRunner(), newRunner()];
	same([await on(board), await on(`runners/${ann.id}`)], [[200], [404]], 'the page of an empty board, and no runner');
	await post('run', sent(ann, slow, 'ANN'));
	same(
		[await on(board), await on(`${board}?q=an`), await on(`runners/${ann.id}`, '>ANN</h1>')],
		[[200, 'ANN'], [200, 'ANN'], 1],
		'whoever sends a run is on the public pages at once',
	);
	ok((await on('boards', '>ANN / 1 RUNNER<')) === 1, 'and first on the page with all boards');
	const page = await open(at(ann.id));
	same(
		[page.status, page.run?.name, page.run?.ms, page.run?.tapes, page.run?.code],
		[200, 'ANN', slowest, [slow], undefined],
		'a run on a board has a page to race it, with all of it',
	);
	ok(
		page.robots === 'noindex' &&
			page.html.includes('content="noindex"') &&
			page.html.includes(`<link rel="canonical" href="https://redline-parkour.vercel.app/${at(ann.id)}"/>`) &&
			page.words.includes('>ANN<'),
		'with whose it is, and it is not to be listed',
	);
	same(await see(bob.id), ['', 0, 0], 'a runner who is not on the board has none');
	ok((await open(at(bob.id))).words.includes('IS NOT ON THE BOARD'), 'which it says');
	const lost = ['play/nowhere/vs/', 'series/nowhere/vs/', 'nothing/run/vs/', 'boards/run/vs/'].map(p => p + ann.id);
	const codes = [...lost, at('x'), at(ann.id.toUpperCase().replace(/^\d/, 'A')), at(`${ann.id}/x`)].map(p =>
		fetch(site.url + p),
	);
	same([...new Set((await Promise.all(codes)).map(a => a.status))], [404], 'and what cannot be a race is not found');

	// a thousand visits, by somebody who makes runners up as well, and two to each board by others
	// once the server has told itself of her run again, see boards.ts
	await sleep(6500);
	for (const other of boardNames()) await on(boardPage(other).slice(1));
	questions();
	const made = () => randomBytes(8).toString('hex');
	const visits = Array.from(
		{ length: 1000 },
		(_, n) =>
			[
				...[at(ann.id), at(made()), `runners/${ann.id}`, `runners/${made()}`, `${board}?q=${made()}`, board],
				...[`boards/${made()}`, `${board}?page=${n}`, 'boards', boardPage(boardNames()[n % 36]).slice(1)],
				...[`boards/picture/${level!.id}`, `runners/${ann.id}/picture.png`, `runners/${made()}/picture.png`],
			][n % 13],
	);
	const answers = new Set<number>();
	const from = performance.now();
	const visitor = async () => {
		for (let where; (where = visits.pop());)
			answers.add((await fetch(site.url + where).then(a => a.text().then(() => a))).status);
	};
	await Promise.all(Array.from({ length: 20 }, visitor));
	same([[...answers].sort(), asked.splice(0)], [[200, 404], []], 'a thousand visits are no question to the database');
	console.log(`  W     they took ${((performance.now() - from) / 1000).toFixed(1)} s`);

	await post('run', sent(ann, fast, 'ANN'));
	same(await see(ann.id), ['ANN', fastest, 1], 'a better run takes its place at once');
	const shows = clock(fastest);
	same(
		[(await open(board)).html.includes(shows), (await open(`runners/${ann.id}`)).html.includes(shows)],
		[true, true],
		'on the public pages too',
	);
	await post('run', sent(ann, slow, 'ANN'));
	questions();
	same([await see(ann.id), questions()], [['ANN', fastest, 1], 0], 'a worse one is no reason to ask');
	await post('name', { token: ann.token, name: 'ANNA' });
	same((await see(ann.id))?.[0], 'ANNA', 'and so does another name');
	same(
		[await on(board), await on(`${board}?q=anna`)],
		[
			[200, 'ANNA'],
			[200, 'ANNA'],
		],
		'there as well',
	);

	await Promise.all([
		(async () => {
			// it has been judged, and nobody here knows
			const where = `play/${LEVELS[1].id}/vs/${bob.id}`;
			await open(where);
			late.push({ words: 'insert into redline_dev.bests', about: bob.id, ms: 5600 });
			const run = Buffer.from(autoplay(LEVELS[1]).tape).toString('base64');
			const said = await post('run', { ...sent(bob, run, 'BOB'), board: LEVELS[1].id, rev: revOf(LEVELS[1]) });
			const before = (await open(where)).run?.name;
			await sleep(7500);
			same(
				[said, before, (await open(where)).run?.name],
				[503, '', 'BOB'],
				'a run is there although the answer of the database got lost',
			);
		})(),
		(async () => {
			// the board is read, and changes before it is kept
			const l = LEVELS[2];
			const run = Buffer.from(autoplay(l).tape).toString('base64');
			const where = `play/${l.id}/vs/${cat.id}`;
			late.push({ words: 'order by b.ms, b.seq limit', about: boardKey(l.id), ms: 1500 });
			const opening = open(where);
			await sleep(400);
			await post('run', { ...sent(cat, run, 'CAT'), board: l.id, rev: revOf(l) });
			const before = (await opening).run?.name;
			await sleep(7500);
			same(
				[before, (await open(where)).run?.name],
				['', 'CAT'],
				'nor does an old board stay that was read at the same time',
			);
		})(),
	]);
	await post('forget', { token: ann.token });
	const gone = await open(at(ann.id));
	same([gone.run?.name, gone.html.includes('ANNA')], ['', false], 'whoever is forgotten is not there any more');
	same(
		[await on(board), await on(`runners/${ann.id}`), await on('boards', 'ANNA')],
		[[200], [404], 0],
		'nor on any public page',
	);

	// tools/board is another program
	const tool = (where: string, ...what: string[]) =>
		new Promise<string>(done => {
			const args = ['--import', path.join(ROOT, 'tools/lib/postgres.ts'), path.join(ROOT, 'tools/board'), ...what];
			const env = { ...process.env, DATABASE_URL: url, REDLINE_SITE: where };
			execFile(process.execPath, args, { env }, (_, out, err) => done(out + err));
		});
	await post('run', sent(ann, slow, 'ANN'));
	await post('share', sent(ann, slow, 'ANN'));
	const {
		codes: [code],
	} = await store.traces(ann.id);
	questions();
	const drawn = [
		await open(`race/${code}`),
		await open(`race/${code}/picture.png`),
		await open(`race/${code}/picture.png`),
	];
	// to Next.js the pages and the pictures are two programs, and each has to find what the other has kept
	same(
		[drawn.map(d => d.status), questions()],
		[[200, 200, 200], 2],
		'a shared run is asked for once, and so is the list',
	);
	const shown = async () => [(await see(ann.id))?.[0], (await open(`race/${code}`)).run?.name];
	same(await shown(), ['ANN', 'ANN'], 'a runner is on two pages');
	const quietly = await tool('http://127.0.0.1:1', 'unshare', code);
	ok(
		/ENDED/.test(quietly) && /DOES NOT KNOW: http:\S+ cannot be reached/.test(quietly),
		'tools/board goes on when it cannot reach the site, and says so',
	);
	same(await shown(), ['ANN', 'ANN'], 'which then shows what it has');
	ok(/THE SITE KNOWS/.test(await tool(site.url, 'tell')), 'until it is told');
	same(await shown(), ['ANN', undefined], 'that anything may have changed');
	const removed = await tool(site.url, 'remove', ann.id);
	ok(/REMOVED/.test(removed) && /THE SITE KNOWS/.test(removed), 'it tells the site of a runner it removes');
	same(await shown(), ['', undefined], 'who is then nowhere');

	const news = { boards: [boardKey(level!.id)] };
	const good = signed(store, news);
	const forged = createHmac('sha256', '').update('x').digest('hex');
	const old = Date.now;
	Date.now = () => old() - 200_000;
	const late200 = signed(store, news);
	Date.now = old;
	const said = [
		good,
		{ ...good, news: { all: true } },
		{ ...good, at: good.at + 1 },
		{ ...good, proof: forged },
		{ ...good, proof: 5 },
		signed(new PostgresStore(url, 'production'), news),
		signed(new PostgresStore(`${url}x`, 'dev'), news),
		late200,
		{},
	];
	same(
		await Promise.all(said.map(s => post('told', s))),
		[200, 403, 403, 403, 400, 403, 403, 403, 400],
		'nobody else can tell the site anything',
	);

	// nobody told it, for longer than a week
	await post('run', sent(cat, slow, 'CAT'));
	await sleep(6500);
	same((await see(cat.id))?.[0], 'CAT', 'somebody is on a board');
	await local.db.query(`delete from redline_dev.bests`);
	same((await see(cat.id))?.[0], 'CAT', 'and is still shown when they are not');
	site.later();
	await sleep(300);
	same(
		[await on(board), (await see(cat.id))?.[0]],
		[[200, 'CAT'], 'CAT'],
		'also on a page that is made after some days',
	);
	site.later();
	await sleep(300);
	same([await on(board), (await see(cat.id))?.[0]], [[200], ''], 'but nowhere after eight');
	site.close();

	const plain = await openSite();
	const a = await fetch(`${plain.url}api/told`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(signed(new MemoryStore(), news)),
	});
	same(a.status, 400, 'a server without a secret listens to nobody');
	plain.close();
}

const local = await openPostgres();
try {
	await tryKept('in memory', () => new MemoryStore({ patient: true }), fillMemory);
	const fillPostgres: Fill = async (_, on, many, series) => {
		const run = (text: string, params: unknown[]) => local.db.query(text, params);
		const all = Array.from({ length: many }, (_, n) => n);
		await run(`insert into redline_dev.boards values ($1, now(), $2) on conflict do nothing`, [on, many]);
		await run(
			`insert into redline_dev.names select r, n, now() from unnest($1::text[], $2::text[]) t(r, n) on conflict do nothing`,
			[all.map(who), all.map(called)],
		);
		await run(
			`insert into redline_dev.bests select $1, r, 10000 + n * 3, n,
				case when $3 then array[1, 2, 3, 4, 10000 + n * 3 - 10] else '{}'::int[] end,
				case when n < 50 then array['tape ' || n] end
			from unnest($2::text[]) with ordinality t(r, k), lateral (select (k - 1)::int as n) m`,
			[on, all.map(who), series],
		);
	};
	await tryKept('on Postgres', () => new PostgresStore(local.url, 'dev'), fillPostgres);
	await local.db.query('drop schema redline_dev cascade');
	await tryPages(local);
} catch (e) {
	failed++;
	console.log(`  FAIL  ${e instanceof Error ? e.stack : e}`);
}
await local.close();
console.log(
	`KEPT              ${failed ? `${failed} FAILED,` : 'ok '} ${passed + failed} checks, in memory and on Postgres, with boards of ${BIG}`,
);
process.exit(failed ? 1 : 0);
