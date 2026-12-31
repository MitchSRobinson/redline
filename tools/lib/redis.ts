// A real Redis for tools/lib/server.ts, if there is one on this machine, behind the REST API that Upstash has.
import { type ChildProcess, spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';

type Reply = string | number | null | Error | Reply[];

/** Reads one answer of Redis. Null if it is not all there yet. */
function parse(data: Buffer, at = 0): { reply: Reply; end: number } | null {
	const line = data.indexOf('\r\n', at);
	if (line < 0) return null;
	const text = data.toString('utf8', at + 1, line);
	const next = line + 2;
	switch (String.fromCharCode(data[at])) {
		case '+':
			return { reply: text, end: next };
		case '-':
			return { reply: new Error(text), end: next };
		case ':':
			return { reply: Number(text), end: next };
		case '$': {
			const size = Number(text);
			if (size < 0) return { reply: null, end: next };
			if (data.length < next + size + 2) return null;
			return { reply: data.toString('utf8', next, next + size), end: next + size + 2 };
		}
		default: {
			const all: Reply[] = [];
			let end = next;
			for (let i = 0; i < Number(text); i++) {
				const one = parse(data, end);
				if (!one) return null;
				all.push(one.reply);
				({ end } = one);
			}
			return { reply: all, end };
		}
	}
}

/** Sends commands one after another, and gives the answers in the same order. */
function connect(port: number) {
	const socket = net.connect(port, '127.0.0.1');
	const waiting: ((r: Reply) => void)[] = [];
	let data = Buffer.alloc(0);
	socket.on('data', more => {
		data = Buffer.concat([data, more as Buffer]);
		for (let one = parse(data); one; one = data.length ? parse(data) : null) {
			data = data.subarray(one.end);
			waiting.shift()?.(one.reply);
		}
	});
	const ask = (command: (string | number)[]) =>
		new Promise<Reply>(done => {
			waiting.push(done);
			const parts = command.map(c => `$${Buffer.byteLength(String(c))}\r\n${c}\r\n`);
			socket.write(`*${parts.length}\r\n${parts.join('')}`);
		});
	return { socket, ask };
}

const free = () =>
	new Promise<number>(done => {
		const s = net.createServer().listen(0, '127.0.0.1', () => {
			const { port } = s.address() as AddressInfo;
			s.close(() => done(port));
		});
	});

/** Null if this machine has no redis-server. */
export async function openRedis() {
	const port = await free();
	const redis = await new Promise<ChildProcess | null>(done => {
		const p = spawn('redis-server', [
			'--port',
			String(port),
			'--bind',
			'127.0.0.1',
			'--save',
			'',
			'--appendonly',
			'no',
		]);
		p.on('error', () => done(null));
		p.stdout.on('data', text => String(text).includes('eady to accept') && done(p));
		p.on('exit', () => done(null));
	});
	if (!redis) return null;
	process.on('exit', () => redis.kill());
	const { socket, ask } = connect(port);
	const said = (r: Reply) => (r instanceof Error ? { error: r.message } : { result: r });
	const rest = http.createServer(async (request, response) => {
		const parts: Buffer[] = [];
		for await (const part of request) parts.push(part);
		const body = JSON.parse(Buffer.concat(parts).toString());
		const answer =
			request.url === '/pipeline' ? (await Promise.all(body.map(ask))).map(said) : said((await ask(body)) as Reply);
		response.writeHead('error' in answer ? 400 : 200, { 'content-type': 'application/json' });
		response.end(JSON.stringify(answer));
	});
	await new Promise<void>(done => rest.listen(0, '127.0.0.1', done));
	return {
		url: `http://127.0.0.1:${(rest.address() as AddressInfo).port}`,
		ask,
		close() {
			socket.destroy();
			rest.close();
			redis.kill();
		},
	};
}
