import { createHash } from 'node:crypto';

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
/** Seconds that a request to the database may take. */
const PATIENCE = 2.5;
const DAY = 24 * 60 * 60;

/** The database cannot be reached, or has had enough for this month. */
export class Away extends Error {}

/*
 * What Redis holds, all of it under redline:<production, preview or dev>:
 *
 *   on:<board>:<rev>:times   sorted set, runner -> ms * 1e9 + a number that counts up, so ties go to whoever was first
 *   on:<board>:<rev>:runs    hash: seq (that number), sent:<run> -> runner, mine:<runner> -> their runs, 16 letters each,
 *                            splits:<runner> -> what each level of a series took
 *   on:<board>:<rev>:tapes   hash, runner -> tapes in base64 with a comma between them. Only the first 50
 *   boards                   set of every <board>:<rev> that has been run on, to find those of older versions again
 *   names                    hash, runner -> name, or '' for the default one. Whoever is on a board is in here
 *   limit:<what>:<minute>:<address, hashed>
 *
 * The free plan counts commands, those inside a script too: 500 000 a month. Judging a run takes about 16, a board that
 * is not in the edge cache 8, and forgetting a runner one for each board and a few more.
 */

/** Largest time: five levels of ten minutes, so a score stays below 2^53 and is exact. */
const JUDGE = `
local times, runs, tapes, names, boards = KEYS[1], KEYS[2], KEYS[3], KEYS[4], KEYS[5]
local id, ms, run, tape, splits, name = ARGV[1], tonumber(ARGV[2]), ARGV[3], ARGV[4], ARGV[5], ARGV[6]
local most, keep, on = tonumber(ARGV[7]), ARGV[8], ARGV[9]
local had = redis.call('HMGET', runs, 'seq', 'sent:' .. run, 'mine:' .. id)
if had[2] and had[2] ~= id then return 'copied' end
local score = redis.call('ZSCORE', times, id)
local best = score and math.floor(tonumber(score) / 1e9)
local better = not best or ms < best
if better then
	best = ms
	local seq = math.min(tonumber(had[1] or '0') + 1, 999999999)
	redis.call('ZADD', times, string.format('%.0f', ms * 1e9 + seq), id)
	redis.call('HSET', runs, 'seq', string.format('%.0f', seq), 'sent:' .. run, id, 'mine:' .. id, (had[3] or '') .. run,
		'splits:' .. id, splits)
end
local rank = redis.call('ZRANK', times, id)
local total = redis.call('ZCARD', times)
if better and rank < most then
	redis.call('HSET', tapes, id, tape)
	-- at most one runner has just been pushed out
	local out = total > most and redis.call('ZRANGE', times, most, most)[1]
	if out then redis.call('HDEL', tapes, out) end
end
if redis.call('HGET', names, id) ~= name then redis.call('HSET', names, id, name) end
if better then redis.call('SADD', boards, on) end
for i = 1, 5 do redis.call('EXPIRE', KEYS[i], keep) end
return { rank + 1, best, total }`;

const BOARD = `
local times, runs, tapes, names = KEYS[1], KEYS[2], KEYS[3], KEYS[4]
local rows = redis.call('ZRANGE', times, 0, tonumber(ARGV[1]) - 1, 'WITHSCORES')
if #rows == 0 then return { 0, {}, {}, {}, {} } end
local ids, splits = {}, {}
for i = 1, #rows, 2 do
	ids[#ids + 1] = rows[i]
	splits[#splits + 1] = 'splits:' .. rows[i]
end
return { redis.call('ZCARD', times), rows, redis.call('HMGET', names, unpack(ids)),
	redis.call('HMGET', runs, unpack(splits)), redis.call('HKEYS', tapes) }`;

// the time is asked for, so that nobody can have the same tapes sent again and again by asking for other times
const TAPE = `
local score = redis.call('ZSCORE', KEYS[1], ARGV[1])
if not score or math.floor(tonumber(score) / 1e9) ~= tonumber(ARGV[2]) then return false end
local tapes = redis.call('HGET', KEYS[2], ARGV[1])
if not tapes then return false end
return { redis.call('HGET', KEYS[3], ARGV[1]) or '', tapes }`;

const RENAME = `
if redis.call('HEXISTS', KEYS[1], ARGV[1]) == 1 then redis.call('HSET', KEYS[1], ARGV[1], ARGV[2]) end
return 1`;

// a board that has come since the boards were counted would be missed: then nothing is done, and they are counted again
const FORGET = `
local id = ARGV[1]
if redis.call('SCARD', KEYS[2]) ~= (#KEYS - 2) / 3 then return 'again' end
redis.call('HDEL', KEYS[1], id)
for k = 3, #KEYS, 3 do
	local times, runs, tapes = KEYS[k], KEYS[k + 1], KEYS[k + 2]
	if redis.call('ZREM', times, id) == 1 then
		redis.call('HDEL', tapes, id)
		local gone = { 'mine:' .. id, 'splits:' .. id }
		local mine = redis.call('HGET', runs, 'mine:' .. id) or ''
		for i = 1, #mine, 16 do gone[#gone + 1] = 'sent:' .. string.sub(mine, i, i + 15) end
		-- Lua takes only so many arguments at once
		for i = 1, #gone, 1000 do redis.call('HDEL', runs, unpack(gone, i, math.min(i + 999, #gone))) end
	end
end
return 1`;

// in one go, or a run judged in between would give the old rank with the new time
const RANK = `
local score = redis.call('ZSCORE', KEYS[1], ARGV[1])
return { score and redis.call('ZRANK', KEYS[1], ARGV[1]) + 1 or 0, score or '0', redis.call('ZCARD', KEYS[1]) }`;

type Command = readonly (string | number)[];

/** The boards in Redis, over the REST API of Upstash. */
export class RedisStore implements Store {
	private readonly url: string;
	private readonly token: string;
	private readonly prefix: string;
	/** Seconds that a board is kept after the last run on it. */
	private readonly keep: number;
	/** Counters that are full, so that whoever goes on asking costs nothing. */
	private readonly full = new Set<string>();
	private minute = 0;

	/** `stage`: production, preview or dev, so that they never mix. */
	constructor(url: string, token: string, stage: string) {
		this.url = url.replace(/\/+$/, '');
		this.token = token;
		this.prefix = `redline:${stage}:`;
		this.keep = (stage === 'production' ? 90 : 7) * DAY;
	}

	private async ask<T>(path: string, body: unknown): Promise<T> {
		let answer: Response;
		let said: T & { error?: string };
		try {
			answer = await fetch(this.url + path, {
				method: 'POST',
				headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(PATIENCE * 1000),
			});
			said = (await answer.json()) as typeof said;
		} catch (e) {
			throw new Away(`no answer: ${e instanceof Error ? e.name : 'unknown'}`);
		}
		// what it says may repeat the whole command, with tapes and all
		if (!answer.ok || said?.error) throw new Away(`${answer.status} ${String(said?.error).slice(0, 160)}`);
		return said;
	}

	private async pipeline(...commands: Command[]): Promise<unknown[]> {
		const all = await this.ask<{ result?: unknown; error?: string }[]>('/pipeline', commands);
		const bad = all.find(a => a.error);
		if (bad) throw new Away(String(bad.error).slice(0, 160));
		return all.map(a => a.result ?? null);
	}

	private async script(lua: string, keys: string[], ...args: (string | number)[]): Promise<unknown> {
		return (await this.ask<{ result: unknown }>('', ['EVAL', lua, keys.length, ...keys, ...args])).result;
	}

	private key(on: string, what: 'times' | 'runs' | 'tapes') {
		return `${this.prefix}on:${on}:${what}`;
	}
	private get boards() {
		return `${this.prefix}boards`;
	}
	private get names() {
		return `${this.prefix}names`;
	}

	async allow(address: string, what: string, most: number) {
		const now = Date.now();
		const minute = Math.floor(now / 60_000);
		if (minute !== this.minute) this.full.clear();
		this.minute = minute;
		// with our secret and the day in it, it cannot be turned back into an address, or followed from day to day
		const day = Math.floor(now / 1000 / DAY);
		const who = createHash('sha256').update(`${this.token} ${day} ${address}`).digest('hex').slice(0, 16);
		const key = `${this.prefix}limit:${what}:${minute}:${who}`;
		if (this.full.has(key)) return false;
		const [count] = await this.pipeline(['INCR', key], ['EXPIRE', key, 60]);
		if (Number(count) <= most) return true;
		this.full.add(key);
		return false;
	}

	async judge({ on, id, ms, run, tapes, splits, name }: Judging): Promise<Judged | 'copied'> {
		const keys = [this.key(on, 'times'), this.key(on, 'runs'), this.key(on, 'tapes'), this.names, this.boards];
		const args = [id, ms, run, tapes.join(','), splits.join(','), name, TAPES, this.keep, on];
		const said = await this.script(JUDGE, keys, ...args);
		if (said === 'copied') return said;
		const [rank, best, total] = (said as unknown[]).map(Number);
		return { rank, best, total };
	}

	async board(on: string, most: number): Promise<Standings> {
		const keys = [this.key(on, 'times'), this.key(on, 'runs'), this.key(on, 'tapes'), this.names];
		type Said = [number, (string | number)[], (string | null)[], (string | null)[], string[]];
		const [total, rows, names, splits, kept] = (await this.script(BOARD, keys, most)) as Said;
		const tapes = new Set(kept);
		return {
			total: Number(total),
			rows: names.map((name, i) => {
				const id = String(rows[i * 2]);
				const ms = msOf(rows[i * 2 + 1]);
				return { id, name: name ?? '', ms, splits: numbers(splits[i]), tape: tapes.has(id) };
			}),
		};
	}

	async rank(on: string, id: string): Promise<Place> {
		const said = (await this.script(RANK, [this.key(on, 'times')], id)) as unknown[];
		return { rank: Number(said[0]), best: msOf(said[1]), total: Number(said[2]) };
	}

	async tapes(on: string, id: string, ms: number) {
		const said = await this.script(TAPE, [this.key(on, 'times'), this.key(on, 'tapes'), this.names], id, ms);
		if (!said) return null;
		const [name, tapes] = said as [string, string];
		return { name, tapes: tapes.split(',') };
	}

	async rename(id: string, name: string) {
		await this.script(RENAME, [this.names], id, name);
	}

	async forget(id: string) {
		for (let n = 0; n < 5; n++) if (await this.forgetOn(id)) return;
		throw new Away('new boards all the time');
	}

	private async forgetOn(id: string): Promise<boolean> {
		const [boards] = (await this.pipeline(['SMEMBERS', this.boards])) as [string[]];
		const keys = boards.flatMap(on => [this.key(on, 'times'), this.key(on, 'runs'), this.key(on, 'tapes')]);
		return (await this.script(FORGET, [this.names, this.boards, ...keys], id)) !== 'again';
	}
}

const msOf = (score: unknown) => Math.floor(Number(score) / 1e9);
const numbers = (text: string | null) => (text ? text.split(',').map(Number) : []);

/** The database that the environment names, by either of the names Vercel and Upstash give it. Null if there is none. */
export function storeFrom(env: Record<string, string | undefined>): Store | null {
	const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
	const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
	const stage = env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview' ? env.VERCEL_ENV : 'dev';
	return url && token ? new RedisStore(url, token, stage) : null;
}
