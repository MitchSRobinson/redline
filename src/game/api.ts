/**
 * What the game and its server (server/) say to each other. All under /api, as JSON. A board is a level's id, or
 * `series:<id>` for five levels run as one, always together with the version it is about: see revOf() and revOfAll().
 * Every answer that is not 200 is a Refusal.
 */

/** POST /api/run: a run to be judged. */
export interface RunSent {
	/** The runner's secret, 32 random bytes in hex, made by the browser. Their public id is a hash of it. */
	token: string;
	/** '' for the name that goes with the id. */
	name: string;
	board: string;
	rev: string;
	/** One tape in base64, or five for a series. */
	tapes: string[];
}

export interface RunJudged {
	/** The runner's public id. */
	id: string;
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

/** POST /api/name: be called something else, everywhere. */
export interface NameSent {
	token: string;
	name: string;
}

export interface NameKept {
	id: string;
	name: string;
}

/** POST /api/forget: take the runner off every board, end what they have shared, and forget the name. */
export interface ForgetSent {
	token: string;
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

export interface Refusal {
	/**
	 * stale: this page is older than the server's levels, so reload. invalid: the run does not get to the exit, or the
	 * request makes no sense. copied: someone else has sent this very run. name: not a name we can show. busy: too many
	 * requests, try later. full: there is no room for more shared runs. gone: no run is shared by this code, or no longer.
	 * off: there is no database.
	 */
	error: 'stale' | 'invalid' | 'copied' | 'name' | 'busy' | 'full' | 'gone' | 'off';
}

/** 3 to 16 of these, not only spaces, and none at either end. */
export const NAME = /^(?=.{3,16}$)[A-Z0-9_.-]+( [A-Z0-9_.-]+)*$/;
/** Longest run the server judges, ticks: 10 minutes for each level. */
export const LONGEST = 120 * 60 * 10;
/** Most bytes one tape may have: more than five minutes of a mouse that never rests. */
export const LARGEST = 160_000;
