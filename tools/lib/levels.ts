// The autopilot plays levels: node tools/lib/levels.ts [--record] [3 wire ...]. tools/check runs this.
import fs from 'node:fs';
import path from 'node:path';
import { Film } from '../../src/game/film.ts';
import { LEVELS, type LevelInfo, chosen } from '../../src/levels/index.ts';
import { TIMES } from '../../src/levels/times.ts';
import { type Outcome, autoplay } from '../../src/sim/autoplay.ts';
import { LevelBuilder } from '../../src/sim/builder.ts';
import { silent } from '../../src/sim/host.ts';
import { v3 } from '../../src/sim/math.ts';
import { FLOATS, Run } from '../../src/sim/run.ts';
import { Session } from '../../src/sim/session.ts';
import { type Played, playTape, revOf } from '../../src/sim/verify.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const record = process.argv.includes('--record');
const levels = chosen(process.argv.slice(2));
/** How much faster than the clean run the fastest one should be, as a share, for a level to have something to find. */
const WORTH = 0.03;
let failed = false;

function fail(...lines: string[]) {
	failed = true;
	for (const l of lines) console.log('    -> ' + l);
}

function line(i: number, ok: boolean, time: number, note: string) {
	const name = `LEVEL ${String(i + 1).padEnd(2)} ${LEVELS[i].name.padEnd(9)}`;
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
			level.ticks = 1;
			session.level.player.inMove.y = 0;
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

const text = (o: Outcome) => o.log.slice(-14).join('\n');
const file = (...parts: string[]) => path.join(ROOT, ...parts);
const floats = (from: string) => {
	const bytes = fs.readFileSync(from);
	return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
};
const inside = (o: Outcome | Played) => ({ ms: o.ms, checks: o.checks });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Looking up or down changes nothing about a run, so it is not on the tape. */
const noPitch = (r: Float32Array) => [...r].filter((_, i) => i % FLOATS !== 4);

/** A tape must give the same run again on a new copy of the level: that is how the server judges it. */
function checkTape(info: LevelInfo, run: Outcome, what: string) {
	const again = playTape(info, run.tape);
	if (!again) fail(`the tape of ${what} does not get to the exit when it is played again`);
	else if (again.ms !== run.ms) fail(`the tape of ${what} gives ${again.ms} ms, and it took ${run.ms}`);
	else if (!same(noPitch(new Float32Array(again.recording)), noPitch(run.recording)))
		fail(`the tape of ${what} takes as long, but gives another run`);
}

/**
 * The fastest run we know of, as a tape in tools/red: the best of the one there, which may be from tools/pace, the
 * autopilot's red route, and the clean run.
 */
function fastest(info: LevelInfo, clean: Outcome): { tape: Uint8Array; played: Played } {
	const kept = file('tools/red', `${info.id}.tape`);
	const tapes = [clean.tape];
	const red = autoplay(info, false, new Session(info, silent, { red: true }));
	if (red.won && !red.fails) tapes.push(red.tape);
	else fail('the red route does not get to the exit:', text(red));
	if (fs.existsSync(kept)) tapes.push(new Uint8Array(fs.readFileSync(kept)));
	return tapes
		.map(tape => ({ tape, played: playTape(info, tape)! }))
		.filter(t => t.played)
		.sort((a, b) => a.played.ms - b.played.ms)[0];
}

/** Whichever way the autopilot goes, the level must be the same. */
function checkRoutes(info: LevelInfo) {
	const places = [false, true].map(red => {
		const b = new LevelBuilder(red);
		info.build(b);
		return JSON.stringify([b.solids, b.things, b.props, b.paint], (k, v) => (k === 'node' ? 0 : v));
	});
	if (places[0] !== places[1]) fail('the red route changes the level. Only go, jump, slide, ... may depend on b.red');
}

const times: Record<string, (typeof TIMES)[string]> = { ...TIMES };
for (const i of levels) {
	const info = LEVELS[i];
	const { id } = info;
	const log = file(`build/check/${id}.log`);
	fs.mkdirSync(path.dirname(log), { recursive: true });
	const session = new Session(info, silent);
	const run = autoplay(info, false, session);
	fs.writeFileSync(log, run.log.join('\n') + '\n');
	const clean = run.won && run.fails === 0;
	line(i, run.won, run.ms / 1000 || run.time, run.fails ? `accidental deaths: ${run.fails}` : '');
	if (!clean) {
		fail(run.won ? 'it died on the way' : 'it never got to the exit', `the end of build/check/${id}.log:`);
		console.log(text(run));
		continue;
	}
	const echo = file(`public/ghosts/${id}.run`);
	const red = file(`public/ghosts/${id}.red.run`);
	const rev = revOf(info);
	checkRoutes(info);
	checkTape(info, run, 'this run');
	if (record) {
		checkFilm(info, run.recording, 'this run');
		fs.writeFileSync(echo, new Uint8Array(run.recording.buffer));
		const best = fastest(info, run);
		fs.mkdirSync(file('tools/red'), { recursive: true });
		fs.writeFileSync(file('tools/red', `${id}.tape`), best.tape);
		fs.writeFileSync(red, new Uint8Array(new Float32Array(best.played.recording).buffer));
		times[id] = { rev, echo: inside(run), red: inside(best.played) };
		console.log(`    -> saved as its ghost. The fastest run we know of takes ${(best.played.ms / 1000).toFixed(3)} s`);
	} else if (!fs.existsSync(echo) || !TIMES[id]) {
		fail(`new, and has no ghost yet:  tools/check ${id} --record`);
	} else {
		const kept = floats(echo);
		const fast = playTape(info, new Uint8Array(fs.readFileSync(file('tools/red', `${id}.tape`))));
		if (TIMES[id].rev !== rev || !sameRun(run.recording, kept) || !same(TIMES[id].echo, inside(run))) {
			fail(`CHANGED: no longer the run its ghost has. If you meant that:  tools/check ${id} --record`);
		} else checkFilm(info, kept, 'its ghost');
		if (!fast) fail(`its fastest run no longer works. If you meant that:  tools/pace ${id}`);
		else if (!same(TIMES[id].red, inside(fast)))
			fail(`tools/red has another run than its ghost, as after tools/pace:  tools/check ${id} --record`);
		else checkFilm(info, floats(red), 'its fastest run');
	}
	const { [id]: t } = times;
	// no failure: a level may be fine without. But then the REDLINE medal is only a clean run
	if (t && t.red.ms > t.echo.ms * (1 - WORTH))
		console.log(`    -> nothing to find here: the fastest run saves less than ${WORTH * 100} %. Try  tools/pace ${id}`);

	checkSpawns(info);
	session.restart();
	const fresh = new Session(info, silent);
	const left = differences(fresh.level, session.level);
	if (left.length)
		fail(`starting over is not the same as starting: ${left.slice(0, 5).join(', ')}. Set it in rewind()`);
	const second = autoplay(info, false, session);
	if (second.ms !== run.ms || !same([...second.recording], [...run.recording]))
		fail('starting over does not give the same run: something keeps its state. Give it a rewind()');
	const falls = autoplay(info, true);
	fs.appendFileSync(log, '\nWITH FALLS\n' + falls.log.join('\n') + '\n');
	const note = `with a fall at every checkpoint${falls.fails ? `  accidental deaths: ${falls.fails}` : ''}`;
	line(i, falls.won, falls.ms / 1000 || falls.time, note);
	if (!falls.won) {
		fail(`the end of build/check/${id}.log:`);
		console.log(text(falls));
	} else {
		checkFilm(info, falls.recording, 'a run with falls');
		checkTape(info, falls, 'a run with falls');
	}
}
if (record) writeTimes();
process.exit(failed ? 1 : 0);

/** Which numbers and switches differ between two levels that should be in the same state? */
function differences(a: object, b: object): string[] {
	const found: string[] = [];
	const seen = new Set<object>();
	const look = (x: unknown, y: unknown, where: string) => {
		if (typeof x === 'number' || typeof x === 'boolean') {
			if (!Object.is(x, y) && x !== y) found.push(`${where} is ${String(y)}, not ${String(x)}`);
		} else if (x && typeof x === 'object' && y && typeof y === 'object' && !seen.has(x)) {
			seen.add(x);
			for (const k of Object.keys(x)) {
				// only for show, or what the player holds, which is noted afresh on every tick
				if (/^(host|onState|nag|hitPoint|hitVelocity|pitch|in(Move|Jump|JumpHeld|Crouch))$/.test(k)) continue;
				look((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${where}.${k}`);
			}
		} else if ((x === null) !== (y === null)) found.push(`${where} is ${y === null ? 'nothing' : 'still set'}`);
	};
	look(a, b, 'level');
	return found;
}

/** In the order of the levels, so that a change shows as one. */
function writeTimes() {
	const to = file('src/levels/times.ts');
	const source = fs.readFileSync(to, 'utf8');
	const start = source.indexOf('> = {') + 4;
	const rows = LEVELS.filter(l => times[l.id]).map(l => {
		const { rev, echo, red } = times[l.id];
		const say = (t: typeof echo) => `{ ms: ${t.ms}, checks: [${t.checks.join(', ')}] }`;
		return `\t${l.id}: { rev: '${rev}', echo: ${say(echo)}, red: ${say(red)} },\n`;
	});
	fs.writeFileSync(to, `${source.slice(0, start)}{\n${rows.join('')}};\n`);
}
