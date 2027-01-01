import { unstable_cache } from 'next/cache.js';
import { runOf } from '../src/game/places.ts';
import { LEVELS, SERIES } from '../src/levels/index.ts';
import { type Goals, type Medal, goalsOf, goalsOfSeries, medalFor } from '../src/levels/medals.ts';
import type { SharedRun } from '../src/game/api.ts';
import { isCode, isOurs, sharedRun } from './handler.ts';
import { defaultName } from './names.ts';
import { Away, type Link, type News, type Store } from './store.ts';
import { boardKey, boardNames } from './versions.ts';

/**
 * What the public pages show: whole boards, and all that is shared, kept in the cache of Next.js. Every question wakes the
 * database for five minutes, and it has some 400 hours a month, while visitors and crawlers may come as often as they like.
 * So each of these is asked for once, whoever wants whatever part of it, and then not before somebody says that it has
 * changed: see boards.ts. Or after six days, in case nobody could say so.
 *
 * What is in an address never becomes part of a key, and never of a question, unless it was found on a kept board. So
 * there is no address that could ask the database for anything new.
 *
 * The worst that crawlers can do, if their visits lie so far apart that each of these wakes the database again: 36 boards
 * and the shared runs, every six days, are 37 x 5.1 x 5 minutes, 16 hours a month. Each change can cost five minutes more
 * for every board that it is on. And each run that can be raced is asked for once, then never again, as it does not change:
 * 1800 of them if all boards are full, which is 150 hours, once, and as much again for every 1800 that are shared.
 */

const DAY = 86_400;
/** Seconds after which a list is asked for again. */
const FRESH = 6 * DAY;
/**
 * Until the new one is here the old one is shown, but never one that is older than this. A page that is kept may be a day
 * older than what it was made of, see next.config.ts: so after eight days nobody sees what has been taken away.
 */
const OLDEST = 7 * DAY;
/** Rows of a page. */
export const ROWS = 100;
/** Rows of a piece. Vercel keeps nothing above 2 MB, and counts what is read: with 2000 of the widest it has 200 KB. */
const PIECE = 2000;
/** Goes up when what is kept changes its shape. The cache outlives a deployment. */
const SHAPE = 1;

/**
 * Out of the cache, or else asked for, and then kept under this key. Next.js makes the code of what asks a part of the key,
 * and the names in there are others for the pages than for the API, and others in the next build: everything would be asked
 * for again. A bound function shows no code.
 */
export const keep = <T>(
	key: readonly string[],
	how: { tags: string[]; revalidate: number | false },
	ask: () => Promise<T>,
): Promise<T> => unstable_cache(ask.bind(null), [`kept ${SHAPE}`, ...key], how)();

/** The beginning of a list: all that most pages need. */
interface Head<T> {
	/** Names the pieces that belong to it. */
	stamp: string;
	/** When the database was asked. */
	at: number;
	total: number;
	/** As many as are on a page. */
	first: T[];
}

/** A list out of the database, of any length, kept in pieces. */
class List<T> {
	private readonly key: string;
	private readonly tags: string[];
	private readonly ask: () => Promise<T[]>;
	/** What this server has read last, so that it need not do so for every visit. `put` once it is in the cache. */
	private held = { stamp: '', pieces: new Map<number, T[]>(), put: true };
	private asking: Promise<Head<T>> | null = null;

	constructor(key: string, ask: () => Promise<T[]>) {
		this.key = key;
		this.tags = [key];
		this.ask = ask;
	}

	/** From the database, once for all who want it at the same time. */
	private read(stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`): Promise<Head<T>> {
		return (this.asking ??= this.ask()
			.then(rows => {
				const first = rows.slice(0, ROWS);
				const pieces = new Map<number, T[]>();
				for (let at = ROWS; at < rows.length; at += PIECE) pieces.set(pieces.size, rows.slice(at, at + PIECE));
				this.held = { stamp, pieces, put: false };
				return { stamp, at: Date.now(), total: rows.length, first };
			})
			.finally(() => (this.asking = null)));
	}

	async head(): Promise<Head<T>> {
		let head = await keep([this.key], { tags: this.tags, revalidate: FRESH }, () => this.read());
		if (Date.now() - head.at > OLDEST * 1000) head = await this.read();
		const { held } = this;
		if (held.stamp === head.stamp && !held.put) {
			held.put = true;
			await Promise.all([...held.pieces.keys()].map(n => this.fetch(head.stamp, n)));
		}
		return head;
	}

	private fetch(stamp: string, n: number): Promise<T[]> {
		const get = async () => {
			// Whoever has read it did not get to keep all of it. Nobody has told of a change since, so it is still the same
			if (!this.held.pieces.has(n) || this.held.stamp !== stamp) await this.read(stamp);
			return this.held.pieces.get(n) ?? [];
		};
		return keep([this.key, stamp, String(n)], { tags: this.tags, revalidate: false }, get);
	}

	private async piece(stamp: string, n: number): Promise<T[]> {
		// an older list may still be shown while the next one is on its way into the cache
		if (this.held.stamp !== stamp && this.held.put) this.held = { stamp, pieces: new Map(), put: true };
		const { held } = this;
		if (held.stamp !== stamp) return this.fetch(stamp, n);
		const piece = held.pieces.get(n) ?? (await this.fetch(stamp, n));
		held.pieces.set(n, piece);
		return piece;
	}

	/** Some of its rows, or all of them. `top` is the first of all. */
	async rows(from = 0, to = Infinity): Promise<{ stamp: string; total: number; top?: T; rows: T[] }> {
		const { stamp, total, first } = await this.head();
		const end = Math.min(to, total);
		const wanted: Promise<T[]>[] = [];
		const begin = Math.max(Math.floor((from - ROWS) / PIECE), 0);
		for (let n = begin; ROWS + n * PIECE < end; n++) wanted.push(this.piece(stamp, n));
		const rows = [...(from < ROWS ? first : []), ...(await Promise.all(wanted)).flat()];
		const skipped = from < ROWS ? 0 : ROWS + begin * PIECE;
		return { stamp, total, top: first[0], rows: rows.slice(from - skipped, Math.max(end, from) - skipped) };
	}
}

/** A row of a board, as small as it can be: id, name, time, whether it has a ghost, and what each level of a series took. */
type Row = [id: string, name: string, ms: number, ghost: 0 | 1, ...splits: number[]];

/** A runner on a board. */
export interface Placed {
	rank: number;
	id: string;
	name: string;
	ms: number;
	medal: Medal | null;
	/** Their run can be raced. */
	ghost: boolean;
	/** What each level of a series took. Empty on the board of a level. */
	splits: number[];
}

/** Some of a board. */
export interface Part {
	/** Runners on the board. */
	total: number;
	/** The time of the first of them all. 0 if there is nobody. */
	best: number;
	/** How many of them were found, and on how many pages: all of them if nobody was looked for. */
	found: number;
	pages: number;
	rows: Placed[];
}

/** A runner on one of the boards they are on. */
export interface Standing extends Omit<Placed, 'id' | 'name'> {
	board: string;
	total: number;
}

export interface Runner {
	id: string;
	name: string;
	/** In the order of the levels, and the series after them. */
	places: Standing[];
	/** How many they have of each. */
	medals: Record<Medal, number>;
	/** What they share, the newest first. `changed`: the level is no longer what it was. */
	shared: { code: string; board: string; ms: number; changed: boolean }[];
}

/** There is nothing to keep. */
class Gone extends Error {}

const timeOf = (row?: Row) => row?.[2] ?? 0;
const nameOf = ([id, name]: Row) => name || defaultName(id);
const isId = (id: string) => /^[0-9a-f]{16}$/.test(id);

export const tagOf = { board: (on: string) => `board/${on}`, links: 'links', runner: (id: string) => `runner/${id}` };
/** The tags of what this makes out of date. */
export const tagsOf = ({ boards = [], codes = [], gone = [] }: News) => [
	...boards.map(tagOf.board),
	...(codes.length ? [tagOf.links] : []),
	...gone.map(tagOf.runner),
];

/** Every function throws Away if what it needs is not kept and the database cannot be had. */
export class Kept {
	private readonly store: Store | null;
	private readonly boards: Map<string, { list: List<Row>; goals: Goals | null }>;
	private readonly links: List<Link>;
	/** Runs that a kept list knows of, and the database no longer. */
	private readonly gone = new Set<string>();

	constructor(store: Store | null) {
		this.store = store;
		this.links = new List(tagOf.links, () => this.ask(s => s.links()));
		this.boards = new Map(
			boardNames().map(board => {
				const on = boardKey(board);
				const list = new List(tagOf.board(on), async () => {
					const { rows } = await this.ask(s => s.board(on, 1_000_000));
					return rows.map((r): Row => [r.id, r.name, r.ms, r.tape ? 1 : 0, ...r.splits]);
				});
				const { series, level } = runOf(board)!;
				const goals = level === undefined ? goalsOfSeries(SERIES[series!]) : goalsOf(LEVELS[level]);
				return [board, { list, goals }];
			}),
		);
	}

	private async ask<T>(what: (store: Store) => Promise<T>): Promise<T> {
		if (!this.store) throw new Away('there is none');
		return what(this.store);
	}

	private placed(board: string, row: Row, rank: number): Placed {
		const [id, , ms, ghost, ...splits] = row;
		const medal = medalFor(ms, this.boards.get(board)!.goals);
		return { rank, id, name: nameOf(row), ms, medal, ghost: ghost === 1, splits };
	}

	/** A page of a board, counted from 1. Null if there is no such board, or no such page. */
	async page(board: string, page = 1): Promise<Part | null> {
		const { list } = this.boards.get(board) ?? {};
		if (!list || !Number.isSafeInteger(page) || page < 1) return null;
		const from = (page - 1) * ROWS;
		const { total, top, rows } = await list.rows(from, from + ROWS);
		const pages = Math.max(Math.ceil(total / ROWS), 1);
		if (page > pages) return null;
		const placed = rows.map((r, i) => this.placed(board, r, from + i + 1));
		return { total, best: timeOf(top), found: total, pages, rows: placed };
	}

	/** Who has this in their name, the fastest first, with the rank they have on the board. Null as for page(). */
	async search(board: string, text: string, page = 1): Promise<Part | null> {
		const { list } = this.boards.get(board) ?? {};
		if (!list || !Number.isSafeInteger(page) || page < 1) return null;
		const wanted = text.slice(0, 64).trim().toUpperCase();
		if (!wanted) return this.page(board, page);
		// nobody is called like that, so there is no need to look
		const possible = /^[A-Z0-9_. -]{1,16}$/.test(wanted);
		const { total, top, rows } = await list.rows(0, possible ? Infinity : 0);
		const found: [Row, number][] = [];
		rows.forEach((r, i) => nameOf(r).includes(wanted) && found.push([r, i + 1]));
		const pages = Math.max(Math.ceil(found.length / ROWS), 1);
		if (page > pages) return null;
		const shown = found.slice((page - 1) * ROWS, page * ROWS);
		const placed = shown.map(([r, rank]) => this.placed(board, r, rank));
		return { total, best: timeOf(top), found: found.length, pages, rows: placed };
	}

	/** Every board with how many run on it, and who is first. */
	overview(): Promise<{ board: string; total: number; first: Placed | null }[]> {
		return Promise.all(
			[...this.boards].map(async ([board, { list }]) => {
				const { total, first } = await list.head();
				return { board, total, first: first[0] ? this.placed(board, first[0], 1) : null };
			}),
		);
	}

	/** Somebody on a board, or null. */
	async place(board: string, id: string): Promise<(Placed & { total: number; stamp: string }) | null> {
		const { list } = this.boards.get(board) ?? {};
		if (!list || !isId(id)) return null;
		// most are among the first, and so is whoever has a ghost
		for (const to of [ROWS, Infinity]) {
			const { stamp, total, rows } = await list.rows(0, to);
			const at = rows.findIndex(r => r[0] === id);
			if (at >= 0) return { ...this.placed(board, rows[at], at + 1), total, stamp };
			if (total <= to) break;
		}
		return null;
	}

	/** The same with the tapes of their run, or null for these if it has no ghost, or not any more. */
	async ghost(board: string, id: string) {
		const place = await this.place(board, id);
		if (!place) return null;
		const on = boardKey(board);
		const key = ['tapes', on, id, String(place.ms)];
		const kept = place.ghost ? await this.run(place.stamp, key, id, s => s.tapes(on, id, place.ms)) : null;
		return { ...place, tapes: kept?.tapes ?? null };
	}

	/** A shared run. Null if nobody shares one by this code, or no longer. */
	async race(code: string): Promise<SharedRun | null> {
		if (!isCode(code)) return null;
		const { stamp, rows } = await this.links.rows();
		const link = rows.find(l => l.code === code);
		// nobody else can make up one of ours, so it may be too new for what is kept here
		if (!link) return isOurs(code, this.store?.secret ?? '') ? this.ask(s => sharedRun(s, code)) : null;
		const { id, name } = link;
		const run = await this.run(stamp, ['shared', code], id, s => sharedRun(s, code));
		return run && { ...run, name: name || defaultName(id) };
	}

	/** Someone's run, which never changes: asked for once, and kept until they are forgotten. `stamp` is that of its list. */
	private async run<T>(stamp: string, key: string[], id: string, get: (store: Store) => Promise<T | null>) {
		const which = [stamp, ...key].join(' ');
		if (this.gone.has(which)) return null;
		const asked = async () => {
			const run = await this.ask(get);
			if (!run) throw new Gone();
			return run;
		};
		try {
			const how = { tags: [tagOf.runner(id)], revalidate: false as const };
			return await keep(key, how, asked);
		} catch (e) {
			if (!(e instanceof Gone)) throw e;
			// until its list is another one, there is no need to ask again
			if (this.gone.size > 1000) this.gone.clear();
			this.gone.add(which);
			return null;
		}
	}

	/** All there is to say about a runner. Null if they are on no board. */
	async runner(id: string): Promise<Runner | null> {
		if (!isId(id)) return null;
		const all = await Promise.all(
			[...this.boards.keys()].map(async board => ({ board, place: await this.place(board, id) })),
		);
		const medals: Runner['medals'] = { BRONZE: 0, SILVER: 0, GOLD: 0, REDLINE: 0 };
		let name = '';
		const places = all.flatMap(({ board, place }): Standing[] => {
			if (!place) return [];
			const { id: _, stamp: __, name: called, ...rest } = place;
			name = called;
			if (rest.medal) medals[rest.medal]++;
			return [{ board, ...rest }];
		});
		if (!places.length) return null;
		const shared = (await this.links.rows()).rows.flatMap(({ code, on, id: who, ms }) => {
			const board = on.slice(0, on.lastIndexOf(':'));
			return who === id && this.boards.has(board) ? [{ code, board, ms, changed: on !== boardKey(board) }] : [];
		});
		return { id, name, places, medals, shared };
	}
}
