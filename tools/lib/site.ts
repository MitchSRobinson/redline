// Builds the game and serves the result on a free port of this machine, with boards of its own that start empty.
// node tools/lib/site.ts <folder> only builds, for several tools that then share it: REDLINE_DIST=<folder>.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../..');
const NEXT = path.join(ROOT, 'node_modules/next/dist/bin/next');
const env = (more: Record<string, string>): NodeJS.ProcessEnv => {
	return { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', ...more };
};

/**
 * Build the game into a folder inside the project. `alone` also sets apart what the server needs: see serveAlone().
 * `readable` keeps the names of functions, for a profile.
 */
export function build(folder: string, { alone = false, readable = false } = {}) {
	const { status, stdout, stderr } = spawnSync(
		process.execPath,
		[NEXT, 'build', ...(readable ? ['--no-mangling'] : [])],
		{
			cwd: ROOT,
			env: env({ REDLINE_DIST: folder, REDLINE_ALONE: alone ? '1' : '' }),
			encoding: 'utf8',
		},
	);
	if (status !== 0) throw new Error(`the game does not build:\n${stdout}${stderr}`);
}

/** Serve what is in a folder. `boards` is "memory", or nothing for a server that has none. */
export const serve = (folder: string, boards = 'memory') =>
	start([NEXT, 'start', '-H', '127.0.0.1', '-p', '0'], ROOT, { REDLINE_DIST: folder, REDLINE_BOARDS: boards });

/** The same far from the project and its node_modules, as it will be up there: what was left behind is missing now. */
export function serveAlone(folder: string, boards = 'memory') {
	const away = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-'));
	process.on('exit', () => fs.rmSync(away, { recursive: true, force: true }));
	fs.cpSync(path.join(ROOT, folder, 'standalone'), away, { recursive: true, verbatimSymlinks: true });
	fs.cpSync(path.join(ROOT, folder, 'static'), path.join(away, folder, 'static'), { recursive: true });
	return start(['server.js'], away, { HOSTNAME: '127.0.0.1', PORT: '0', REDLINE_BOARDS: boards });
}

/** Resolves when the server answers. */
async function start(args: string[], cwd: string, more: Record<string, string>) {
	// whatever database this machine knows of, no tool may touch it
	const server = spawn(process.execPath, args, { cwd, env: env({ ...more, DATABASE_URL: '' }) });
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

/**
 * Serve the game as it is now. The tools run side by side, so each builds its own, unless one was built for all of them.
 * That one is not `readable`.
 */
export async function openSite({ readable = false } = {}) {
	const shared = !readable && process.env.REDLINE_DIST;
	if (shared) return serve(shared);
	const own = `build/site-${process.pid}`;
	process.on('exit', () => fs.rmSync(path.join(ROOT, own), { recursive: true, force: true }));
	build(own, { readable });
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
