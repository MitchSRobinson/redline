import { createHash } from 'node:crypto';
import { type NeonDbError, neon } from '@neondatabase/serverless';

/** Where the boards are kept. `on` is a board and its version: `<board>:<rev>`. Names are '' for the default one. */
export interface Store {
	/** Counts what an address asks for. False once it has had more than `most` of these within the minute. */
	allow(address: string, what: string, most: number, more?: Counting): Promise<boolean>;
	/** Put a run on its board, all in one go. 'copied' if another runner was the first to send this very run. */
	judge(run: Judging): Promise<Judged | 'copied'>;
	/** The first `most` of a board. */
	board(on: string, most: number): Promise<Standings>;
	/** rank 0: not on this board. */
	rank(on: string, id: string): Promise<Place>;
	/** The tapes of a runner's best, if that is `ms` and they are kept. */
	tapes(on: string, id: string, ms: number): Promise<{ name: string; tapes: string[] } | null>;
	/** Does nothing for a runner of whom there is no run: their name comes along with their first. */
	rename(id: string, name: string): Promise<void>;
	/** Take a runner off every board there is, those of older versions too, end what they share, and forget the name. */
	forget(id: string): Promise<void>;
	/**
	 * Keep a run for whoever has its code, until its runner has shared SHARES others since. It gets this code, unless the
	 * same runner has shared it before. 'copied' as for judge(), 'full' if there is no room left.
	 */
	share(run: Judging, code: string): Promise<{ code: string } | 'copied' | 'full'>;
	shared(code: string): Promise<Shared | null>;
	/** End one shared run. False if there is none. */
	unshare(code: string): Promise<boolean>;
	/** For the owner: how much is shared, by everyone or by one runner, and the newest hundred of it. */
	shares(id?: string): Promise<Shares>;
	/** All that is shared, the newest first. */
	links(): Promise<Link[]>;
	/** Where there is something of a runner: on which boards, and in which shared runs. */
	traces(id: string): Promise<Required<Pick<News, 'boards' | 'codes'>>>;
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
	/** A runner who has been forgotten. */
	gone?: string;
	/** A runner for whom something may have changed or not: the answer of the database got lost. */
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
	id: string;
	name: string;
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

export interface Standings {
	total: number;
	rows: { id: string; name: string; ms: number; splits: number[]; tape: boolean }[];
}

/** What others get to see of a shared run. */
export type Shared = Omit<Judging, 'run'>;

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
/** Seconds that a request to the database may take. It sleeps after five minutes without one, and has to wake first. */
const PATIENCE = 5;

/** The database cannot be reached, or has had enough for this month. */
export class Away extends Error {}

type Sql = ReturnType<typeof neon<false, false>>;
type Statement = ReturnType<Sql>;
type Rows = Record<string, any>[];

/** What Postgres says when a table, a column of it, or the schema it belongs in, is not there. */
const MISSING = ['42P01', '42703', '3F000'];
/** When one that is to be made, or the step that makes it, is there already. */
const MADE = ['23505', '42P06', '42P07'];
/** And when it has ended one of two transactions that were waiting for each other. */
const DEADLOCK = '40P01';

/**
 * The boards in Postgres, over HTTP as Neon offers it. Each stage has a schema of its own, redline_production and
 * redline_preview, and whoever finds something missing in it makes it: see steps().
 *
 * A request is one transaction, and no statement can wait for what another one answered. Each sees whatever had been
 * finished before that statement began, so the locks come first, and always in this order: the runner, the board.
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
		};
	}

	/** Until when a board must have been run on to be there still. */
	private get expired() {
		return this.sql.unsafe(`now() - interval '${this.keep} days'`);
	}

	/** Since when a run must have been shared to be there still. In production they stay. */
	private get ended() {
		return this.room === ROOM.production ? this.sql.unsafe(`'-infinity'::timestamptz`) : this.expired;
	}

	/** Holds off everyone else who wants the same lock, until the end of the transaction. */
	private lock(what: string): Statement {
		return this.sql`select pg_advisory_xact_lock(hashtextextended(${`${this.schema} ${what}`}, 0))`;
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
				if (n < 3 && code === DEADLOCK) continue;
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
	 * has to go when their row in `names` does, as old servers forget nothing else.
	 */
	protected steps(): Record<string, Statement[]> {
		const { sql } = this;
		const { boards, names, bests, sent, asked, shared } = this.tables;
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
	 * Takes away boards that nobody runs on any more, in previews old shared runs too, then the names of whoever has neither.
	 * Only what nobody else holds, so that this waits for nobody.
	 */
	private sweep(): Statement[] {
		const { sql, expired, ended } = this;
		const { boards, names, bests, shared } = this.tables;
		return [
			sql`delete from ${boards} where board in
				(select board from ${boards} where seen < ${expired} for update skip locked)`,
			sql`delete from ${shared} where code in
				(select code from ${shared} where seen < ${ended} for update skip locked)`,
			sql`delete from ${names} where runner in
				(select runner from ${names} n where seen < ${expired}
					and not exists (select from ${bests} b where b.runner = n.runner)
					and not exists (select from ${shared} s where s.runner = n.runner) for update skip locked)`,
		];
	}

	/** A run that nobody else has sent or shared. */
	private fair(on: string, run: string, id: string): Statement {
		const { sent, shared } = this.tables;
		return this
			.sql`select where not exists (select from ${sent} where board = ${on} and run = ${run} and runner <> ${id})
			and not exists (select from ${shared} where board = ${on} and run = ${run} and runner <> ${id})`;
	}

	/** Put into the statement that says what a runner is called: where there is another name until now. */
	private renamed(id: string, name: string): Statement {
		const { names, bests, shared } = this.tables;
		return this.sql`array(select code from ${shared} join ${names} using (runner)
				where runner = ${id} and name <> ${name}) as codes,
			array(select board from ${bests} join ${names} using (runner)
				where runner = ${id} and name <> ${name}) as boards`;
	}

	private tell({ boards = [], codes = [], ...more }: News) {
		if (boards.length || codes.length || more.unsure) this.changed({ boards, codes, ...more });
	}

	/** To change something of a runner. Without an answer it may have been done all the same. */
	private async change(id: string, ...statements: Statement[]): Promise<Rows[]> {
		try {
			return await this.ask(...statements);
		} catch (e) {
			this.tell({ unsure: id });
			throw e;
		}
	}

	async judge({ on, id, ms, run, tapes, splits, name }: Judging): Promise<Judged | 'copied'> {
		const { sql } = this;
		const { boards, names, bests, sent } = this.tables;
		const today = new Date().getUTCDate();
		const said = await this.change(
			id,
			this.lock(id),
			sql`delete from ${boards} where board = ${on} and seen < ${this.expired}`,
			// locks it: from here on nobody else is judged on this board, and nobody on it is forgotten
			sql`insert into ${boards} as o values (${on}, now(), 0) on conflict (board) do update set runs = o.runs`,
			sql`with fair as (
				${this.fair(on, run, id)}
			), called as (
				insert into ${names} select ${id}, ${name}, now() from fair
				on conflict (runner) do update set name = excluded.name, seen = excluded.seen
			), counted as (
				update ${boards} set seen = now(), runs = runs + 1 where board = ${on} and exists (select from fair)
				returning runs
			), ahead as (
				select from ${bests} where board = ${on} and ms <= ${ms} and runner <> ${id} limit ${TAPES}
			), better as (
				insert into ${bests} as b
				select ${on}, ${id}, ${ms}, runs, ${splits}::int[],
					case when (select count(*) from ahead) < ${TAPES} then ${tapes}::text[] end
				from counted
				on conflict (board, runner) do update
				set ms = excluded.ms, seq = excluded.seq, splits = excluded.splits, tapes = excluded.tapes
				where excluded.ms < b.ms
				returning 1
			), noted as (
				insert into ${sent} select ${on}, ${run}, ${id} from better on conflict do nothing
			)
			select exists (select from fair) as fair, exists (select from better) as better, ${this.renamed(id, name)}`,
			// at most one runner has just been pushed out
			sql`update ${bests} set tapes = null where board = ${on} and tapes is not null and runner =
				(select runner from ${bests} where board = ${on} order by ms, seq offset ${TAPES} limit 1)`,
			this.place(on, id),
			...(today === this.swept ? [] : this.sweep()),
		);
		this.swept = today;
		const [[news], , [{ rank, best, total }]] = said.slice(3);
		if (!news.fair) return 'copied';
		this.tell({ codes: news.codes, boards: news.better ? [...new Set([on, ...news.boards])] : news.boards });
		return { rank, best, total };
	}

	/** Gives nothing if there is no such board. */
	private place(on: string, id: string): Statement {
		const { boards, bests } = this.tables;
		return this.sql`select coalesce(b.ms, 0) as best,
				(select count(*)::int from ${bests} where board = o.board) as total,
				case when b.ms is null then 0 else 1 + (select count(*)::int from ${bests} a
					where a.board = o.board and (a.ms, a.seq) < (b.ms, b.seq)) end as rank
			from ${boards} o left join ${bests} b on b.board = o.board and b.runner = ${id}
			where o.board = ${on} and o.seen >= ${this.expired}`;
	}

	async board(on: string, most: number): Promise<Standings> {
		const { boards, names, bests } = this.tables;
		const [rows] = await this.ask(
			this.sql`select b.runner as id, coalesce(n.name, '') as name, b.ms, b.splits, b.tapes is not null as tape,
					(select count(*)::int from ${bests} where board = ${on}) as total
				from ${boards} o join ${bests} b using (board) left join ${names} n using (runner)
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
		const { boards, names, bests } = this.tables;
		const [[kept]] = await this.ask(
			this.sql`select coalesce(n.name, '') as name, b.tapes
				from ${boards} o join ${bests} b using (board) left join ${names} n using (runner)
				where o.board = ${on} and o.seen >= ${this.expired}
					and b.runner = ${id} and b.ms = ${ms} and b.tapes is not null`,
		);
		return kept ? { name: kept.name as string, tapes: kept.tapes as string[] } : null;
	}

	// The answer may come too late, or get lost, after all has been done. Asking once more would then find nothing to change,
	// so for these two it is known beforehand whom to tell, and they are told whatever comes of it.

	async rename(id: string, name: string) {
		const { names } = this.tables;
		const [[renamed]] = await this.ask(this.sql`select ${this.renamed(id, name)}`);
		try {
			await this.ask(this.sql`update ${names} set name = ${name} where runner = ${id}`);
		} finally {
			this.tell(renamed);
		}
	}

	async forget(id: string) {
		const { boards, names, bests, sent, shared } = this.tables;
		const all = await this.traces(id);
		try {
			const said = await this.ask(
				this.lock(id),
				// whoever is being judged on one of these gets an answer that still holds
				this.sql`select from ${boards} where board in (select board from ${bests} where runner = ${id})
					order by board for update`,
				this.sql`delete from ${bests} where runner = ${id} returning board`,
				this.sql`delete from ${sent} where runner = ${id}`,
				this.sql`delete from ${shared} where runner = ${id} returning code`,
				this.sql`delete from ${names} where runner = ${id}`,
			);
			// some may have come in between
			all.boards = [...new Set([...all.boards, ...said[2].map(r => r.board)])];
			all.codes = [...new Set([...all.codes, ...said[4].map(r => r.code)])];
		} finally {
			this.tell({ ...all, gone: id });
		}
	}

	async traces(id: string) {
		const { bests, shared } = this.tables;
		const [boards, codes] = await this.ask(
			this.sql`select board from ${bests} where runner = ${id}`,
			this.sql`select code from ${shared} where runner = ${id}`,
		);
		return { boards: boards.map(r => r.board as string), codes: codes.map(r => r.code as string) };
	}

	async share({ on, id, ms, run, tapes, splits, name }: Judging, code: string) {
		const { sql } = this;
		const { names, shared } = this.tables;
		const bytes = sizeOf(tapes);
		const [, [stays], ended, [{ kept, copied }]] = await this.change(
			id,
			this.lock(id),
			// two who share the same run at once: the second waits here for the first, and then has nothing to add
			sql`with fair as (
				${this.fair(on, run, id)}
			), fits as (
				select from fair where (select coalesce(sum(bytes), 0) from ${shared}) + ${bytes} <= ${this.room}
					or exists (select from ${shared} where board = ${on} and run = ${run})
			), called as (
				insert into ${names} select ${id}, ${name}, now() from fits
				on conflict (runner) do update set name = excluded.name, seen = excluded.seen
			)
			insert into ${shared} as s
			select ${code}, ${on}, ${run}, ${id}, ${ms}, ${splits}::int[], ${tapes}::text[], ${bytes}, now() from fits
			on conflict (board, run) do update set seen = excluded.seen where s.runner = excluded.runner
			returning ${this.renamed(id, name)}`,
			sql`delete from ${shared} where code in
				(select code from ${shared} where runner = ${id} order by seen desc offset ${SHARES}) returning code`,
			sql`select (select code from ${shared} where board = ${on} and run = ${run} and runner = ${id}) as kept,
				not exists (${this.fair(on, run, id)}) as copied`,
		);
		const codes = [...(stays?.codes ?? []), ...ended.map(r => r.code), ...(kept === code ? [code] : [])];
		this.tell({ codes, boards: stays?.boards });
		return kept ? { code: kept as string } : copied ? 'copied' : 'full';
	}

	async shared(code: string): Promise<Shared | null> {
		const { names, shared } = this.tables;
		const [[kept]] = await this.ask(
			this.sql`select board as on, runner as id, name, ms, splits, tapes from ${shared} s join ${names} using (runner)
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
		const { names, shared } = this.tables;
		const [rows] = await this.ask(
			this.sql`select code, board as on, runner as id, name, ms from ${shared} s join ${names} using (runner)
				where s.seen >= ${this.ended} order by s.seen desc`,
		);
		return rows as Link[];
	}

	async shares(id = ''): Promise<Shares> {
		const { names, shared } = this.tables;
		const [[{ total, bytes }], rows] = await this.ask(
			this.sql`select count(*)::int as total, coalesce(sum(bytes), 0)::int as bytes from ${shared}
				where ${id} in ('', runner)`,
			this.sql`select code, board as on, runner as id, name, ms, bytes from ${shared} s join ${names} using (runner)
				where ${id} in ('', runner) order by s.seen desc limit 100`,
		);
		return { total, bytes, rows: rows as Shares['rows'] };
	}
}

/** The database that the environment names. Null if there is none. */
export function storeFrom(env: Record<string, string | undefined>): Store | null {
	const stage = env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview' ? env.VERCEL_ENV : 'dev';
	return env.DATABASE_URL ? new PostgresStore(env.DATABASE_URL, stage) : null;
}
