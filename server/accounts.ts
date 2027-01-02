import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Account, Me } from '../src/game/api.ts';
import { GHOSTS, type Personal, PERSONAL, settings } from '../src/game/settings.ts';
import { LEVELS } from '../src/levels/index.ts';
import { type Google, cameBack, originOf, personFrom, saidNo, toGoogle, type Trip } from './google.ts';
import { tidyName } from './names.ts';
import { Refused, bodyOf, count, invalid, json, runnerOf } from './requests.ts';
import { type Asking, Away, type Mine, STAYS, type Store } from './store.ts';
import { boardAt } from './versions.ts';

/**
 * Accounts: src/game/api.ts says what can be asked. Nobody is written down before they have chosen a name. Until then all
 * there is is a cookie in their browser, and whatever goes wrong, they are the guest they were.
 */

/** Where people can sign in: this server, at the address this request came to. */
export interface Here {
	google: Google;
	origin: string;
}
/** Null where there are no accounts. */
export function hereFor(google: Google | null, request: Request): Here | null {
	const origin = google && originOf(google, request);
	return origin ? { google, origin } : null;
}

// --- cookies ---

/** Minutes that they last: while somebody is at Google, while they think of a name, and from one visit to the next. */
const LAST = { trip: 10, new: 30, in: STAYS * 24 * 60 };
type Cookie = keyof typeof LAST;

// with this prefix no other address may set them, and it only exists with https
const nameOf = ({ origin }: Here, kind: Cookie) => `${origin.startsWith('https:') ? '__Host-' : ''}redline-${kind}`;

/** Each is signed, so that one that somebody has made up is no question to the database. */
function signed({ google }: Here, kind: Cookie, text: string): string {
	const key = createHash('sha256').update(`redline cookies ${google.secret}`).digest();
	return `${text}.${createHmac('sha256', key).update(`${kind} ${text}`).digest('base64url')}`;
}

/** What one has in it, or '' if there is none, or none of ours. */
function read(here: Here, request: Request, kind: Cookie): string {
	const name = `${nameOf(here, kind)}=`;
	const cookies = (request.headers.get('cookie') ?? '').split(/; */);
	const value = cookies.find(c => c.startsWith(name))?.slice(name.length) ?? '';
	const text = value.slice(0, value.lastIndexOf('.'));
	const [got, wanted] = [value, signed(here, kind, text)].map(v => Buffer.from(v));
	return text && got.length === wanted.length && timingSafeEqual(got, wanted) ? text : '';
}

/** Has the browser keep it, or with '' throw it away. */
function set(answer: Response, here: Here, kind: Cookie, text: string): Response {
	const value = text && signed(here, kind, text);
	const secure = here.origin.startsWith('https:') ? '; Secure' : '';
	const how = `Path=/; Max-Age=${text ? LAST[kind] * 60 : 0}; HttpOnly; SameSite=Lax${secure}`;
	answer.headers.append('set-cookie', `${nameOf(here, kind)}=${value}; ${how}`);
	return answer;
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 32);

/** Only our own pages may have something changed. Others cannot send JSON without asking first, or a cookie along with it. */
function ours(request: Request, here: Here | null): Here {
	if (!here) throw new Refused(503, 'off');
	if (request.headers.get('origin') !== here.origin) throw invalid(403);
	return here;
}

/** What the store knows a request's session by, or '' if it has none. It may be over. */
export function sessionOf(request: Request, here: Here | null): string {
	const session = here && read(here, request, 'in');
	if (!session) return '';
	ours(request, here);
	return hash(session);
}

/** The same for something that comes with a token. The browser may know better than its cookie whose that is. */
export const sessionFor = (body: Record<string, unknown>, request: Request, here: Here | null) =>
	body.alone === true ? '' : sessionOf(request, here);

/** Somebody new who has been at Google: a hash of who they are there. '' if not, or if that was too long ago. */
function newcomer(request: Request, here: Here): string {
	const [person = '', until = ''] = read(here, request, 'new').split(' ');
	return Number(until) > Date.now() ? person : '';
}

/** Their session has ended, and so should the cookie. Whatever they asked for has not been done. */
export const ended = (here: Here) => set(json({ error: 'out' }, 'no-store', 401), here, 'in', '');

// --- there and back ---

/** Where somebody was in the game. Never another site: `//evil` and `/\evil` are others. */
const placeIn = (text: string | null) => (text && /^\/(?![/\\])[\w\-./?=&%:]{0,200}$/.test(text) ? text : '/');

function goTo(to: string): Response {
	const headers = { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' };
	return new Response(null, { status: 303, headers });
}

/** GET /api/signin: off to Google. It asks nobody, so there is nothing to limit. */
export async function signin(_: Store, request: Request, url: URL, here: Here | null): Promise<Response> {
	if (!here) throw new Refused(503, 'off');
	// a link elsewhere may not start it
	if ((request.headers.get('sec-fetch-site') ?? 'same-origin') !== 'same-origin') throw invalid(403);
	const { to, trip } = await toGoogle(here.google, here.origin);
	const back = placeIn(url.searchParams.get('back'));
	return set(goTo(to), here, 'trip', Buffer.from(JSON.stringify({ ...trip, back })).toString('base64url'));
}

/** GET /api/google: they come back. Whatever went wrong, they are in the game again, with everything they had. */
export async function back(store: Store, request: Request, url: URL, here: Here | null): Promise<Response> {
	if (!here) throw new Refused(503, 'off');
	const kept = Buffer.from(read(here, request, 'trip'), 'base64url').toString();
	const trip = JSON.parse(kept || '{"back":"/"}') as Trip & { back: string };
	// not in the query: src/game/trail.ts takes that along everywhere, and drops this
	const end = (how: 'in' | 'new' | 'no' | 'failed') => set(goTo(`${trip.back}#signin=${how}`), here, 'trip', '');
	try {
		// what is made up gets no further than this
		if (!trip.state) return end('failed');
		const params = cameBack(here.google, url, trip);
		await count(store, request, 'signin');
		const person = await personFrom(here.google, here.origin, params, trip);
		const session = randomBytes(32).toString('base64url');
		const old = read(here, request, 'in');
		if (await store.enter(person, hash(session), old && hash(old)))
			return set(set(end('in'), here, 'in', session), here, 'new', '');
		return set(end('new'), here, 'new', `${person} ${Date.now() + LAST.new * 60_000}`);
	} catch (e) {
		if (saidNo(e)) return end('no');
		// only the kind of it: the rest may have been said by Google, about somebody
		const { code, name } = e as { code?: unknown; name?: unknown };
		if (!(e instanceof Refused))
			console.error(`sign-in failed: ${e instanceof Away ? e.message : typeof code === 'string' ? code : name}`);
		return end('failed');
	}
}

// --- who it is ---

/** Bytes of a token, a name and what somebody has played, with every level there is. */
const LARGEST = 10_000;
const KNOWN = new Set(LEVELS.map(l => l.id));

/** What somebody has played and likes, as far as we know what it is. */
function progressFor(sent: unknown): Asking['progress'] {
	if (sent === undefined) return null;
	const { finished, opened, allOpen, at, settings: liked } = (sent ?? {}) as Record<string, unknown>;
	if (!Array.isArray(finished) || !Array.isArray(opened) || typeof allOpen !== 'boolean') throw invalid();
	if (typeof at !== 'number' || !(at >= 0)) throw invalid();
	if (liked !== undefined && (typeof liked !== 'object' || !liked)) throw invalid();
	const fits = (key: (typeof PERSONAL)[number], value: unknown) =>
		typeof value === typeof settings[key] &&
		(typeof value !== 'number' || Math.abs(value) < 1000) &&
		(key !== 'ghost' || GHOSTS.includes(value as Personal['ghost'] & string));
	const mine = PERSONAL.flatMap(key => {
		const value = (liked as Record<string, unknown> | undefined)?.[key];
		return fits(key, value) ? [[key, value]] : [];
	});
	return {
		finished: [...KNOWN].filter(id => finished.includes(id)),
		opened: [...KNOWN].filter(id => opened.includes(id)),
		allOpen,
		// no clock may be so far ahead that nobody else's change would ever count again
		at: Math.floor(Math.min(at, Date.now())),
		...(mine.length > 0 && { settings: Object.fromEntries(mine) }),
	};
}

/**
 * What a browser files things under that are somebody's. It is the same for the same person, also if they delete their
 * account and make another, and says nothing about them.
 */
const keyOf = (google: string) => hash(`kept for ${google}`).slice(0, 16);

function accountFrom({ id, name, google, progress, bests, theirs }: Mine): Account {
	const now = bests.flatMap(({ on, ms, splits, tape }) => {
		const found = boardAt(on);
		return found ? [{ ...found, ms, ...(splits.length > 0 && { splits }), tape }] : [];
	});
	const key = keyOf(google);
	return { state: 'in', id, name, key, progress, bests: now, ...(theirs && { theirs: keyOf(theirs) }) };
}

/** A name that an account can have. */
export function usernameFor(name: unknown): string {
	const tidy = typeof name === 'string' && tidyName(name, '');
	if (!tidy) throw new Refused(400, 'name');
	return tidy;
}

/** POST /api/join: somebody new has chosen a name. */
export async function join(store: Store, request: Request, _: URL, at: Here | null): Promise<Response> {
	const here = ours(request, at);
	const body = await bodyOf(request, LARGEST);
	const google = newcomer(request, here);
	// half an hour is over, or another tab has done it
	if (!google) return set(json({ error: 'out' }, 'no-store', 401), here, 'new', '');
	const name = usernameFor(body.name);
	const id = body.token === undefined ? '' : runnerOf(body.token);
	const progress = progressFor(body.progress);
	await count(store, request, 'name');
	const session = randomBytes(32).toString('base64url');
	const old = sessionOf(request, here);
	const mine = await store.join({ google, name, session: hash(session), id, progress, old });
	if (mine === 'taken') throw new Refused(409, 'taken');
	return set(set(json(accountFrom(mine)), here, 'in', session), here, 'new', '');
}

/** POST /api/me: who is signed in, what is kept for them, and what there is to add to it. */
export async function me(store: Store, request: Request, _: URL, at: Here | null): Promise<Response> {
	const here = ours(request, at);
	const body = await bodyOf(request, LARGEST);
	const id = body.token === undefined ? '' : runnerOf(body.token);
	const progress = progressFor(body.progress);
	const session = sessionOf(request, here);
	// most are guests, and cost nothing
	if (!session) return json({ state: newcomer(request, here) ? 'new' : 'guest' } satisfies Me);
	const known = body.known === true;
	await count(store, request, id && !known ? 'attach' : 'sync');
	const mine = await store.me({ session, id, known, progress });
	if (!('id' in mine))
		return set(json({ state: 'out', ...(id && { linked: mine.linked }) } satisfies Me), here, 'in', '');
	const answer = json(accountFrom(mine) satisfies Me);
	return mine.renew ? set(answer, here, 'in', read(here, request, 'in')) : answer;
}

/** POST /api/out: signed out, or not signing in after all. This browser forgets it, whether the database can or not. */
export async function out(store: Store, request: Request, _: URL, at: Here | null): Promise<Response> {
	const here = ours(request, at);
	await bodyOf(request, LARGEST);
	const session = sessionOf(request, here);
	try {
		// an old cookie may come as often as a good one
		if (session) await count(store, request, 'sync').then(() => store.out(session));
	} catch (e) {
		if (!(e instanceof Away || e instanceof Refused)) throw e;
		console.error(`a session stays in the database: ${e.message}`);
	}
	return set(set(json({}), here, 'in', ''), here, 'new', '');
}

/** An account chooses another name. */
export async function renameAccount(store: Store, request: Request, here: Here, name: unknown): Promise<Response> {
	const session = sessionOf(request, here);
	if (!session) return ended(here);
	const wanted = usernameFor(name);
	await count(store, request, 'name');
	const now = await store.account(session);
	if (!now) return ended(here);
	if (now.name === wanted) return json(now);
	// it is their own doing, wherever they are, so it is counted for them and not for the address
	const day = { minutes: 24 * 60 };
	if (!(await store.allow(now.id, 'renamed', RENAMES, day))) throw new Refused(429, 'busy');
	const called = await store.call(session, wanted);
	if (called === 'taken') {
		// they have no other name, so this was none of the five
		await store.allow(now.id, 'renamed', RENAMES, { ...day, times: -1 });
		throw new Refused(409, 'taken');
	}
	return called ? json(called) : ended(here);
}
/** Times a day that an account may choose another name. */
const RENAMES = 5;

/** Forgets the cookies of somebody who has been forgotten. */
export const withoutCookies = (answer: Response, here: Here | null) =>
	here ? set(set(answer, here, 'in', ''), here, 'new', '') : answer;
