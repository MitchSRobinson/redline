// Builds the game and serves the result on a free port of this machine, with boards of its own that start empty.
// node tools/lib/site.ts <folder> only builds, for several tools that then share it: REDLINE_DIST=<folder>.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../..');
const NEXT = path.join(ROOT, 'node_modules/next/dist/bin/next');
const env = (more: Record<string, string>): NodeJS.ProcessEnv => {
	return { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', ...more };
};

/** Build the game into a folder inside the project. */
export function build(folder: string) {
	const { status, stdout, stderr } = spawnSync(process.execPath, [NEXT, 'build'], {
		cwd: ROOT,
		env: env({ REDLINE_DIST: folder }),
		encoding: 'utf8',
	});
	if (status !== 0) throw new Error(`the game does not build:\n${stdout}${stderr}`);
}

/** Serve what is in a folder. `boards` is "memory", or nothing for a server that has none. */
export async function serve(folder: string, boards = 'memory') {
	// whatever database this machine knows of, no tool may touch it
	const more = { REDLINE_DIST: folder, REDLINE_BOARDS: boards, DATABASE_URL: '' };
	const server = spawn(process.execPath, [NEXT, 'start', '-H', '127.0.0.1', '-p', '0'], { cwd: ROOT, env: env(more) });
	process.on('exit', () => server.kill('SIGKILL'));
	const url = await new Promise<string>((ok, no) => {
		let said = '';
		const listen = (data: Buffer) => {
			said += data;
			const [found] = said.match(/http:\/\/127\.0\.0\.1:\d+/) ?? [];
			if (found && said.includes('Ready')) ok(`${found}/`);
		};
		server.stdout.on('data', listen);
		server.stderr.on('data', listen);
		server.on('exit', () => no(new Error(`the server did not start:\n${said}`)));
	});
	return { url, close: () => server.kill() };
}

/** Serve the game as it is now. The tools run side by side, so each builds its own, unless one was built for all of them. */
export async function openSite() {
	const shared = process.env.REDLINE_DIST;
	if (shared) return serve(shared);
	const own = `build/site-${process.pid}`;
	process.on('exit', () => fs.rmSync(path.join(ROOT, own), { recursive: true, force: true }));
	build(own);
	return serve(own);
}

if (import.meta.main) {
	try {
		build(process.argv[2]);
	} catch (e) {
		console.log(e instanceof Error ? e.message : e);
		process.exit(1);
	}
}
