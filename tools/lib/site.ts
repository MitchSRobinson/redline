// Builds the game and serves the result on a free port of this machine, with boards of its own that start empty.
// node tools/lib/site.ts <folder> only builds, for several tools that then share it: REDLINE_DIST=<folder>. With --accounts
// it is a game that offers to sign in: REDLINE_DIST_ACCOUNTS=<folder>.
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
 * `readable` keeps the names of functions, for a profile. `accounts` is for pages that offer to sign in, which is decided
 * when they are made.
 */
export function build(folder: string, { alone = false, readable = false, accounts = false } = {}) {
	const { status, stdout, stderr } = spawnSync(
		process.execPath,
		[NEXT, 'build', ...(readable ? ['--no-mangling'] : [])],
		{
			cwd: ROOT,
			env: env({ ...NOBODY, REDLINE_DIST: folder, REDLINE_ALONE: alone ? '1' : '', ...(accounts && SIGN_IN) }),
			encoding: 'utf8',
		},
	);
	if (status !== 0) throw new Error(`the game does not build:\n${stdout}${stderr}`);
}

/** For a server whose boards in memory are to have shared runs from the start: see there. */
const SHARED = ['--import', path.join(import.meta.dirname, 'shared.ts')];

/** For a server on which people can sign in, with a Google that is only pretended: see there. */
const GOOGLE = ['--import', path.join(import.meta.dirname, 'google.ts')];
/** What a server has in its environment then. */
export const SIGN_IN = { GOOGLE_ID: 'pretend.apps.googleusercontent.com', GOOGLE_SECRET: 'pretend-google-secret' };
/** Whatever client at Google this machine knows of, no tool may use it. */
const NOBODY = { GOOGLE_ID: '', GOOGLE_SECRET: '' };

/**
 * Serve what is in a folder. `boards` is "memory", or nothing for a server that has none. `accounts` has people sign in
 * there.
 */
export const serve = (folder: string, boards: Boards = 'memory', { accounts = false } = {}) =>
	start([...(boards ? SHARED : []), ...(accounts ? GOOGLE : []), ...SERVE], ROOT, {
		REDLINE_DIST: folder,
		REDLINE_BOARDS: boards,
		...(accounts && SIGN_IN),
	});
type Boards = 'memory' | '';
const SERVE = [NEXT, 'start', '-H', '127.0.0.1', '-p', '0'];

/** The same with many more on its boards: see crowd.ts. */
export const serveCrowd = (folder: string) =>
	start(['--import', path.join(import.meta.dirname, 'crowd.ts'), ...SERVE], ROOT, {
		REDLINE_DIST: folder,
		REDLINE_BOARDS: 'memory',
	});

/** The same with the database of postgres.ts behind it, at this address. */
export const serveWith = (folder: string, database: string, { accounts = false } = {}) =>
	start(['--import', path.join(import.meta.dirname, 'postgres.ts'), ...(accounts ? GOOGLE : []), ...SERVE], ROOT, {
		REDLINE_DIST: folder,
		REDLINE_BOARDS: '',
		DATABASE_URL: database,
		...(accounts && SIGN_IN),
	});

/** The same far from the project and its node_modules, as it will be up there: what was left behind is missing now. */
export function serveAlone(folder: string, boards: Boards = 'memory', more: Record<string, string> = {}) {
	const away = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-'));
	process.on('exit', () => fs.rmSync(away, { recursive: true, force: true }));
	fs.cpSync(path.join(ROOT, folder, 'standalone'), away, { recursive: true, verbatimSymlinks: true });
	fs.cpSync(path.join(ROOT, folder, 'static'), path.join(away, folder, 'static'), { recursive: true });
	const args = [...(boards ? SHARED : []), 'server.js'];
	return start(args, away, { HOSTNAME: '127.0.0.1', PORT: '0', REDLINE_BOARDS: boards, ...more });
}

/** Resolves when the server answers. */
async function start(args: string[], cwd: string, more: Record<string, string>) {
	// nor any database that it knows of
	const server = spawn(process.execPath, args, {
		cwd,
		env: env({ DATABASE_URL: '', ...NOBODY, ...more }),
	});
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
	return {
		url,
		/** At once: if the next server gets the same port, nobody may still be talking to this one. */
		close: () => void server.kill('SIGKILL'),
		/** Half of nine days pass there: see postgres.ts. */
		later: () => server.kill('SIGUSR2'),
	};
}

/** Where the game is built as it is now. The tools run side by side, so each builds its own, unless there is one for all. */
export function built({ readable = false, accounts = false } = {}): string {
	const shared = !readable && process.env[accounts ? 'REDLINE_DIST_ACCOUNTS' : 'REDLINE_DIST'];
	if (shared) return shared;
	const own = `build/site-${process.pid}${accounts ? '-accounts' : ''}`;
	if (fs.existsSync(path.join(ROOT, own))) return own;
	process.on('exit', () => fs.rmSync(path.join(ROOT, own), { recursive: true, force: true }));
	build(own, { readable, accounts });
	return own;
}

/** The same where people can sign in, at the pretend Google of google.ts. */
export const openSiteWithAccounts = () => serve(built({ accounts: true }), 'memory', { accounts: true });

/** Serve the game as it is now. */
export const openSite = async (how?: { readable?: boolean }) => serve(built(how));

if (import.meta.main) {
	try {
		build(process.argv[2], { accounts: process.argv.includes('--accounts') });
	} catch (e) {
		console.log(e instanceof Error ? e.message : e);
		process.exit(1);
	}
}
