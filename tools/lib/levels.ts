// The autopilot plays levels: node tools/lib/levels.ts [--record] [3 8 ...]. tools/check runs this.
import fs from 'node:fs';
import path from 'node:path';
import { Film } from '../../src/game/film.ts';
import { LEVELS, type LevelInfo, levelId } from '../../src/levels/index.ts';
import { autoplay } from '../../src/sim/autoplay.ts';
import { silent } from '../../src/sim/host.ts';
import { v3 } from '../../src/sim/math.ts';
import { FLOATS, Run } from '../../src/sim/run.ts';
import { Session } from '../../src/sim/session.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const record = process.argv.includes('--record');
const asked = process.argv.slice(2).filter(a => /^\d+$/.test(a));
const numbers = asked.length ? asked.map(Number) : LEVELS.map((_, i) => i + 1);
let failed = false;

function fail(...lines: string[]) {
	failed = true;
	for (const l of lines) console.log('    -> ' + l);
}

function line(n: number, ok: boolean, time: number, note: string) {
	const name = `LEVEL ${String(n).padEnd(2)} ${LEVELS[n - 1].name.padEnd(8)}`;
	console.log(`${name} ${ok ? 'ok  ' : 'FAIL'} ${time.toFixed(2).padStart(6)} s  ${note}`.trimEnd());
}

/** Runs repeat exactly, so a different one means that the level or the movement changed. */
function sameRun(a: Float32Array, b: Float32Array): boolean {
	if (a.length !== b.length) return false;
	return a.every((x, i) => i % FLOATS > 2 || Math.abs(x - b[i]) < 0.001);
}

/** Under the middle of the runner and around it, for standing with one foot over an edge. */
const FEET = [v3(), v3(0.3), v3(-0.3), v3(0, 0, 0.3), v3(0, 0, -0.3)];

/** A film moves the level along with a recorded run. Does it ever show the runner on something that is not there? */
function checkFilm(info: LevelInfo, recording: ArrayLike<number>, what: string) {
	const session = new Session(info, silent);
	const run = new Run(recording);
	const film = new Film(session, run);
	const { player, space } = session.level;
	const dt = 1 / 60;
	let wrong = 0;
	let first = 0;
	for (let t = 0; t < run.length; t += dt) {
		film.follow(t, dt);
		const on = (f: typeof player.pos) =>
			space.ray(f.clone().add(player.pos).add(v3(0, 0.5)), f.clone().add(player.pos).add(v3(0, -0.6)));
		if (!player.onFloor || FEET.some(on)) continue;
		wrong += dt;
		first ||= t;
	}
	// a fall leaves a frame between two places, and that is fine
	if (wrong > 0.15)
		fail(`the film of ${what} shows the runner on nothing for ${wrong.toFixed(2)} s, first at ${first.toFixed(1)} s`);
}

/** World time stands still while you are dead. A hazard that lies over a checkpoint then would kill you for ever. */
function checkSpawns(info: LevelInfo) {
	const session = new Session(info, silent);
	const { level } = session;
	if (!level.things.some(t => t.kind === 'hazard')) return;
	let died = false;
	level.onDied = () => (died = true);
	for (const { pos, yaw } of [level.start, ...level.things.filter(t => t.kind === 'check')]) {
		for (let time = 0; time < 40; time += 0.05) {
			level.spawn = { pos, yaw };
			level.clock.time = time;
			session.respawn();
			died = false;
			for (let i = 0; i < 4; i++) session.step();
			if (!died) continue;
			fail(
				`the checkpoint at f ${(-pos.z).toFixed(1)} is deadly at world time ${time.toFixed(2)}: a hazard reaches it`,
			);
			break;
		}
	}
}

for (const n of numbers) {
	const info = LEVELS[n - 1];
	if (!info) {
		fail(`there is no level ${n}`);
		continue;
	}
	const log = path.join(ROOT, `build/check/${n}.log`);
	fs.mkdirSync(path.dirname(log), { recursive: true });
	const session = new Session(info, silent);
	const run = autoplay(info, false, session);
	fs.writeFileSync(log, run.log.join('\n') + '\n');
	const clean = run.won && run.fails === 0;
	line(n, run.won, run.time, run.fails ? `accidental deaths: ${run.fails}` : '');
	if (!clean) {
		fail(run.won ? 'it died on the way' : 'it never got to the exit', `the end of build/check/${n}.log:`);
		console.log(run.log.slice(-14).join('\n'));
		continue;
	}
	const file = path.join(ROOT, `public/ghosts/${levelId(n - 1)}.run`);
	if (record) {
		checkFilm(info, run.recording, 'this run');
		fs.writeFileSync(file, new Uint8Array(run.recording.buffer));
		console.log('    -> saved as its ghost');
	} else if (!fs.existsSync(file)) {
		fail(`new, and has no ghost yet:  tools/check ${n} --record`);
	} else {
		const bytes = fs.readFileSync(file);
		const kept = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
		if (!sameRun(run.recording, kept)) {
			fail(`CHANGED: no longer the run its ghost has. If you meant that:  tools/check ${n} --record`);
		} else checkFilm(info, kept, 'its ghost');
	}

	checkSpawns(info);
	session.restart();
	if (!sameRun(autoplay(info, false, session).recording, run.recording)) {
		fail('starting over is not the same as starting: something keeps its state. Give it a rewind()');
	}
	const falls = autoplay(info, true);
	fs.appendFileSync(log, '\nWITH FALLS\n' + falls.log.join('\n') + '\n');
	const note = `with a fall at every checkpoint${falls.fails ? `  accidental deaths: ${falls.fails}` : ''}`;
	line(n, falls.won, falls.time, note);
	if (!falls.won) {
		fail(`the end of build/check/${n}.log:`);
		console.log(falls.log.slice(-14).join('\n'));
	} else checkFilm(info, falls.recording, 'a run with falls');
}
process.exit(failed ? 1 : 0);
