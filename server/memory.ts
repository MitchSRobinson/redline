import { randomBytes } from 'node:crypto';
import {
	type Asking,
	BROWSERS,
	type Called,
	type Counting,
	type Judged,
	type Joining,
	type Judging,
	type Link,
	type Mine,
	type News,
	type Place,
	roomIn,
	SHARES,
	type Shares,
	type Standings,
	STAYS,
	type Store,
	sizeOf,
	TAPES,
} from './store.ts';

interface Entry {
	ms: number;
	/** Who was first, among equal times. */
	seq: number;
	splits: number[];
	tapes: string[] | null;
	/** The runs this runner has sent. */
	runs: string[];
}

interface Kept {
	seq: number;
	runners: Map<string, Entry>;
	/** Which runner sent a run first. */
	sent: Map<string, string>;
}

interface Owner extends Called {
	google: string;
	made: number;
	progress: Mine['progress'];
}

const DAY = 86_400_000;

/**
 * The boards in memory, gone when the program ends: for development and for the checks. It does what PostgresStore does, and
 * tools/lib/server.ts puts both to the same test.
 */
export class MemoryStore implements Store {
	private readonly boards = new Map<string, Kept>();
	private readonly names = new Map<string, string>();
	private readonly counts = new Map<string, number>();
	/** By code, whoever was last shared at the end. */
	private readonly given = new Map<string, Judging>();
	/** By account, and then whose each guest and each session is. */
	private readonly owners = new Map<string, Owner>();
	private readonly guests = new Map<string, string>();
	private readonly sessions = new Map<string, { account: string; seen: number }>();
	readonly room = roomIn('dev');
	readonly secret = '';
	readonly stage = 'dev';
	changed: (news: News) => void = () => {};
	/** Whoever plays on this machine may ask as often as they like. */
	private readonly patient: boolean;

	constructor({ patient = false } = {}) {
		this.patient = patient;
	}

	async allow(address: string, what: string, most: number, { minutes = 1, times = 1 }: Counting = {}) {
		if (this.patient) return true;
		const key = `${what} ${address} ${Math.floor(Date.now() / 60_000 / minutes)}`;
		const count = (this.counts.get(key) ?? 0) + times;
		this.counts.set(key, count);
		return count <= most;
	}

	/** What a runner shares, the oldest first. */
	private linksOf = (id: string) => [...this.given].filter(([, r]) => r.id === id).map(([code]) => code);

	private copied = (on: string, run: string, id: string) =>
		(this.boards.get(on)?.sent.get(run) ?? id) !== id ||
		[...this.given.values()].some(r => r.on === on && r.run === run && r.id !== id);

	private boardsOf = (id: string) => [...this.boards].filter(([, b]) => b.runners.has(id)).map(([on]) => on);

	/** Gives where there was another name until now. An account keeps its own, and if `name` is null everyone keeps theirs. */
	private put(id: string, name: string | null) {
		const before = this.names.get(id);
		const now = this.ownerOf(id)?.name ?? name ?? before ?? '';
		this.names.set(id, now);
		const same = before === undefined || before === now;
		return same ? { boards: [], codes: [] } : { boards: this.boardsOf(id), codes: this.linksOf(id) };
	}

	private ownerOf = (runner: string) => [...this.owners.values()].find(o => o.id === runner);

	/** What a runner is called: nobody goes by the name of somebody else's account. */
	private nameOf(id: string): string {
		const own = this.ownerOf(id);
		if (own) return own.name;
		const name = this.names.get(id) ?? '';
		return [...this.owners.values()].some(o => o.name === name) ? '' : name;
	}

	/** Whose session this is, if it is not over. */
	private signedIn(session = ''): string {
		const { account = '', seen = 0 } = this.sessions.get(session) ?? {};
		return seen > Date.now() - STAYS * DAY ? account : '';
	}

	/** The account of a session, or else the one that a runner is part of, or ''. */
	private accountOf(id: string, session = ''): string {
		const own = [...this.owners].find(([, o]) => o.id === id)?.[0];
		return this.signedIn(session) || this.guests.get(id) || own || '';
	}

	/** Whose run it is. '' if they think that they have an account and it is gone. */
	private whoIs = ({ id, session, known }: { id: string; session?: string; known?: boolean }) =>
		this.owners.get(this.accountOf(id, session))?.id ?? (session || known ? '' : id);

	private bytes = (id = '') =>
		[...this.given.values()].reduce((n, r) => n + (!id || r.id === id ? sizeOf(r.tapes) : 0), 0);

	private tell({ boards = [], codes = [], gone = [], ...more }: News) {
		const all = { boards: [...new Set(boards)], codes: [...new Set(codes)], ...(gone.length > 0 && { gone }) };
		if (boards.length || codes.length || gone.length) this.changed({ ...all, ...more });
	}

	private sorted(on: string): [string, Entry][] {
		return [...(this.boards.get(on)?.runners ?? [])].sort(([, a], [, b]) => a.ms - b.ms || a.seq - b.seq);
	}

	async judge(judging: Judging): Promise<(Judged & Called) | 'copied' | 'out'> {
		const { on, ms, run, tapes, splits, name } = judging;
		const id = this.whoIs(judging);
		if (!id) return 'out';
		let board = this.boards.get(on);
		if (!board) this.boards.set(on, (board = { seq: 0, runners: new Map(), sent: new Map() }));
		if (this.copied(on, run, id)) return 'copied';
		const old = board.runners.get(id);
		const better = !old || ms < old.ms;
		if (better) {
			board.sent.set(run, id);
			const runs = [...(old?.runs ?? []), run];
			board.runners.set(id, { ms, seq: ++board.seq, splits, tapes: null, runs });
			const now = this.sorted(on);
			const rank = now.findIndex(([who]) => who === id);
			if (rank < TAPES) now[rank][1].tapes = tapes;
			if (now[TAPES]) now[TAPES][1].tapes = null;
		}
		const { boards, codes } = this.put(id, name);
		this.tell({ codes, boards: better ? [on, ...boards] : boards });
		return { ...(await this.rank(on, id)), id, name: this.nameOf(id) };
	}

	async board(on: string, most: number): Promise<Standings> {
		const all = this.sorted(on);
		const rows = all.slice(0, most).map(([id, { ms, splits, tapes }]) => {
			return { id, name: this.nameOf(id), ms, splits, tape: tapes !== null };
		});
		return { total: all.length, rows };
	}

	async rank(on: string, id: string): Promise<Place> {
		const all = this.sorted(on);
		const at = all.findIndex(([who]) => who === id);
		return { rank: at + 1, best: all[at]?.[1].ms ?? 0, total: all.length };
	}

	async tapes(on: string, id: string, ms: number) {
		const entry = this.boards.get(on)?.runners.get(id);
		if (!entry?.tapes || entry.ms !== ms) return null;
		return { name: this.nameOf(id), tapes: entry.tapes };
	}

	async rename(id: string, name: string, free = true) {
		const taken = [...this.owners.values()].some(o => o.id === id || o.name === name);
		if (this.names.has(id) && !taken && (free || !name)) this.tell(this.put(id, name));
		const who = this.whoIs({ id });
		return this.names.has(who) || this.ownerOf(who) ? { id: who, name: this.nameOf(who) } : null;
	}

	/** Never the one that the token belongs to, if they are signed in: that may be somebody else's. */
	private accountToEnd = (id: string, session = '') => (session ? this.signedIn(session) : this.accountOf(id));

	/** The runner, everyone who is part of their account, and the guest who asks if they are no part of another. */
	private everyone(id: string, session?: string): string[] {
		const account = this.accountToEnd(id, session);
		if (session && !account) return [];
		const guests = [...this.guests].filter(([, a]) => a === account).map(([guest]) => guest);
		const all = [this.owners.get(account)?.id, ...guests, (this.guests.get(id) ?? account) === account && id];
		return [...new Set(all.filter(who => !!who))] as string[];
	}

	async traces(id: string, session?: string) {
		const all = [...new Set([id, ...this.everyone(id, session)])];
		const gone = all.filter(who => this.names.has(who));
		return { boards: all.flatMap(this.boardsOf), codes: all.flatMap(this.linksOf), gone };
	}

	async forget(id: string, session?: string) {
		const all = await this.traces(id, session);
		const gone = this.everyone(id, session);
		const account = this.accountToEnd(id, session);
		if (session && !account) return false;
		for (const who of gone) {
			this.names.delete(who);
			for (const { runners, sent } of this.boards.values()) {
				for (const run of runners.get(who)?.runs ?? []) sent.delete(run);
				runners.delete(who);
			}
			for (const code of this.linksOf(who)) this.given.delete(code);
			this.guests.delete(who);
		}
		if (account) this.claim(account);
		this.owners.delete(account);
		for (const [session, s] of this.sessions) if (s.account === account) this.sessions.delete(session);
		this.tell({ ...all, gone });
		return true;
	}

	async share(run: Judging, code: string) {
		const { on, name } = run;
		const id = this.whoIs(run);
		if (!id) return 'out';
		if (this.copied(on, run.run, id)) return 'copied';
		const before = this.linksOf(id).find(c => this.given.get(c)?.on === on && this.given.get(c)?.run === run.run);
		if (!before && this.bytes() + sizeOf(run.tapes) > this.room) return 'full';
		const kept = before ?? code;
		this.given.delete(kept);
		this.given.set(kept, { ...run, id });
		const { boards, codes } = this.put(id, name);
		this.tell({ boards, codes: before ? codes : [kept, ...codes] });
		const [oldest, ...others] = this.linksOf(id);
		if (!before && others.length >= SHARES) await this.unshare(oldest);
		return { code: kept, id, name: this.nameOf(id) };
	}

	async shared(code: string) {
		const kept = this.given.get(code);
		if (!kept) return null;
		const { run, session, known, ...rest } = kept;
		return { ...rest, name: this.nameOf(rest.id) };
	}

	async unshare(code: string) {
		const there = this.given.delete(code);
		if (there) this.tell({ codes: [code] });
		return there;
	}

	async links(): Promise<Link[]> {
		const all = [...this.given].reverse();
		return all.map(([code, { on, id, ms }]) => ({ code, on, id, name: this.nameOf(id), ms }));
	}

	async shares(id = ''): Promise<Shares> {
		const all = [...this.given].reverse().filter(([, r]) => !id || r.id === id);
		const rows = all.map(([code, r]) => {
			return { code, on: r.on, id: r.id, name: this.nameOf(r.id), ms: r.ms, bytes: sizeOf(r.tapes) };
		});
		return { total: rows.length, bytes: this.bytes(id), rows: rows.slice(0, 100) };
	}

	// Accounts

	private signIn(account: string, session: string, old = '') {
		this.sessions.delete(old);
		this.sessions.set(session, { account, seen: Date.now() });
		const all = [...this.sessions].filter(([, s]) => s.account === account).sort(([, a], [, b]) => b.seen - a.seen);
		// those of the same moment are in the order in which they came
		for (const [which] of all.filter(([which]) => which !== session).slice(BROWSERS - 1)) this.sessions.delete(which);
	}

	async enter(google: string, session: string, old?: string) {
		const [account] = [...this.owners].find(([, o]) => o.google === google) ?? [];
		if (account) this.signIn(account, session, old);
		return !!account;
	}

	/** Makes one runner of an account and a guest who is part of it: see there. */
	private merge(account: string, guest: string) {
		const { id } = this.owners.get(account)!;
		if (guest === id || !this.names.has(guest)) return;
		const all = { boards: this.boardsOf(guest), codes: this.linksOf(guest) };
		for (const on of all.boards) {
			const { runners, sent } = this.boards.get(on)!;
			const [mine, theirs] = [runners.get(id), runners.get(guest)!];
			const better = !mine || theirs.ms < mine.ms || (theirs.ms === mine.ms && theirs.seq < mine.seq);
			const runs = [...(mine?.runs ?? []), ...theirs.runs];
			runners.delete(guest);
			runners.set(id, { ...(better ? theirs : mine), runs });
			for (const run of theirs.runs) sent.set(run, id);
		}
		for (const code of all.codes) this.given.get(code)!.id = id;
		this.names.delete(guest);
		this.put(id, null);
		this.tell({ ...all, gone: [guest] });
	}

	/** What is kept for an account, with what has come along. */
	private mine(account: string, id: string, progress: Asking['progress']): Mine {
		const owner = this.owners.get(account)!;
		const other = this.guests.get(id) ?? account;
		const theirs = other === account ? '' : this.owners.get(other)!.google;
		if (progress && !theirs) {
			const { finished, opened, allOpen, at, settings } = owner.progress;
			const both = (a: string[], b: string[]) => [...new Set([...a, ...b])].sort();
			const newer = progress.settings && (!settings || progress.at >= at);
			owner.progress = {
				finished: both(finished, progress.finished),
				opened: both(opened, progress.opened),
				allOpen: allOpen || progress.allOpen,
				at: newer ? Math.max(progress.at, 1) : at,
				...(newer ? { settings: { ...settings, ...progress.settings } } : settings && { settings }),
			};
		}
		const { id: runner, name, google } = owner;
		const bests = [...this.boards]
			.filter(([, b]) => b.runners.has(runner))
			.sort(([a], [b]) => (a < b ? -1 : 1))
			.map(([on, { runners }]) => {
				const { ms, splits, tapes } = runners.get(runner)!;
				return { on, ms, splits, tape: tapes !== null };
			});
		return { id: runner, name, google, progress: owner.progress, bests, theirs, renew: false };
	}

	private take(account: string, id: string) {
		if (!id || this.guests.has(id)) return;
		this.guests.set(id, account);
		this.merge(account, id);
	}

	async me({ session, id = '', progress }: Asking) {
		const account = this.signedIn(session);
		if (!account) return { linked: this.guests.has(id) };
		this.take(account, id);
		const kept = this.sessions.get(session)!;
		const renew = kept.seen < Date.now() - DAY;
		if (renew) kept.seen = Date.now();
		return { ...this.mine(account, id, progress), renew };
	}

	async join({ google, name, session, id = '', progress, old }: Joining): Promise<Mine | 'taken'> {
		let [account] = [...this.owners].find(([, o]) => o.google === google) ?? [];
		if (!account) {
			if ([...this.owners.values()].some(o => o.name === name)) return 'taken';
			const [fresh, runner] = [1, 2].map(() => randomBytes(8).toString('hex'));
			account = fresh;
			const nothing = { finished: [], opened: [], allOpen: false, at: 0 };
			const own = id && !this.guests.has(id) ? id : runner;
			this.owners.set(account, { id: own, name, google, made: Date.now(), progress: nothing });
			this.claim(account);
		}
		this.take(account, id);
		this.signIn(account, session, old);
		return this.mine(account, id, progress);
	}

	/** Nobody else is called so any more, also once the account is not either. */
	private claim(account: string) {
		const { id, name } = this.owners.get(account)!;
		for (const [who, called] of [...this.names]) if (who === id || called === name) this.tell(this.put(who, ''));
	}

	async call(session: string, name: string): Promise<Called | 'taken' | null> {
		const account = this.signedIn(session);
		const owner = this.owners.get(account);
		if (!owner) return null;
		if ([...this.owners.values()].some(o => o !== owner && o.name === name)) return 'taken';
		this.claim(account);
		owner.name = name;
		this.claim(account);
		return { id: owner.id, name };
	}

	async account(session: string) {
		const { id, name } = this.owners.get(this.signedIn(session)) ?? {};
		return id && name ? { id, name } : null;
	}

	async out(session: string) {
		this.sessions.delete(session);
	}

	async accounts(id = '') {
		const all = [...this.owners].reverse().filter(([account]) => !id || account === this.accountOf(id));
		const rows = all.map(([account, { id, name, made }]) => {
			const browsers = [...this.sessions.keys()].filter(s => this.signedIn(s) === account).length;
			const guests = [...this.guests].filter(([guest, a]) => a === account && guest !== id).length;
			return { id, name, made: new Date(made).toISOString().slice(0, 10), browsers, guests };
		});
		return { total: rows.length, rows: rows.slice(0, 100) };
	}
}
