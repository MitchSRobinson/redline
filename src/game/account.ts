import type { Result } from './actions.ts';
import type { Account, JoinSent, Me, MeSent, SignedIn } from './api.ts';
import {
	type Runner,
	accounts,
	ask,
	become,
	farewell,
	forgetMe,
	forgetToken,
	gone,
	me,
	newRunner,
	over,
	refused,
	sendAll,
	sent,
	who,
} from './online.ts';
import type { Place } from './places.ts';
import { adoptBests, fromText, loadRecords, putAway, takeBack, toText } from './records.ts';
import {
	adopt,
	areFresh,
	catchUp,
	known,
	personal,
	save,
	settings,
	storeSettings,
	swapSettings,
	told,
	unite,
} from './settings.ts';

/**
 * Accounts, from the game's side: signing in with Google, the name, and what follows somebody from one browser to the next.
 * Most are guests, who cost nothing here: the page itself says whether there are accounts, and nobody else is asked. Their
 * records come from the boards. The rest (levels finished and opened, and the settings that are the player's and not the
 * device's) is kept on the server and in this browser, and both are made to agree when the game opens and after a change.
 */

/** `in` and `joining` are signed in. With `out` that is over, and what is run here still counts for the account. */
export const account = () => (accounts ? who()?.account : undefined);
export const signedIn = () => account() === 'in' || account() === 'joining';

/** Told when a name, a record, a setting or who this is may have changed without the player doing it here. */
export const changed: (() => void)[] = [];
const tell = () => changed.forEach(act => act());

/** What has just happened, for the screens to say: how a sign-in ended, or that the account is gone. */
export const news: { of: 'welcome' | 'failed' | 'deleted' | '' } = { of: '' };

// --- making both agree ---

/** Milliseconds after a change until the server hears of it, if nothing else has been sent by then. */
const LATER = 60_000;

const mine = (at: number): MeSent['progress'] => {
	const { finished, opened, allOpen } = settings;
	// what nobody has chosen is not to replace what somebody has on another device
	const liked = !areFresh() && { settings: personal() };
	return { finished: known(finished), opened: known(opened), allOpen, at, ...liked };
};
type Kept = Pick<Account['progress'], 'finished' | 'opened' | 'allOpen' | 'at'>;
const flat = ({ finished, opened, allOpen, at }: Kept) => JSON.stringify([known(finished), known(opened), allOpen, at]);
/** All that the server knows of, as far as this page can tell. */
let agreed = '';
/** It could not be asked, so it is asked again when there is a reason to think that it can. */
let due = false;
let timer = 0;
let asking: Promise<void> | null = null;

const isDue = () => signedIn() && (due || flat(settings) !== agreed);
const later = () => {
	if (isDue()) timer ||= window.setTimeout(catchUpLater, LATER);
};
/** By then something else may have taken it along. */
function catchUpLater() {
	timer = 0;
	if (isDue()) void sync();
}

/** Ask for the account, and hand over what has changed here. Guests have none. */
export const sync = (): Promise<void> => (asking ??= exchange().finally(() => (asking = null)));
/** The same, and then send the runs that are waiting. */
export const wake = () => sync().then(sendAll);

/** `key` is who is signed in, if that has just been asked for. */
async function exchange(key = ''): Promise<void> {
	clearTimeout(timer);
	timer = 0;
	catchUp();
	const runner = who();
	if (!runner || !signedIn() || !settings.online || !save.enabled) return;
	const { token } = runner;
	const joining = runner.account === 'joining';
	const { at, whose } = settings;
	const before = flat(settings);
	// with 0 the settings of the account win, unless this has been its save all along
	const progress = mine(joining && !whose ? 0 : at);
	// the things of an account are here, and somebody else may have signed in: nothing goes along before that is known
	const unsure = joining && !!whose && whose !== key;
	const all: MeSent = { token, ...(!joining && { known: true }), progress };
	const a = await ask<Me>('me', unsure ? {} : all);
	// signed out, in here or in another tab
	if (who()?.token !== token || !signedIn()) return;
	due = !a || refused(a);
	if (!a || refused(a)) return;
	if (a.state === 'in') {
		if (!unsure) return take(a, at, before);
		if (a.key === whose || (await leave(whose, 'joining'))) return exchange(a.key);
		return;
	}
	if (!joining && a.state === 'out' && a.linked === false) return deleted(token);
	if (joining) news.of = 'failed';
	become({ ...who()!, account: joining && !whose ? undefined : 'out' });
	tell();
}

/** The account is gone, and with it all that the server had. This browser's token is nobody's any more. */
async function deleted(token: string): Promise<void> {
	// Something may have been sent with it since, by a page that had not heard of it, and no other key takes that back. If
	// there is no answer the key stays, and the next time the server is asked for anything this comes up again
	due = !(await forgetToken(token));
	if (due || who()?.token !== token) return;
	gone();
	news.of = 'deleted';
	tell();
}

/** The server has refused a run of somebody who was signed in, or nobody knows yet whose it would be. */
async function isOver({ token, account }: Runner): Promise<void> {
	if (account !== 'joining') return deleted(token);
	// the token has not been taken yet, and whose it is now is for the server to say
	await sync();
	if (who()?.account !== 'joining') void sendAll();
}

/** This is who is signed in, and what they have. `at` and `before` are from when that was asked for. */
async function take(a: Account, at: number, before: string): Promise<void> {
	if (a.theirs) {
		// what is here is another account's: it waits for them, and the one who is here starts afresh
		if (await leave(a.theirs, 'joining')) return exchange();
		return;
	}
	// not once the settings are those of the server: their time would lose against a clock here that is ahead
	catchUp();
	const same = flat(settings) === before;
	const untouched = settings.at === at;
	const arrived = settings.whose !== a.key;
	unite(a.progress);
	let settled = same;
	if (untouched && a.progress.settings) adopt(a.progress.settings, a.progress.at);
	if (arrived && haveBack(a.key)) settled = false;
	adoptBests(a.bests, arrived);
	become({ ...who()!, id: a.id, called: a.name, account: 'in', met: true });
	agreed = settled ? flat(settings) : flat(a.progress);
	// last, because it is what other tabs go by
	swapSettings(a.key, settings);
	tell();
	if (!settled && flat(settings) !== agreed) later();
}

/** The settings of an account that has signed out. Its records are beside them: see putAway(). */
const SAVE = (whose: string) => `redline.away.${whose}.redline`;

/** Add what was put away of this account to what is here. False if there was nothing. */
function haveBack(whose: string): boolean {
	const away = JSON.parse(localStorage.getItem(SAVE(whose)) ?? 'null') as typeof settings | null;
	if (!away) return false;
	unite(away);
	if (away.at > settings.at) adopt(away, away.at);
	takeBack(whose);
	return true;
}

/** Put away all that is of this account, and start afresh as somebody new. False if there is no room for it. */
async function leave(whose: string, account?: 'joining'): Promise<boolean> {
	const was = who()!;
	const { online, detail } = settings;
	const fresh = await newRunner();
	// it may have been put away before, and nobody has heard since that it was signed in again
	haveBack(whose);
	try {
		localStorage.setItem(SAVE(whose), JSON.stringify(settings));
		putAway(whose);
	} catch {
		// rather stay than lose a ghost
		localStorage.removeItem(SAVE(whose));
		become({ ...was, account: 'out' });
		storeSettings();
		tell();
		return false;
	}
	become({ ...fresh, ...(account && { account }) });
	swapSettings('', { online, detail });
	loadRecords();
	agreed = '';
	tell();
	return true;
}

// --- signing in and out ---

/** Whoever signs in has to be remembered, and what is theirs as well. */
export function hasRoom(): boolean {
	try {
		localStorage.setItem('redline.room', ' '.repeat(3000));
		localStorage.removeItem('redline.room');
		return true;
	} catch {
		return false;
	}
}

/** Ask who is there, before anybody is sent to Google: nothing of the game would be left without a connection. */
export async function askFirst(): Promise<'go' | 'name' | 'in' | 'busy' | 'away'> {
	const a = await ask<Me>('me', {} satisfies MeSent);
	if (!a) return 'away';
	if (refused(a)) return a.error === 'busy' ? 'busy' : 'away';
	if (a.state !== 'in') return a.state === 'new' ? 'name' : 'go';
	// the cookie is there, and only this browser's memory of it was not
	await arrive();
	return 'in';
}

/** Somebody is back from Google, with an account: from now on all that is here goes with it. */
async function arrive() {
	const runner = await me();
	news.of = 'welcome';
	become({ ...runner, account: 'joining' });
	await wake();
}

/** The name makes the account. `out`: it took too long, and Google has to be asked again. */
export async function join(name: string): Promise<'done' | 'name' | 'taken' | 'out' | 'busy' | 'away'> {
	const { token } = await me();
	const { at, whose } = settings;
	const before = flat(settings);
	// what is here may be another account's, and then exchange() sees to it
	const a = await ask<Account>('join', { name, ...(!whose && { token, progress: mine(at) }) } satisfies JoinSent);
	if (!a) return 'away';
	if (refused(a)) return a.error === 'name' || a.error === 'taken' || a.error === 'out' ? a.error : 'busy';
	if (whose) await arrive();
	else {
		news.of = 'welcome';
		await take(a, at, before);
		void sendAll();
	}
	return 'done';
}

/** No name, no account. Whoever does this stays the guest they were. */
export const giveUp = () => void ask('out', {});

/**
 * Sign out, and leave the browser to whoever plays next. What is waiting goes first, and all that this account has here is
 * put away until it signs in again. `away`: no connection, so nothing has changed. `guest`: the server had not taken what is
 * here yet, so it is still that of the guest who was going to sign in. `full`: there is no room to put it away. `deleted`: on
 * the way out it turned out that there is no account any more.
 */
export async function signOut(): Promise<'done' | 'guest' | 'full' | 'deleted' | 'away'> {
	if (isDue()) await sync();
	await sendAll();
	return farewell(async () => {
		const a = await ask<object>('out', {});
		if (!a || refused(a)) return 'away';
		if (!who()) return 'deleted';
		news.of = '';
		if (settings.whose) return (await leave(settings.whose)) ? 'done' : 'full';
		const { account, ...guest } = who()!;
		// without room the browser may not know whose all this is, although the server has taken it
		become(account === 'in' ? { ...guest, account: 'out' } : guest);
		tell();
		return account === 'in' ? 'full' : 'guest';
	});
}

/** DELETE ACCOUNT, and FORGET ME for a guest. */
export async function forget() {
	// whoever has just signed in may sit where somebody else's things are, which are not to go with them
	if (account() === 'joining') await sync();
	return forgetMe();
}

/** The game opens. `back` is how it went at Google, for somebody who has just been there. */
export async function open(back: SignedIn | '') {
	if (!accounts) return sendAll();
	told.stored.push(later);
	told.swapped.push(tell);
	sent.push(() => void (isDue() && sync()));
	over.push(isOver);
	// another tab has signed in or out
	addEventListener('storage', e => e.key === 'redline.runner' && tell());
	addEventListener('online', () => void (isDue() && wake()));
	document.addEventListener('visibilitychange', () => void (document.hidden && isDue() && sync()));
	// the browser kept the page as it was, so there is nothing to put back
	addEventListener('pageshow', e => e.persisted && forgetTrip());
	if (back === '#signin=failed') news.of = 'failed';
	return back === '#signin=in' ? arrive() : wake();
}

// --- there and back ---

/** What the game goes back to after a visit to Google. */
export interface Trip {
	/** The way from the title to the screen that was up. */
	way: readonly Place[];
	/** The run that had just been finished, if its result was there. */
	result?: Result;
}

const TRIP = 'redline.trip';
/** Minutes that it is good for: as long as the sign-in itself. */
const LASTS = 30;

export function keepTrip({ way, result }: Trip) {
	const run = result && { ...result, tapes: result.tapes.map(toText) };
	try {
		sessionStorage.setItem(TRIP, JSON.stringify({ at: Date.now(), way, result: run }));
	} catch {
		// no room: then it is only the address that leads back
	}
}

export const forgetTrip = () => {
	try {
		sessionStorage.removeItem(TRIP);
	} catch {
		// there was none
	}
};

/** How it went at Google, or '' if nobody has come from there. Only once: a reload is no second sign-in. */
export function backFrom(): SignedIn | '' {
	const { hash, pathname, search } = location;
	if (!hash.startsWith('#signin=')) return '';
	// not with Next.js's own function: see trail.ts
	History.prototype.replaceState.call(history, history.state, '', pathname + search);
	return accounts ? (hash as SignedIn) : '';
}

/** Where the trip began, for whoever comes back from it, also with the Back of the browser. Null for everybody else. */
export function takeTrip(back: SignedIn | ''): Trip | null {
	try {
		const kept = JSON.parse(sessionStorage.getItem(TRIP) ?? 'null') as (Trip & { at: number }) | null;
		forgetTrip();
		const how = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
		if (!kept || Date.now() - kept.at > LASTS * 60_000 || (!back && how !== 'back_forward')) return null;
		const { way, result } = kept;
		const tapes = result && (result.tapes as unknown as string[]).map(fromText);
		return { way, ...(result && { result: { ...result, tapes: tapes! } }) };
	} catch {
		return null;
	}
}
