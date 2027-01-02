import { createHash, randomBytes } from 'node:crypto';
import { type NeonDbError, neon } from '@neondatabase/serverless';
import type { Progress } from '../src/game/api.ts';
import type { Personal } from '../src/game/settings.ts';

/** Where the boards are kept. `on` is a board and its version: `<board>:<rev>`. Names are '' for the default one. */
export interface Store {
	/** Counts what an address asks for. False once it has had more than `most` of these within the minute. */
	allow(address: string, what: string, most: number, more?: Counting): Promise<boolean>;
	/**
	 * Put a run on its board, all in one go. 'copied' if another runner was the first to send this very run, and 'out' if it
	 * says that it is an account's, and there is none: then nothing is kept, as nobody could have it taken away again.
	 */
	judge(run: Judging): Promise<(Judged & Called) | 'copied' | 'out'>;
	/** The first `most` of a board. */
	board(on: string, most: number): Promise<Standings>;
	/** rank 0: not on this board. */
	rank(on: string, id: string): Promise<Place>;
	/** The tapes of a runner's best, if that is `ms` and they are kept. */
	tapes(on: string, id: string, ms: number): Promise<{ name: string; tapes: string[] } | null>;
	/**
	 * What they are called then. An account keeps its name, and a name that an account has is nobody else's. Without `free`
	 * it can only be given up. Null for a runner of whom there is no run: their name comes along with their first.
	 */
	rename(id: string, name: string, free?: boolean): Promise<Called | null>;
	/**
	 * Take a runner off every board there is, those of older versions too, end what they share, and forget the name. If they
	 * have an account that goes as well, with every browser that is signed in, and all that has become part of it. With a
	 * session it is that account and no other: false if it is over, and then nothing has been done.
	 */
	forget(id: string, session?: string): Promise<boolean>;
	/**
	 * Keep a run for whoever has its code, until its runner has shared SHARES others since. It gets this code, unless the
	 * same runner has shared it before. 'copied' and 'out' as for judge(), 'full' if there is no room left.
	 */
	share(run: Judging, code: string): Promise<({ code: string } & Called) | 'copied' | 'out' | 'full'>;
	shared(code: string): Promise<Shared | null>;
	/** End one shared run. False if there is none. */
	unshare(code: string): Promise<boolean>;
	/** For the owner: how much is shared, by everyone or by one runner, and the newest hundred of it. */
	shares(id?: string): Promise<Shares>;
	/** All that is shared, the newest first. */
	links(): Promise<Link[]>;
	/** Where there is something of a runner, and of their account: on which boards, in which shared runs, and under which ids. */
	traces(id: string, session?: string): Promise<Required<Pick<News, 'boards' | 'codes' | 'gone'>>>;

	// Accounts. `google` and `session` are hashes: what is in here signs nobody in

	/** Signs a browser in, in place of the session `old`. False if this person has no account. */
	enter(google: string, session: string, old?: string): Promise<boolean>;
	/**
	 * Makes an account with this name, and signs the browser in. Its runner is that of the browser, if nobody else's account
	 * has it. Whoever has an account by now, from another tab, is signed in to that, and its name says so.
	 */
	join(who: Joining): Promise<Mine | 'taken'>;
	/** Who is signed in, or null. Nothing comes of asking. */
	account(session: string): Promise<Called | null>;
	/**
	 * The account of a session, with the progress that is sent added to it. With an `id` that runner becomes part of it, and
	 * all they have run is the account's from now on. Or whether that runner is part of any account, if the session is none.
	 */
	me(who: Asking): Promise<Mine | { linked: boolean }>;
	/** Calls an account something else. Null if nobody is signed in. */
	call(session: string, name: string): Promise<Called | 'taken' | null>;
	/** Signs a browser out. */
	out(session: string): Promise<void>;
	/** For the owner: how many accounts there are, or whether this runner has one, and the newest hundred. */
	accounts(id?: string): Promise<{ total: number; rows: Owned[] }>;

	/** Bytes that all shared runs may take. */
	readonly room: number;
	/** What nobody outside knows, to tell the codes made here from made-up ones. '' if there is none. */
	readonly secret: string;
	/** production, preview or dev. */
	readonly stage: string;
	/** Called with whatever has just changed, for those who keep some of it: see kept.ts. */
	changed: (news: News) => void;
}

/** What has changed. A run that is no best changes nothing. */
export interface News {
	/** Boards, as `on`: another run stands on them, or somebody on them is called something else. */
	boards?: string[];
	/** Shared runs: new ones, those that have ended, and those whose runner is called something else. */
	codes?: string[];
	/** Runners who have been forgotten, or have become part of an account. */
	gone?: string[];
	/** A runner for whom all of this may have changed or not, and more: the answer of the database got lost. */
	unsure?: string;
	/** Anything may have changed: see tools/board. */
	all?: boolean;
}

export interface Counting {
	/** Count within so many minutes instead: a day has 1440. */
	minutes?: number;
	/** This one counts as so many. */
	times?: number;
}

export interface Judging {
	on: string;
	/** Made from the token. Whose run it is, is for the store to say: the session's, or that of whom the token belongs to. */
	id: string;
	session?: string;
	/** The token has become part of an account, as far as its browser knows. */
	known?: boolean;
	/** Null where guests cannot choose one: then it stays what it is. */
	name: string | null;
	ms: number;
	/** Names this very run: see runName() in handler.ts. */
	run: string;
	tapes: string[];
	/** What each level of a series took. Empty for a level. */
	splits: number[];
}

export interface Place {
	rank: number;
	best: number;
	total: number;
}
export type Judged = Place;

export interface Called {
	id: string;
	/** '' if they have not chosen one. */
	name: string;
}

export interface Asking {
	session: string;
	/** Made from the token of the browser. '' without one. */
	id?: string;
	/** That is part of the account already, so there is nothing to merge, unless it turns out that it is nobody's. */
	known?: boolean;
	progress?: (Progress & { settings?: Personal }) | null;
}

export interface Joining extends Asking {
	google: string;
	name: string;
	/** The session that ends with it. */
	old?: string;
}

/** What is kept for an account. */
export interface Mine extends Called {
	progress: Progress & { settings?: Personal };
	bests: { on: string; ms: number; splits: number[]; tape: boolean }[];
	/** Whose account it is, as `google` has it everywhere here. */
	google: string;
	/** The same of another account that the runner who came along belongs to: nothing has become of them. Or ''. */
	theirs: string;
	/** A day or more has passed: the cookie is to last from now. */
	renew: boolean;
}

/** What the owner sees of an account. */
export interface Owned extends Called {
	/** The day on which it was made. */
	made: string;
	/** In how many browsers it is signed in, and how many guests are part of it. */
	browsers: number;
	guests: number;
}

export interface Standings {
	total: number;
	rows: { id: string; name: string; ms: number; splits: number[]; tape: boolean }[];
}

/** What others get to see of a shared run. */
export type Shared = Omit<Judging, 'run' | 'session' | 'known'> & Called;

export interface Shares {
	total: number;
	bytes: number;
	rows: (Link & { bytes: number })[];
}

/** A shared run without what it takes to race it. */
export interface Link {
	code: string;
	on: string;
	id: string;
	/** '' if they have not chosen one. */
	name: string;
	ms: number;
}

/** How many runs one runner may share. The one after that ends the oldest. */
export const SHARES = 100;
/** Bytes for all shared runs: in production, and in previews, which have the same database of 1 GB. */
const ROOM = { production: 400_000_000, other: 50_000_000 };
export const roomIn = (stage: string) => (stage === 'production' ? ROOM.production : ROOM.other);
export const sizeOf = (tapes: readonly string[]) => tapes.reduce((n, t) => n + t.length, 0);
/** How many of a board have their tapes kept. */
export const TAPES = 50;
/** Days that a browser stays signed in without a visit. */
export const STAYS = 90;
/** Browsers that one account is signed in on. The one after that ends the oldest. */
export const BROWSERS = 20;
/** Guests who are part of one account. Whoever signs out and in again is a new one each time. Here too the oldest goes. */
export const PARTS = 1000;
/** Seconds that a request to the database may take. It sleeps after five minutes without one, and has to wake first. */
const PATIENCE = 5;

/** The database cannot be reached, or has had enough for this month. */
export class Away extends Error {}

type Sql = ReturnType<typeof neon<false, false>>;
type Statement = ReturnType<Sql>;
/** A piece of one. */
type Piece = Statement | ReturnType<Sql['unsafe']>;
type Rows = Record<string, any>[];

/** What has been found out in this transaction: whose run it is, the account, and everyone who is part of that. */
const RUNNER = `current_setting('redline.runner')`;
const ACCOUNT = `current_setting('redline.account')`;
const GUESTS = `any(string_to_array(current_setting('redline.guests'), ','))`;

/** What Postgres says when a table, a column of it, or the schema it belongs in, is not there. */
const MISSING = ['42P01', '42703', '3F000'];
/** When one that is to be made, or the step that makes it, is there already. */
const MADE = ['23505', '42P06', '42P07'];
/** And when it has ended one of two transactions that were waiting for each other. */
const DEADLOCK = '40P01';
/** Or an account was deleted while somebody signed in to it. */
const DELETED = '23503';

/**
 * The boards in Postgres, over HTTP as Neon offers it. Each stage has a schema of its own, redline_production and
 * redline_preview, and whoever finds something missing in it makes it: see steps().
 *
 * A request is one transaction, and no statement can wait for what another one answered. Each sees whatever had been
 * finished before that statement began, so the locks come first, and always in this order: a name that an account is to
 * have, the account, the guests that are part of it, its runner, the boards, and then what people are called. Two who still
 * get in each other's way are told so by Postgres, and one of them begins again: see ask().
 *
 * Whoever sends something is a guest, by their token, or an account, which has one runner. That may be settled while they
 * wait for a lock, so it is asked for in the same transaction, under that lock, and written down until the end of it: see
 * hold() and ACCOUNT.
 *
 * Every request wakes the database, and it stays awake for five minutes. The free plan has enough for about 400 hours a
 * month at its smallest size.
 */
export class PostgresStore implements Store {
	protected readonly sql: Sql;
	readonly secret: string;
	readonly stage: string;
	private readonly schema: string;
	/** Days that a board is kept after the last run on it. */
	private readonly keep: number;
	readonly room: number;
	changed: (news: News) => void = () => {};
	/** Counters that are full, so that whoever goes on asking costs nothing. */
	private readonly full = new Set<string>();
	private minute = 0;
	/** The day of the month on which this server last looked for what is too old. */
	private swept = 0;

	/** `stage`: production, preview or dev, so that they never mix. */
	constructor(url: string, stage: string) {
		if (!/^[a-z0-9_]+$/.test(stage)) throw new Error(`not a stage: ${stage}`);
		this.sql = neon(url);
		this.secret = url;
		this.stage = stage;
		this.schema = `redline_${stage}`;
		this.keep = stage === 'production' ? 90 : 7;
		this.room = roomIn(stage);
	}

	/** Each table by its full name, to put into a statement. */
	protected get tables() {
		const named = (table: string) => this.sql.unsafe(`${this.schema}.${table}`);
		return {
			boards: named('boards'),
			names: named('names'),
			bests: named('bests'),
			sent: named('sent'),
			asked: named('asked'),
			shared: named('shared'),
			steps: named('steps'),
			accounts: named('accounts'),
			guests: named('guests'),
			sessions: named('sessions'),
		};
	}

	/**
	 * What everyone is called, to be read in place of `names`: an account by its own name, and no guest by that of an account.
	 * In `names` it may say something else, since servers from before accounts write there as well.
	 */
	private get called() {
		const [names, accounts] = ['names', 'accounts'].map(t => `${this.schema}.${t}`);
		return this.sql.unsafe(`(select n.runner,
				case when a.account is not null then a.name when b.account is not null then '' else n.name end as name
			from ${names} n left join ${accounts} a on a.runner = n.runner left join ${accounts} b on b.name = n.name)`);
	}

	/** Whose run it is, and so on: see RUNNER. */
	private get found() {
		const { sql } = this;
		return { runner: sql.unsafe(RUNNER), account: sql.unsafe(ACCOUNT), guests: sql.unsafe(GUESTS) };
	}

	/** Until when a board must have been run on to be there still. */
	private get expired() {
		return this.sql.unsafe(`now() - interval '${this.keep} days'`);
	}

	/** Since when a run must have been shared to be there still. In production they stay. */
	private get ended() {
		return this.room === ROOM.production ? this.sql.unsafe(`'-infinity'::timestamptz`) : this.expired;
	}

	/** Since when a session must have been used to be there still. */
	private get over() {
		return this.sql.unsafe(`now() - interval '${STAYS} days'`);
	}

	/** Holds off everyone else who wants the same lock, until the end of the transaction. */
	private lock(what: string | Piece): Statement {
		return this.sql`select ${this.locking(what)}`;
	}
	private locking(what: string | Piece): Statement {
		return this.sql`pg_advisory_xact_lock(hashtextextended(${`${this.schema} `}::text || ${what}, 0))`;
	}

	/** The account of a session, or else the one that a runner is part of, or null. */
	private accountOf(id: string, session = ''): Statement {
		const { accounts, guests, sessions } = this.tables;
		return this.sql`coalesce(
			(select account from ${sessions} where session = ${session} and seen >= ${this.over}),
			(select account from ${guests} where guest = ${id}),
			(select account from ${accounts} where runner = ${id}))`;
	}

	/**
	 * Finds out whose run it is, and holds them: from here on they are neither forgotten nor made part of an account. Whoever
	 * is found may be gone once they are held, which leaves the one that the token belongs to, and then the guest: so, thrice.
	 * Nobody, if they think that they have an account and it is gone: that is no guest, who would never know of this run.
	 */
	private hold({ id, session, known }: Judging): Statement[] {
		const { accounts } = this.tables;
		const guest = session || known ? '' : id;
		const find = this.lock(this.sql`set_config('redline.runner', coalesce(
			(select runner from ${accounts} where account = ${this.accountOf(id, session)}), ${guest}), true)`);
		return [this.lock(id), find, find, find];
	}

	/** Finds an account and holds it, or else the guest who asks: nobody else makes it, changes who is part of it or ends it. */
	private holdAccount(account: Statement, id: string): Statement {
		return this.lock(this.sql`'account ' ||
			coalesce(nullif(set_config('redline.account', coalesce(${account}, ''), true), ''), ${id})`);
	}

	/** Then everyone who is part of it, its runner last, as that is the order in which they are held when they run. */
	private holdAll(id: string): Statement {
		const { accounts, guests } = this.tables;
		const { account } = this.found;
		const runner = this.sql`(select runner from ${accounts} where account = ${account})`;
		return this.sql`select ${this.locking(this.sql.unsafe('who'))} from (
			select who from (
				select guest as who from ${guests} where account = ${account} union select ${id} union select ${runner}
			) everyone where who <> '' order by who is not distinct from ${runner}, who) in_order`;
	}

	private async once(statements: Statement[]): Promise<Rows[]> {
		const fetchOptions = { signal: AbortSignal.timeout(PATIENCE * 1000) };
		return (await this.sql.transaction(statements, { isolationLevel: 'ReadCommitted', fetchOptions })) as Rows[];
	}

	/** All of these or none of them. The rows that each one gives. */
	protected async ask(...statements: Statement[]): Promise<Rows[]> {
		for (let n = 1; ; n++) {
			try {
				return await this.once(statements);
			} catch (e) {
				const { code = '', message = '', sourceError } = e as Partial<NeonDbError>;
				if (n < 5 && [DEADLOCK, DELETED].includes(code)) {
					// not all of them again at the same moment
					await new Promise(done => setTimeout(done, Math.random() * 50 * n));
					continue;
				}
				if (n < 3 && MISSING.includes(code)) {
					await this.make();
					continue;
				}
				// never what it says: that may repeat the address with the password, or what was asked
				const status = /HTTP status (\d+)/.exec(message)?.[1];
				if (/^[0-9A-Z]{5}$/.test(code)) throw new Away(`Postgres says ${code}`);
				throw new Away(status ? `HTTP ${status}` : `no answer: ${sourceError?.name ?? 'unknown'}`);
			}
		}
	}

	/**
	 * What has made the tables what they are, in order. A database knows which of these it has had, by name, and has the rest
	 * as soon as something is found missing. Never change a step that has been published, or that a preview has taken: add
	 * one behind it. All previews share their tables, so each branch may have steps that the others have never heard of.
	 *
	 * Servers from before a step go on using the same tables, while a new one is published or when the old one comes back.
	 * So a step may only add: tables, indexes, and columns that may be left out. Whatever a new table says about a runner
	 * has to go when their row in `names` does, as old servers forget nothing else. Accounts are the exception: that row also
	 * goes when its runner has not been on a board for a while, and who has an account keeps it.
	 *
	 * What servers from before accounts do to one: they take the runs of a guest who is part of it for those of a guest, until
	 * gather() finds them. They write other names into `names`, which nobody reads, see `called`. And FORGET ME there ends the
	 * runs if it comes from the browser whose guest became the runner, but not the account, which has none then. From any
	 * other browser it ends nothing at all.
	 */
	protected steps(): Record<string, Statement[]> {
		const { sql } = this;
		const { boards, names, bests, sent, asked, shared, accounts, guests, sessions } = this.tables;
		return {
			// these were there before the steps were written down
			boards: [
				// a board is <board>:<rev>. 'runs' counts up, so that ties go to whoever was first
				sql`create table if not exists ${boards} (
					board text primary key, seen timestamptz not null, runs int not null)`,
				// whoever is on a board, or shares a run, is in here. The name is '' for the default one
				sql`create table if not exists ${names} (
					runner text primary key, name text not null, seen timestamptz not null)`,
				// 'splits' is what each level of a series took, 'seq' what 'runs' was. Only the first 50 have tapes, in base64
				sql`create table if not exists ${bests} (
					board text references ${boards} on delete cascade, runner text,
					ms int not null, seq int not null, splits int[] not null, tapes text[],
					primary key (board, runner))`,
				sql`create index if not exists bests_in_order on ${bests} (board, ms, seq)`,
				sql`create index if not exists bests_of_runner on ${bests} (runner)`,
				// which runner was the first to send a run, for every run that was somebody's best once
				sql`create table if not exists ${sent} (
					board text references ${boards} on delete cascade, run text, runner text not null,
					primary key (board, run))`,
				sql`create index if not exists sent_by_runner on ${sent} (runner)`,
				// how often an address has asked for something, until this minute is over. It may get lost
				sql`create unlogged table if not exists ${asked} (
					who text primary key, minute int not null, times int not null)`,
			],
			'shared runs': [
				// runs that anyone with the code may race. They outlive their board, and 'seen' is when they were last shared
				sql`create table ${shared} (
					code text primary key, board text not null, run text not null,
					runner text not null references ${names} on delete cascade,
					ms int not null, splits int[] not null, tapes text[] not null, bytes int not null,
					seen timestamptz not null, unique (board, run))`,
				sql`create index shared_by_runner on ${shared} (runner, seen)`,
			],
			accounts: [
				// 'google' is a hash of the number that Google has for somebody, and all we know of them. 'runner' is who they are
				// on the boards, whether there is anything of them or not. The rest follows them from one device to the next,
				// with 'changed' for when the settings were
				sql`create table ${accounts} (
					account text primary key, google text not null unique, name text not null unique,
					runner text not null unique, made timestamptz not null,
					finished text[] not null default '{}', opened text[] not null default '{}',
					all_open boolean not null default false, settings jsonb, changed timestamptz)`,
				// the runners of browsers that have been signed in, and since when: what they send is the account's
				sql`create table ${guests} (
					guest text primary key, account text not null references ${accounts} on delete cascade,
					made timestamptz not null)`,
				sql`create index guests_of_account on ${guests} (account)`,
				// 'session' is a hash of what the browser has, and 'seen' moves once a day
				sql`create table ${sessions} (
					session text primary key, account text not null references ${accounts} on delete cascade,
					seen timestamptz not null)`,
				sql`create index sessions_of_account on ${sessions} (account, seen)`,
			],
		};
	}

	/** The steps this database has had. */
	private async taken(): Promise<string[]> {
		try {
			const [rows] = await this.once([this.sql`select step from ${this.tables.steps}`]);
			return rows.map(r => r.step);
		} catch (e) {
			if (MISSING.includes((e as Partial<NeonDbError>).code ?? '')) return [];
			throw e;
		}
	}

	/** Takes the steps that are left: all of them or none. */
	private async make(): Promise<void> {
		const { sql } = this;
		const { steps } = this.tables;
		for (let n = 1; ; n++) {
			try {
				const taken = await this.taken();
				const left = Object.entries(this.steps()).filter(([name]) => !taken.includes(name));
				// somebody else has taken them just now
				if (!left.length) return;
				await this.once([
					this.lock('tables'),
					sql`create schema if not exists ${sql.unsafe(this.schema)}`,
					sql`create table if not exists ${steps} (step text primary key, taken timestamptz not null)`,
					// a step can be written down only once, so whoever comes second takes none of them again
					...left.flatMap(([name, step]) => [sql`insert into ${steps} values (${name}, now())`, ...step]),
				]);
				return;
			} catch (e) {
				const { code } = e as Partial<NeonDbError>;
				// somebody else was faster, lock or no lock: a transaction that had begun before may not know
				if (n < 4 && code && [...MADE, DEADLOCK].includes(code)) continue;
				throw new Away(`cannot make the tables: ${code ?? 'no answer'}`);
			}
		}
	}

	async allow(address: string, what: string, most: number, { minutes = 1, times: by = 1 }: Counting = {}) {
		const now = Date.now();
		const minute = Math.floor(now / 60_000);
		const fresh = minute !== this.minute;
		if (fresh) this.full.clear();
		this.minute = minute;
		// the last one that counts, such as the last of the day. Until then the row is not tidied away
		const until = minute - (minute % minutes) + minutes - 1;
		// with our secret and the time in it, it cannot be turned back into an address, or followed
		const who = createHash('sha256').update(`${this.secret} ${until} ${what} ${address}`).digest('hex').slice(0, 16);
		if (this.full.has(who)) return false;
		const { asked } = this.tables;
		const count = this.sql`insert into ${asked} as a values (${who}, ${until}, ${by})
			on conflict (who) do update set times = a.times + ${by} returning times`;
		// the minute before may still have requests on their way
		const tidy = this.sql`delete from ${asked} where who in
			(select who from ${asked} where minute < ${minute - 1} for update skip locked)`;
		const [[{ times }]] = await this.ask(count, ...(fresh ? [tidy] : []));
		if (times <= most) return true;
		this.full.add(who);
		return false;
	}

	/**
	 * Takes away boards that nobody runs on any more, in previews old shared runs too, then the names of whoever has neither,
	 * and sessions that are over. Only what nobody else holds, so that this waits for nobody. Gives the accounts() that have
	 * something to gather().
	 */
	private sweep(): Statement[] {
		const { sql, expired, ended } = this;
		const { boards, names, bests, shared, sessions } = this.tables;
		return [
			sql`delete from ${boards} where board in
				(select board from ${boards} where seen < ${expired} for update skip locked)`,
			sql`delete from ${shared} where code in
				(select code from ${shared} where seen < ${ended} for update skip locked)`,
			sql`delete from ${names} where runner in
				(select runner from ${names} n where seen < ${expired}
					and not exists (select from ${bests} b where b.runner = n.runner)
					and not exists (select from ${shared} s where s.runner = n.runner) for update skip locked)`,
			sql`delete from ${sessions} where session in
				(select session from ${sessions} where seen < ${this.over} for update skip locked)`,
			this.strays(),
		];
	}

	/** It is the runner's, or that of a guest who is part of them, if a server from before accounts has judged it: see strays(). */
	private get own(): Statement {
		const { accounts, guests } = this.tables;
		const { runner } = this.found;
		return this.sql`(runner = ${runner} or runner in
			(select guest from ${guests} join ${accounts} a using (account) where a.runner = ${runner}))`;
	}

	/** A run of somebody, see hold(), that nobody else has sent or shared. */
	private fair(on: string, run: string): Statement {
		const { sent, shared } = this.tables;
		const { own } = this;
		return this.sql`select where ${this.found.runner} <> ''
			and not exists (select from ${sent} where board = ${on} and run = ${run} and not ${own})
			and not exists (select from ${shared} where board = ${on} and run = ${run} and not ${own})`;
	}

	/** Writes down that there is something of them from now on, as part of a statement that has found out whether there is. */
	private callThem(name: string | null, whether: string): Statement {
		const { sql } = this;
		const { names, accounts } = this.tables;
		const { runner } = this.found;
		// where the name stays, it is the one that is there by then: they may be giving it up at this moment
		return sql`insert into ${names} as n select ${runner}, ${this.naming(name)}, now() from ${sql.unsafe(whether)}
			on conflict (runner) do update set seen = excluded.seen,
				name = coalesce((select name from ${accounts} where runner = ${runner}), ${name}::text, n.name)`;
	}

	/** What to write into `names`: an account keeps its own, and if `name` is null everyone keeps theirs. */
	private naming(name: string | null): Statement {
		const { names, accounts } = this.tables;
		const { runner } = this.found;
		return this.sql`coalesce((select name from ${accounts} where runner = ${runner}), ${name}::text,
			(select name from ${names} where runner = ${runner}), '')`;
	}

	/** Put into the statement that writes it down: where there is another name until now. */
	private renamed(name: string | null): Statement {
		const { names, bests, shared } = this.tables;
		const { runner } = this.found;
		return this.sql`array(select code from ${shared} join ${names} using (runner)
				where runner = ${runner} and name <> ${this.naming(name)}) as codes,
			array(select board from ${bests} join ${names} using (runner)
				where runner = ${runner} and name <> ${this.naming(name)}) as boards`;
	}

	/** Who it was, and what they are called now. No name at all if nothing is known of them. */
	private whoWasIt(): Statement {
		const { runner } = this.found;
		return this
			.sql`select ${runner} as id, coalesce((select name from ${this.tables.accounts} where runner = ${runner}),
			(select name from ${this.called} c where runner = ${runner})) as name`;
	}

	private tell({ boards = [], codes = [], gone = [], ...more }: News) {
		const all = { boards: [...new Set(boards)], codes: [...new Set(codes)], ...(gone.length > 0 && { gone }) };
		if (boards.length || codes.length || gone.length || more.unsure) this.changed({ ...all, ...more });
	}

	/** To change something. Without an answer it may have been done all the same, and then `news` is what may be different. */
	private async change(news: News, ...statements: Statement[]): Promise<Rows[]> {
		try {
			return await this.ask(...statements);
		} catch (e) {
			this.tell(news);
			throw e;
		}
	}

	async judge(judging: Judging): Promise<(Judged & Called) | 'copied' | 'out'> {
		const { on, id, ms, run, tapes, splits, name } = judging;
		const { sql } = this;
		const { runner } = this.found;
		const { boards, bests, sent } = this.tables;
		const hold = this.hold(judging);
		const today = new Date().getUTCDate();
		const all = await this.change(
			{ unsure: id, boards: [on] },
			...hold,
			sql`delete from ${boards} where board = ${on} and seen < ${this.expired}`,
			// locks it: from here on nobody else is judged on this board, and nobody on it is forgotten
			sql`insert into ${boards} as o values (${on}, now(), 0) on conflict (board) do update set runs = o.runs`,
			sql`with fair as (
				${this.fair(on, run)}
			), called as (
				${this.callThem(name, 'fair')}
			), counted as (
				update ${boards} set seen = now(), runs = runs + 1 where board = ${on} and exists (select from fair)
				returning runs
			), ahead as (
				select from ${bests} where board = ${on} and ms <= ${ms} and runner <> ${runner} limit ${TAPES}
			), better as (
				insert into ${bests} as b
				select ${on}, ${runner}, ${ms}, runs, ${splits}::int[],
					case when (select count(*) from ahead) < ${TAPES} then ${tapes}::text[] end
				from counted
				on conflict (board, runner) do update
				set ms = excluded.ms, seq = excluded.seq, splits = excluded.splits, tapes = excluded.tapes
				where excluded.ms < b.ms
				returning 1
			), noted as (
				insert into ${sent} select ${on}, ${run}, ${runner} from better on conflict do nothing
			)
			select exists (select from fair) as fair, exists (select from better) as better, ${this.renamed(name)}`,
			// at most one runner has just been pushed out
			sql`update ${bests} set tapes = null where board = ${on} and tapes is not null and runner =
				(select runner from ${bests} where board = ${on} order by ms, seq offset ${TAPES} limit 1)`,
			this.place(on, runner),
			this.whoWasIt(),
			...(today === this.swept ? [] : this.sweep()),
		);
		this.swept = today;
		const [, , [news], , [{ rank, best, total }], [who], ...swept] = all.slice(hold.length);
		if (news.fair) this.tell({ codes: news.codes, boards: news.better ? [on, ...news.boards] : news.boards });
		// another day, if it does not work now
		for (const stray of swept.at(-1) ?? []) await this.gather(stray).catch(() => {});
		return !who.id ? 'out' : news.fair ? { rank, best, total, ...(who as Called) } : 'copied';
	}

	/** Gives nothing if there is no such board. */
	private place(on: string, id: string | Piece): Statement {
		const { boards, bests } = this.tables;
		return this.sql`select coalesce(b.ms, 0) as best,
				(select count(*)::int from ${bests} where board = o.board) as total,
				case when b.ms is null then 0 else 1 + (select count(*)::int from ${bests} a
					where a.board = o.board and (a.ms, a.seq) < (b.ms, b.seq)) end as rank
			from ${boards} o left join ${bests} b on b.board = o.board and b.runner = ${id}
			where o.board = ${on} and o.seen >= ${this.expired}`;
	}

	async board(on: string, most: number): Promise<Standings> {
		const { boards, bests } = this.tables;
		const [rows] = await this.ask(
			this.sql`select b.runner as id, coalesce(n.name, '') as name, b.ms, b.splits, b.tapes is not null as tape,
					(select count(*)::int from ${bests} where board = ${on}) as total
				from ${boards} o join ${bests} b using (board) left join ${this.called} n using (runner)
				where o.board = ${on} and o.seen >= ${this.expired}
				order by b.ms, b.seq limit ${most}`,
		);
		return {
			total: rows[0]?.total ?? 0,
			rows: rows.map(({ id, name, ms, splits, tape }) => ({ id, name, ms, splits, tape })),
		};
	}

	async rank(on: string, id: string): Promise<Place> {
		const [[place]] = await this.ask(this.place(on, id));
		return place ? { rank: place.rank, best: place.best, total: place.total } : { rank: 0, best: 0, total: 0 };
	}

	// the time is asked for, so that nobody can have the same tapes sent again and again by asking for other times
	async tapes(on: string, id: string, ms: number) {
		const { boards, bests } = this.tables;
		const [[kept]] = await this.ask(
			this.sql`select coalesce(n.name, '') as name, b.tapes
				from ${boards} o join ${bests} b using (board) left join ${this.called} n using (runner)
				where o.board = ${on} and o.seen >= ${this.expired}
					and b.runner = ${id} and b.ms = ${ms} and b.tapes is not null`,
		);
		return kept ? { name: kept.name as string, tapes: kept.tapes as string[] } : null;
	}

	// The answer may come too late, or get lost, after all has been done. Asking once more would then find nothing to change,
	// so for these it is known beforehand whom to tell, and they are told whatever comes of it.

	/** Where there is something of these runners. */
	private tracesOf(runners: Statement): Statement {
		const { bests, shared } = this.tables;
		return this.sql`select array(select board from ${bests} where runner in (${runners})) as boards,
			array(select code from ${shared} where runner in (${runners})) as codes`;
	}

	async rename(id: string, name: string, free = true): Promise<Called | null> {
		const { sql } = this;
		const { names, accounts } = this.tables;
		// an account goes by its own, and what stands here is for servers from before there were any
		const which = sql`runner = ${id} and name <> ${name} and ${free || !name}
			and not exists (select from ${accounts} a where a.runner = ${id} or a.name = ${name})`;
		const [[renamed]] = await this.ask(this.tracesOf(sql`select runner from ${names} where ${which}`));
		try {
			const [, , [who]] = await this.ask(
				sql`select set_config('redline.runner', coalesce(
					(select runner from ${accounts} where account = ${this.accountOf(id)}), ${id}), true)`,
				sql`update ${names} set name = ${name} where ${which}`,
				this.whoWasIt(),
			);
			return who.name === null ? null : (who as Called);
		} finally {
			this.tell(renamed);
		}
	}

	async forget(id: string, session?: string) {
		const { sql } = this;
		const { boards, names, bests, sent, shared, accounts } = this.tables;
		const { account, guests } = this.found;
		const all = await this.traces(id, session);
		const find = this.holdAccount(this.accountToEnd(id, session), id);
		let done = true;
		try {
			const said = await this.ask(
				...[find, find, this.holdAll(id)],
				// they may have become part of an account while this waited for them
				...[find, this.holdAll(id)],
				// not the guest of somebody else's account who sits at this browser
				sql`select set_config('redline.guests', ${this.everyone(id, session)}, true) as gone`,
				// whoever is being judged on one of these gets an answer that still holds
				sql`select from ${boards} where board in (select board from ${bests} where runner = ${guests})
					order by board for update`,
				sql`delete from ${bests} where runner = ${guests} returning board`,
				sql`delete from ${sent} where runner = ${guests}`,
				sql`delete from ${shared} where runner = ${guests} returning code`,
				sql`delete from ${names} where runner = ${guests} returning runner`,
				// or a guest who has the same name would be called so again, and no page be told
				this.claim(),
				// with its sessions, and who was part of it
				sql`delete from ${accounts} where account = ${account}`,
			);
			done = said[5][0].gone !== '';
			// some may have come in between
			all.boards.push(...said[7].map(r => r.board));
			all.codes.push(...said[9].map(r => r.code));
			all.gone.push(...said[10].map(r => r.runner));
		} finally {
			if (done) this.tell({ ...all, gone: [...new Set([...all.gone, ...(id ? [id] : [])])] });
		}
		return done;
	}

	/** Never the one that the token belongs to, if they are signed in: that may be somebody else's, who sits here as well. */
	private accountToEnd(id: string, session?: string): Statement {
		return session ? this.signedIn(session) : this.accountOf(id);
	}

	/**
	 * The runner and the guests of the account that has been found, and `id` if they are no part of another one. Nobody, if
	 * there was to be an account and there is none.
	 */
	private everyone(id: string, session = ''): Statement {
		const { accounts, guests } = this.tables;
		const { account } = this.found;
		return this.sql`(select coalesce(string_agg(who, ','), '') from (
			select guest as who from ${guests} where account = ${account}
			union select runner from ${accounts} where account = ${account}
			union select ${id} where (${session} = '' or ${account} <> '')
				and not exists (select from ${guests} where guest = ${id} and account <> ${account})
		) everyone where who <> '')`;
	}

	async traces(id: string, session?: string) {
		const { accounts, guests, names } = this.tables;
		const account = this.accountToEnd(id, session);
		const all = this.sql`select ${id} union select runner from ${accounts} where account = ${account}
			union select guest from ${guests} where account = ${account}`;
		const [[found], gone] = await this.ask(
			this.tracesOf(all),
			this.sql`select runner from ${names} where runner in (${all})`,
		);
		return { boards: found.boards as string[], codes: found.codes as string[], gone: gone.map(r => r.runner) };
	}

	async share(judging: Judging, code: string) {
		const { on, id, session, ms, run, tapes, splits, name } = judging;
		const { sql } = this;
		const { shared, accounts } = this.tables;
		const { runner } = this.found;
		const bytes = sizeOf(tapes);
		const hold = this.hold(judging);
		// the first may have to end, and more if several are shared at once. Whoever asks later would not find them any more
		const [oldest] = await this.ask(sql`select code from ${shared} where runner = coalesce(
			(select runner from ${accounts} where account = ${this.accountOf(id, session)}), ${id}) order by seen limit 3`);
		const all = await this.change(
			{ unsure: id, codes: [code, ...oldest.map(r => r.code)] },
			...hold,
			// two who share the same run at once: the second waits here for the first, and then has nothing to add
			sql`with fair as (
				${this.fair(on, run)}
			), fits as (
				select from fair where (select coalesce(sum(bytes), 0) from ${shared}) + ${bytes} <= ${this.room}
					or exists (select from ${shared} where board = ${on} and run = ${run})
			), called as (
				${this.callThem(name, 'fits')}
			)
			insert into ${shared} as s
			select ${code}, ${on}, ${run}, ${runner}, ${ms}, ${splits}::int[], ${tapes}::text[], ${bytes}, now() from fits
			on conflict (board, run) do update set seen = excluded.seen where s.runner = excluded.runner
			returning ${this.renamed(name)}`,
			// only one for the one that has come: an account may have more, from all who have become part of it
			sql`delete from ${shared} where code in
				(select code from ${shared} where runner = ${runner} and code <> ${code}
					and exists (select from ${shared} where code = ${code})
					and (select count(*) from ${shared} where runner = ${runner}) > ${SHARES} order by seen limit 1)
				returning code`,
			sql`select (select code from ${shared} where board = ${on} and run = ${run} and ${this.own}) as kept,
				not exists (${this.fair(on, run)}) as copied`,
			this.whoWasIt(),
		);
		const [[stays], ended, [{ kept, copied }], [who]] = all.slice(hold.length);
		const codes = [...(stays?.codes ?? []), ...ended.map(r => r.code), ...(kept === code ? [code] : [])];
		this.tell({ codes, boards: stays?.boards });
		if (!who.id) return 'out';
		return kept ? { code: kept as string, ...(who as Called) } : copied ? 'copied' : 'full';
	}

	async shared(code: string): Promise<Shared | null> {
		const { shared } = this.tables;
		const [[kept]] = await this.ask(
			this
				.sql`select board as on, runner as id, name, ms, splits, tapes from ${shared} s join ${this.called} n using (runner)
				where code = ${code} and s.seen >= ${this.ended}`,
		);
		return (kept as Shared) ?? null;
	}

	async unshare(code: string) {
		const [ended] = await this.ask(this.sql`delete from ${this.tables.shared} where code = ${code} returning code`);
		this.tell({ codes: ended.map(r => r.code) });
		return ended.length > 0;
	}

	async links() {
		const { shared } = this.tables;
		const [rows] = await this.ask(
			this.sql`select code, board as on, runner as id, name, ms from ${shared} s join ${this.called} n using (runner)
				where s.seen >= ${this.ended} order by s.seen desc`,
		);
		return rows as Link[];
	}

	async shares(id = ''): Promise<Shares> {
		const { shared } = this.tables;
		const [[{ total, bytes }], rows] = await this.ask(
			this.sql`select count(*)::int as total, coalesce(sum(bytes), 0)::int as bytes from ${shared}
				where ${id} in ('', runner)`,
			this
				.sql`select code, board as on, runner as id, name, ms, bytes from ${shared} s join ${this.called} n using (runner)
				where ${id} in ('', runner) order by s.seen desc limit 100`,
		);
		return { total, bytes, rows: rows as Shares['rows'] };
	}

	// Accounts

	/** Finds an account without holding anybody. */
	private settle(account: Piece): Statement {
		return this.sql`select set_config('redline.account', coalesce(${account}, ''), true)`;
	}

	/** The account of a session and of nobody's token. */
	private signedIn(session: string): Statement {
		return this.sql`(select account from ${this.tables.sessions} where session = ${session} and seen >= ${this.over})`;
	}

	/** Signs a browser in to the account that has been found, and ends the sessions that are too many, or over. */
	private signIn(session: string, old: string): Statement[] {
		const { sql } = this;
		const { sessions } = this.tables;
		const { account } = this.found;
		return [
			sql`insert into ${sessions} select ${session}, ${account}, now() where ${account} <> '' returning session`,
			sql`delete from ${sessions} where (session = ${old} and ${account} <> '') or seen < ${this.over}`,
			sql`delete from ${sessions} where session in (select session from ${sessions} where account = ${account}
				order by session <> ${session}, seen desc offset ${BROWSERS})`,
		];
	}

	async enter(google: string, session: string, old = '') {
		const account = this.sql`(select account from ${this.tables.accounts} where google = ${google})`;
		const [, entered] = await this.ask(this.settle(account), ...this.signIn(session, old));
		return entered.length > 0;
	}

	/** Makes a guest who is held, and part of no account, part of the one that has been found. */
	private take(id: string): Statement {
		const { account } = this.found;
		return this
			.sql`insert into ${this.tables.guests} select ${id}, ${account}, now() where ${account} <> '' and ${id} <> ''
			on conflict (guest) do nothing`;
	}

	/**
	 * Makes one runner of the account that has been found, whose guests are held. On each board the better time stays, with
	 * its ghost, and of two that are the same the earlier. What is shared, and who was the first to send a run, goes to the
	 * account, and then the guests are on no board any more. Only those of whom there is something are looked at, so doing
	 * this again changes nothing. The news are in MERGED.
	 */
	private merge(): Statement[] {
		const { sql } = this;
		const { boards, names, bests, sent, shared, accounts, guests } = this.tables;
		const { runner, account, guests: merged } = this.found;
		return [
			sql`select set_config('redline.runner',
				coalesce((select runner from ${accounts} where account = ${account}), ''), true)`,
			sql`select set_config('redline.guests', coalesce((select string_agg(guest, ',')
				from ${guests} join ${names} on runner = guest where account = ${account} and guest <> ${runner}), ''), true)`,
			sql`select board from ${boards} where board in (select board from ${bests} where runner = ${merged})
				order by board for update`,
			// before what they share, which needs a name to belong to
			sql`insert into ${names} select runner, name, now() from ${accounts}
				where account = ${account} and exists (select from ${names} where runner = ${merged})
				on conflict (runner) do update set name = excluded.name, seen = excluded.seen`,
			sql`delete from ${bests} b using ${bests} o where o.board = b.board
				and (b.runner = ${runner} or b.runner = ${merged}) and (o.runner = ${runner} or o.runner = ${merged})
				and (o.ms, o.seq, o.runner) < (b.ms, b.seq, b.runner)`,
			// where one of them was the better, the runner is not there any more
			sql`update ${bests} set runner = ${runner} where runner = ${merged}`,
			sql`update ${sent} set runner = ${runner} where runner = ${merged}`,
			sql`update ${shared} set runner = ${runner} where runner = ${merged} returning code`,
			sql`delete from ${names} where runner = ${merged} returning runner`,
			// all of them are held whenever something is done to the account, and a database can only hold so many
			sql`delete from ${guests} where guest in (select guest from ${guests}
				where account = ${account} and guest <> ${runner} order by made desc, guest offset ${PARTS})`,
		];
	}
	private newsOf(merged: Rows[]): News {
		const [boards, codes, gone] = [merged[2], merged[7], merged[8]].map(rows => rows.map(r => Object.values(r)[0]));
		return { boards, codes, gone };
	}

	/** The accounts with something of a guest that is not theirs yet: a server from before accounts has judged their run. */
	private strays(account?: Piece): Statement {
		const { names, accounts, guests } = this.tables;
		return this.sql`select distinct account, a.runner from ${guests} join ${accounts} a using (account)
			join ${names} n on n.runner = guest where guest <> a.runner and account = ${account ?? this.sql`account`}`;
	}

	/** Makes it theirs. */
	private async gather({ account, runner }: Record<string, string>) {
		const find = this.holdAccount(
			this.sql`(select account from ${this.tables.accounts} where account = ${account})`,
			'',
		);
		const said = await this.change({ unsure: runner }, find, find, this.holdAll(''), ...this.merge());
		this.tell(this.newsOf(said.slice(3)));
	}

	/** Writes the name of the account that has been found next to its runner, and takes it from everybody else. */
	private claim(): Statement {
		const { names, accounts } = this.tables;
		const found = this.sql`from ${accounts} a where a.account = ${this.found.account}`;
		return this.sql`with claimed as (
				update ${names} n set name = '' ${found} and n.name = a.name and n.runner <> a.runner returning n.runner
			), own as (
				update ${names} n set name = a.name ${found} and n.runner = a.runner and n.name <> a.name returning n.runner
			)
			${this.tracesOf(this.sql`select runner from claimed union select runner from own`)}`;
	}

	/**
	 * Adds progress to the account that has been found, unless the guest it is from is part of another one. The first settings
	 * it gets never count as from 0, or those of the next browser that joins would take their place.
	 */
	private add(id: string, { finished, opened, allOpen, settings, at }: NonNullable<Asking['progress']>): Statement {
		const { accounts, guests } = this.tables;
		const { account } = this.found;
		const mine = settings ? JSON.stringify(settings) : null;
		const newer = this.sql`${mine}::jsonb is not null
			and (settings is null or ${at}::float8 >= extract(epoch from changed) * 1000)`;
		return this.sql`update ${accounts} set
				finished = array(select distinct unnest(finished || ${finished}::text[]) order by 1),
				opened = array(select distinct unnest(opened || ${opened}::text[]) order by 1),
				all_open = all_open or ${allOpen},
				settings = case when ${newer} then coalesce(settings, '{}') || ${mine}::jsonb else settings end,
				changed = case when ${newer} then to_timestamp(greatest(${at}::float8, 1) / 1000) else changed end
			where account = ${account} and not exists (select from ${guests} where guest = ${id} and account <> ${account})`;
	}

	/** Everything that is kept for the account that has been found. Always the last of a transaction: see readMine(). */
	private mine(session: string, id: string): Statement[] {
		const { sql } = this;
		const { boards, bests, accounts, guests, sessions } = this.tables;
		const { account } = this.found;
		return [
			sql`update ${sessions} set seen = now() where session = ${session} and account = ${account}
				and seen < now() - interval '1 day' returning session`,
			sql`select a.runner as id, name, google, finished, opened, all_open, settings,
					coalesce(extract(epoch from changed) * 1000, 0)::float8 as at,
					exists (select from ${guests} where guest = ${id}) as linked,
					coalesce((select o.google from ${guests} g join ${accounts} o using (account)
						where guest = ${id} and account <> ${account}), '') as theirs
				from (select ${account} as account) f left join ${accounts} a using (account)`,
			sql`select board as on, ms, splits, tapes is not null as tape from ${bests} join ${boards} using (board)
				where runner = (select runner from ${accounts} where account = ${account}) and seen >= ${this.expired}
				order by board`,
			this.strays(account),
		];
	}
	private readMine(said: Rows[]): Mine | { linked: boolean } {
		const [renew, [found], bests] = said.slice(-4);
		const { id, name, google, finished, opened, all_open: allOpen, settings, at, linked, theirs } = found;
		if (!id) return { linked };
		const progress = { finished, opened, allOpen, at, ...(settings && { settings }) };
		return { id, name, google, progress, bests: bests as Mine['bests'], theirs, renew: renew.length > 0 };
	}

	async me({ session, id = '', known, progress }: Asking): Promise<Mine | { linked: boolean }> {
		const account = this.signedIn(session);
		const find = this.holdAccount(account, id);
		const merging = id && !known;
		const taking = merging ? [find, find, this.holdAll(id), this.take(id), ...this.merge()] : [this.settle(account)];
		const adding = progress ? [this.add(id, progress)] : [];
		const said = await this.change({ unsure: id }, ...taking, ...adding, ...this.mine(session, id));
		if (merging) this.tell(this.newsOf(said.slice(4)));
		const [[found], , [stray]] = said.slice(-3);
		const mine = this.readMine(said);
		// it was one of too many guests, see PARTS, and is not any more. But whoever is signed in there is this account
		const dropped = known && id && !found.linked;
		if (!('id' in mine) || !(stray || dropped)) return mine;
		if (stray) await this.gather(stray);
		const now = await this.me({ session, ...(dropped && { id }) });
		// what only this question could tell
		const { renew, theirs } = mine;
		return 'id' in now ? { ...now, renew, theirs: theirs || now.theirs } : now;
	}

	async join({ google, name, session, id = '', progress, old = '' }: Joining): Promise<Mine | 'taken'> {
		const { sql } = this;
		const { names, accounts, guests } = this.tables;
		const [fresh, runner] = [1, 2].map(() => randomBytes(8).toString('hex'));
		const find = this.holdAccount(sql`(select account from ${accounts} where google = ${google})`, id);
		const [[before]] = await this.ask(
			this.tracesOf(sql`select runner from ${names} where name = ${name} union select ${id}`),
		);
		let news: News[] = [{ ...before, gone: [id] }];
		try {
			const said = await this.ask(
				this.lock(`name ${name}`),
				// neither if there is such a name, nor for somebody who has an account
				sql`insert into ${accounts} (account, google, name, runner, made)
					values (${fresh}, ${google}, ${name}, ${runner}, now()) on conflict do nothing`,
				...[find, find, this.holdAll(id), this.take(id)],
				// whoever makes an account stays who they are, and so do their page and their links
				sql`update ${accounts} set runner = ${id} where account = ${fresh}
					and exists (select from ${guests} where guest = ${id} and account = ${fresh})`,
				...this.merge(),
				this.claim(),
				...(progress ? [this.add(id, progress)] : []),
				...this.signIn(session, old),
				...this.mine(session, id),
			);
			const mine = this.readMine(said);
			news = 'id' in mine ? [before, this.newsOf(said.slice(7)), said[17][0]] : [];
			return 'id' in mine ? mine : 'taken';
		} finally {
			this.tellAll(news);
		}
	}

	async call(session: string, name: string): Promise<Called | 'taken' | null> {
		const { sql } = this;
		const { names, accounts } = this.tables;
		const account = this.signedIn(session);
		const find = this.holdAccount(account, '');
		const [[before]] = await this.ask(
			this.tracesOf(sql`select runner from ${names} where name = ${name}
				union select runner from ${accounts} where account = ${account}`),
		);
		let news: News[] = [before];
		try {
			const [, , , , , claimed, [now]] = await this.ask(
				this.lock(`name ${name}`),
				...[find, find],
				// whoever else has the old name gives it up first. They would be called so again, and no page be told
				this.claim(),
				sql`update ${accounts} set name = ${name} where account = ${this.found.account}
					and not exists (select from ${accounts} where name = ${name})`,
				this.claim(),
				sql`select runner as id, name from ${accounts} where account = ${this.found.account}`,
			);
			news = now?.name === name ? [before, claimed[0]] : [];
			return !now ? null : now.name === name ? (now as Called) : 'taken';
		} finally {
			this.tellAll(news);
		}
	}

	private tellAll(news: News[]) {
		const all = (of: 'boards' | 'codes' | 'gone') => news.flatMap(n => n[of] ?? []);
		this.tell({ boards: all('boards'), codes: all('codes'), gone: all('gone') });
	}

	async account(session: string): Promise<Called | null> {
		const { accounts } = this.tables;
		const [[found]] = await this.ask(
			this.sql`select runner as id, name from ${accounts} where account = ${this.signedIn(session)}`,
		);
		return (found as Called) ?? null;
	}

	async out(session: string) {
		await this.ask(this.sql`delete from ${this.tables.sessions} where session = ${session}`);
	}

	async accounts(id = '') {
		const { accounts, guests, sessions } = this.tables;
		const which = this.sql`${id} = '' or account = ${this.accountOf(id)}`;
		const [[{ total }], rows] = await this.ask(
			this.sql`select count(*)::int as total from ${accounts} where ${which}`,
			this.sql`select runner as id, name, to_char(made, 'YYYY-MM-DD') as made,
					(select count(*)::int from ${sessions} s where s.account = a.account and seen >= ${this.over}) as browsers,
					(select count(*)::int from ${guests} g where g.account = a.account and guest <> runner) as guests
				from ${accounts} a where ${which} order by a.made desc limit 100`,
		);
		return { total: total as number, rows: rows as Owned[] };
	}
}

/** The database that the environment names. Null if there is none. */
export function storeFrom(env: Record<string, string | undefined>): Store | null {
	const stage = env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview' ? env.VERCEL_ENV : 'dev';
	return env.DATABASE_URL ? new PostgresStore(env.DATABASE_URL, stage) : null;
}
