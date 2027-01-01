import { createHash } from 'node:crypto';
import { type NeonDbError, neon } from '@neondatabase/serverless';

/** Where the boards are kept. `on` is a board and its version: `<board>:<rev>`. Names are '' for the default one. */
export interface Store {
	/** Counts what an address asks for. False once it has had `most` of these within the minute. */
	allow(address: string, what: string, most: number): Promise<boolean>;
	/** Put a run on its board, all in one go. 'copied' if another runner was the first to send this very run. */
	judge(run: Judging): Promise<Judged | 'copied'>;
	/** The first `most` of a board. */
	board(on: string, most: number): Promise<Standings>;
	/** rank 0: not on this board. */
	rank(on: string, id: string): Promise<Place>;
	/** The tapes of a runner's best, if that is `ms` and they are kept. */
	tapes(on: string, id: string, ms: number): Promise<{ name: string; tapes: string[] } | null>;
	/** Does nothing for a runner who is on no board: their name comes along with their first run. */
	rename(id: string, name: string): Promise<void>;
	/** Take a runner off every board there is, those of older versions too, and forget the name. */
	forget(id: string): Promise<void>;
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

/** How many of a board have their tapes kept. */
export const TAPES = 50;
/** Seconds that a request to the database may take. It sleeps after five minutes without one, and has to wake first. */
const PATIENCE = 5;

/** The database cannot be reached, or has had enough for this month. */
export class Away extends Error {}

type Sql = ReturnType<typeof neon<false, false>>;
type Statement = ReturnType<Sql>;
type Rows = Record<string, any>[];

/** What Postgres says when a table, or the schema it belongs in, is not there. */
const MISSING = ['42P01', '3F000'];
/** When one that is to be made is there already. */
const MADE = ['23505', '42P06', '42P07'];
/** And when it has ended one of two transactions that were waiting for each other. */
const DEADLOCK = '40P01';

/**
 * The boards in Postgres, over HTTP as Neon offers it. Each stage has a schema of its own, redline_production and
 * redline_preview, and whoever comes first makes the tables in it.
 *
 * A request is one transaction, and no statement can wait for what another one answered. Each sees whatever had been
 * finished before that statement began, so the locks come first, and always in this order: the runner, the board.
 *
 * Every request wakes the database, and it stays awake for five minutes. The free plan has enough for about 400 hours a
 * month at its smallest size.
 */
export class PostgresStore implements Store {
	private readonly sql: Sql;
	private readonly secret: string;
	private readonly schema: string;
	/** Days that a board is kept after the last run on it. */
	private readonly keep: number;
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
		this.schema = `redline_${stage}`;
		this.keep = stage === 'production' ? 90 : 7;
	}

	/** Each table by its full name, to put into a statement. */
	private get tables() {
		const named = (table: string) => this.sql.unsafe(`${this.schema}.${table}`);
		return {
			boards: named('boards'),
			names: named('names'),
			bests: named('bests'),
			sent: named('sent'),
			asked: named('asked'),
		};
	}

	/** Until when a board must have been run on to be there still. */
	private get expired() {
		return this.sql.unsafe(`now() - interval '${this.keep} days'`);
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
	private async ask(...statements: Statement[]): Promise<Rows[]> {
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

	private async make(again = true): Promise<void> {
		const { sql } = this;
		const { boards, names, bests, sent, asked } = this.tables;
		await this.once([
			this.lock('tables'),
			sql`create schema if not exists ${sql.unsafe(this.schema)}`,
			// a board is <board>:<rev>. 'runs' counts up, so that ties go to whoever was first
			sql`create table if not exists ${boards} (
				board text primary key, seen timestamptz not null, runs int not null)`,
			// whoever is on a board is in here. The name is '' for the default one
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
			// how often an address has asked for something within a minute. It may get lost
			sql`create unlogged table if not exists ${asked} (
				who text primary key, minute int not null, times int not null)`,
		]).catch(e => {
			const { code } = e as Partial<NeonDbError>;
			// somebody else made them just now, which a transaction that had begun before may not know, lock or no lock
			if (again && code && MADE.includes(code)) return this.make(false);
			throw new Away(`cannot make the tables: ${code ?? 'no answer'}`);
		});
	}

	async allow(address: string, what: string, most: number) {
		const now = Date.now();
		const minute = Math.floor(now / 60_000);
		const fresh = minute !== this.minute;
		if (fresh) this.full.clear();
		this.minute = minute;
		// with our secret and the minute in it, it cannot be turned back into an address, or followed
		const who = createHash('sha256').update(`${this.secret} ${minute} ${what} ${address}`).digest('hex').slice(0, 16);
		if (this.full.has(who)) return false;
		const { asked } = this.tables;
		const count = this.sql`insert into ${asked} as a values (${who}, ${minute}, 1)
			on conflict (who) do update set times = a.times + 1 returning times`;
		// the minute before may still have requests on their way
		const tidy = this.sql`delete from ${asked} where who in
			(select who from ${asked} where minute < ${minute - 1} for update skip locked)`;
		const [[{ times }]] = await this.ask(count, ...(fresh ? [tidy] : []));
		if (times <= most) return true;
		this.full.add(who);
		return false;
	}

	/**
	 * Takes away boards that nobody runs on any more, then the names of whoever is on none. Only what nobody else holds,
	 * so that this waits for nobody.
	 */
	private sweep(): Statement[] {
		const { sql, expired } = this;
		const { boards, names, bests } = this.tables;
		return [
			sql`delete from ${boards} where board in
				(select board from ${boards} where seen < ${expired} for update skip locked)`,
			sql`delete from ${names} where runner in
				(select runner from ${names} n where seen < ${expired}
					and not exists (select from ${bests} b where b.runner = n.runner) for update skip locked)`,
		];
	}

	async judge({ on, id, ms, run, tapes, splits, name }: Judging): Promise<Judged | 'copied'> {
		const { sql } = this;
		const { boards, names, bests, sent } = this.tables;
		const today = new Date().getUTCDate();
		const said = await this.ask(
			this.lock(id),
			sql`delete from ${boards} where board = ${on} and seen < ${this.expired}`,
			// locks it: from here on nobody else is judged on this board, and nobody on it is forgotten
			sql`insert into ${boards} as o values (${on}, now(), 0) on conflict (board) do update set runs = o.runs`,
			sql`with fair as (
				select where not exists (select from ${sent} where board = ${on} and run = ${run} and runner <> ${id})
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
			select exists (select from fair) as fair`,
			// at most one runner has just been pushed out
			sql`update ${bests} set tapes = null where board = ${on} and tapes is not null and runner =
				(select runner from ${bests} where board = ${on} order by ms, seq offset ${TAPES} limit 1)`,
			this.place(on, id),
			...(today === this.swept ? [] : this.sweep()),
		);
		this.swept = today;
		const [[{ fair }], , [{ rank, best, total }]] = said.slice(3);
		return fair ? { rank, best, total } : 'copied';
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

	async rename(id: string, name: string) {
		await this.ask(this.sql`update ${this.tables.names} set name = ${name} where runner = ${id}`);
	}

	async forget(id: string) {
		const { boards, names, bests, sent } = this.tables;
		await this.ask(
			this.lock(id),
			// whoever is being judged on one of these gets an answer that still holds
			this.sql`select from ${boards} where board in (select board from ${bests} where runner = ${id})
				order by board for update`,
			this.sql`delete from ${bests} where runner = ${id}`,
			this.sql`delete from ${sent} where runner = ${id}`,
			this.sql`delete from ${names} where runner = ${id}`,
		);
	}
}

/** The database that the environment names. Null if there is none. */
export function storeFrom(env: Record<string, string | undefined>): Store | null {
	const stage = env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview' ? env.VERCEL_ENV : 'dev';
	return env.DATABASE_URL ? new PostgresStore(env.DATABASE_URL, stage) : null;
}
