import { Vector3 } from '../../src/sim/math.ts';
import { type Face, facePoint } from '../../src/view/lightmap.ts';
import type { Model } from './bake-model.ts';
import {
	type Cone,
	GOLDEN,
	GROUP,
	type Seen,
	type Vec,
	coneOf,
	disc,
	dot,
	grouped,
	overlap,
	seen,
	sight,
	soonest,
	within,
} from './bake-rays.ts';
import type { Box, Scene } from './bake-scene.ts';

/**
 * Light by brute force. Every place on a face looks out along the same set of evenly spread directions, so neighbours
 * agree and there is no grain. A level is a few dozen boxes: testing each ray against each box, with everything that
 * depends only on the direction worked out once per face, costs two or three nanoseconds.
 */

/** How much of the sun white surfaces send back. Flanks of towers are half windows. */
const WHITE = 0.84;
const WINDOWS = 0.62;
/** The same for skylight, against those. Less than true: it deepens corners, and shade stands out in a white world. */
const SKY_KEPT = 0.6;
/** Red paths, once red: what they send back, and the glow they have themselves. */
const RED = 0.9;
const RED_GLOW = 0.2;
/** Skylight in the deepest corner, roughly. */
const DIM = 0.66;
/** Red light weaker than about this much fades out sooner than it should. */
const FAINT = 0.2;
/** Sunlight that comes back from the clouds below, and from the haze and the city all around. */
const FROM_CLOUDS = 0.1;
const FROM_CITY = 0.035;
/** A prop's light, roughly: sky and sun. Props are too small to be worth more. */
const PROP = [0.35, 0.25] as const;
/** The sky against the sun, when they light something red. */
const SKY = 0.6;
/** How far off a surface to start, metres, so that it does not hide itself. */
const LIFT = 0.002;
/** Stay this far from the edges of a face: they may lie exactly on another block. */
const INSET = 0.01;
/** Gaps narrower than this count as closed. */
const CRACK = 0.06;
/** The floor under a prop this low is out of sight. */
const UNDER = 0.25;
/** Width of the bevels on blocks. */
const BEVEL = 0.03;
/** How wide the sun is, from its middle. Twice the real one, so that shadows soften with distance. */
const SUN_RADIUS = (0.6 * Math.PI) / 180;
const SUN_RAYS = 32;

/** What a ray met, where that is not a box. */
const NOTHING = -1;
const A_PROP = -2;

/** Whether anything of a box is in front of a plane. */
const inFront = (box: Box, p: Vec, n: Vec) => {
	const reach = box.half.reduce((sum, h, k) => sum + h * Math.abs(dot(n, box.axes, k * 3)), 0);
	return dot(n, box.pos) - dot(n, p) + reach > LIFT;
};

/** Light bounces between cells this many texels wide. */
const CELL = 4;

/** Where the cells of a face are. */
interface Patch {
	start: number;
	w: number;
	h: number;
}

/** A face, ready to look out from. */
class Outlook {
	readonly face: Face;
	readonly box: Box;
	readonly normal: number[];
	readonly directions: Vec[];
	private readonly boxes: Seen[];
	private readonly models: Model[];
	private readonly cones: Cone[];
	private readonly near: Float64Array;
	private readonly hit: Int32Array;
	/** Per group of directions, the furthest of `near`. */
	private readonly furthest: Float64Array;
	/** The current place in the own space of each box. */
	private readonly starts: number[][] = [];

	constructor(scene: Scene, face: Face, count: number) {
		this.face = face;
		this.box = scene.boxes[face.solid];
		const axis = (i: number) => this.box.axes.slice(i * 3, i * 3 + 3);
		this.normal = axis(face.axis).map(c => c * face.sign);
		const u = axis(face.u);
		const v = axis(face.v);
		// evenly over the disc below is evenly by how a matt surface weighs light
		this.directions = grouped(disc(count)).map(([x, y]) => {
			const z = Math.sqrt(1 - x * x - y * y);
			return this.normal.map((n, k) => u[k] * x + v[k] * y + n * z);
		});
		const p = this.box.pos.map((c, k) => c + this.normal[k] * this.box.half[face.axis]);
		this.boxes = scene.boxes.flatMap((b, i) =>
			i !== face.solid && inFront(b, p, this.normal) ? [seen(b, i, this.directions)] : [],
		);
		// the nearest first: what is behind them is quickly passed over
		const away = (b: Box) => Math.hypot(...within(b, p).map((c, k) => Math.max(0, Math.abs(c) - b.half[k])));
		this.boxes.sort((a, b) => away(a.box) - away(b.box));
		this.models = scene.models.filter(m => dot(this.normal, m.centre) - dot(this.normal, p) + m.radius > 0);
		this.cones = Array.from({ length: count / GROUP }, (_, i) =>
			coneOf(this.directions.slice(i * GROUP, (i + 1) * GROUP)),
		);
		this.near = new Float64Array(count);
		this.hit = new Int32Array(count);
		this.furthest = new Float64Array(this.cones.length);
	}

	/** World space, for a place on the face in box coordinates along u and v. */
	point(u: number, v: number): number[] {
		const { face: f, box: b } = this;
		const l = [0, 0, 0];
		const limit = b.half[f.u] - INSET;
		l[f.u] = Math.max(-limit, Math.min(limit, u));
		l[f.v] = Math.max(f.v0 + INSET, Math.min(f.v1 - INSET, v));
		l[f.axis] = f.sign * (b.half[f.axis] + LIFT);
		return this.world(l);
	}

	private world(l: Vec): number[] {
		const { pos, axes } = this.box;
		return pos.map((c, k) => c + l[0] * axes[k] + l[1] * axes[3 + k] + l[2] * axes[6 + k]);
	}

	/**
	 * For a place on the edge of a buried face: just around the corner, where the bevel between two faces still shows.
	 * Null if (u, v) is not on an edge, or if that is buried as well.
	 */
	bevel(u: number, v: number): number[] | null {
		const { face: f, box: b } = this;
		const l = [0, 0, 0];
		const past = (c: number, h: number) => (Math.abs(c) > h - INSET ? Math.sign(c) * (h + LIFT) : c);
		l[f.u] = past(u, b.half[f.u]);
		l[f.v] = past(v, b.half[f.v]);
		if (l[f.u] === u && l[f.v] === v) return null;
		l[f.axis] = f.sign * (b.half[f.axis] - BEVEL);
		const p = this.world(l);
		return this.inside(p) ? null : p;
	}

	/** True where nobody will ever see the face: inside another block, in a crack against one, or at the mouth of it. */
	buried(p: Vec): boolean {
		return (
			this.inside(p) ||
			this.inside(
				p.map((c, k) => c + this.normal[k] * CRACK),
				CRACK,
			)
		);
	}

	/** Whether p is inside another block, or closer to one than `margin`. */
	private inside(p: Vec, margin = 0): boolean {
		return this.boxes.some(({ box }) => within(box, p).every((c, k) => Math.abs(c) < box.half[k] + margin));
	}

	/** True under or inside a prop. */
	private covered(p: Vec): boolean {
		return this.models.some(m => {
			const cone = sight(p, m);
			return cone?.sin === 1 && m.distance(p, this.normal, UNDER) < Infinity;
		});
	}

	/** The nearest place to (u, v) that can be seen, no further than `reach`. */
	open(u: number, v: number, reach: number): number[] | null {
		const p = this.point(u, v);
		if (!this.buried(p) && !this.covered(p)) return p;
		for (let r = 1; r <= 8; r++)
			for (let i = 0; i < 16; i++) {
				const a = (i * Math.PI) / 8;
				const q = this.point(u + (Math.cos(a) * reach * r) / 8, v + (Math.sin(a) * reach * r) / 8);
				if (!this.buried(q) && !this.covered(q)) return q;
			}
		return null;
	}

	/** The light that arrives at p: sky, sun by way of other surfaces, and red. Written to out[at..at + 2]. */
	gather(p: Vec, sea: number, light: Light, out: Float32Array, at: number) {
		const { near, hit, directions } = this;
		const count = directions.length;
		hit.fill(NOTHING);
		// what falls into the clouds goes no further
		for (let k = 0; k < count; k++) {
			const fall = directions[k][1];
			near[k] = fall < 0 ? Math.max(0, (sea - p[1]) / fall) : Infinity;
		}
		this.furthest.fill(Infinity);
		for (let b = 0; b < this.boxes.length; b++) {
			const { box, rays } = this.boxes[b];
			const o = (this.starts[b] = within(box, p));
			for (let g = 0; g < this.cones.length; g++) {
				if (soonest(this.boxes[b], g, o) >= this.furthest[g]) continue;
				let far = 0;
				for (let k = g * GROUP, i = k * 9; k < (g + 1) * GROUP; k++, i += 9) {
					const x = -o[0] * rays[i + 3];
					const y = -o[1] * rays[i + 4];
					const z = -o[2] * rays[i + 5];
					const enter = Math.max(x - rays[i + 6], y - rays[i + 7], z - rays[i + 8]);
					const leave = Math.min(x + rays[i + 6], y + rays[i + 7], z + rays[i + 8]);
					if (enter > 0 && enter < near[k] && enter <= leave) {
						near[k] = enter;
						hit[k] = b;
					}
					far = Math.max(far, near[k]);
				}
				this.furthest[g] = far;
			}
		}
		for (const m of this.models) {
			const cone = sight(p, m);
			if (!cone) continue;
			for (let c = 0; c < this.cones.length; c++) {
				if (!overlap(cone, this.cones[c])) continue;
				for (let k = c * GROUP; k < (c + 1) * GROUP; k++) {
					const t = m.distance(p, directions[k], near[k]);
					if (t >= near[k]) continue;
					near[k] = t;
					hit[k] = A_PROP;
				}
			}
		}
		let sky = 0;
		let sun = 0;
		let red = 0;
		for (let k = 0; k < count; k++) {
			const b = hit[k];
			if (b === NOTHING) {
				sky++;
				sun += directions[k][1] < 0 ? FROM_CLOUDS : FROM_CITY;
			} else if (b === A_PROP) {
				sky += PROP[0];
				sun += PROP[1];
			} else {
				const cell = light.cellAt(this.boxes[b], this.starts[b], k * 9, near[k]);
				sky += light.cells[cell];
				sun += light.cells[cell + 1];
				red += light.cells[cell + 2];
			}
		}
		out[at] = sky / count;
		out[at + 1] = sun / count;
		out[at + 2] = red / count;
	}
}

/** The light that every surface sends out, in cells. */
export class Light {
	/** Three numbers per cell: sky, sun, red. */
	readonly cells: Float32Array;
	private readonly patches: Patch[] = [];
	/** Per box, its faces by axis and side: +x, -x, +y, ... */
	private readonly faces: (number | undefined)[] = [];
	private readonly scene: Scene;
	private readonly sunrays: Seen[];
	private readonly sunward: Vec[];
	private readonly sunCone: Cone;
	private readonly landing = [0, 0, 0];

	/** `cells` is what solve() found before, in this thread or another. */
	constructor(scene: Scene, cells?: Float32Array) {
		this.scene = scene;
		const [a, b] = across(scene.sun);
		const spread = Math.tan(SUN_RADIUS);
		this.sunward = disc(SUN_RAYS).map(([x, y]) => scene.sun.map((c, k) => c + (a[k] * x + b[k] * y) * spread));
		this.sunCone = coneOf(this.sunward);
		this.sunrays = scene.boxes.map((box, i) => seen(box, i, this.sunward));
		let size = 0;
		scene.layout.faces.forEach((f, i) => {
			const patch = { start: size, w: Math.ceil(f.w / CELL), h: Math.ceil(f.h / CELL) };
			this.patches.push(patch);
			this.faces[f.solid * 6 + f.axis * 2 + (f.sign > 0 ? 0 : 1)] = i;
			size += patch.w * patch.h * 3;
		});
		this.cells = cells ?? new Float32Array(size);
	}

	/** Let the light bounce until little of it is left. */
	solve(rays: number, bounces: number) {
		const cells = this.scene.layout.faces.flatMap((f, i) => {
			const o = new Outlook(this.scene, f, rays);
			const { start, w, h } = this.patches[i];
			const du = (o.box.half[f.u] * 2) / w;
			const dv = (f.v1 - f.v0) / h;
			const facing = Math.max(0, dot(o.normal, this.scene.sun));
			return Array.from({ length: w * h }, (_, k) => {
				const u = ((k % w) + 0.5) * du - o.box.half[f.u];
				const v = (Math.floor(k / w) + 0.5) * dv + f.v0;
				const direct = facing && facing * (this.sunSeen(o, u, v, du, dv) ?? 0);
				return { o, at: start + k * 3, p: o.open(u, v, Math.max(du, dv)), direct };
			});
		});
		const arrives = new Float32Array(this.cells.length);
		for (let bounce = 0; bounce <= bounces; bounce++) {
			for (const { o, at, p } of cells) if (bounce && p) o.gather(p, this.scene.sea, this, arrives, at);
			for (const { o, at, direct } of cells) {
				const roof = o.box.tower && o.face.axis === 1;
				const white = o.box.tower && !roof ? WINDOWS : WHITE;
				const path = roof ? 0 : o.box.path; // a red tower has a white roof, see blocks.ts
				const [sky, sun, red] = arrives.subarray(at, at + 3);
				this.cells[at] = white * SKY_KEPT * sky;
				this.cells[at + 1] = white * (sun + direct);
				this.cells[at + 2] = path * (RED * (direct + SKY * sky) + RED_GLOW) + (path ? RED : white) * red;
			}
		}
	}

	/** Which cell a ray lands in, after t metres from `from` in the box's own space. Its numbers are at rays[i]. */
	cellAt({ box, index, rays }: Seen, from: Vec, i: number, t: number): number {
		const l = this.landing;
		let axis = 0;
		let latest = -Infinity;
		for (let k = 0; k < 3; k++) {
			const o = from[k];
			l[k] = o + rays[i + k] * t;
			const enter = -o * rays[i + 3 + k] - rays[i + 6 + k];
			if (enter > latest) {
				latest = enter;
				axis = k;
			}
		}
		const f = this.faces[index * 6 + axis * 2 + (rays[i + axis] < 0 ? 0 : 1)];
		if (f === undefined) return 0;
		const face = this.scene.layout.faces[f];
		const { start, w, h } = this.patches[f];
		const s = (l[face.u] / box.half[face.u] + 1) / 2;
		const r = (l[face.v] - face.v0) / (face.v1 - face.v0);
		const x = Math.max(0, Math.min(w - 1, Math.floor(s * w)));
		const y = Math.max(0, Math.min(h - 1, Math.floor(r * h)));
		return start + (y * w + x) * 3;
	}

	/** How much of the sun is in view, 0..1, over a patch of a face `du` by `dv` metres around (u, v). Null if buried. */
	sunSeen(o: Outlook, u: number, v: number, du: number, dv: number): number | null {
		const models = this.shading(o.point(u, v), Math.max(du, dv));
		let open = 0;
		let all = 0;
		for (let i = 0; i < SUN_RAYS; i++) {
			// if a quarter of them agree, so will the rest
			if (i === SUN_RAYS / 4 && all === i && (!open || open === all)) break;
			// the place and the part of the sun both spread evenly, and not in step
			const k = (i * 13) % SUN_RAYS;
			const p = o.point(u + ((k + 0.5) / SUN_RAYS - 0.5) * du, v + (((k * GOLDEN) % 1) - 0.5) * dv);
			if (o.buried(p)) continue;
			all++;
			if (!this.inShade(o.box, models, p, (k * 29) % SUN_RAYS)) open++;
		}
		return all ? open / all : null;
	}

	/** The same for a single place. */
	sunAt(own: Box, p: Vec): number {
		const models = this.shading(p);
		let open = 0;
		for (let k = 0; k < SUN_RAYS; k++) if (!this.inShade(own, models, p, k)) open++;
		return open / SUN_RAYS;
	}

	/** Models that may stand between the sun and anywhere within `slack` of p. */
	private shading(p: Vec, slack = 0): Model[] {
		return this.scene.models.filter(m => {
			const cone = sight(p, m, slack);
			return cone && overlap(cone, this.sunCone);
		});
	}

	private inShade(own: Box, models: Model[], p: Vec, k: number): boolean {
		for (const { box, rays } of this.sunrays) {
			if (box === own) continue;
			const o = within(box, p);
			let enter = 0;
			let leave = Infinity;
			for (let a = 0, i = k * 9; a < 3; a++, i++) {
				const t = -o[a] * rays[i + 3];
				enter = Math.max(enter, t - rays[i + 6]);
				leave = Math.min(leave, t + rays[i + 6]);
			}
			if (enter < leave) return true;
		}
		return models.some(m => m.distance(p, this.sunward[k], Infinity) < Infinity);
	}
}

/** Two directions square to n and to each other. */
function across(n: Vec): [number[], number[]] {
	const l = Math.hypot(n[0], n[2]);
	const a = [n[2] / l, 0, -n[0] / l];
	return [a, [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]]];
}

/**
 * The light on every texel of a face, four numbers each: sky, bounced sun, red, sun in view.
 * Texels buried in another block are left at -1. Only every `stride`th row from `first` is done.
 */
export function bakeFace(
	scene: Scene,
	light: Light,
	f: Face,
	rays: number,
	first: number,
	stride: number,
): Float32Array {
	const o = new Outlook(scene, f, rays);
	const du = (o.box.half[f.u] * 2) / (f.w - 1);
	const dv = (f.v1 - f.v0) / (f.h - 1);
	const half = new Vector3(...o.box.half);
	const spot = new Vector3();
	const out = new Float32Array(f.w * f.h * 4).fill(-1);
	for (let j = first; j < f.h; j += stride)
		for (let i = 0; i < f.w; i++) {
			facePoint(f, half, i, j, spot);
			const u = spot.getComponent(f.u);
			const v = spot.getComponent(f.v);
			const open = o.open(u, v, Math.max(du, dv) * 1.5);
			const p = open ?? o.bevel(u, v);
			if (!p) continue;
			const at = (j * f.w + i) * 4;
			o.gather(p, scene.sea, light, out, at);
			// a white world has no dark corners, only dim ones
			out[at] = Math.hypot(out[at], DIM) / Math.hypot(1, DIM);
			// red belongs near what is red: a faint pink all over would only dirty the white
			out[at + 2] *= out[at + 2] / (out[at + 2] + FAINT);
			out[at + 3] = (open && light.sunSeen(o, u, v, du, dv)) ?? light.sunAt(o.box, p);
		}
	return out;
}
