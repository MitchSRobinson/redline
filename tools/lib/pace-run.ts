import type { LevelInfo } from '../../src/levels/index.ts';
import { Bot, type Step } from '../../src/sim/bot.ts';
import type { Act } from '../../src/sim/builder.ts';
import { silent } from '../../src/sim/host.ts';
import { TAU, cos, hypot, lerp, seeded, sin, v3 } from '../../src/sim/math.ts';
import { TICK } from '../../src/sim/player.ts';
import { FLOATS, SAMPLE_HZ } from '../../src/sim/run.ts';
import { Session } from '../../src/sim/session.ts';

/** How tools/pace runs a route. */

/** A point of a route in the world. Plain numbers, so that threads can hand them to each other. */
export interface Point {
	x: number;
	z: number;
	act: Act;
	/** Seconds that jump is held. */
	hold: number;
}

export interface Route {
	/** See Manner in bot.ts. */
	look: number;
	points: Point[];
}

/** Somewhere on the way to the exit, for finding out how fast the runner can get that far. */
export interface Goal {
	x: number;
	z: number;
	/** Which way the clean run goes there. */
	towards: { x: number; z: number };
}

/** A run of a route that got to the exit, or to a goal before it. */
export interface Attempt {
	/** The official time. At a goal: the time so far, with something off for being fast there. */
	ms: number;
	/** Seconds it took. */
	time: number;
	/** When it got to each point of the route, in seconds. */
	when: number[];
	/** Where it went, FLOATS numbers per sample: see Run. */
	recording: number[];
}

/** How unsteady people are: seconds that a press comes early or late, metres that a line is off. */
const PRESS = 0.025;
const LINE = 0.25;
/** Points this close together are off by the same amount, because nobody runs with a kink in their line. */
const TOGETHER = 4;
/** What a metre per second is worth at a goal, milliseconds: about what it saves before it has faded. */
const SPEED = 60;
/** Metres from the clean line at which a goal still counts as reached. */
const WIDE = 10;
/** No run takes longer, milliseconds. */
export const LONGEST = 120000;

export const openLevel = (info: LevelInfo, red = false) => new Session(info, silent, { red });

/** The route in the level file. */
export function routeOf(session: Session): Route {
	const points = session.level.nodes.map(({ p, act }) => ({ x: p.x, z: p.z, act, hold: 0.7 }));
	return { look: 0, points };
}

/** The route as somebody unsteady would run it, always the same for the same seed. With seed 0 it is as it is. */
export function steps({ points }: Route, seed: number): Step[] {
	const random = seeded(seed);
	const amiss = () => (seed ? 2 * random() - 1 : 0);
	let dx = 0;
	let dz = 0;
	return points.map(({ x, z, act, hold }, i) => {
		const last = points[i - 1];
		if (last && seed && hypot(x - last.x, z - last.z) > TOGETHER) {
			const way = random() * TAU;
			const off = LINE * Math.sqrt(random());
			dx = off * cos(way);
			dz = off * sin(way);
		}
		const how = act === 'jump' ? `, held ${hold.toFixed(2)} s` : '';
		const step: Step = { p: v3(x + dx, 0, z + dz), act, code: `${act}(${x.toFixed(1)}, f${(-z).toFixed(1)}${how})` };
		if (act === 'jump') step.hold = hold + PRESS * amiss();
		if (act !== 'go') step.late = PRESS * amiss();
		return step;
	});
}

/** The state of a run at one moment, to go on from it again and again. */
interface Saved {
	back: () => void;
	when: number[];
	ticks: number;
}

/**
 * Runs routes that are all the same up to a point. How each unsteady run gets to that point is worked out once and
 * kept, which saves most of the work when only the end of a route is being changed.
 */
export class Runner {
	readonly session: Session;
	/** The first point that may differ. */
	readonly from: number;
	private readonly bot: Bot;
	private readonly earlier: Runner | null;
	/** Ready to start, for the first runner of a level. */
	private readonly ready: Saved | null = null;
	/** By seed. 'fell' if it does not even get that far. */
	private readonly saved = new Map<number, Saved | 'fell'>();

	constructor(session: Session, from = 0, earlier: Runner | null = null) {
		this.session = session;
		this.from = from;
		this.earlier = earlier;
		if (earlier) {
			this.bot = earlier.bot;
			return;
		}
		session.restart();
		this.bot = new Bot(session);
		this.ready = { back: saver(this.bot, session), when: [0], ticks: 0 };
	}

	/** A runner for changes from a later point on. `route` must be one that this one may run. */
	after(from: number, route: Route, seeds: readonly number[]): Runner {
		if (from <= this.from) return this;
		const next = new Runner(this.session, from, this);
		for (const seed of [0, ...seeds]) next.start(route, seed);
		return next;
	}

	/** Run a route. If it does not get there within `most` milliseconds it is slow. */
	run(route: Route, seed = 0, most = LONGEST, goal?: Goal): Attempt | 'fell' | 'slow' {
		const begin = this.start(route, seed);
		if (begin === 'fell') return begin;
		return this.go(begin, most, goal);
	}

	/** Go to where the routes part, or back to it. */
	private start(route: Route, seed: number): Saved | 'fell' {
		const { bot, from, earlier, saved } = this;
		const manner = { route: steps(route, seed), look: route.look };
		let save = this.ready ?? saved.get(seed);
		if (save) {
			if (save !== 'fell') save.back();
			bot.follow(manner);
			return save;
		}
		save = earlier!.start(route, seed);
		// the autopilot looks one point further than the one it is on the way to, on the tick it gets there too
		if (save !== 'fell') save = this.go(save, LONGEST, undefined, from - 2);
		saved.set(seed, save);
		return save;
	}

	private go(begin: Saved, most: number, goal: Goal | undefined, until: number): Saved | 'fell';
	private go(begin: Saved, most: number, goal?: Goal): Attempt | 'fell' | 'slow';
	private go(begin: Saved, most: number, goal?: Goal, until = Infinity): Saved | Attempt | 'fell' | 'slow' {
		const { session, bot } = this;
		const { level, recording } = session;
		const { pos } = level.player;
		const when = [...begin.when];
		const last = (most + (goal ? SPEED * 20 : 0)) / 1000 / TICK + 1;
		// counted here, because the level's own clock waits for the first step, and a bad route may never take it
		for (let ticks = begin.ticks; !level.over; ticks++) {
			if (bot.node >= until) return { back: saver(bot, session), when, ticks };
			if (ticks > last) return until < Infinity ? 'fell' : 'slow';
			bot.tick(TICK);
			session.step();
			if (level.deaths || bot.gaveUp) return 'fell';
			while (when.length < bot.node) when.push(level.time);
			if (!goal || hypot(pos.x - goal.x, pos.z - goal.z) > WIDE) continue;
			if ((pos.x - goal.x) * goal.towards.x + (pos.z - goal.z) * goal.towards.z < 0) continue;
			const ms = level.time * 1000 - SPEED * level.player.speed;
			return { ms, time: level.time, when, recording };
		}
		return until < Infinity ? 'fell' : { ms: level.ms, time: level.time, when, recording };
	}

	/** What the autopilot did last. */
	get log(): readonly string[] {
		return this.bot.log;
	}
}

/** Never changes during a run, or is no part of it. */
const STILL = new Set(['solids', 'props', 'paint', 'nodes', 'look', 'host', 'fallenAt', 'did']);

/**
 * Remember everything about a run in progress: each number and switch of the autopilot, the session and its level, down
 * to the last vector. Call what it returns to have it all back. Takes about as long as fifty ticks.
 */
function saver(bot: Bot, session: Session): () => void {
	type Part = Record<string, unknown>;
	const parts: { part: Part; keys: string[]; values: unknown[] }[] = [];
	const lists: { list: unknown[]; values: unknown[] }[] = [];
	const seen = new Set<unknown>([undefined, null]);
	const open: unknown[] = [bot];
	const later = (v: unknown) => {
		if (typeof v !== 'object' || seen.has(v)) return;
		seen.add(v);
		open.push(v);
	};
	for (const { body } of session.level.solids) seen.add(body);
	for (let next; (next = open.pop());) {
		if (Array.isArray(next)) {
			lists.push({ list: next, values: [...next] });
			// all numbers, if the first one is
			if (typeof next[0] === 'object') next.forEach(later);
			continue;
		}
		const part = next as Part;
		const keys = Object.keys(part).filter(k => !STILL.has(k));
		parts.push({ part, keys, values: keys.map(k => part[k]) });
		for (const k of keys) later(part[k]);
	}
	return () => {
		for (const { part, keys, values } of parts) for (let i = 0; i < keys.length; i++) part[keys[i]] = values[i];
		for (const { list, values } of lists) {
			list.length = values.length;
			for (let i = 0; i < values.length; i++) list[i] = values[i];
		}
	};
}

/** Goals along a run, one for each second of it but the last. */
export const goalsAlong = (attempt: Attempt): Goal[] =>
	Array.from({ length: Math.floor(attempt.time) - 1 }, (_, i) => {
		const at = placeAt(attempt, i + 1);
		const on = placeAt(attempt, i + 1.1);
		return { ...at, towards: { x: on.x - at.x, z: on.z - at.z } };
	});

/** Where the runner was, `time` seconds in. */
export function placeAt({ recording }: Attempt, time: number): { x: number; z: number } {
	const last = recording.length / FLOATS - 1;
	const f = Math.min(time * SAMPLE_HZ, last - 0.001);
	const i = Math.floor(f);
	const at = (k: number) => lerp(recording[i * FLOATS + k], recording[(i + 1) * FLOATS + k], f - i);
	return { x: at(0), z: at(2) };
}
