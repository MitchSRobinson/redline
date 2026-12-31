import type { Model } from './bake-model.ts';
import type { Box } from './bake-scene.ts';

/** Bundles of rays from one place, and quick ways to tell which of them may meet a box or a model. */

export type Vec = readonly number[];
export const dot = (a: Vec, b: Vec, i = 0) => a[0] * b[i] + a[1] * b[i + 1] + a[2] * b[i + 2];
/** A point in a box's own space. */
export function within({ pos, axes }: Box, p: Vec): number[] {
	const d = [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]];
	return [dot(d, axes, 0), dot(d, axes, 3), dot(d, axes, 6)];
}

/** Turning by this share of a circle again and again never repeats, and never leaves a gap. */
export const GOLDEN = (3 - Math.sqrt(5)) / 2;

/** n points spread evenly over a disc: the sunflower pattern. */
export const disc = (n: number) =>
	Array.from({ length: n }, (_, i) => {
		const r = Math.sqrt((i + 0.5) / n);
		const a = i * GOLDEN * 2 * Math.PI;
		return [r * Math.cos(a), r * Math.sin(a)];
	});

/** Directions are kept in groups of this many that go nearly the same way, so whole groups can be ruled out at once. */
export const GROUP = 16;

/** A cone around a group of directions. */
export interface Cone {
	axis: number[];
	/** Cosine and sine of half its angle. */
	cos: number;
	sin: number;
}

/** Sort points on a disc into compact groups. */
export function grouped(points: number[][]): number[][] {
	const strips = Math.round(Math.sqrt(points.length / GROUP));
	const size = Math.ceil(points.length / strips / GROUP) * GROUP;
	const byX = points.sort((a, b) => a[0] - b[0]);
	return Array.from({ length: strips }, (_, i) =>
		byX.slice(i * size, (i + 1) * size).sort((a, b) => a[1] - b[1]),
	).flat();
}

export function coneOf(directions: Vec[]): Cone {
	const sum = [0, 1, 2].map(k => directions.reduce((s, d) => s + d[k], 0));
	const axis = sum.map(c => c / Math.hypot(...sum));
	const cos = Math.min(1, ...directions.map(d => dot(d, axis) / Math.hypot(d[0], d[1], d[2])));
	return { axis, cos, sin: Math.sqrt(1 - cos * cos) };
}

/** Props further away than this many times their size are left out. */
const FAR = 20;

/** The cone in which a model is seen from o, or null if it is too far off to matter. */
export function sight(o: Vec, { centre, radius: r }: Model, slack = 0): Cone | null {
	const radius = r + slack;
	const axis = [centre[0] - o[0], centre[1] - o[1], centre[2] - o[2]];
	const far = Math.sqrt(dot(axis, axis));
	if (far > radius * FAR) return null;
	for (let k = 0; k < 3; k++) axis[k] /= far;
	const sin = Math.min(1, radius / far);
	return { axis, sin, cos: Math.sqrt(1 - sin * sin) };
}

export const overlap = (a: Cone, b: Cone) =>
	a.sin === 1 || b.sin === 1 || dot(a.axis, b.axis) > a.cos * b.cos - a.sin * b.sin;

/** A box as a bundle of directions meets it: per direction, where it goes in the box's own space, and its slabs. */
export interface Seen {
	box: Box;
	index: number;
	/** Nine numbers per direction: x, y, z; one over each; half the thickness of the box along each. */
	rays: Float64Array;
	/** Nine numbers per group: along each axis its common sign or 0, and the least and most of one over a direction. */
	groups: Float64Array;
}

export const seen = (box: Box, index: number, directions: Vec[]): Seen => {
	const rays = new Float64Array(directions.length * 9);
	directions.forEach((d, i) => {
		for (let k = 0; k < 3; k++) {
			let c = dot(d, box.axes, k * 3);
			if (Math.abs(c) < 1e-9) c = 1e-9;
			rays[i * 9 + k] = c;
			rays[i * 9 + 3 + k] = 1 / c;
			rays[i * 9 + 6 + k] = box.half[k] / Math.abs(c);
		}
	});
	const groups = new Float64Array(Math.ceil(directions.length / GROUP) * 9);
	for (let g = 0; g * 9 < groups.length; g++)
		for (let k = 0; k < 3; k++) {
			const own: number[] = [];
			for (let i = g * GROUP; i < Math.min(directions.length, (g + 1) * GROUP); i++) own.push(rays[i * 9 + 3 + k]);
			const sizes = own.map(Math.abs);
			groups[g * 9 + k] = own.every(c => c > 0) ? 1 : own.every(c => c < 0) ? -1 : 0;
			groups[g * 9 + 3 + k] = Math.min(...sizes);
			groups[g * 9 + 6 + k] = Math.max(...sizes);
		}
	return { box, index, rays, groups };
};

/** How far from `o`, in the box's own space, any direction of group g goes before it may meet the box. */
export function soonest({ box, groups }: Seen, g: number, o: Vec): number {
	let enter = 0;
	let leave = Infinity;
	for (let k = 0, i = g * 9; k < 3; k++, i++) {
		const sign = groups[i];
		const least = groups[i + 3];
		const most = groups[i + 6];
		const h = box.half[k];
		const to = sign ? -o[k] * sign : Math.abs(o[k]);
		const front = to - h;
		const back = to + h;
		if (sign) {
			enter = Math.max(enter, front * (front > 0 ? least : most));
			leave = Math.min(leave, back * (back > 0 ? most : least));
		} else if (front > 0) enter = Math.max(enter, front * least);
	}
	return enter <= leave ? enter : Infinity;
}
