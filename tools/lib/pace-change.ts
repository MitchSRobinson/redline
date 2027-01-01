import { clamp, hypot, lerp } from '../../src/sim/math.ts';
import { type Attempt, type Point, type Route, placeAt } from './pace-run.ts';

/** The ways tools/pace changes a route in the hope that it gets faster. */

/** A route that has been run, so that it is known where the runner was at each of its points. */
export interface Known {
	route: Route;
	attempt: Attempt;
}

type Random = () => number;

const copy = ({ look, points }: Route): Route => ({ look, points: points.map(p => ({ ...p })) });
const index = (random: Random, length: number) => Math.floor(random() * length);

/** Metres to try: mostly small steps, now and then a big one. Either way. */
const metres = (random: Random) => 4 * random() ** 3 * (random() < 0.5 ? -1 : 1);

/** Which way the route goes at a point. */
function heading(points: readonly Point[], i: number): { x: number; z: number } {
	const a = points[Math.max(i - 1, 0)];
	const b = points[Math.min(i + 1, points.length - 1)];
	const l = hypot(b.x - a.x, b.z - a.z) || 1;
	return { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
}

/** Move the points from i to j along the route, and across it. */
function shift(points: Point[], i: number, j: number, on: number, aside: number) {
	const h = heading(points, i);
	for (const p of points.slice(i, j + 1)) {
		p.x += h.x * on - h.z * aside;
		p.z += h.z * on + h.x * aside;
	}
}

/** Somewhere the runner was between two points. With `back`, that many seconds before the later one. */
function between({ route, attempt }: Known, i: number, random: Random, back?: number): Point {
	const from = attempt.when[i - 1] ?? 0;
	const to = attempt.when[i] ?? attempt.time;
	const time = back === undefined ? lerp(from, to, random()) : Math.max(to - back, lerp(from, to, 0.1));
	return { ...route.points[i], ...placeAt(attempt, time), act: 'go', hold: 0.7 };
}

/** One change, at one of the points `from` to `to`. The first point is where the run starts, and stays. */
function change(known: Known, route: Route, random: Random, from: number, to: number) {
	const { points } = route;
	const i = Math.min(from + index(random, to - from + 1), points.length - 1);
	const p = points[i];
	const dice = random();
	if (dice < 0.42) {
		const both = random() < 0.3;
		const along = both || random() < 0.5;
		shift(points, i, i, along ? metres(random) : 0, both || !along ? metres(random) : 0);
	} else if (dice < 0.52) {
		// a stretch of it at once
		shift(points, i, i + 1 + index(random, 3), metres(random), metres(random));
	} else if (dice < 0.62) {
		const jumps = points.filter((q, k) => k >= from && k <= to && q.act === 'jump');
		if (jumps.length) jumps[index(random, jumps.length)].hold = random() < 0.3 ? 0.7 : 0.03 + 0.67 * random();
	} else if (dice < 0.7) {
		points.splice(i, 1);
	} else if (dice < 0.74) {
		// a corner rounded off
		const [a, b] = [points[i - 1], points[Math.min(i + 1, points.length - 1)]];
		const by = random() * 0.6;
		p.x = lerp(p.x, (a.x + b.x) / 2, by);
		p.z = lerp(p.z, (a.z + b.z) / 2, by);
	} else if (dice < 0.77 && from === 1) {
		route.look = clamp(random() < 0.3 ? 0 : route.look + metres(random), 0, 8);
	} else if (dice < 0.8) {
		p.act = (['go', 'jump', 'crouch', 'stand'] as const)[index(random, 4)];
	} else insert(known, route, i, random);
}

/** Something new between two points, where the runner has been: `known` must be a run of this same route. */
function insert(known: Known, { points }: Route, i: number, random: Random) {
	if (points.length !== known.route.points.length) return;
	const dice = random();
	if (dice < 0.15) {
		const p = between(known, i, random);
		points.splice(i, 0, p);
		shift(points, i, i, 0, metres(random));
	} else if (dice < 0.35) {
		// a jump: into the air, off a wall, or right before a block, which makes a perfect vault
		const p = between(known, i, random);
		points.splice(i, 0, { ...p, act: 'jump', hold: random() < 0.5 ? 0.7 : 0.05 + 0.6 * random() });
	} else if (dice < 0.75) {
		// a slide just before a jump, which then goes further and faster
		const next = points.findIndex((q, k) => k >= i && q.act === 'jump');
		if (next > 0) points.splice(next, 0, { ...between(known, next, random, 0.1 + 0.4 * random()), act: 'crouch' });
	} else {
		// a slide and a jump out of it, or a slide by itself
		const a = between(known, i, random);
		const h = heading(points, i);
		const l = 1.2 + 4 * random();
		const b: Point = { ...a, x: a.x + h.x * l, z: a.z + h.z * l, act: random() < 0.75 ? 'jump' : 'stand' };
		points.splice(i, 0, { ...a, act: 'crouch' }, b);
	}
}

/** The start of one route and the end of another, joined where both have been. */
export function cross(a: Known, b: Known, random: Random): Route {
	const i = 1 + index(random, a.route.points.length - 1);
	const at = placeAt(a.attempt, a.attempt.when[i] ?? a.attempt.time);
	let next = b.route.points.length - 1;
	let least = Infinity;
	for (let k = 1; k < b.route.points.length; k++) {
		const p = placeAt(b.attempt, b.attempt.when[k] ?? b.attempt.time);
		const d = hypot(p.x - at.x, p.z - at.z);
		if (d < least) [least, next] = [d, k];
	}
	const [start, end] = random() < 0.5 ? [i + 1, next + 1] : [i, next];
	const route = {
		look: random() < 0.5 ? a.route.look : b.route.look,
		points: [...a.route.points.slice(0, start), ...b.route.points.slice(end)],
	};
	return copy(route);
}

/** The route with a change or two, all of them at the points `from` to `to`. */
export function changed(known: Known, random: Random, from: number, to: number): Route {
	const route = copy(known.route);
	from = Math.max(from, 1);
	do change(known, route, random, from, Math.max(from, to));
	while (random() < 0.35);
	return route;
}
