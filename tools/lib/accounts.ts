// Do accounts work as they should? node tools/lib/accounts.ts. tools/check runs this, with the Google of google.ts.
// The way to Google and back, names, what becomes of the runs of a guest who signs in, and deletion: on the boards in memory,
// on a Postgres that runs in here, and then on the published server. "neon" adds the real database, as in server.ts, where
// many things really happen at once.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { inspect } from 'node:util';
import { neon } from '@neondatabase/serverless';
import { FAULTS, PRIVATE, visit } from './google.ts';
import { openPostgres } from './postgres.ts';
import { type Google, googleFrom } from '../../server/google.ts';
import { newCode, server } from '../../server/handler.ts';
import { MemoryStore } from '../../server/memory.ts';
import { defaultName } from '../../server/names.ts';
import { BROWSERS, type Judging, PARTS, PostgresStore, SHARES, type Store, TAPES } from '../../server/store.ts';
import { boardKey } from '../../server/versions.ts';
import type { Account, MeSent } from '../../src/game/api.ts';
import { LEVELS, SERIES } from '../../src/levels/index.ts';
import { playTape, revOf, revOfAll } from '../../src/sim/verify.ts';
import { autoplay } from '../../src/sim/autoplay.ts';
import { playThrough } from './shared.ts';
import { ROOT, SIGN_IN, built, serve, serveWith } from './site.ts';

let failed = 0;
let passed = 0;
function ok(good: boolean, what: string) {
	if (good) passed++;
	else failed++;
	console.log(`  ${good ? 'pass' : 'FAIL'}  ${what}`);
}
/** Postgres keeps what has names in an order of its own. */
const inOrder = (_: string, x: any) =>
	x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x;
function same(got: unknown, wanted: unknown, what: string) {
	const good = JSON.stringify(got, inOrder) === JSON.stringify(wanted, inOrder);
	ok(
		good,
		good ? what : `${what}: got ${JSON.stringify(got)?.slice(0, 500)}, not ${JSON.stringify(wanted)?.slice(0, 500)}`,
	);
}
const sleep = (ms: number) => new Promise(done => setTimeout(done, ms));

// what the server writes in its log, as Node would print it
const logged: string[] = [];
for (const kind of ['error', 'warn', 'info', 'debug'] as const)
	console[kind] = (...words: unknown[]) =>
		void logged.push(words.map(w => (typeof w === 'string' ? w : inspect(w))).join(' '));

// --- a browser that only knows cookies, and who sits at it ---------------------------

const HERE = 'http://localhost:8060';
const LIVE = 'https://redline-parkour.vercel.app';
const PREVIEW = 'https://redline-parkour-git-preview-mitchsrobinsons-projects.vercel.app';
const google = googleFrom(SIGN_IN)!;

type Handle = (request: Request) => Promise<Response>;
type Query = (text: string) => Promise<Record<string, any>[]>;

/** Everything that somebody was ever sent in a cookie, and every address. */
const cookies: string[] = [];
const secrets: string[] = [];
let addresses = 0;

class Browser {
	jar = new Map<string, string>();
	token = randomBytes(32).toString('hex');
	readonly id = idOf(this.token);
	readonly from = `10.77.${++addresses >> 8}.${addresses & 255}`;
	private readonly handle: Handle;
	private readonly site: string;
	constructor(handle: Handle, site = HERE) {
		this.handle = handle;
		this.site = site;
		secrets.push(this.token);
	}

	async go(what: string, body?: unknown, headers: Record<string, string> = {}) {
		const url = new URL(what, this.site);
		const answer = await this.handle(
			new Request(url, {
				method: body === undefined ? 'GET' : 'POST',
				redirect: 'manual',
				headers: {
					host: url.host,
					'x-real-ip': this.from,
					'user-agent': 'PrivateAgent/1.0',
					'sec-fetch-site': 'same-origin',
					...(this.jar.size && { cookie: [...this.jar].map(c => c.join('=')).join('; ') }),
					...(body !== undefined && { 'content-type': 'application/json', origin: url.origin }),
					...headers,
				},
				body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
			}),
		);
		for (const line of answer.headers.getSetCookie()) {
			cookies.push(line);
			const [, name, value, age] = /^(.*?)=(.*?); Path=\/; Max-Age=(\d+); HttpOnly; SameSite=Lax/.exec(line)!;
			if (age === '0') this.jar.delete(name);
			else this.jar.set(name, value);
			if (value && name.endsWith('redline-in')) secrets.push(value);
		}
		const text = await answer.text();
		const json = answer.headers.get('content-type')?.includes('json');
		const to = answer.headers.get('location') ?? '';
		return { status: answer.status, said: (json ? JSON.parse(text) : text) as any, to, headers: answer.headers };
	}

	/** To Google and back, as the person with this number there. What is behind the address they come back to. */
	async signIn(sub: string, back = '/play/wire', how: { deny?: boolean; fault?: string } = {}) {
		const { to } = await this.go(`/api/signin?back=${encodeURIComponent(back)}`);
		return (await this.go(visit(to, { sub, ...how }))).to;
	}
	post = (what: string, body: object = {}) => this.go(`/api/${what}`, body);
	/** With the token, and what the game would send along. */
	me = (more: MeSent = {}) => this.post('me', more);
	join = (name: string, more: MeSent = { token: this.token }) => this.post('join', { name, ...more });
	/** Another window of the same, at this moment. */
	copy() {
		const other = new Browser(this.handle, this.site);
		other.jar = new Map(this.jar);
		other.token = this.token;
		return Object.assign(other, { id: this.id });
	}
}
function idOf(token: string) {
	return createHash('sha256').update(token).digest('hex').slice(0, 16);
}

/** Nobody has this number at Google yet. */
let people = 0;
const someone = () => {
	const sub = `1077000000000000${String(++people).padStart(5, '0')}`;
	secrets.push(sub);
	return sub;
};

/** What there is to try things on. `query` looks into a database, past the store. */
interface Where {
	store: Store;
	handle: Handle;
	query?: Query;
	schema: string;
	/** See postgres.ts. */
	lost?: { in: number };
}
const handleOf = (store: Store, how: Google | null = google) => server(store, how);

const NOTHING = { finished: [], opened: [], allOpen: false, at: 0 };

// --- there and back ------------------------------------------------------------------

async function trySignIn({ store, handle }: Where) {
	/** How often the store has been asked. */
	const asked: string[] = [];
	const counting = new Proxy(store, {
		get(_, name: keyof Store) {
			const it = store[name] as any;
			if (typeof it !== 'function') return it;
			return (...args: unknown[]) => (asked.push(name), it.apply(store, args));
		},
	});
	const quiet = handleOf(counting);
	const questions = () => asked.splice(0).join();

	const sub = someone();
	const ann = new Browser(quiet);
	same([(await ann.me()).said, questions()], [{ state: 'guest' }, ''], 'a guest is a guest, without a question');
	const { status, to } = await ann.go('/api/signin?back=/levels%3Fx%3D1');
	const q = Object.fromEntries(new URL(to).searchParams);
	same(
		[status, q.scope, q.response_type, q.code_challenge_method, q.redirect_uri, !!q.state && !!q.nonce],
		[303, 'openid', 'code', 'S256', `${HERE}/api/google`, true],
		'off to Google, which is asked for nothing but who it is',
	);
	same(questions(), '', 'without a question');
	same((await ann.go(visit(to, { sub }))).to, '/levels?x=1#signin=new', 'somebody new comes back to where they were');
	same(questions(), 'allow,allow,enter', 'after the limits, and a look whether they have an account');
	same([(await ann.me()).said, questions()], [{ state: 'new' }, ''], 'they have no name yet');
	same((await store.accounts()).total, 0, 'and nothing is written down');
	same((await ann.join('admin')).said, { error: 'name' }, 'not every name will do');
	same((await ann.join('')).said, { error: 'name' }, 'nor none');
	same(questions(), '', 'which is no question either');
	const made = await ann.join(' ann ');
	same(
		made.said,
		{ state: 'in', id: ann.id, name: 'ANN', key: made.said.key, progress: NOTHING, bests: [] },
		'with a name there is an account, and its runner is who this browser was',
	);
	ok(/^[0-9a-f]{16}$/.test(made.said.key), 'and a key to file things under');
	same([...ann.jar.keys()], ['redline-in'], 'and one cookie');
	same((await ann.me()).said, made.said, 'they are signed in');
	same((await ann.me({ token: ann.token })).said, made.said, 'and sending the token again changes nothing');

	// another device
	const away = new Browser(quiet);
	same(await away.signIn(sub), '/play/wire#signin=in', 'on a second device they are in at once');
	same((await away.me()).said.id, ann.id, 'as the same runner');
	const copy = away.copy();
	await away.post('out');
	const gone = [(await copy.me()).said, copy.jar.size, (await ann.me()).said.state];
	same(gone, [{ state: 'out' }, 0, 'in'], 'signed out, a copy of the cookie is worth nothing. The first device stays');
	questions();
	same([(await away.post('out')).status, questions()], [200, ''], 'signing out twice is no question');
	const bob = someone();
	await ann.signIn(bob);
	const other = new Browser(quiet);
	await other.signIn(bob);
	await other.join('BOB');
	const before = (await ann.me()).said.name;
	await ann.signIn(bob);
	same([before, (await ann.me()).said.name], ['ANN', 'BOB'], 'somebody else may sign in where somebody is');
	const rows = (await store.accounts()).rows.map(a => [a.name, a.browsers]);
	same(
		rows,
		[
			['BOB', 2],
			['ANN', 0],
		],
		'and then the other is not, there',
	);

	// halfway
	const cat = new Browser(quiet);
	same(await cat.signIn(someone(), '/series/air', { deny: true }), '/series/air#signin=no', 'they say no at Google');
	same([(await cat.me()).said.state, cat.jar.size], ['guest', 0], 'and are a guest, without a cookie');
	await cat.go('/api/signin?back=/');
	same((await cat.me()).said.state, 'guest', 'they close the page there');
	const sub2 = someone();
	await cat.signIn(sub2);
	same(
		[(await cat.me()).said.state, (await store.accounts()).total],
		['new', 2],
		'or go without a name: nothing is kept',
	);
	const late = cat.copy();
	const { now } = Date;
	Date.now = () => now() + 31 * 60_000;
	same([(await late.join('CAT')).said, late.jar.size], [{ error: 'out' }, 0], 'after half an hour they begin again');
	Date.now = now;
	await cat.post('out');
	same([(await cat.me()).said.state, cat.jar.size], ['guest', 0], 'or say that they would rather not');
	same((await cat.join('CAT')).status, 401, 'and then a name makes no account');
	same(await cat.signIn(sub2), '/play/wire#signin=new', 'they can always begin again');
	same((await cat.join('CAT', {})).said.name, 'CAT', 'an account needs no token');
	ok((await cat.me()).said.id !== cat.id, 'its runner is then somebody new');

	// sessions
	const days = async (n: number, b: Browser) => {
		Date.now = () => now() + n * 86_400_000;
		const a = await b.me();
		Date.now = now;
		return [a.said.state, a.headers.getSetCookie().length];
	};
	if (store instanceof MemoryStore) {
		same(
			[await days(0.5, cat), await days(1.5, cat)],
			[
				['in', 0],
				['in', 1],
			],
			'once a day the cookie is made to last',
		);
		same(await days(1.7, cat), ['in', 0], 'not more often');
		same(
			[await days(91, cat), await days(182, cat)],
			[
				['in', 1],
				['out', 1],
			],
			'ninety days after the last visit it is over',
		);
	}
	const many = Array.from({ length: BROWSERS + 3 }, () => new Browser(handle));
	for (const b of many) {
		await b.signIn(sub);
		await sleep(2);
	}
	const states = await Promise.all(many.map(async b => (await b.me()).said.state));
	same(
		[states.slice(0, 4), states.filter(s => s === 'in').length],
		[['out', 'out', 'out', 'in'], BROWSERS],
		`${BROWSERS} at once`,
	);
	for (const b of [ann, other]) await b.post('forget');
	await store.forget((await store.accounts()).rows[0]?.id ?? '');
	await Promise.all([many.at(-1)!.post('forget')]);
	same((await store.accounts()).total, 0, 'all of them go');
}

async function tryCheats({ store, handle }: Where) {
	const sub = someone();
	const ann = new Browser(handle);
	await ann.signIn(sub);
	await ann.join('ANN');
	const state = async () => (await ann.me()).said.state;
	const evil = { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' };
	const refused: number[] = [];
	for (const what of ['out', 'forget', 'me', 'join', 'name'])
		for (const headers of [evil, { origin: 'null' }, { origin: '' }])
			refused.push((await ann.go(`/api/${what}`, { name: 'X Y', token: ann.token }, headers)).status);
	same([[...new Set(refused)], await state()], [[403], 'in'], 'another site cannot have anything changed');
	const form = { 'content-type': 'text/plain' };
	same([(await ann.go('/api/out', '{}', form)).status, await state()], [415, 'in'], 'nor can a form');
	const run = { token: ann.token, name: '', board: 'run', rev: 'x', tapes: [''] };
	same((await ann.go('/api/run', run, evil)).status, 409, 'an old version is refused before anything else');
	same((await ann.go('/api/signin?back=/', undefined, evil)).status, 403, 'nor can it send somebody to Google');

	const way = visit((await ann.go('/api/signin?back=/')).to, { sub: someone() });
	const victim = new Browser(handle);
	same(
		[(await victim.go(way)).to, victim.jar.size],
		['/#signin=failed', 0],
		"somebody else's way back signs nobody in",
	);
	same((await ann.go(way)).to, '/#signin=new', 'their own does');
	same((await ann.go(way)).to, '/#signin=failed', 'once');
	const odd = [
		'https://evil.example/',
		'//evil.example',
		'/\\evil.example',
		'/\r\nset-cookie: x',
		'javascript:alert(1)',
		'',
	];
	const ends = await Promise.all(odd.map(back => new Browser(handle).signIn(sub, back)));
	same([...new Set(ends)], ['/#signin=in'], 'and nobody is sent to another site');

	// cookies that are made up
	const asked: string[] = [];
	const quiet = handleOf(
		new Proxy(store, {
			get:
				(_, name) =>
				(...a: any[]) => (asked.push(String(name)), (store as any)[name](...a)),
		}),
	);
	const fake = new Browser(quiet);
	const good = ann.jar.get('redline-in')!;
	const [text, by] = good.split('.');
	const wrong = [
		'x',
		'x.y',
		`${text}.`,
		`.${by}`,
		`${text.slice(1)}a.${by}`,
		good.toUpperCase(),
		`${good}x`,
		'%00',
		'{"a":1}',
	];
	const said = [];
	for (const value of wrong)
		for (const name of ['redline-in', 'redline-new', 'redline-trip']) {
			fake.jar = new Map([[name, value]]);
			said.push((await fake.me()).said.state);
			fake.jar = new Map([[name, value]]);
			said.push((await fake.go('/api/google?state=x&code=y&iss=https://accounts.google.com')).to);
			fake.jar = new Map([[name, value]]);
			said.push((await fake.join('X Y')).status);
		}
	same(
		[[...new Set(said)], asked],
		[['guest', '/#signin=failed', 401], []],
		'what is made up is nobody, and no question',
	);
	// one kind for another
	fake.jar = new Map([
		['redline-new', good],
		['redline-trip', good],
	]);
	same([(await fake.join('X Y')).status, asked], [401, []], 'a cookie is good for what it was made for');

	// Google
	const before = logged.length;
	const faults = await Promise.all(
		FAULTS.map(async fault => {
			const b = new Browser(handle);
			const to = await b.signIn(sub, '/series/walls', { fault });
			return to === '/series/walls#signin=failed' && !b.jar.size ? '' : `${fault}: ${to}`;
		}),
	);
	same(faults.join(''), '', `${FAULTS.length} things that Google may get wrong: a guest, where they were`);
	same(logged.length - before, FAULTS.length, 'each is in the log');

	// where there are none
	const off = { status: 503, said: { error: 'off' } };
	const all = async (b: Browser) => {
		const a = [await b.go('/api/signin?back=/'), await b.go('/api/google?code=x')];
		for (const what of ['me', 'join', 'out']) a.push(await b.post(what, { name: 'X Y' }));
		return a.map(({ status, said }) => ({ status, said }));
	};
	const places: [string, Handle, string][] = [
		['without the settings', handleOf(store, null), HERE],
		['on another address', handle, 'https://redline-parkour-git-x.vercel.app'],
		['in production on that of a preview', handleOf(store, { ...google, stage: 'production' }), PREVIEW],
		['in production on this machine', handleOf(store, { ...google, stage: 'production' }), HERE],
	];
	for (const [what, h, site] of places)
		same(await all(new Browser(h, site)), Array(5).fill(off), `${what} there are no accounts`);
	for (const [stage, site] of [
		['production', LIVE],
		['preview', PREVIEW],
	]) {
		const b = new Browser(handleOf(store, { ...google, stage }), site);
		const from = cookies.length;
		const to = await b.signIn(sub);
		const safe = cookies.slice(from).every(c => /^__Host-redline-.*; Secure$/.test(c));
		same(
			[to, (await b.me()).said.name, safe],
			['/play/wire#signin=in', 'ANN', true],
			`in ${stage} there are, with safer cookies`,
		);
	}
	await ann.post('forget');

	// too often
	const busy = async (times: number, what: () => Promise<unknown>) => {
		const got: unknown[] = [];
		for (let n = 0; n < times; n++) got.push(await what());
		return got.slice(-3);
	};
	// a new minute may begin in the middle of it
	const twice = async (most: number, wanted: unknown[], why: string, make: () => Promise<() => Promise<unknown>>) => {
		let got = await busy(most + 2, await make());
		if (JSON.stringify(got) !== JSON.stringify(wanted)) got = await busy(most + 2, await make());
		same(got, wanted, why);
	};
	const sub2 = someone();
	const failed = '/play/wire#signin=failed';
	await twice(10, ['/play/wire#signin=new', failed, failed], 'ten sign-ins a minute', async () => {
		const b = new Browser(handle);
		return () => b.signIn(sub2);
	});
	const bob = new Browser(handle);
	await bob.signIn(someone());
	await bob.join('BOB');
	await twice(10, [409, 429, 429], 'ten names', async () => {
		const b = new Browser(handle);
		await b.signIn(sub2);
		return () => b.join('BOB').then(a => a.status);
	});
	await twice(10, [200, 429, 429], 'ten browsers that become part of an account', async () => {
		const b = bob.copy();
		return () => b.me({ token: randomBytes(32).toString('hex') }).then(a => a.status);
	});
	await twice(30, [200, 429, 429], 'and thirty questions what is kept', async () => {
		const b = bob.copy();
		return () => b.me().then(a => a.status);
	});
	const ann2 = new Browser(handle);
	const sub3 = someone();
	await ann2.signIn(sub3);
	await ann2.join('ANN');
	const tried: unknown[] = [];
	for (let n = 0; n < 6; n++) tried.push((await bob.post('name', { name: 'ANN' })).status);
	same(
		[[...new Set(tried)], (await bob.copy().post('name', { name: 'BOB 0' })).status],
		[[409], 200],
		'names that are taken are not counted',
	);
	const old = new Browser(handle);
	const before2 = logged.length;
	for (let n = 0; n < 62; n++) {
		old.jar = new Map(ann2.jar);
		await old.post('out');
	}
	same(
		[logged.length > before2, old.jar.size],
		[true, 0],
		'an old cookie that signs out again and again asks no more, and goes all the same',
	);
	await ann2.signIn(sub3);
	await ann2.post('forget');
	let n = 0;
	await twice(4, [200, 429, 429], 'five other names a day, wherever one is', async () => {
		if (n) await sleep(1);
		const from = n;
		return () =>
			bob
				.copy()
				.post('name', { name: `BOB ${from ? 9 : ++n}` })
				.then(a => a.status);
	});
	// through the minutes of a day
	const noon = Math.ceil(Date.now() / 86_400_000) * 86_400_000 + 1000;
	const { now } = Date;
	const day = new Browser(handleOf(store));
	const tries: unknown[] = [];
	for (let minute = 0; minute < 7; minute++) {
		Date.now = () => noon + minute * 60_000;
		for (let n = 0; n < 9; n++) tries.push(await day.signIn(sub2));
	}
	Date.now = now;
	same(tries.filter(t => t !== failed).length, 60, 'sixty sign-ins a day');
	await bob.post('forget');
}

// --- names -------------------------------------------------------------------------------

/** A level whose fastest run works, the autopilot's two, and the autopilot's of a few others. */
const RED = path.resolve(import.meta.dirname, '../red');
const level = LEVELS.find(l => {
	const file = path.join(RED, `${l.id}.tape`);
	return fs.existsSync(file) && playTape(l, fs.readFileSync(file)) && autoplay(l, true).won && autoplay(l).won;
});
if (!level) throw new Error('no level has a run in tools/red that works: tools/check --record');
const text = (t: Uint8Array) => Buffer.from(t).toString('base64');
const TIMES = [
	new Uint8Array(fs.readFileSync(path.join(RED, `${level.id}.tape`))),
	autoplay(level).tape,
	autoplay(level, true).tape,
];
const [fast, middle, slow] = TIMES.map(text);
const [fastest, second, slowest] = TIMES.map(t => playTape(level, t)!.ms);
const on = { board: level.id, rev: revOf(level) };
const sent = (b: Browser, tape: string, name = '') => ({ token: b.token, name, ...on, tapes: [tape] });
const boardAt = async (b: Browser) => {
	const { said } = await b.go(`/api/board?${new URLSearchParams({ b: on.board, rev: on.rev })}`);
	return said.rows.map((r: any) => [r.id, r.name, r.ms]) as [string, string, number][];
};
const empty = async (store: Store) => {
	for (const { id } of (await store.board(boardKey(on.board), 100)).rows) await store.forget(id);
	for (const { id } of await store.links()) await store.forget(id);
	for (const { id } of (await store.accounts()).rows) await store.forget(id);
};

async function tryNames({ store, handle }: Where) {
	await empty(store);
	const off = handleOf(store, null);
	const [old, ann, bob] = [off, handle, handle].map(h => new Browser(h));
	const given = new Browser(off);
	// from before there were accounts
	same((await old.post('run', sent(old, fast, 'ANN'))).said.name, 'ANN', 'without accounts a guest chooses a name');
	await given.post('share', sent(given, slow, 'ANN'));
	await bob.signIn(someone());
	await bob.join('BOB');
	const page = new Browser(handle);
	Object.assign(page, { token: old.token, id: old.id });
	same(
		(await page.post('run', sent(page, fast, 'OTHER'))).said.name,
		'ANN',
		'where there are, they keep it, and get no other',
	);
	const asked = await page.post('name', { token: page.token, name: 'OTHER' });
	same([asked.status, asked.said], [400, { error: 'name' }], 'nor by asking for it, which an old page understands');
	same(
		(await page.post('name', { token: page.token, name: 'ANN' })).said,
		{ id: page.id, name: 'ANN' },
		'the one they have is fine',
	);
	const nobody = new Browser(handle);
	same(
		(await nobody.post('run', sent(nobody, middle, 'NOBODY'))).said.name,
		defaultName(nobody.id),
		'a new guest has none',
	);

	const news: string[] = [];
	store.changed = n => void news.push(...(n.boards ?? []), ...(n.codes ?? []));
	const [{ code }] = await store.links();
	await ann.signIn(someone());
	const joined = await ann.join('ANN', {});
	same([joined.status, joined.said.name], [200, 'ANN'], 'an account takes the name that two guests have');
	same(news.sort(), [boardKey(on.board), code].sort(), 'which the pages with it are told');
	store.changed = () => {};
	same(
		[(await boardAt(ann)).map(r => r[1]), (await store.shared(code))?.name],
		[[defaultName(old.id), defaultName(nobody.id)], ''],
		'then they are RUNNER again, on the boards and where they share a run',
	);
	const taken = await bob.post('name', { name: 'ann' });
	same([taken.status, taken.said], [409, { error: 'taken' }], 'and no other account gets it');
	same(
		(await old.post('name', { token: old.token, name: 'ANN' })).status,
		400,
		'nor a guest where there are no accounts',
	);
	same((await old.post('run', sent(old, fast, 'ANN'))).said.name, defaultName(old.id), 'nor by sending it along');
	same((await old.post('name', { token: old.token, name: 'OLDIE' })).said.name, 'OLDIE', 'but any other, there');
	await page.post('name', { token: page.token, name: '' });
	same((await boardAt(page))[0][1], defaultName(page.id), 'a guest can always give a name up');

	// another name
	same(
		(await ann.post('name', { name: 'Anna' })).said,
		{ id: joined.said.id, name: 'ANNA' },
		'an account takes another name',
	);
	same((await bob.post('name', { name: 'ANN' })).said.name, 'ANN', 'and the one it had is free');
	same((await bob.post('name', { name: 'mod' })).said, { error: 'name' }, 'not every one will do');
	same((await bob.post('name', { name: '' })).said, { error: 'name' }, 'and it has to have one');
	same(
		(await bob.post('name', { name: 'ANN', token: bob.token })).said.name,
		'ANN',
		'an old page may send the token too',
	);
	await bob.me({ token: bob.token });
	await bob.post('out');
	same((await bob.post('name', { name: 'ROB' })).said, { error: 'out' }, 'signed out, nobody is there to be called so');
	const only = await bob.post('name', { name: 'ROB', token: bob.token });
	same([only.status, only.said], [400, { error: 'name' }], 'the token alone does not do');
	const ran = await bob.post('run', sent(bob, slow, 'ROB'));
	same([ran.said.error ?? ran.said.name], ['copied'], 'a run of somebody else stays theirs');

	// at once
	const crowd = Array.from({ length: 12 }, () => new Browser(handle));
	await Promise.all(crowd.map(b => b.signIn(someone())));
	const all = await Promise.all(crowd.map(b => b.join('SAME')));
	same(
		[all.filter(a => a.status === 200).length, all.filter(a => a.said.error === 'taken').length],
		[1, 11],
		'of twelve who want one name at once, one gets it',
	);
	const sub = someone();
	const tabs = new Browser(handle);
	await tabs.signIn(sub);
	const two = [tabs.copy(), tabs.copy()];
	const said = await Promise.all([two[0].join('ONE TAB'), two[1].join('TWO TABS')]);
	same(
		[said[0].said.name === said[1].said.name, said[0].said.id === said[1].said.id],
		[true, true],
		'two tabs that choose at once: one account, and both are told its name',
	);
	same(((await two[0].me()).said as Account).id, tabs.id, 'and it is who this browser was');
	same([(await two[1].me()).said.state], ['in'], 'in both');
	await empty(store);
}

// --- one runner out of several ---------------------------------------------------------------

/** The store does not look at tapes, so here a run is a time. */
function runs(store: Store) {
	let made = 0;
	const run = (on: string, id: string, ms: number, more: Partial<Judging> = {}): Judging => {
		const run = more.run ?? `${on} ${id} ${ms} ${++made}`;
		return { on, id, ms, run, name: null, tapes: [`tape of ${run}`], splits: [], ...more };
	};
	const person = async (name: string, id = '') => {
		const [google, session] = [`google ${name}`, `session ${name}`];
		const mine = await store.join({ google, name, session, id });
		if (mine === 'taken') throw new Error(`${name} is taken`);
		return { google, session, name, id: mine.id, me: (id = '') => store.me({ session, id }) };
	};
	const board = async (on: string) => (await store.board(on, 1000)).rows.map(r => `${r.id} ${r.ms}`);
	return { run, person, board };
}
const who = (n: number) => n.toString(16).padStart(16, 'b');

/** Nothing of a guest who is part of an account may be left anywhere, and nothing may belong to nobody. */
async function orphans({ query, schema, store }: Where) {
	if (!query) {
		const { guests, owners, boards, names, given } = store as any;
		const left: unknown[] = [];
		for (const [guest, account] of guests) {
			if (owners.get(account).id === guest) continue;
			if (names.has(guest)) left.push([guest, 'name']);
			for (const b of boards.values())
				if (b.runners.has(guest) || [...b.sent.values()].includes(guest)) left.push([guest, 'run']);
			for (const r of given.values()) if (r.id === guest) left.push([guest, 'shared']);
		}
		return left;
	}
	const merged = `(select guest from ${schema}.guests join ${schema}.accounts using (account) where guest <> runner)`;
	return [
		...(await query(`select runner from ${schema}.names where runner in ${merged}
			union all select runner from ${schema}.bests where runner in ${merged}
			union all select runner from ${schema}.sent where runner in ${merged}
			union all select runner from ${schema}.shared where runner in ${merged}`)),
		...(await query(`select runner from ${schema}.bests where runner not in (select runner from ${schema}.names)
			union all select runner from ${schema}.sent s where not exists
				(select from ${schema}.bests b where b.board = s.board and b.runner = s.runner)`)),
	];
}

async function tryMerge(where: Where) {
	const { store } = where;
	const { run, person, board } = runs(store);
	const judge = (...r: Parameters<typeof run>) => store.judge(run(...r));
	const [g, h] = [who(1), who(2)];

	await judge('only here:1', g, 500);
	await judge('both, here:1', g, 500);
	await judge('both, there:1', g, 600);
	await judge('tie, here:1', g, 700);
	await judge('series:both:1', g, 1000, { splits: [1, 2, 3, 4, 990] });
	await judge('others:1', g, 500);
	await judge('others:1', who(3), 550);
	const ann = await person('ANN', h);
	same(ann.id, h, 'an account with a runner of its own');
	await judge('only there:1', h, 500);
	await judge('both, here:1', h, 600);
	await judge('both, there:1', h, 500);
	await judge('tie, here:1', h, 700);
	await judge('tie, there:1', h, 700);
	await judge('tie, there:1', g, 700);
	await judge('series:both:1', h, 900, { splits: [5, 4, 3, 2, 886] });
	await judge('others:1', h, 600);
	const again = run('sent:1', g, 500);
	await store.judge(again);
	same(await store.judge({ ...again, id: h }), 'copied', 'a run that the guest has sent is not taken from the account');
	const shared = run('sent:1', g, 800);
	await store.share(shared, 'of the guest');
	await store.share(run('sent:1', h, 900), 'of the account');

	const news: any[] = [];
	store.changed = n => void news.push(n);
	const mine = await ann.me(g);
	store.changed = () => {};
	const best = (on: string) => ('id' in mine ? mine.bests.find(b => b.on === `${on}:1`) : null);
	const times = ['only here', 'only there', 'both, here', 'both, there', 'tie, here', 'tie, there', 'others', 'sent'];
	same(
		times.map(t => best(t)?.ms),
		[500, 500, 500, 500, 700, 700, 500, 500],
		'on each board the better time is left',
	);
	same(
		best('series:both'),
		{ on: 'series:both:1', ms: 900, splits: [5, 4, 3, 2, 886], tape: true },
		'for a series with what each level took',
	);
	const boards = await Promise.all(times.map(t => board(`${t}:1`)));
	same(boards[6], [`${h} 500`, `${who(3)} 550`], 'where others are, they stay where they were');
	ok(
		boards.every(b => b.length === (b === boards[6] ? 2 : 1)),
		'and the runner is on each board once',
	);
	const ghost = async (on: string) =>
		(await store.tapes(`${on}:1`, h, best(on)!.ms))?.tapes[0].split(' ').slice(0, -1).join(' ');
	same(
		[await ghost('both, here'), await ghost('both, there'), await ghost('tie, here'), await ghost('tie, there')],
		[
			`tape of both, here:1 ${g} 500`,
			`tape of both, there:1 ${h} 500`,
			`tape of tie, here:1 ${g} 700`,
			`tape of tie, there:1 ${h} 700`,
		],
		'with the ghost of that run, and of two that are the same the earlier',
	);
	same(
		(await Promise.all(['of the guest', 'of the account'].map(c => store.shared(c)))).map(s => [s?.id, s?.name]),
		Array(2).fill([h, 'ANN']),
		"what is shared is the account's",
	);
	same(((await store.judge({ ...again, id: h })) as any).best, 500, 'and so are the runs that were sent');
	same(await store.judge({ ...again, id: who(3) }), 'copied', 'nobody else can send them');
	same(await store.share({ ...shared, id: who(3) }, 'x'), 'copied', 'or share them');
	same(
		[news.length, news[0].gone, news[0].codes, news[0].boards.length],
		[1, [g], ['of the guest'], 8],
		'the pages that show any of it are told',
	);
	same(await orphans(where), [], 'nothing of the guest is left');

	// again
	const all = async () =>
		JSON.stringify([await Promise.all(times.map(t => store.board(`${t}:1`, 9))), await store.links()]);
	const before = await all();
	store.changed = n => void news.push(n);
	await Promise.all([1, 2, 3, 4].map(() => ann.me(g)));
	store.changed = () => {};
	same([await all(), news.length], [before, 1], 'doing it again, also at once, changes nothing');

	// afterwards
	const later = await judge('only there:1', g, 400);
	same(
		typeof later === 'object' && [later.id, later.name, later.rank, later.best],
		[h, 'ANN', 1, 400],
		"what the guest sends then is the account's",
	);
	const given = await store.share(run('only there:1', g, 450), 'later');
	same(typeof given === 'object' && [given.id, given.name], [h, 'ANN'], 'and what they share');
	await store.out(ann.session);
	same(((await judge('only there:1', g, 390, { session: ann.session })) as any).id, h, 'also when the session is over');
	same(await ann.me(g), { linked: true }, 'then it is known that the runner still belongs to somebody');
	same(await board('only there:1'), [`${h} 390`], 'and still is one');
	// a game that opens signed in sends its token along for this alone
	const stranger = g.replace(/^../, '00');
	const zoe = await person('ZOE');
	const own = await store.me({ session: zoe.session, id: g, known: true });
	same(
		['id' in own && own.theirs, await store.me({ session: 'nobody', id: stranger })],
		[ann.google, { linked: false }],
		'a token that is known already says whose it is',
	);
	const other = await store.me({ session: zoe.session, id: stranger, known: true });
	same(
		['id' in other && other.theirs, await store.me({ session: 'nobody', id: stranger })],
		['', { linked: true }],
		"and if it is nobody's any more, that of whoever is signed in there",
	);

	// somebody else's
	const bob = await person('BOB');
	const theirs = await bob.me(g);
	same(
		'id' in theirs && [theirs.theirs, theirs.bests],
		[ann.google, []],
		'a guest who is part of an account does not become part of another',
	);
	same(
		((await store.judge(run('only there:1', g, 380, { session: bob.session }))) as any).id,
		bob.id,
		'whoever is signed in counts before the token',
	);
	same(await board('only there:1'), [`${bob.id} 380`, `${h} 390`], 'so each has their own');
	const second = await store.join({
		google: 'google CAT',
		name: 'CAT',
		session: 'session CAT',
		id: g,
		progress: { ...NOTHING, finished: ['run'] },
	});
	same(
		second !== 'taken' && [second.theirs, second.id === g || second.id === h, second.progress.finished],
		[ann.google, false, []],
		'nor by making one: that begins with nothing of theirs',
	);

	// several, and a hundred shared runs each
	const dan = await person('DAN', who(10));
	for (const n of [10, 11, 12]) await judge('many:1', who(n), 500 - (n % 2) * 10);
	for (const n of [10, 11])
		for (let i = 0; i < SHARES; i++) await store.share(run(`many:${i}`, who(n), 600), `many ${n} ${i}`);
	await sleep(2);
	await dan.me(who(11));
	await dan.me(who(12));
	same(
		[await board('many:1'), (await store.shares(dan.id)).total],
		[[`${dan.id} 490`], 2 * SHARES],
		'three become one, with all two hundred runs they share',
	);
	await store.share(run('many:1', who(11), 610), 'one more');
	const left = await Promise.all(
		['many 10 0', 'many 10 1', 'many 11 0', 'one more'].map(async c => !!(await store.shared(c))),
	);
	same(
		[(await store.shares(dan.id)).total, left],
		[2 * SHARES, [false, true, true, true]],
		'and one more ends one, not half of them',
	);

	// the first fifty
	const full = 'full:2';
	for (let n = 0; n < TAPES + 5; n++) await judge(full, who(100 + n), 1000 + n);
	const eve = await person('EVE', who(100 + TAPES + 2));
	await eve.me(who(110));
	const rows = (await store.board(full, 100)).rows;
	same(
		[rows.length, rows[10].id, rows[10].tape],
		[TAPES + 4, eve.id, true],
		'who was fifty-third takes the place of the guest who was eleventh, with the ghost',
	);
	ok(
		rows.every((r, i) => r.tape === i < TAPES),
		'and there are ghosts of the first fifty only',
	);

	// a runner who has nothing
	const fay = await person('FAY', who(20));
	await fay.me(who(21));
	same(((await judge('late:1', who(21), 500)) as any).id, fay.id, 'a guest who has run nothing yet is part of it too');
	same(await orphans(where), [], 'and nothing is left behind anywhere');

	// leaving
	same(
		[await store.forget(g, 'nobody'), (await store.accounts(h)).total],
		[false, 1],
		'a session that is over ends nothing, and not the account of the token that comes along',
	);
	await store.forget(g);
	same(
		[await store.account(ann.session), (await store.accounts(h)).total, (await store.shares(h)).total],
		[null, 0, 0],
		'FORGET ME with the token of any guest ends the account',
	);
	same(await board('only there:1'), [`${bob.id} 380`], 'and all its runs, and no others');
	const since = [
		await judge('only there:1', g, 300, { known: true }),
		await judge('only there:1', g, 300, { session: 'nobody' }),
		await store.share(run('only there:1', g, 300, { known: true }), 'since'),
	];
	same(
		[since, await board('only there:1'), await store.shared('since')],
		[['out', 'out', 'out'], [`${bob.id} 380`], null],
		'what is sent for it later is not kept, if the browser says that there was an account',
	);
	const back = await judge('only there:1', g, 300);
	same(typeof back === 'object' && [back.id, back.name], [g, ''], 'after that the token is that of a guest');
	for (const p of [zoe, bob, dan, eve, fay]) await store.forget('', p.session);
	for (const s of ['session CAT']) await store.forget('', s);
	same((await store.accounts()).total, 0, 'and a session alone ends the others');
	for (const n of [1, 3, ...Array.from({ length: TAPES + 5 }, (_, n) => 100 + n)]) await store.forget(who(n));
}

/** Made up as things come, but the same every time. */
function dice(seed: number) {
	let x = seed * 2654435761;
	return (n: number) => {
		x = (x ^ (x << 13)) >>> 0;
		x = (x ^ (x >>> 17)) >>> 0;
		x = (x ^ (x << 5)) >>> 0;
		return x % n;
	};
}

/**
 * Hundreds of things in any order: guests and accounts who run, share, sign in, become one, change their names and leave.
 * What must come of it is simple to say, so it is worked out here as well: of all the runs of one person, the best on each
 * board, and of two that are the same the one that came first. And whatever looks different from before, somebody was told.
 */
async function tryAnyOrder(where: Where, seed: number, old: Store[] = [], atOnce = false) {
	const { store, query, schema, lost } = where;
	const roll = dice(seed);
	/** One thing after another, and no server that tells nobody. */
	const calm = !old.length && !atOnce;
	const GUESTS = 7;
	const PEOPLE = 3;
	const guest = (n: number) => `${seed.toString(16).padStart(3, '0')}${n}`.padStart(16, 'd');
	/** Whoever has to ask for an account again asks for another session, as the server does. */
	const sessions = Array<number>(PEOPLE).fill(0);
	const person = (n: number) => ({
		google: `any ${seed} ${n}`,
		session: `any ${seed} ${n} ${sessions[n]}`,
		name: `P${n} OF ${seed}`,
	});
	/** The runs of everyone, whose guest, or whose account they are. */
	let all: { on: string; ms: number; run: string; of: string }[] = [];
	let links: { code: string; of: string }[] = [];
	const part = new Map<number, number>();
	const has = new Set<number>();
	const runner = new Map<string, string>();
	const wrong: string[] = [];
	let made = 0;
	const waiting: Promise<unknown>[] = [];
	/** Guests who are on their way into an account. */
	const coming = new Set<number>();
	const arrive = async () => {
		await Promise.all(waiting.splice(0));
		coming.clear();
	};
	const during = async (what: Promise<unknown>) => {
		if (!atOnce) return void (await what);
		waiting.push(what);
		if (waiting.length >= 12) await arrive();
	};
	/** What they are called: p0 is the first account, g0 the first guest. A guest with the name of an account loses it. */
	const names = new Map<string, string>();
	const NAMES = ['ANN', 'BOB', 'CAT', person(0).name];
	const isTaken = (name: string, by = '') => [...names].some(([of, n]) => of[0] === 'p' && of !== by && n === name);
	const take = (of: string, name: string) => {
		for (const [guest, n] of names) if (guest[0] === 'g' && n === name) names.set(guest, '');
		names.set(of, name);
	};
	/** Do it, or do it and hear nothing of it, and then do it again. */
	const doing = async <T>(what: () => Promise<T>, again = () => {}): Promise<T> => {
		if (!calm || !lost || roll(8)) return what();
		lost.in = roll(2);
		try {
			return await what();
		} catch {
			again();
			return what();
		} finally {
			lost.in = -1;
		}
	};
	const told = new Set<string>();
	const unsure = new Set<string>();
	if (calm)
		store.changed = ({ boards = [], codes = [], unsure: id }) => {
			for (const what of [...boards, ...codes]) told.add(what);
			if (id) unsure.add(id);
		};
	/** What the public pages show of each board and each shared run. */
	const shown = async () => {
		const all = new Map<string, string>();
		for (let b = 0; b < 4; b++) {
			const on = `any:${seed}:${b}`;
			all.set(on, JSON.stringify((await store.board(on, 100)).rows));
		}
		for (const link of await store.links())
			if (link.code.startsWith(`any ${seed} `)) all.set(link.code, link.name + link.id);
		return all;
	};
	let before = calm ? await shown() : null;
	/** Is everybody told who has to know? */
	const hear = async (step: number) => {
		if (!before) return;
		for (const id of unsure) for (const what of Object.values(await store.traces(id)).flat()) told.add(what);
		const now = await shown();
		for (const what of new Set([...before.keys(), ...now.keys()]))
			if (before.get(what) !== now.get(what) && !told.has(what))
				wrong.push(`until ${step} nobody has told of ${what}: ${before.get(what)} is ${now.get(what)}`);
		before = now;
		told.clear();
		unsure.clear();
	};
	const merge = (g: number, p: number) => {
		if (part.has(g)) return;
		part.set(g, p);
		names.delete(`g${g}`);
		for (const x of [...all, ...links]) if (x.of === `g${g}`) x.of = `p${p}`;
	};

	for (let step = 0; step < (atOnce ? 260 : 160); step++) {
		const [g, p, what] = [roll(GUESTS), roll(PEOPLE), roll(100)];
		// those who are signed in, with whatever token, or the token alone
		const session = has.has(p) && roll(3) === 0 ? person(p).session : undefined;
		const of = session ? `p${p}` : part.has(g) ? `p${part.get(g)}` : `g${g}`;
		const by = !session && old.length && roll(3) === 0 ? old[roll(old.length)] : store;
		const on = `any:${seed}:${roll(4)}`;
		const id = guest(g);
		// a guest may have one from a server without accounts
		const name = calm && !session && roll(4) === 0 ? NAMES[roll(NAMES.length)] : null;
		const call = () => void (name && of[0] === 'g' && names.set(of, isTaken(name) ? '' : name));
		if (step % 16 === 0) await hear(step);
		if (what < 62) {
			// with many at once nobody knows who was first
			const ms = atOnce ? 1000 + ((step * 7919) % 5003) : 500 + roll(12);
			const run = `any ${seed} ${++made}`;
			const sent = { on, id, ms, run, name: by === store ? name : 'OLD', tapes: [`tape of ${run}`], splits: [ms] };
			all.push({ on, ms, run, of });
			call();
			await during(
				doing(() => by.judge({ ...sent, ...(by === store && { session }) })).then(said => {
					if (said === 'copied') wrong.push(`${run} copied`);
				}),
			);
			// twice, as after an answer that got lost
			if (roll(6) === 0) await during(by.judge({ ...sent, ...(by === store && { session }) }));
		} else if (what < 74) {
			const run = `any ${seed} ${++made}`;
			const code = `any ${seed} ${made}`;
			if (!('share' in by)) continue;
			links.push({ code, of });
			call();
			const { share } = by;
			await during(
				doing(() =>
					share.call(
						by,
						{
							on,
							id,
							ms: 1,
							run,
							name: by === store ? name : '',
							tapes: ['t'],
							splits: [],
							...(by === store && { session }),
						} as Judging,
						code,
					),
				),
			);
		} else if (calm && what < 82) {
			if (roll(3) === 0) {
				await doing(() => store.rename(id, '', false));
				if (names.has(`g${g}`)) names.set(`g${g}`, '');
			} else if (has.has(p)) {
				const wanted = NAMES[roll(NAMES.length)];
				const said = await doing(() => store.call(person(p).session, wanted));
				if ((said === 'taken') !== isTaken(wanted, `p${p}`)) wrong.push(`${wanted}: ${JSON.stringify(said)}`);
				if (said !== 'taken') take(`p${p}`, wanted);
			}
		} else if (what < 95) {
			const along = roll(4) > 0;
			const was = has.has(p);
			if (along) {
				// of two accounts that want the same guest at once either may get them, and then nobody knows what is right
				if (coming.has(g)) await arrive();
				coming.add(g);
				// whoever makes an account stays who they are
				if (!was && !part.has(g)) runner.set(`p${p}`, id);
				merge(g, p);
			}
			has.add(p);
			if (was) await during(doing(() => store.me({ session: person(p).session, id: along ? id : '' })));
			else {
				// a name that nobody else can have
				const name = isTaken(person(p).name) ? `NEW ${p} OF ${seed}` : person(p).name;
				// the others have to know whose session it is
				const mine = await doing(
					() => store.join({ ...person(p), name, id: along ? id : '' }),
					() => sessions[p]++,
				);
				if (mine === 'taken') wrong.push('taken');
				else runner.set(`p${p}`, mine.id);
				take(`p${p}`, name);
			}
		} else if (!atOnce) {
			const gone = session ? p : part.get(g);
			await doing(() => store.forget(session ? '' : id, session));
			names.delete(of);
			if (gone !== undefined) {
				has.delete(gone);
				for (const [g, of] of part) if (of === gone) part.delete(g);
			}
			all = all.filter(x => x.of !== of);
			links = links.filter(x => x.of !== of);
		}
	}
	await arrive();
	await hear(160);
	store.changed = () => {};
	// what servers from before have left
	for (const p of has) await store.me({ session: person(p).session });
	const idOf = (of: string) => runner.get(of) ?? guest(Number(of.slice(1)));
	if (old.length && !atOnce) wrong.push(...(await orphans(where)).map(o => `left: ${JSON.stringify(o)}`));
	for (let b = 0; b < 4; b++) {
		const on = `any:${seed}:${b}`;
		const wanted = new Map<string, string>();
		// in the order in which they came
		for (const r of all.filter(r => r.on === on).sort((x, y) => x.ms - y.ms))
			if (!wanted.has(r.of)) wanted.set(r.of, `${idOf(r.of)} ${r.ms} tape of ${r.run} ${names.get(r.of) ?? ''}`);
		const { rows } = await store.board(on, 100);
		const got = await Promise.all(
			rows.map(
				async r => `${r.id} ${r.ms} ${(await store.tapes(on, r.id, r.ms))?.tapes} ${r.name === 'OLD' ? '' : r.name}`,
			),
		);
		const [x, y] = [[...wanted.values()], got].map(l => (atOnce ? l.toSorted() : l).join('\n'));
		if (x !== y) wrong.push(`${on}:\n${y}\nand not\n${x}`);
	}
	for (const { code, of } of links) {
		const now = await store.shared(code);
		if (now?.id !== idOf(of)) wrong.push(`${code} belongs to ${now?.id} and not ${of} ${idOf(of)}`);
	}
	if ((await orphans(where)).length) wrong.push('something is left of somebody');
	if (query && !atOnce) {
		const [{ n }] = await query(`select count(*)::int as n from ${schema}.shared where code like 'any ${seed} %'`);
		if (n !== links.length) wrong.push(`${n} shared runs and not ${links.length}`);
	}
	for (let p = 0; p < PEOPLE; p++) await store.forget('', person(p).session);
	for (let g = 0; g < GUESTS; g++) await store.forget(guest(g));
	return wrong;
}

// --- with real runs, and what goes along -------------------------------------------------------

async function tryTogether({ store, handle, query, schema }: Where) {
	await empty(store);
	const sub = someone();
	const [desk, phone] = [new Browser(handle), new Browser(handle)];
	await desk.post('run', sent(desk, middle));
	const { code } = (await desk.post('share', sent(desk, slow))).said;
	const wide = SERIES.find(s => s.levels.length > 1 && playThrough(s.levels))!;
	const series = { board: `series:${wide.id}`, rev: revOfAll(wide.levels) };
	await desk.post('run', { token: desk.token, name: '', ...series, tapes: playThrough(wide.levels)!.map(text) });
	await desk.signIn(sub);
	const progress = { finished: ['run', 'wire', 'nowhere'], opened: ['hunted'], allOpen: false, at: Date.now() - 5000 };
	const liked = { fov: 90, ghost: 'echo' as const, invert: true };
	const more = { ...liked, online: false, detail: 'low', name: 'X', fullscreen: true, sens: 'a', music: Infinity };
	const joined = (await desk.join('ANN', { token: desk.token, progress: { ...progress, settings: more as object } }))
		.said as Account;
	same([joined.id, joined.name], [desk.id, 'ANN'], 'a guest with runs signs up, and stays who they are');
	same(
		joined.progress,
		{
			finished: ['run', 'wire'],
			opened: ['hunted'],
			allOpen: false,
			at: progress.at,
			settings: { fov: 90, invert: true, ghost: 'echo' },
		},
		"with what they have finished, and the settings that are theirs and not the device's",
	);
	same(
		joined.bests.map(b => [b.board, b.ms, b.splits?.length, b.tape]),
		[
			[on.board, second, undefined, true],
			[series.board, joined.bests[1]?.ms, 5, true],
		],
		'and their best runs',
	);

	// the phone has been played on as well
	await phone.post('run', sent(phone, fast));
	await phone.signIn(sub);
	const theirs = { finished: ['under'], opened: [], allOpen: true, at: 0, settings: { fov: 60 } };
	const both = (await phone.me({ token: phone.token, progress: theirs })).said as Account;
	same(
		[both.id, both.bests[0].ms, both.progress.finished, both.progress.allOpen, both.progress.settings?.fov],
		[desk.id, fastest, ['run', 'under', 'wire'], true, 90],
		'a second device: one runner, the better time, all that was finished, and the settings of the account',
	);
	same(
		(await boardAt(desk)).map(r => r.slice(1)),
		[['ANN', fastest]],
		'who is on the board once',
	);
	same((await desk.me()).said, both, 'the first device gets the same');
	const now = Date.now();
	const change = async (b: Browser, fov: number, at: number) =>
		((await b.me({ progress: { ...NOTHING, at, settings: { fov } } })).said as Account).progress;
	same(
		[
			(await change(phone, 70, now - 100)).settings!.fov,
			(await change(desk, 75, now - 200)).settings!.fov,
			(await change(desk, 80, now + 9e9)).settings!.fov,
		],
		[70, 70, 80],
		'later the last change counts, whenever it arrives',
	);
	const last = await change(phone, 85, Date.now() + 1);
	same(
		[last.settings, last.finished.length],
		[{ fov: 85, invert: true, ghost: 'echo' }, 3],
		'a clock that is ahead is no advantage, and nobody loses anything',
	);
	const nonsense = [
		5,
		null,
		{},
		[],
		{ ...NOTHING, at: 'x' },
		{ ...NOTHING, finished: 'run' },
		{ ...NOTHING, at: -1 },
		{ ...NOTHING, settings: 5 },
	];
	const answers = await Promise.all(
		nonsense.map(async n => (await phone.copy().go('/api/me', { progress: n })).status),
	);
	same([...new Set(answers)], [400], 'nonsense is refused');
	same(
		(await phone.copy().go('/api/me', { progress: { ...NOTHING, more: 'x'.repeat(20_000) } })).status,
		413,
		'and too much of it',
	);

	// a page from before, with a token alone or also with the cookie
	const open = new Browser(handle);
	Object.assign(open, { token: phone.token, id: phone.id });
	const ran = (await open.post('run', sent(open, fast, 'PHONE'))).said;
	same([ran.id, ran.name, ran.best], [desk.id, 'ANN', fastest], 'a page from before sends runs of the account');
	same(
		(await open.post('share', sent(open, slow, 'PHONE'))).said,
		{ code, id: desk.id, name: 'ANN', ms: slowest },
		'and shares them',
	);
	const guest = new Browser(handle);
	guest.jar = phone.jar;
	same(
		(await guest.post('run', sent(guest, fast))).said.id,
		desk.id,
		'somebody signed in is the account, whatever the token',
	);
	const alone = new Browser(handle);
	alone.jar = new Map(phone.jar);
	const own = (await alone.post('run', { ...sent(alone, middle), alone: true })).said;
	await alone.post('forget', { token: alone.token, alone: true });
	same(
		[own.error ?? own.id, (await boardAt(desk)).map(r => r[0]), (await desk.me()).said.state],
		['copied', [desk.id], 'in'],
		'unless the browser knows nothing of them: then its token counts, also for FORGET ME',
	);

	// a dead session
	const dead = phone.copy();
	await phone.post('out');
	same(
		[(await dead.post('forget', { token: dead.token })).said, dead.jar.size],
		[{ error: 'out' }, 0],
		'whose session is over is told so, and nothing is forgotten',
	);
	same((await desk.me()).said.state, 'in', 'the account is there');
	const news: any[] = [];
	store.changed = n => void news.push(n);
	same((await dead.post('forget', { token: dead.token })).said, {}, 'the token alone will do');
	store.changed = () => {};
	same(
		[(await desk.me()).said, (await desk.me()).said],
		[{ state: 'out' }, { state: 'guest' }],
		'then the account is gone, on every device',
	);
	same(
		[news.length, news[0].codes, news[0].gone.toSorted()],
		[1, [code], [desk.id, phone.id].sort()],
		'the pages are told',
	);
	store.changed = n => void news.push(n);
	await dead.post('forget', { token: dead.token });
	store.changed = () => {};
	same(news[1], { boards: [], codes: [], gone: [phone.id] }, 'and the second time as well, if the first told nobody');
	same(
		[await boardAt(desk), await store.shared(code), await store.links()],
		[[], null, []],
		'and nothing is on any board',
	);
	if (query) {
		const left: string[] = [];
		for (const t of ['accounts', 'guests', 'sessions', 'names', 'bests', 'sent', 'shared'])
			if ((await query(`select * from ${schema}.${t}`)).length) left.push(t);
		same(left, [], 'there is not a row left in any table');
	}
	const orphan = await desk.post('run', { ...sent(desk, fast), alone: true, known: true });
	same(
		[orphan.status, orphan.said, (await desk.post('share', { ...sent(desk, fast), alone: true, known: true })).said],
		[401, { error: 'out' }, { error: 'out' }],
		'a page that is still open there can send nothing for it',
	);
	same([await boardAt(desk), await store.links()], [[], []], 'which would be on a board for good');
	const back = await desk.signIn(sub);
	const newer = (await desk.join('ANN')).said as Account;
	same([back, newer.bests], ['/play/wire#signin=new', []], 'the next time they are new, and the name is free');
	same(newer.key, joined.key, 'and find what they have filed away');

	// two requests with the token of somebody else who has been here, as after an answer that got lost
	const [bob, ann] = [new Browser(handle), new Browser(handle)];
	await bob.signIn(someone());
	await bob.join('BOB');
	await ann.signIn(someone());
	await ann.join('CAT');
	const both2 = [ann.copy(), ann.copy()].map(b => b.post('forget', { token: bob.token }));
	same(
		[(await Promise.all(both2)).map(a => a.status).sort(), (await bob.me()).said.state, (await ann.me()).said.state],
		[[200, 401], 'in', 'out'],
		'deleting an account twice at once never ends that of the token',
	);
	await bob.post('forget');

	// settings that nobody has chosen stay out of it
	const [first, next, third] = [1, 2, 3].map(() => new Browser(handle));
	const person = someone();
	await first.signIn(person);
	const none = (await first.join('DAN', { token: first.token, progress: NOTHING })).said as Account;
	const from = async (b: Browser, fov: number) => {
		await b.signIn(person);
		return ((await b.me({ token: b.token, progress: { ...NOTHING, settings: { fov } } })).said as Account).progress;
	};
	const [theirs2, still] = [await from(next, 90), await from(third, 60)];
	same(
		[none.progress.settings, theirs2.settings, still.settings, still.at],
		[undefined, { fov: 90 }, { fov: 90 }, 1],
		'the first browser that has settings decides, and not the next',
	);
	await first.post('forget');

	// signed in, without having sent the token yet
	const late = new Browser(handle);
	await late.post('run', sent(late, slow));
	await late.signIn(sub);
	await late.post('forget', { token: late.token });
	same(
		[await boardAt(late), (await store.accounts()).total, late.jar.size],
		[[], 0, 0],
		'who signs in and has it all deleted leaves no guest behind either',
	);
}

/** What is there of everyone, as a text: none of the secrets may be in it. */
async function everything({ store, query, schema }: Where): Promise<string> {
	if (!query) {
		// while this runs it knows who has asked how often. Nobody but whoever develops here
		const { counts, ...rest } = store as any;
		return inspect(rest, { depth: 9, maxArrayLength: null, maxStringLength: null });
	}
	const tables = await query(`select tablename as t from pg_tables where schemaname = '${schema}'`);
	return JSON.stringify(await Promise.all(tables.map(({ t }) => query(`select * from ${schema}."${t}"`))));
}
async function tryPrivacy(where: Where) {
	const b = new Browser(where.handle);
	await b.post('run', sent(b, fast));
	await b.signIn(someone());
	await b.join('ANN');
	const all = await everything(where);
	ok(all.includes('ANN'), 'somebody has an account');
	const found = [...Object.values(PRIVATE), ...secrets, 'PrivateAgent', '10.77.'].filter(s => all.includes(s));
	same(found, [], 'of Google, of a session or a token, or of where they are, nothing is kept');
	await empty(where.store);
}

// --- servers from before ------------------------------------------------------------------------

/** What is public now, and what comes before accounts, as far as they are in the history of this copy. */
const BEFORE = ['d9e81bf', 'c45c181'];

async function oldStores(url: string, stage: string): Promise<Store[]> {
	const all: Store[] = [];
	for (const commit of BEFORE) {
		const file = path.join(ROOT, `build/store-${commit}-${process.pid}.ts`);
		try {
			fs.mkdirSync(path.dirname(file), { recursive: true });
			fs.writeFileSync(file, execFileSync('git', ['show', `${commit}:server/store.ts`], { cwd: ROOT, stdio: 'pipe' }));
			all.push(new (await import(file)).PostgresStore(url, stage));
		} catch {
			console.log(`  W     ${commit} is not in the history of this copy`);
		} finally {
			fs.rmSync(file, { force: true });
		}
	}
	return all;
}

async function tryOld(where: Where & { query: Query }, olds: Store[], fresh: () => Store) {
	const { store, query, schema } = where;
	const { run, person, board } = runs(store);
	ok(olds.length > 0, `${olds.length} servers from before accounts`);
	for (const [n, old] of olds.entries()) {
		const [g, h, x] = [who(900 + n * 10), who(901 + n * 10), who(902 + n * 10)];
		const on = (b: string) => `old ${n}:${b}`;
		const name = `OLD ${n}`;
		const by = (b: string, id: string, ms: number, name = '') => old.judge({ ...run(on(b), id, ms), name });
		await by('a', g, 500, name);
		await by('a', x, 600, name);
		const ann = await person(name, h);
		same(
			(await old.board(on('a'), 9)).rows.map(r => r.name),
			['', ''],
			'an old server sees that the name is taken',
		);
		await store.judge(run(on('a'), h, 550));
		await ann.me(g);
		same(
			[await board(on('a')), (await old.board(on('a'), 9)).rows[0].name],
			[[`${h} 500`, `${x} 600`], name],
			'and that two are one, by the name of the account',
		);

		// what it does not know
		await by('b', g, 400, name);
		await by('a', g, 400, 'GUEST');
		await by('a', x, 300, name);
		await old.rename(h, 'RENAMED');
		if ('share' in old) await old.share({ ...run(on('b'), g, 800), name: 'GUEST' }, `old ${n}`);
		same(
			(await store.board(on('a'), 9)).rows.map(r => r.name),
			['', 'GUEST', name],
			'an account keeps its name, and nobody else has it, whatever an old server writes',
		);
		const last = run(on('d'), g, 400);
		await old.judge({ ...last, name });
		if ('share' in old) await old.share({ ...last, ms: 390, run: `mine ${n}`, name }, `mine ${n}`);
		const again = [
			await store.judge({ ...last, id: h }),
			await store.share({ ...last, id: h }, `again ${n}`),
			...('share' in old ? [await store.share({ ...last, run: `mine ${n}`, id: h }, `again ${n}`)] : []),
		];
		ok(
			again.every(a => typeof a === 'object'),
			'a run that it has judged for a guest is their own, when the account sends it',
		);
		const zoe = await person(`ZOE ${n}`, who(903 + n * 10));
		const mixed = await store.me({ session: ann.session, id: zoe.id, known: true });
		same(
			'id' in mixed && [mixed.theirs, mixed.bests.map(b => b.on)],
			[zoe.google, [on('a'), on('b'), on('d')]],
			'whose token it is, is known also while such runs are gathered',
		);
		await store.forget('', zoe.session);
		await by('a', g, 400, 'GUEST');
		if (n % 2) await ann.me();
		// or whoever comes first on another day
		else await fresh().judge(run('another:1', who(999), 500));
		same(
			[await board(on('a')), await board(on('b'))],
			[[`${x} 300`, `${h} 400`], [`${h} 400`]],
			'what it has judged for a guest who is part of an account is found',
		);
		if ('share' in old) same((await store.shared(`old ${n}`))?.id, h, 'and what it has shared');
		same(await orphans(where), [], 'all of it');

		// its FORGET ME, and its tidying up
		await old.forget(h);
		const mine = await ann.me();
		same(
			'id' in mine && [mine.id, mine.name, mine.bests],
			[h, name, []],
			'when it forgets the runner, the account is there without a run',
		);
		same(((await store.judge(run(on('a'), g, 200))) as any).name, name, 'and goes on');
		await old.forget(h);
		await store.judge(run(on('a'), h, 200));
		await query(`update ${schema}.names set seen = now() - interval '400 days' where runner = '${h}'`);
		await query(`delete from ${schema}.bests where runner = '${h}'`);
		const other = new (old as any).constructor((store as any).secret, store.stage) as Store;
		await other.judge({ ...run('tidy:1', who(998), 500), name: '' });
		same(
			[
				(await query(`select runner from ${schema}.names where runner = '${h}'`)).length,
				(await store.accounts(h)).total,
			],
			[0, 1],
			'it tidies the runner away who is on no board any more, and the account stays',
		);
		same(
			(await store.call(ann.session, `NEW ${n}`)) as any,
			{ id: h, name: `NEW ${n}` },
			'which can still choose another name',
		);
		same(
			(await store.board(on('a'), 9)).rows.map(r => r.name),
			[''],
			'and a guest who was called so as well is not called so again',
		);
		const late = await store.judge(run(on('c'), h, 700));
		same(typeof late === 'object' && [late.id, late.name], [h, `NEW ${n}`], 'and runs under it');
		await by('a', x, 290, `NEW ${n}`);
		await store.forget(h);
		same((await store.board(on('a'), 9)).rows[0].name, '', 'nor when the account is deleted');
		for (const id of [g, x, who(998), who(999)]) await store.forget(id);
	}

	const wrong: string[] = [];
	for (let seed = 1; seed <= 12; seed++) wrong.push(...(await tryAnyOrder(where, 100 + seed, olds)));
	same(wrong, [], 'twelve times 160 things in any order, a third of them by old servers');
}

/** An account with more guests than anybody has. Everything that is done to it has to hold them all. */
async function tryCrowd({ store, query, schema }: Where & { query: Query }) {
	const { run, person, board } = runs(store);
	const ann = await person('CROWD', who(1));
	await query(`insert into ${schema}.guests select 'crowd ' || n, account, now() - n * interval '1 day'
		from ${schema}.accounts, generate_series(1, ${PARTS + 200}) n where name = 'CROWD'`);
	await store.judge(run('crowd:1', who(2), 500));
	await ann.me(who(2));
	const left = await query(`select guest from ${schema}.guests where guest like 'crowd%' order by made limit 1`);
	same(
		[(await store.accounts(ann.id)).rows[0].guests, left[0].guest, await board('crowd:1')],
		[PARTS, `crowd ${PARTS - 1}`, [`${ann.id} 500`]],
		`of more than ${PARTS} guests the oldest are no part of an account any more`,
	);
	const dropped = `crowd ${PARTS + 100}`;
	await store.me({ session: ann.session, id: dropped, known: true });
	const said = await store.judge(run('crowd:1', dropped, 400, { known: true }));
	same(typeof said === 'object' && said.id, ann.id, 'but each that is still signed in is again once it asks');
	await store.forget(ann.id);
}

/** What only many at once can get wrong. Here they come one after the other: see postgres.ts. */
async function tryAtOnce(where: Where, olds: Store[]) {
	const wrong: string[] = [];
	for (let seed = 1; seed <= 6; seed++)
		wrong.push(...(await tryAnyOrder(where, 200 + seed, seed % 2 ? olds : [], true)));
	same(wrong, [], 'six times 260 things, twelve at once');

	// runs, and signing in, of one guest at the same moment: whoever is first, all of it is the account's
	const { store } = where;
	const { run, person, board } = runs(store);
	const odd: unknown[] = [];
	for (let n = 0; n < 15; n++) {
		const [g, h] = [who(700 + n), who(800 + n)];
		const on = `moment:${n}`;
		await store.judge(run(on, g, 500));
		const p = await person(`M ${n}`, h);
		await Promise.all([
			...[1, 2, 3].map(i => store.judge(run(on, g, 500 - i))),
			p.me(g),
			...[4, 5].map(i => store.judge(run(on, h, 500 - i))),
			store.share(run(on, g, 900), `moment ${n}`),
			p.me(g),
			store.judge(run(`${on}:more`, g, 600)),
			store.call(p.session, `N ${n}`),
		]);
		const now = [
			await board(on),
			await board(`${on}:more`),
			(await store.shared(`moment ${n}`))?.id,
			(await store.account(p.session))?.name,
		];
		const good = [[`${h} 495`], [`${h} 600`], h, `N ${n}`];
		if (JSON.stringify(now) !== JSON.stringify(good)) odd.push(now);
		// and leaving, while more arrives
		await Promise.all([
			store.judge(run(on, g, 400)),
			store.forget(n % 2 ? g : h),
			store.judge(run(on, h, 401)),
			p.me(g),
		]);
		await store.forget(h);
		await store.forget(g);
		if ((await board(on)).length || (await store.accounts(h)).total) odd.push('still there');
	}
	for (let n = 0; n < 15; n++) {
		const g = who(700 + n);
		await store.judge(run(`name:${n}`, g, 500, { name: 'MINE' }));
		await Promise.all([1, 2].map(i => store.judge(run(`name:${n}`, g, 500 - i))).concat(store.rename(g, '') as any));
		if ((await store.board(`name:${n}`, 1)).rows[0].name) odd.push('still has the name that they gave up');
		await store.forget(g);
	}
	same(
		[odd, await orphans(where)],
		[[], []],
		'who signs in, runs, shares, takes a name and leaves at once is one person, or gone',
	);
}

/** What the database does is done, whether the answer arrives or not. */
async function tryLost({ url, late }: Awaited<ReturnType<typeof openPostgres>>) {
	const store = new PostgresStore(url, 'dev');
	const { run, person } = runs(store);
	const news: any[] = [];
	const [g, h] = [who(1), who(2)];
	await store.judge({ ...run('lost:1', g, 500), name: 'LOST' });
	await store.share(run('lost:1', g, 600), 'lost');
	store.changed = n => void news.push(n);
	late.push({ words: 'insert into redline_dev.accounts', about: 'google LOST', ms: 5600 });
	const joining = person('LOST', h).catch(e => e.message);
	same(
		[await joining, news.at(-1)?.boards, news.at(-1)?.codes],
		['no answer: TimeoutError', ['lost:1'], ['lost']],
		'an answer gets lost: whose name it was is told all the same',
	);
	// it has been made all the same
	const p = { me: (id: string) => store.me({ session: 'session LOST', id }) };
	late.push({ words: 'redline.guests', about: g, ms: 5600 });
	news.length = 0;
	same(
		[await p.me(g).catch(e => e.message), news],
		['no answer: TimeoutError', [{ boards: [], codes: [], unsure: g }]],
		'so is who has become part of an account',
	);
	same(
		await store.traces(g),
		{ boards: ['lost:1'], codes: ['lost'], gone: [h] },
		'and then it is known where they are now',
	);
	for (let n = 1; n < SHARES; n++) await store.share(run(`lost:${n}`, g, 600), `lost ${n}`);
	news.length = 0;
	late.push({ words: 'ahead as', about: g, ms: 5600 });
	late.push({ words: 'fits as', about: g, ms: 5600 });
	await Promise.all([
		store.judge(run('lost:2', g, 500)).catch(() => {}),
		store.share(run('lost:3', g, 400), 'lost more').catch(() => {}),
	]);
	same(
		news.sort((a, b) => b.boards.length - a.boards.length),
		[
			{ boards: ['lost:2'], codes: [], unsure: g },
			{ boards: [], codes: ['lost more', 'lost', 'lost 1', 'lost 2'], unsure: g },
		],
		'and where there is a run, or none any more, although nobody has heard of it',
	);
	same([!!(await store.shared('lost more')), await store.shared('lost')], [true, null], 'for it is there');
	late.push({ words: 'for update', about: g, ms: 5600 });
	news.length = 0;
	await store.forget(g).catch(() => {});
	same(
		[news[0]?.boards, news[0]?.codes.length, (await store.accounts()).total],
		[['lost:1', 'lost:2'], SHARES, 0],
		'and who has left',
	);
	store.changed = () => {};
}

// --- the published server ------------------------------------------------------------------------

async function tryWeb({ url, asked, db }: Awaited<ReturnType<typeof openPostgres>>) {
	const site = await serveWith(built(), url, { accounts: true });
	const home = site.url.slice(0, -1);
	const handle: Handle = request => fetch(request);
	const b = new Browser(handle, home);
	const phone = new Browser(handle, home);
	const open = async (where: string) => (await fetch(site.url + where)).text();
	const shown = async (where: string, what: string) => (await open(where)).includes(what);
	const board = `boards/${on.board}`;

	const old = new PostgresStore(url, 'dev');
	const guest = { on: boardKey(on.board), id: who(5), name: 'ZED', ms: 99_000, run: 'zed', tapes: [fast], splits: [] };
	await old.judge(guest);
	const theirs = newCode(url);
	await old.share(guest, theirs);
	const ran = await b.post('run', sent(b, middle));
	const { code } = (await b.post('share', sent(b, slow))).said;
	same(
		[ran.status, await shown(board, '>ZED<'), await shown(`race/${theirs}`, 'ZED')],
		[200, true, true],
		'two guests on the public pages',
	);
	same(await shown(`race/${code}`, defaultName(b.id)), true, 'and the page of what one shares');
	await phone.post('run', sent(phone, fast));
	const one = `runners/${phone.id}`;
	same((await fetch(site.url + one)).status, 200, 'who has another page on their phone');

	same(await b.signIn('77'), '/play/wire#signin=new', 'on the published server they go to Google and come back');
	same((await b.join('ZED')).said.id, b.id, 'choose a name');
	same(
		[
			await shown(`runners/${b.id}`, '>ZED</h1>'),
			await shown(`race/${code}`, '>ZED<'),
			await shown(`race/${theirs}`, 'ZED'),
		],
		[true, true, false],
		'and it is on their pages at once, and no longer on those of the guest who had it',
	);
	await phone.signIn('77');
	same((await phone.me({ token: phone.token })).said.bests[0].ms, fastest, 'the phone becomes the same runner');
	const all = (await open(board)).match(/class="name"/g)?.length;
	same(
		[all, (await fetch(site.url + one)).status],
		[2 + 1, 404],
		'who is on the board once, and the other page is gone',
	);
	same((await phone.post('name', { name: 'ZOE' })).said.name, 'ZOE', 'another name');
	same([await shown(board, '>ZOE<'), await shown(`race/${code}`, '>ZOE<')], [true, true], 'is there at once as well');
	asked.length = 0;
	for (let n = 0; n < 50; n++) {
		const nobody = new Browser(handle, home);
		nobody.jar.set('redline-in', randomBytes(32).toString('base64url'));
		await nobody.me();
		await nobody.go(`/api/google?state=x&code=${n}`);
	}
	same(asked.length, 0, 'a hundred visits with something made up are no question to the database');
	const page = await fetch(site.url);
	same(page.headers.getSetCookie(), [], 'a page sets no cookie');

	same((await b.post('forget')).status, 200, 'they delete the account');
	same(
		[
			await shown(board, 'ZOE'),
			(await fetch(`${site.url}runners/${b.id}`)).status,
			await shown(`race/${code}`, 'GONE'),
			(await phone.me()).said.state,
		],
		[false, 404, true, 'out'],
		'and no page knows them any more, nor the phone',
	);
	const rows = await Promise.all(
		['accounts', 'guests', 'sessions'].map(async t => (await db.query(`select * from redline_dev.${t}`)).rows.length),
	);
	same(rows, [0, 0, 0], 'nor a table');
	site.close();

	// as it is published before there is a client at Google
	const plain = await serve(built());
	const nobody = new Browser(handle, plain.url.slice(0, -1));
	const said = [await nobody.go('/api/signin?back=/'), await nobody.me(), await nobody.post('out')];
	same(
		said.map(a => [a.status, a.said]),
		Array(3).fill([503, { error: 'off' }]),
		'without the settings every answer is that there are none',
	);
	same(
		(await nobody.post('run', sent(nobody, fast, 'GUEST'))).said.name,
		'GUEST',
		'and guests choose their names as before',
	);
	plain.close();
	const memory = await serve(built(), 'memory', { accounts: true });
	const c = new Browser(handle, memory.url.slice(0, -1));
	await c.signIn('78');
	same((await c.join('MEMORY')).said.name, 'MEMORY', 'with the boards in memory there are accounts too');
	memory.close();
}

async function tryAll(where: Where) {
	await trySignIn(where);
	await tryCheats(where);
	await tryNames(where);
	await tryMerge(where);
	const wrong: string[] = [];
	for (let seed = 1; seed <= 25; seed++) wrong.push(...(await tryAnyOrder(where, seed)));
	same(wrong, [], 'twenty-five times 160 things in any order end as they should');
	await tryTogether(where);
	await tryPrivacy(where);
}

const local = await openPostgres();
/** Everything that only a database can get wrong as well. */
async function tryPostgres(url: string, stage: string, query: Query, lost?: { in: number }) {
	const store = new PostgresStore(url, stage);
	const where = { store, handle: handleOf(store), query, schema: `redline_${stage}`, lost };
	await store.accounts();
	await tryAll(where);
	const olds = await oldStores(url, stage);
	await tryOld(where, olds, () => new PostgresStore(url, stage));
	await tryCrowd(where);
	await tryAtOnce(where, olds);
}
try {
	console.log('  in memory:');
	const store = new MemoryStore();
	const where = { store, handle: handleOf(store), schema: '' };
	await tryAll(where);
	await tryAtOnce(where, []);
	console.log('  on Postgres:');
	const look: Query = async text => (await local.db.query(text)).rows as Record<string, any>[];
	await tryPostgres(local.url, 'preview', look, local.lost);
	await tryLost(local);
	await tryWeb(local);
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
			await tryPostgres(url, stage, query);
		} finally {
			await query(`drop schema if exists redline_${stage} cascade`);
		}
	}
} catch (e) {
	failed++;
	console.log(`  FAIL  ${e instanceof Error ? e.stack : inspect(e)}`);
}
const told = [...Object.values(PRIVATE), ...secrets, 'PrivateAgent', '10.77.'];
same(
	told.filter(s => logged.join('\n').includes(s)),
	[],
	`nothing of anybody is in the log: ${new Set(logged).size} kinds of lines`,
);
const kept = [...Object.values(PRIVATE), ...secrets.filter(s => s.length < 30), '10.77.'];
same(
	kept.filter(s => cookies.join('\n').includes(s)),
	[],
	`nor in any of ${cookies.length} cookies`,
);
await local.close();
console.log(
	`ACCOUNTS          ${failed ? `${failed} FAILED,` : 'ok '} ${passed + failed} checks, in memory and on Postgres`,
);
process.exit(failed ? 1 : 0);
