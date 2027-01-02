import { createHash } from 'node:crypto';
import type { Refusal } from '../src/game/api.ts';
import type { Store } from './store.ts';

/** What every answer of the server needs: a request taken apart, whatever is in it, and who has asked too often. */

/** Requests from one address, by kind: in a minute, and in a day where there is a number for that too. */
const MOST = {
	run: [12],
	read: [60],
	change: [5],
	share: [6],
	/** Coming back from Google. */
	signin: [10, 60],
	/** Choosing a name, and choosing another. */
	name: [10, 40],
	/** Making a browser's runner part of an account. */
	attach: [10, 40],
	/** Asking what is kept for an account, and adding to it. */
	sync: [30, 1000],
} satisfies Record<string, [number, number?]>;

/** Ends a request with an error. */
export class Refused extends Error {
	readonly status: number;
	readonly why: Refusal['error'];
	constructor(status: number, why: Refusal['error']) {
		super(why);
		this.status = status;
		this.why = why;
	}
}
export const invalid = (status = 400) => new Refused(status, 'invalid');

export function json(body: object, cache = 'no-store', status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'cache-control': cache,
			'x-content-type-options': 'nosniff',
			...(status === 429 && { 'retry-after': '60' }),
		},
	});
}

/** The body as an object. It is never held in memory beyond `most` bytes, whatever its length is said to be. */
export async function bodyOf(request: Request, most: number): Promise<Record<string, unknown>> {
	if (!/^application\/json\s*(;|$)/i.test(request.headers.get('content-type') ?? '')) throw invalid(415);
	if (Number(request.headers.get('content-length') ?? 0) > most) throw invalid(413);
	if (!request.body) throw invalid();
	const parts: Uint8Array[] = [];
	let size = 0;
	const reader = request.body.getReader();
	for (;;) {
		const { done, value } = await reader.read().catch(() => {
			throw invalid();
		});
		if (done) break;
		size += value.length;
		if (size > most) throw invalid(413);
		parts.push(value);
	}
	try {
		const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
		if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
	} catch {
		// not JSON
	}
	throw invalid();
}

/** The questions of a GET: exactly these. Anything more would only get around the cache at the edge. */
export function questions(url: URL, ...names: string[]): string[] {
	const asked = names.map(n => url.searchParams.get(n) ?? '');
	const plain = new URLSearchParams(names.map((n, i) => [n, asked[i]])).toString();
	const same = (text: string) => text.replace(/%3a/gi, ':');
	if (same(url.search) !== `?${same(plain)}`) throw invalid();
	return asked;
}

/** The runner that a token makes, which is that of a guest. online.ts makes the same id. */
export function runnerOf(token: unknown): string {
	if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) throw invalid();
	return createHash('sha256').update(token).digest('hex').slice(0, 16);
}

/**
 * The visitor's address. On Vercel nobody can make these up. Of the longer kind a home has many, which begin with the same
 * four groups, and whoever rents a server may have all that begin with the same three.
 */
export function addressOf(request: Request, groups = 4): string {
	const { headers } = request;
	const address = headers.get('x-real-ip') || (headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
	if (address.includes('.')) return address;
	// :: stands for as many groups of 0 as are missing
	const [front, back] = address.split('::').map(part => part.split(':').filter(Boolean));
	const zeros = back ? Array(Math.max(8 - front.length - back.length, 0)).fill('0') : [];
	return [...front, ...zeros, ...(back ?? [])].slice(0, groups).join(':');
}

/** Refuses whoever asks too often. */
export async function count(store: Store, request: Request, kind: keyof typeof MOST) {
	const [minute, day]: [number, number?] = MOST[kind];
	const fine = await Promise.all([
		store.allow(addressOf(request), kind, minute),
		!day || store.allow(addressOf(request, 3), `${kind} a day`, day, { minutes: 24 * 60 }),
	]);
	if (fine.includes(false)) throw new Refused(429, 'busy');
}
