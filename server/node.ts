import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';

/**
 * Lets Node's own web server ask the handler. `vite`, tools/lib/site.mjs and Vercel all do it this way, so what is
 * deployed is what was tried here.
 */
export function listener(handle: (request: Request) => Promise<Response>) {
	return async (incoming: IncomingMessage, outgoing: ServerResponse) => {
		let answer: Response;
		try {
			const headers = new Headers();
			for (const [name, value] of Object.entries(incoming.headers))
				if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
			const method = incoming.method ?? 'GET';
			const body = method === 'GET' || method === 'HEAD' ? null : (Readable.toWeb(incoming) as ReadableStream);
			const options = { method, headers, body, duplex: 'half' };
			answer = await handle(new Request(new URL(`http://x${incoming.url}`), options as RequestInit));
		} catch {
			// not even a request
			answer = new Response('{"error":"invalid"}', {
				status: 400,
				headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
			});
		}
		outgoing.statusCode = answer.status;
		answer.headers.forEach((value, name) => outgoing.setHeader(name, value));
		// a body that was too large is still on its way, and nobody will read it
		if (!incoming.complete) outgoing.setHeader('connection', 'close');
		outgoing.end(Buffer.from(await answer.arrayBuffer()));
	};
}
