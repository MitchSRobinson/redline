// A real Postgres for tools/lib/server.ts, in this very process (PGlite), behind what Neon says over HTTP. It does one
// thing after another: only the real database, "node tools/lib/server.ts neon", has many at once.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { PGlite } from '@electric-sql/pglite';
import { neonConfig } from '@neondatabase/serverless';

interface Query {
	query: string;
	params: (string | null)[];
}

// everything goes in and comes out as Postgres writes it, and Neon's driver makes numbers of it
const plain = new Proxy({} as Record<number, (x: any) => any>, { get: () => (x: any) => x, has: () => true });

export async function openPostgres() {
	const db = await PGlite.create();
	const web = http.createServer(async (request, response) => {
		const parts: Buffer[] = [];
		for await (const part of request) parts.push(part);
		const { queries } = JSON.parse(Buffer.concat(parts).toString()) as { queries: Query[] };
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

// Neon's own addresses stay as they are
const { fetchEndpoint } = neonConfig;
neonConfig.fetchEndpoint = (host, port, options) => {
	if (host === '127.0.0.1') return `http://${host}:${port}/sql`;
	return typeof fetchEndpoint === 'string' ? fetchEndpoint : fetchEndpoint(host, port, options);
};
