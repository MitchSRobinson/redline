import { type Judged, type Judging, type Place, type Standings, type Store, TAPES } from './store.ts';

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
 * The boards in memory, gone when the program ends: for development and for the checks. It does what RedisStore does, and
 * tools/lib/server.ts puts both to the same test.
 */
export class MemoryStore implements Store {
	private readonly boards = new Map<string, Kept>();
	private readonly names = new Map<string, string>();
	private readonly counts = new Map<string, number>();
	/** Whoever plays on this machine may ask as often as they like. */
	private readonly patient: boolean;

	constructor({ patient = false } = {}) {
		this.patient = patient;
	}

	async allow(address: string, what: string, most: number) {
		if (this.patient) return true;
		const key = `${what} ${address} ${Math.floor(Date.now() / 60_000)}`;
		const count = (this.counts.get(key) ?? 0) + 1;
		this.counts.set(key, count);
		return count <= most;
	}

	private sorted(on: string): [string, Entry][] {
		return [...(this.boards.get(on)?.runners ?? [])].sort(([, a], [, b]) => a.ms - b.ms || a.seq - b.seq);
	}

	async judge({ on, id, ms, run, tapes, splits, name }: Judging): Promise<Judged | 'copied'> {
		let board = this.boards.get(on);
		if (!board) this.boards.set(on, (board = { seq: 0, runners: new Map(), sent: new Map() }));
		const first = board.sent.get(run);
		if (first && first !== id) return 'copied';
		const old = board.runners.get(id);
		if (!old || ms < old.ms) {
			board.sent.set(run, id);
			const runs = [...(old?.runs ?? []), run];
			board.runners.set(id, { ms, seq: ++board.seq, splits, tapes: null, runs });
			const now = this.sorted(on);
			const rank = now.findIndex(([who]) => who === id);
			if (rank < TAPES) now[rank][1].tapes = tapes;
			if (now[TAPES]) now[TAPES][1].tapes = null;
		}
		this.names.set(id, name);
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
		if (this.names.has(id)) this.names.set(id, name);
	}

	async forget(id: string, boards: readonly string[]) {
		this.names.delete(id);
		for (const board of boards.map(on => this.boards.get(on))) {
			for (const run of board?.runners.get(id)?.runs ?? []) board?.sent.delete(run);
			board?.runners.delete(id);
		}
	}
}
