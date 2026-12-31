// Builds the game and serves the result on a free port of this machine, with boards of its own that start empty.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { build } from 'vite';
import { server as boards } from '../../server/handler.ts';
import { MemoryStore } from '../../server/memory.ts';
import { listener } from '../../server/node.ts';

export const ROOT = path.resolve(import.meta.dirname, '../..');
/** A build of our own, because the tools run side by side. */
const SITE = path.join(ROOT, `build/site-${process.pid}`);
const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.webmanifest': 'application/manifest+json',
	'.jpg': 'image/jpeg',
	'.png': 'image/png',
	'.webp': 'image/webp',
	'.svg': 'image/svg+xml',
	'.woff2': 'font/woff2',
	'.m4a': 'audio/mp4',
	'.wav': 'audio/wav',
	'.glb': 'model/gltf-binary',
};

export async function openSite() {
	process.on('exit', () => fs.rmSync(SITE, { recursive: true, force: true }));
	await build({ root: ROOT, logLevel: 'warn', build: { outDir: SITE } });
	const api = listener(boards(new MemoryStore({ patient: true })));
	const server = http.createServer((request, response) => {
		if (request.url.startsWith('/api/')) return api(request, response);
		const name = decodeURIComponent(new URL(request.url, 'http://x').pathname);
		// there is no server behind the boards here: answer as a host does that only has files
		if (name.startsWith('/api/')) return response.writeHead(200, { 'content-type': TYPES['.html'] }).end();
		const file = path.join(SITE, name === '/' ? 'index.html' : name);
		if (!file.startsWith(SITE) || !fs.existsSync(file)) return response.writeHead(404).end();
		response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
		fs.createReadStream(file).pipe(response);
	});
	await new Promise(r => server.listen(0, '127.0.0.1', r));
	return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}
