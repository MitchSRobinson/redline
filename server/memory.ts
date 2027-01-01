import {
	type Counting,
	type Judged,
	type Judging,
	type Link,
	type News,
	type Place,
	roomIn,
	SHARES,
	type Shares,
	type Standings,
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

	/** Gives where there was another name until now. */
	private call(id: string, name: string) {
		const before = this.names.get(id);
		this.names.set(id, name);
		const same = before === undefined || before === name;
		return same ? { boards: [], codes: [] } : { boards: this.boardsOf(id), codes: this.linksOf(id) };
	}

	private bytes = (id = '') =>
		[...this.given.values()].reduce((n, r) => n + (!id || r.id === id ? sizeOf(r.tapes) : 0), 0);

	private tell({ boards = [], codes = [], ...more }: News) {
		if (boards.length || codes.length) this.changed({ boards, codes, ...more });
	}

	private sorted(on: string): [string, Entry][] {
		return [...(this.boards.get(on)?.runners ?? [])].sort(([, a], [, b]) => a.ms - b.ms || a.seq - b.seq);
	}

	async judge({ on, id, ms, run, tapes, splits, name }: Judging): Promise<Judged | 'copied'> {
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
		const { boards, codes } = this.call(id, name);
		this.tell({ codes, boards: better ? [...new Set([on, ...boards])] : boards });
		return this.rank(on, id);
	}

	async board(on: string, most: number): Promise<Standings> {
		const all = this.sorted(on);
		const rows = all.slice(0, most).map(([id, { ms, splits, tapes }]) => {
			return { id, name: this.names.get(id) ?? '', ms, splits, tape: tapes !== null };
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
		return { name: this.names.get(id) ?? '', tapes: entry.tapes };
	}

	async rename(id: string, name: string) {
		if (this.names.has(id)) this.tell(this.call(id, name));
	}

	async traces(id: string) {
		return { boards: this.boardsOf(id), codes: this.linksOf(id) };
	}

	async forget(id: string) {
		const all = await this.traces(id);
		this.names.delete(id);
		for (const { runners, sent } of this.boards.values()) {
			for (const run of runners.get(id)?.runs ?? []) sent.delete(run);
			runners.delete(id);
		}
		for (const code of all.codes) this.given.delete(code);
		this.tell({ ...all, gone: id });
	}

	async share(run: Judging, code: string) {
		const { on, id, name } = run;
		if (this.copied(on, run.run, id)) return 'copied';
		const before = this.linksOf(id).find(c => this.given.get(c)?.on === on && this.given.get(c)?.run === run.run);
		if (!before && this.bytes() + sizeOf(run.tapes) > this.room) return 'full';
		const kept = before ?? code;
		this.given.delete(kept);
		this.given.set(kept, run);
		const { boards, codes } = this.call(id, name);
		this.tell({ boards, codes: before ? codes : [...new Set([kept, ...codes])] });
		const [oldest, ...others] = this.linksOf(id);
		if (others.length >= SHARES) await this.unshare(oldest);
		return { code: kept };
	}

	async shared(code: string) {
		const kept = this.given.get(code);
		if (!kept) return null;
		const { run, ...rest } = kept;
		return { ...rest, name: this.names.get(rest.id) ?? '' };
	}

	async unshare(code: string) {
		const there = this.given.delete(code);
		if (there) this.tell({ codes: [code] });
		return there;
	}

	async links(): Promise<Link[]> {
		const all = [...this.given].reverse();
		return all.map(([code, { on, id, ms }]) => ({ code, on, id, name: this.names.get(id) ?? '', ms }));
	}

	async shares(id = ''): Promise<Shares> {
		const all = [...this.given].reverse().filter(([, r]) => !id || r.id === id);
		const rows = all.map(([code, r]) => {
			return { code, on: r.on, id: r.id, name: this.names.get(r.id) ?? '', ms: r.ms, bytes: sizeOf(r.tapes) };
		});
		return { total: rows.length, bytes: this.bytes(id), rows: rows.slice(0, 100) };
	}
}
