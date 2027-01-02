// A real Postgres for tools/lib/server.ts, in this very process (PGlite), behind what Neon says over HTTP. It does one
// thing after another: only the real database, "node tools/lib/server.ts neon", has many at once.
// Another process finds it when this file is the first that it imports. On SIGUSR2, half of nine days pass there.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';

interface Query {
	query: string;
	params: (string | null)[];
}

// everything goes in and comes out as Postgres writes it, and Neon's driver makes numbers of it
const plain = new Proxy({} as Record<number, (x: any) => any>, { get: () => (x: any) => x, has: () => true });

/** What is to be answered late, once, although it is done at once: a question with these words, about this runner or code. */
interface Late {
	words: string;
	about: string;
	ms: number;
}

export async function openPostgres() {
	const db = await PGlite.create();
	const late: Late[] = [];
	/** How many answers from now one gets lost, although all is done. Less than 0: none. */
	const lost = { in: -1 };
	/** The questions so far, each with what it asked first. */
	const asked: string[] = [];
	const web = http.createServer(async (request, response) => {
		const parts: Buffer[] = [];
		for await (const part of request) parts.push(part);
		const { queries } = JSON.parse(Buffer.concat(parts).toString()) as { queries: Query[] };
		asked.push(queries[0].query);
		const answer = (status: number, said: object) => {
			response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(said));
		};
		try {
			const results = await db.transaction(async all => {
				const done = [];
				for (const { query, params } of queries)
					done.push(await all.query(query, params, { rowMode: 'array', parsers: plain, serializers: plain }));
				return done;
			});
			const all = JSON.stringify(queries);
			const at = late.findIndex(l => all.includes(l.words) && all.includes(l.about));
			if (at >= 0) await new Promise(done => setTimeout(done, late.splice(at, 1)[0].ms));
			if (lost.in >= 0 && lost.in-- === 0) return void response.destroy();
			answer(200, { results });
		} catch (e) {
			const { message, code } = e as { message: string; code?: string };
			answer(400, { message, code });
		}
	});
	await new Promise<void>(done => web.listen(0, '127.0.0.1', done));
	return {
		url: urlAt(web),
		db,
		late,
		lost,
		asked,
		async close() {
			web.closeAllConnections();
			web.close();
			await db.close();
		},
	};
}

/** The address of a server on this machine, as that of a database. */
export const urlAt = (web: http.Server, secret = 'secret') =>
	`postgresql://runner:${secret}@127.0.0.1:${(web.address() as AddressInfo).port}/boards`;

// What Neon's driver makes of 127.0.0.1. In a built game the driver is out of reach, but this is not
const { fetch } = globalThis;
globalThis.fetch = (what, how) => {
	if (what !== 'https://api.0.0.1/sql') return fetch(what, how);
	const { port } = new URL(new Headers(how?.headers).get('neon-connection-string')!);
	return fetch(`http://127.0.0.1:${port}/sql`, how);
};

let later = 0;
process.on('SIGUSR2', () => (later += 4.5 * 86_400_000));
for (const clock of [Date, performance]) {
	const now = clock.now.bind(clock);
	clock.now = () => now() + later;
}
