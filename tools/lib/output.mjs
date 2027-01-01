// Builds what tools/deploy publishes, and what Vercel publishes after a push (vercel.json): the game, and the server as one function, in the shape Vercel takes as it is
// (its Build Output API, version 3). Then asks the finished function something, to see that nothing is missing in it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'vite';

const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(ROOT, process.env.VERCEL ? '.vercel/output' : 'build/deploy/.vercel/output');
const FUNCTION = path.join(OUT, 'functions/api.func');
const write = (file, what) => fs.writeFileSync(path.join(OUT, file), JSON.stringify(what, null, '\t'));

fs.rmSync(OUT, { recursive: true, force: true });
await build({ root: ROOT, logLevel: 'warn', build: { outDir: path.join(OUT, 'static') } });
await build({
	root: ROOT,
	configFile: false,
	publicDir: false,
	logLevel: 'warn',
	// all in one file: there are no node_modules up there
	ssr: { noExternal: true },
	build: {
		ssr: 'server/vercel.ts',
		outDir: FUNCTION,
		target: 'node24',
		minify: false,
		rolldownOptions: { output: { entryFileNames: 'index.mjs', codeSplitting: false } },
	},
});
write('functions/api.func/.vc-config.json', {
	runtime: 'nodejs24.x',
	handler: 'index.mjs',
	launcherType: 'Nodejs',
	shouldAddHelpers: false,
	supportsResponseStreaming: true,
	maxDuration: 15,
	// London, next to the database (README.md): the two move together
	regions: ['lhr1'],
});
write('config.json', {
	version: 3,
	routes: [
		// these have a hash in their names
		{
			src: '^/assets/.*$',
			headers: { 'cache-control': 'public, max-age=31536000, immutable' },
			continue: true,
		},
		{ handle: 'filesystem' },
		{ src: '^/api/.*$', dest: '/api' },
		{ src: '^/.*$', status: 404, headers: { 'cache-control': 'no-store' } },
	],
});

/** Runs far from node_modules, as it will up there: the launcher calls what the file exports for every request. */
const TRY = `
	const http = require('node:http');
	import(process.argv[1]).then(({ default: answer }) => {
		const server = http.createServer(answer).listen(0, '127.0.0.1', async () => {
			const a = await fetch('http://127.0.0.1:' + server.address().port + '/api/board?b=run&rev=x');
			console.log(a.status, a.headers.get('content-type'), await a.text());
			process.exit(0);
		});
	});`;
const away = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-'));
fs.cpSync(FUNCTION, away, { recursive: true });
const tried = spawnSync(process.execPath, ['-e', TRY, path.join(away, 'index.mjs')], {
	cwd: away,
	env: { PATH: process.env.PATH },
	encoding: 'utf8',
	timeout: 20_000,
});
fs.rmSync(away, { recursive: true, force: true });
// without a database it says so
if (tried.stdout.trim() !== '503 application/json; charset=utf-8 {"error":"off"}') {
	console.log(`THE SERVER DOES NOT ANSWER as it should: ${tried.stdout}${tried.stderr}`);
	process.exit(1);
}
const kb = Math.round(fs.statSync(path.join(FUNCTION, 'index.mjs')).size / 1024);
console.log(`BUILT ${path.relative(ROOT, OUT)}, the server (${kb} KB) answers`);
