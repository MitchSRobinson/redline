import type { Personal } from './settings.ts';

/**
 * What the game and its server (server/) say to each other. All under /api, as JSON. A board is a level's id, or
 * `series:<id>` for five levels run as one, always together with the version it is about: see revOf() and revOfAll().
 * Every answer that is not 200 is a Refusal.
 */

/** POST /api/run: a run to be judged. */
export interface RunSent {
	/** The runner's secret, 32 random bytes in hex, made by the browser. Their public id is a hash of it. */
	token: string;
	/**
	 * '' for the name that goes with the id. Only counts where there are no accounts: elsewhere those choose the names, and
	 * the answer says what the runner is called.
	 */
	name: string;
	board: string;
	rev: string;
	/** One tape in base64, or five for a series. */
	tapes: string[];
	/**
	 * The browser knows of nobody who is signed in, or has made its token a part of their account: so the token says whose
	 * run it is, and a cookie does not count. Otherwise the cookie comes first.
	 */
	alone?: boolean;
	/** The token is part of an account, as far as the browser knows. If it is not any more, the answer is `out`. */
	known?: boolean;
}

export interface RunJudged {
	/** The runner's public id. That of the account, if somebody is signed in or the token has become part of one. */
	id: string;
	/** What they are called on the boards. */
	name: string;
	/** What the server makes of this run, and the best time that now stands, which may be an older one. Milliseconds. */
	ms: number;
	best: number;
	/** Of the best, from 1. */
	rank: number;
	total: number;
}

/** GET /api/board?b=<board>&rev=<rev> */
export interface Board {
	total: number;
	/** The first 100, best first. */
	rows: Row[];
}

export interface Row {
	id: string;
	name: string;
	ms: number;
	/** What each level of a series took. */
	splits?: number[];
	/** Its tape is there to be raced. */
	tape: boolean;
}

/** GET /api/rank?b=<board>&rev=<rev>&p=<id>. rank 0: not on this board. */
export interface Rank {
	rank: number;
	ms: number;
	total: number;
}

/** GET /api/tape?b=<board>&rev=<rev>&p=<id>&ms=<ms> */
export interface TapeSent {
	name: string;
	ms: number;
	tapes: string[];
}

/**
 * POST /api/name: be called something else, everywhere. Whoever is signed in leaves the token out, and is told `taken` if
 * another account has the name, or `out`. Where there are accounts nobody else can choose one: that is `name`.
 */
export interface NameSent {
	token?: string;
	name: string;
}

export interface NameKept {
	id: string;
	name: string;
}

/**
 * POST /api/forget: take the runner off every board, end what they have shared, and forget the name. If they have an account
 * that goes as well, with all it has and on every device. Whoever is signed in may leave the token out. `out` if that has
 * ended: then nothing has been forgotten yet, and the token alone still can be.
 */
export interface ForgetSent {
	token?: string;
	/** As in RunSent. */
	alone?: boolean;
}

/**
 * POST /api/share: keep this run for whoever has its link. It takes a RunSent, any finished run, and puts it on no board.
 * The same run from the same runner has the same link again, until they have been forgotten.
 */
export interface RunShared {
	/** Names it in its address: /race/<code>. It says nothing about who ran. */
	code: string;
	id: string;
	name: string;
	ms: number;
}

/** GET /api/shared?c=<code>: what it takes to race a shared run. Its level may have another `rev` by now. */
export interface SharedRun {
	code: string;
	board: string;
	rev: string;
	id: string;
	/** What the runner is called now. */
	name: string;
	ms: number;
	/** What each level of a series took. */
	splits?: number[];
	tapes: string[];
}

/**
 * What the page of a race has in it, so that the game need not ask: a shared run, or without a `code` the one that somebody
 * has on a board now. No tapes if that left no ghost, and no name either if they are not there.
 */
export type RaceSent = Omit<SharedRun, 'code'> & { code?: string };

/*
 * Accounts. They are only there on the addresses that Google knows, see server/google.ts, and everywhere else each of these
 * answers `off`. Who is signed in is in a cookie that no script can read. All POSTs take JSON, from our own pages only.
 *
 * GET /api/signin?back=<path> is a page to go to, not to fetch: it leads to Google, and from there to <path> again, with one
 * of these behind it.
 */
export type SignedIn =
	/** Signed in, to an account that was there. */
	| '#signin=in'
	/** They have no account yet: once they choose a name there is one, see JoinSent. Until then they are a guest. */
	| '#signin=new'
	/** They said no at Google. */
	| '#signin=no'
	| '#signin=failed';

/** POST /api/join: a name for somebody new, which makes the account. The answer is an Account. */
export interface JoinSent extends MeSent {
	name: string;
}

/**
 * POST /api/me: who is signed in here, and what is kept for them. A browser that has just been signed in also sends its
 * token, which makes its runner a part of the account, for good, and what has been played there. It is all done or nothing,
 * and doing it again changes nothing. Without a cookie this costs no question to the database.
 */
export interface MeSent {
	token?: string;
	/**
	 * The token has been part of the account since an earlier visit. It comes along to hear whether it still is, and if it is
	 * nobody's any more, as the account got too many, it becomes part of it again.
	 */
	known?: boolean;
	/** No settings if nobody has ever chosen any there. */
	progress?: Progress & { settings?: Personal };
}

/** What follows somebody from one device to the next. */
export interface Progress {
	/** Ids of levels. Nobody loses any: what is sent is added. */
	finished: string[];
	opened: string[];
	allOpen: boolean;
	/** When the player last changed their settings, in milliseconds. 0 on a browser that joins: then the account's stay. */
	at: number;
}

export type Me =
	/** Nobody, and nobody was. */
	| { state: 'guest' }
	/** They have been at Google, and have no name yet. */
	| { state: 'new' }
	/**
	 * Nobody any more. With a token: whether that still belongs to an account. If so their session has only ended, and the
	 * token's runs go on counting for it. If not, the account may have been deleted.
	 */
	| { state: 'out'; linked?: boolean }
	| Account;

export interface Account {
	state: 'in';
	/** Who they are on the boards. */
	id: string;
	name: string;
	/** What a browser files their things under. It is always the same for a person, whatever account they make. */
	key: string;
	/** What is kept, with what has just been sent. */
	progress: Progress & { settings?: Personal };
	/** Their best on every board as it is now. */
	bests: { board: string; rev: string; ms: number; splits?: number[]; /** It can be raced. */ tape: boolean }[];
	/** The key of another account, if the token is part of that. Nothing has become of it, or of the progress with it. */
	theirs?: string;
}

/** POST /api/out: {} signs this browser out, or ends a sign-in that has no name yet. The answer is {}. */

export interface Refusal {
	/**
	 * stale: this page is older than the server's levels, so reload. invalid: the run does not get to the exit, or the
	 * request makes no sense. copied: someone else has sent this very run. name: not a name we can show, or not one for a
	 * guest to choose. taken: another account has this name. out: nobody is signed in here any more. busy: too many requests,
	 * try later. full: there is no room for more shared runs. gone: no run is shared by this code, or no longer. off: there is
	 * no database, or there are no accounts here.
	 */
	error: 'stale' | 'invalid' | 'copied' | 'name' | 'taken' | 'out' | 'busy' | 'full' | 'gone' | 'off';
}

/** 3 to 16 of these, not only spaces, and none at either end. */
export const NAME = /^(?=.{3,16}$)[A-Z0-9_.-]+( [A-Z0-9_.-]+)*$/;
/** Longest run the server judges, ticks: 10 minutes for each level. */
export const LONGEST = 120 * 60 * 10;
/** Most bytes one tape may have: more than five minutes of a mouse that never rests. */
export const LARGEST = 160_000;
