import type { Solid } from '../sim/builder.ts';
import { Vector3 } from '../sim/math.ts';

/**
 * Where each face of each block lives in the level's light map. The baker and the renderer both call layoutLightmap(),
 * so they always agree.
 *
 * Channels, all 0..1:
 *   r  how much light from the sky and the clouds arrives, against a place with nothing around it. Counts what comes
 *      by way of other blocks, so a white corner is dim but never black.
 *   g  sunlight that arrives by way of other surfaces, in units of world.sunColor.
 *   b  light from red paths, once they have turned red.
 *   a  how much of the sun is in view.
 */

/** Texels per metre: roofs are seen from closest by, flanks of towers from furthest away. */
const ROOF = 8;
const WALL = 6;
const FLANK = 4;
const UNDERSIDE = 3;
/** Only this much of a tower's flank gets its own light. Below it the last row repeats, and the clouds take over. */
export const TOWER_LIT = 16;
const MAX_SIDE = 420;
const WIDTH = 1024;
/** How many times the map is halved for distant surfaces. */
export const MIPS = 2;
/** Room around each face, so that no filter reaches a neighbour even in the smallest map. */
export const PAD = 1 << MIPS;

export interface Face {
	/** Index into the level's solids. */
	solid: number;
	/** The face's normal is `sign` along this axis of the box: 0 x, 1 y, 2 z. */
	axis: 0 | 1 | 2;
	sign: 1 | -1;
	/** The axes its two texture directions run along. */
	u: 0 | 1 | 2;
	v: 0 | 1 | 2;
	/** Its first texel, and its size in texels. The outermost texel centres lie on the edges of the face. */
	x: number;
	y: number;
	w: number;
	h: number;
	/** The stretch of the box it covers along v, in box coordinates. (Along u it is always the whole box.) */
	v0: number;
	v1: number;
}

export interface Layout {
	width: number;
	height: number;
	faces: Face[];
}

const count = (metres: number, density: number) => Math.min(MAX_SIDE, Math.max(2, Math.ceil(metres * density) + 1));
/** The space n texels take up with their padding, in whole texels of the smallest map. */
const cell = (n: number) => Math.ceil(n / PAD) * PAD + PAD * 2;

export function layoutLightmap(solids: readonly Solid[]): Layout {
	const faces: Face[] = [];
	solids.forEach(({ size, tower }, solid) => {
		const s = size.toArray();
		const add = (axis: 0 | 1 | 2, sign: 1 | -1, u: 0 | 1 | 2, v: 0 | 1 | 2, density: number) => {
			const v1 = s[v] / 2;
			const v0 = tower && v === 1 ? Math.max(-v1, v1 - TOWER_LIT) : -v1;
			const w = count(s[u], density);
			const h = count(v1 - v0, density);
			faces.push({ solid, axis, sign, u, v, x: 0, y: 0, w, h, v0, v1 });
		};
		add(1, 1, 0, 2, ROOF);
		if (!tower) add(1, -1, 0, 2, UNDERSIDE);
		for (const sign of [1, -1] as const) {
			add(0, sign, 2, 1, tower ? FLANK : WALL);
			add(2, sign, 0, 1, tower ? FLANK : WALL);
		}
	});
	// shelves, tallest first
	let x = 0;
	let y = 0;
	let shelf = 0;
	for (const f of [...faces].sort((a, b) => b.h - a.h || b.w - a.w)) {
		if (x + cell(f.w) > WIDTH) {
			x = 0;
			y += shelf;
			shelf = 0;
		}
		f.x = x + PAD;
		f.y = y + PAD;
		x += cell(f.w);
		shelf = Math.max(shelf, cell(f.h));
	}
	return { width: WIDTH, height: y + shelf, faces };
}

/** Texture coordinate for a place on a face, given in box coordinates. */
export function faceUV(l: Layout, f: Face, half: Vector3, p: Vector3): [number, number] {
	const h = half.getComponent(f.u);
	const s = Math.min(1, Math.max(0, (p.getComponent(f.u) + h) / (2 * h)));
	const t = Math.min(1, Math.max(0, (p.getComponent(f.v) - f.v0) / (f.v1 - f.v0)));
	return [(f.x + 0.5 + s * (f.w - 1)) / l.width, (f.y + 0.5 + t * (f.h - 1)) / l.height];
}

/** The place on a face, in box coordinates, that texel (i, j) of it stands for. */
export function facePoint(f: Face, half: Vector3, i: number, j: number, out = new Vector3()): Vector3 {
	out.setComponent(f.axis, f.sign * half.getComponent(f.axis));
	out.setComponent(f.u, (i / (f.w - 1) - 0.5) * 2 * half.getComponent(f.u));
	return out.setComponent(f.v, f.v0 + (j / (f.h - 1)) * (f.v1 - f.v0));
}

// --- the file: a hash of what was baked, then, deflated: width, height and number of faces, x y w h for each face, and
// the light as bytes, channel by channel and face by face, each byte minus guess(). All but the bytes are 16 bits wide.

/** Letters in the hash. */
export const HASH = 16;

/** What byte i of a face w wide probably is, going by the ones before it. */
export function guess(bytes: Uint8Array, i: number, w: number): number {
	const inRow = i % w > 0;
	const left = inRow ? bytes[i - 1] : i ? bytes[i - w] : 0;
	const up = i >= w ? bytes[i - w] : left;
	const corner = inRow && i >= w ? bytes[i - w - 1] : up;
	const low = Math.min(left, up);
	const high = Math.max(left, up);
	return corner >= high ? low : corner <= low ? high : left + up - corner;
}
