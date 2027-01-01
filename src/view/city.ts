import {
	BoxGeometry,
	BufferAttribute,
	BufferGeometry,
	Group,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	NodeMaterial,
} from 'three/webgpu';
import {
	Fn,
	abs,
	atan,
	attribute,
	cameraPosition,
	clamp,
	cos,
	cross,
	dot,
	exp,
	float,
	floor,
	fract,
	fwidth,
	length,
	max,
	min,
	mix,
	mod,
	normalize,
	positionWorld,
	pow,
	reflect,
	select,
	sin,
	smoothstep,
	step,
	varying,
	vec2,
	vec3,
	vec4,
} from 'three/tsl';
import type { Work } from '../game/work.ts';
import type { Solid } from '../sim/builder.ts';
import type { Level } from '../sim/level.ts';
import { Quaternion, TAU, UP, Vector3, clamp as limit, lerp, seeded, v3, yawed } from '../sim/math.ts';
import { type Flock, flocks } from './air.ts';
import { once } from './kit.ts';
import {
	type Float,
	type Vec2,
	type Vec3,
	type Vec4,
	domeLight,
	hash,
	hazed,
	lamplight,
	misty,
	patches,
	red,
	seam,
	shade,
	skyColor,
	waterline,
} from './shading.ts';
import { CASTS } from './shadow.ts';
import { type Weather, world } from './world.ts';

/**
 * The city around a level: white towers in a sea of clouds. Only for the eye, so it keeps 20 m away from the route, and
 * roofs near the route are clearly lower or clearly higher than it.
 *
 * Everything is a box or a drum, thousands of them in six draw calls: each of the two near the route, further off, and
 * where towers stand in the clouds. Windows, floors and the shadows of towers on each other are drawn by the shader
 * from a few numbers per piece.
 */

// --- pieces ------------------------------------------------------------------

/** Windows: a cell's width and height in metres, then how much of it is wall at each side, and above and below. */
type Skin = readonly [number, number, number, number];
const PUNCHED: Skin = [1.5, 3.1, 0.15, 0.2];
const RIBBON: Skin = [1.5, 3.3, 0.02, 0.27];
const FINS: Skin = [1.3, 3.2, 0.27, 0.05];
const CURTAIN: Skin = [1.7, 3.5, 0.035, 0.05];
const LOFTS: Skin = [3.4, 3.6, 0.09, 0.13];
const SLITS: Skin = [1.1, 3.1, 0.34, 0.12];
const BLANK: Skin = [3, 3.1, 0.5, 0.5];

/** Wall: panels and windows. Plain: one colour, for beams and machines. Lamps are the lights that warn aircraft. */
const WALL = 0;
const PLAIN = 1;
const RED = 2;
const LAMP = 3;

interface Look {
	skin?: Skin;
	/** How light it is: 1 is the white of the city. */
	tone?: number;
	paint?: number;
	/** A drum instead of a box. */
	round?: boolean;
	/** Size of the top compared to the bottom, across and along. */
	taper?: readonly [number, number];
	/** Which way a tapered top moves: 1 keeps the +x side upright, -1 the other. */
	lean?: number;
}

/** A volume of a tower: what its details hang on, and what throws its large shadows. World coordinates. */
interface Mass {
	x: number;
	z: number;
	w: number;
	l: number;
	top: number;
	bottom: number;
	yaw: number;
	/** Straight walls and a flat roof, so things can be hung on it. */
	boxy: boolean;
	/** What stands on it, and what stands between it and the sun. */
	above?: Mass;
	sunward?: Mass;
}

interface Part extends Look {
	x: number;
	y: number;
	z: number;
	w: number;
	h: number;
	l: number;
	turn: Quaternion;
	seed: number;
	mass?: Mass;
	/** Its foot is in the clouds. */
	sunk?: boolean;
	/** Turns about a vertical axis as world time passes: where, and how far to each side. */
	slew?: { x: number; z: number; reach: number };
}

interface Dice {
	(lo: number, hi: number): number;
	chance(p: number): boolean;
	pick<T>(list: readonly T[]): T;
}

function dice(seed: number): Dice {
	const next = seeded(seed);
	const roll = (lo: number, hi: number) => lerp(lo, hi, next());
	return Object.assign(roll, {
		chance: (p: number) => next() < p,
		pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)],
	});
}

/** One tower while it is being built. Coordinates are its own: y is 0 at the main roof, x across, z along. */
class Tower {
	readonly parts: Part[] = [];
	readonly masses: Mass[] = [];
	readonly x: number;
	readonly y: number;
	readonly z: number;
	readonly w: number;
	readonly l: number;
	readonly yaw: number;
	readonly turn: Quaternion;
	/** From the main roof down to where the clouds hide everything. */
	readonly deep: number;
	/** 0 a silhouette, 1 worth looking at, 2 close to the route. */
	readonly detail: number;
	readonly r: Dice;
	readonly skin: Skin;
	readonly tone: number;
	/** Distance to the route. */
	readonly away: number;

	constructor(at: Vector3, yaw: number, w: number, l: number, detail: number, away: number, r: Dice, cloudTop: number) {
		this.x = at.x;
		this.y = at.y;
		this.z = at.z;
		this.yaw = yaw;
		this.turn = new Quaternion().setFromAxisAngle(UP, yaw);
		this.w = w;
		this.l = l;
		this.detail = detail;
		this.away = away;
		this.r = r;
		this.deep = at.y - cloudTop + 26;
		const [cw, ch, gx, gy] = r.pick([PUNCHED, PUNCHED, RIBBON, RIBBON, FINS, CURTAIN, CURTAIN, LOFTS, SLITS]);
		this.skin = [cw * r(0.9, 1.25), ch * r(0.95, 1.1), gx, gy];
		this.tone = r.chance(0.16) ? r(0.7, 0.82) : r(0.9, 1.02);
	}

	point(x: number, y: number, z: number): Vector3 {
		const p = yawed(v3(x, y, z), this.yaw);
		return p.set(p.x + this.x, p.y + this.y, p.z + this.z);
	}

	/** A detail, by its centre. */
	piece(x: number, y: number, z: number, w: number, h: number, l: number, look: Look = {}, mass?: Mass): Part {
		const p = this.point(x, y, z);
		const part: Part = { tone: this.tone, ...look, x: p.x, y: p.y, z: p.z, w, h, l, turn: this.turn, seed: 0, mass };
		part.seed = this.r(0, 1);
		this.parts.push(part);
		return part;
	}

	/** A volume with its roof at `top`, down into the clouds or to `bottom`. */
	mass(x: number, z: number, w: number, l: number, top: number, look: Look = {}, bottom = -this.deep): Mass {
		const p = this.point(x, top, z);
		const boxy = !look.round && !look.taper;
		const m = { x: p.x, z: p.z, w, l, top: p.y, bottom: this.y + bottom, yaw: this.yaw, boxy };
		this.masses.push(m);
		this.piece(x, (top + bottom) / 2, z, w, top - bottom, l, { skin: this.skin, ...look }, m);
		return m;
	}

	drum(x: number, z: number, radius: number, top: number, look: Look = {}, bottom = -this.deep): Mass {
		return this.mass(x, z, radius * 2, radius * 2, top, { round: true, ...look }, bottom);
	}

	/** A straight bar between two of its points. */
	beam(a: Vector3, b: Vector3, thick: number, look: Look = {}): Part {
		const p = this.point(a.x, a.y, a.z);
		const q = this.point(b.x, b.y, b.z);
		return this.wire(p, q, thick, look);
	}

	/** The same between two points of the world. */
	wire(p: Vector3, q: Vector3, thick: number, look: Look = {}): Part {
		const dir = q.clone().sub(p);
		const h = dir.length();
		const turn = new Quaternion().setFromUnitVectors(UP as Vector3, dir.divideScalar(h));
		const [x, y, z] = p.clone().lerp(q, 0.5).toArray();
		const part = { paint: PLAIN, tone: 0.62, ...look, x, y, z, w: thick, h, l: thick, turn, seed: this.r(0, 1) };
		this.parts.push(part);
		return part;
	}

	/**
	 * Something on the wall of the main volume or of `m`. Side 0..3 is +x, +z, -x, -z. u runs along the wall from its
	 * middle, `out` is how far the middle of the thing stands off it, w is along the wall and l away from it.
	 */
	onWall(side: number, u: number, y: number, w: number, h: number, l: number, out: number, look: Look, m: Mass): Part {
		const flip = side > 1 ? -1 : 1;
		const { x, z } = this.middle(m);
		if (side % 2) return this.piece(x + u, y, z + flip * (m.l / 2 + out), w, h, l, look, m);
		return this.piece(x + flip * (m.w / 2 + out), y, z + u, l, h, w, look, m);
	}

	/** The middle of a volume in the tower's own coordinates. */
	middle(m: Mass): Vector3 {
		return yawed(v3(m.x - this.x, m.top - this.y, m.z - this.z), -this.yaw);
	}
}

const v = v3;
const CORNERS = [v(-1, 0, -1), v(1, 0, -1), v(1, 0, 1), v(-1, 0, 1)];
/** How long a side of a volume is. */
const run = (m: Mass, side: number) => (side % 2 ? m.w : m.l);

// --- towers ------------------------------------------------------------------

const GREY: Look = { paint: PLAIN, tone: 0.6 };
const PALE: Look = { paint: PLAIN, tone: 0.92 };

/** A mast with crossbars, and a red light so nobody flies into it. */
function mast(t: Tower, x: number, y: number, z: number, height: number) {
	t.beam(v(x, y, z), v(x, y + height, z), Math.max(0.12, height * 0.018), GREY);
	if (t.detail)
		for (let i = 0; i < 4; i++) {
			const at = y + height * (0.62 + i * 0.09);
			const half = height * (0.09 - i * 0.016);
			t.beam(v(x - half, at, z), v(x + half, at, z), 0.06, GREY);
		}
	t.piece(x, y + height, z, 0.34, 0.34, 0.34, { paint: LAMP });
}

function spire(t: Tower, x: number, y: number, z: number, wide: number, height: number) {
	t.piece(x, y + height * 0.3, z, wide, height * 0.6, wide, { skin: BLANK, taper: [0.25, 0.25] });
	mast(t, x, y + height * 0.55, z, height * 0.6);
}

/** What stands on roofs. Each takes about 3 x 3 m. */
const CLUTTER: readonly ((t: Tower, x: number, y: number, z: number, m: Mass) => void)[] = [
	// two coolers with fans
	(t, x, y, z, m) => {
		for (const dx of [-1, 1]) {
			t.piece(x + dx, y + 0.75, z, 1.7, 1.2, 1.7, { ...PALE, tone: 0.86 }, m);
			t.piece(x + dx, y + 1.4, z, 1.3, 0.12, 1.3, { ...GREY, round: true }, m);
		}
	},
	// a water tank on legs
	(t, x, y, z, m) => {
		for (const { x: a, z: b } of CORNERS) {
			t.beam(v(x + a * 1.2, y, z + b * 1.2), v(x + a, y + 2.4, z + b), 0.16);
			t.beam(v(x + a * 1.15, y + 0.4, z + b * 1.15), v(x - b, y + 2, z + a), 0.07);
		}
		t.piece(x, y + 3.7, z, 3.2, 2.6, 3.2, { ...PALE, round: true }, m);
		t.piece(x, y + 5.4, z, 3.5, 0.9, 3.5, { ...PALE, tone: 0.8, round: true, taper: [0.08, 0.08] }, m);
		for (const h of [2.7, 3.7, 4.7]) t.piece(x, y + h, z, 3.32, 0.1, 3.32, { ...GREY, round: true });
	},
	// the head of a stair
	(t, x, y, z, m) => {
		t.piece(x, y + 1.35, z, 2.8, 2.7, 3.2, { skin: BLANK }, m);
		t.piece(x, y + 2.8, z, 3.2, 0.18, 3.6, PALE);
	},
	// a duct that bends into the roof
	(t, x, y, z, m) => {
		t.piece(x, y + 0.75, z, 0.9, 0.9, 4.4, { ...PALE, tone: 0.84 }, m);
		t.piece(x, y + 0.5, z + 2.2, 0.9, 1.4, 0.9, { ...PALE, tone: 0.84 }, m);
		for (const dz of [-1.6, -0.4, 0.8]) t.piece(x, y + 0.75, z + dz, 1.02, 1.02, 0.1, GREY);
	},
	// vents
	(t, x, y, z, m) => {
		for (const [dx, dz] of [
			[-0.8, 0],
			[0.3, 0.7],
			[0.9, -0.6],
		]) {
			t.piece(x + dx, y + 0.6, z + dz, 0.45, 1.2, 0.45, { ...PALE, round: true }, m);
			t.piece(x + dx, y + 1.3, z + dz, 0.8, 0.3, 0.8, { ...GREY, round: true, taper: [0.4, 0.4] });
		}
	},
	// a dish
	(t, x, y, z) => {
		t.beam(v(x, y, z), v(x, y + 1.5, z), 0.14);
		const dish = t.piece(x, y + 2, z, 2.4, 0.6, 2.4, { ...PALE, round: true, taper: [0.3, 0.3] });
		dish.turn = new Quaternion().setFromAxisAngle(v3(1, 0, 0.3).normalize(), 2.2);
	},
	(t, x, y, z) => mast(t, x, y, z, t.r(6, 11)),
];

/** A blank advertising board on a truss, standing at the edge of a roof. */
function billboard(t: Tower, x: number, y: number, z: number, wide: number, tall: number) {
	const low = y + 1.6;
	t.piece(x, low + tall / 2, z, wide, tall, 0.25, { skin: [2, tall / 2, 0.5, 0.5], tone: 1 });
	for (const h of [low, low + tall]) t.piece(x, h, z, wide + 0.4, 0.2, 0.45, GREY);
	const posts = Math.max(2, Math.round(wide / 3));
	for (let i = 0; i <= posts; i++) {
		const at = x + (i / posts - 0.5) * wide;
		t.beam(v(at, y, z - 0.35), v(at, low + tall, z - 0.35), 0.18);
		t.beam(v(at, y, z - 2.8), v(at, low + tall * 0.75, z - 0.35), 0.12);
	}
}

/** Finish a roof: a rim, and clutter that keeps clear of what stands on it. */
function roof(t: Tower, m: Mass) {
	const { x, y: top, z } = t.middle(m);
	if (t.detail === 2)
		for (let side = 0; side < 4; side++)
			t.onWall(side, 0, top + 0.35, run(m, side) + (side % 2 ? 0.5 : -0.1), 1.1, 0.35, 0.075, PALE, m);
	else t.piece(x, top - 0.35, z, m.w + 0.9, 0.9, m.l + 0.9, { skin: BLANK }, m);

	const up = m.above;
	const block = up && t.middle(up);
	if (t.detail === 2 && !block && m.w > 9 && t.r.chance(0.4))
		billboard(t, x, top, z - m.l / 2 + 4, m.w * 0.75, t.r(3.4, 5));
	const taken: [number, number][] = [];
	const count = t.detail === 2 ? Math.min(7, (m.w * m.l) / 34) : 2;
	for (let i = 0; i < 24 && taken.length < count; i++) {
		const px = x + t.r(-0.5, 0.5) * (m.w - 5);
		const pz = z + t.r(-0.5, 0.5) * (m.l - 5);
		if (block && up && Math.abs(px - block.x) < up.w / 2 + 2.4 && Math.abs(pz - block.z) < up.l / 2 + 2.4) continue;
		if (taken.some(([a, b]) => Math.hypot(a - px, b - pz) < 4)) continue;
		taken.push([px, pz]);
		if (t.detail === 2) t.r.pick(CLUTTER)(t, px, top, pz, m);
		else t.piece(px, top + 1.2, pz, t.r(2, 5), t.r(2, 5), t.r(2, 5), { skin: BLANK }, m);
	}
}

/** Balconies, coolers, pipes, ledges and banners on the walls of a volume. */
function walls(t: Tower, m: Mass) {
	const { r } = t;
	const [cw, ch] = t.skin;
	const { x, y: top, z } = t.middle(m);
	const floors = Math.floor(Math.min(m.top - m.bottom - 24, 60) / ch);
	const every = r.pick([0, 4, 6, 9]);
	if (every)
		for (let f = every; f < floors; f += every)
			t.piece(x, top - f * ch, z, m.w + 0.5, 0.3, m.l + 0.5, { skin: BLANK }, m);
	for (let side = 0; side < 4; side++) {
		const long = run(m, side);
		const cells = Math.max(1, Math.round(long / cw));
		const cell = long / cells;
		const at = (i: number) => (i + 0.5 - cells / 2) * cell;
		if (r.chance(0.35)) {
			// piers from the roof into the clouds
			const n = r.pick([3, 4, 5]);
			const middle = (top - t.deep) / 2;
			for (let i = 0; i <= n; i++)
				t.onWall(side, (i / n - 0.5) * (long - 0.7), middle, 0.7, t.deep + top, 0.5, 0.2, { skin: BLANK }, m);
			continue;
		}
		if (r.chance(0.55) && cells > 4) {
			// a stack of balconies
			const u = at(Math.floor(r(1, cells - 2))) + cell / 2;
			for (let f = 1; f < floors; f++) balcony(t, m, side, u, top - (f + 0.95) * ch, Math.min(3.4, long * 0.4));
		}
		if (r.chance(0.6))
			for (let i = 0; i < 7; i++)
				cooler(t, m, side, at(Math.floor(r(0, cells))), top - (Math.floor(r(1, floors)) + 0.85) * ch);
		if (r.chance(0.5)) pipes(t, m, side, (r.chance(0.5) ? 1 : -1) * (long / 2 - 0.7), top - 0.6);
		if (r.chance(0.22)) banner(t, m, side, r(-0.25, 0.25) * long, top - r(2, 5));
	}
}

function balcony(t: Tower, m: Mass, side: number, u: number, y: number, wide: number) {
	t.onWall(side, u, y, wide, 0.16, 1.3, 0.65, PALE, m);
	t.onWall(side, u, y + 0.5, wide, 0.85, 0.07, 1.27, { ...PALE, tone: 1 }, m);
	for (const s of [-1, 1]) t.onWall(side, u + (s * wide) / 2, y + 0.5, 0.07, 0.85, 1.3, 0.65, PALE, m);
}

function cooler(t: Tower, m: Mass, side: number, u: number, y: number) {
	t.onWall(side, u, y, 1, 0.7, 0.5, 0.33, { ...PALE, tone: 0.88 }, m);
	t.onWall(side, u, y, 0.62, 0.5, 0.06, 0.6, GREY, m);
}

function pipes(t: Tower, m: Mass, side: number, u: number, top: number) {
	for (const [du, thick] of [
		[0, 0.22],
		[0.36, 0.14],
	])
		t.onWall(
			side,
			u + du * -Math.sign(u),
			(top - t.deep) / 2,
			thick,
			t.deep + top,
			thick,
			0.22,
			{ ...PALE, tone: 0.74 },
			m,
		);
	for (let y = top - 1; y > -Math.min(t.deep, 40); y -= 4.6) t.onWall(side, u, y, 0.9, 0.12, 0.3, 0.16, GREY, m);
}

/** A long cloth hanging from two arms. */
function banner(t: Tower, m: Mass, side: number, u: number, top: number) {
	const long = t.r(8, 15);
	t.onWall(side, u, top - long / 2, 0.05, long, 1.8, 1.25, { ...PALE, tone: t.r.pick([1.04, 0.72]) }, m);
	for (const y of [top, top - long]) t.onWall(side, u, y, 0.09, 0.09, 2.3, 1.15, GREY, m);
}

/** The ways a tower can be built, each around its own middle with its main roof at 0. */
const KINDS = {
	slab(t: Tower) {
		const { r, w, l } = t;
		t.mass(0, 0, w, l, 0);
		const s = r.chance(0.5) ? 1 : -1;
		t.mass(s * w * 0.5, l * r(-0.2, 0.2), w * 0.34, l * 0.3, r(3, 7), { skin: BLANK });
	},
	setback(t: Tower) {
		const { r, w, l } = t;
		const tiers = r.pick([3, 4]);
		const drop = Math.min(t.deep - 10, r(26, 60));
		for (let i = 0; i < tiers; i++) {
			const k = 1 - i * 0.21;
			t.mass(0, 0, w * k, l * k, -drop * Math.pow(1 - i / (tiers - 1), 1.3));
		}
		if (r.chance(0.7)) spire(t, 0, 0, 0, w * 0.2, r(12, 26));
	},
	steps(t: Tower) {
		const { r, w, l } = t;
		const sx = r.chance(0.5) ? 1 : -1;
		const sz = r.chance(0.5) ? 1 : -1;
		for (const [i, k] of [1, 0.72, 0.46].entries())
			t.mass((sx * w * (1 - k)) / 2.05, (sz * l * (1 - k * 0.9)) / 2.1, w * k, l * k * 0.9, i * r(7, 11) - 18);
	},
	twin(t: Tower) {
		const { r, w, l } = t;
		const gap = w * 0.3;
		const side = (w - gap) / 2;
		const low = -r(4, 14);
		t.mass(-(gap + side) / 2, 0, side, l * 0.8, 0);
		t.mass((gap + side) / 2, 0, side, l * 0.8, low);
		for (const y of [low - 9, low - 31])
			if (y > -t.deep) t.mass(0, r(-0.1, 0.1) * l, gap + 1, l * 0.28, y, { skin: CURTAIN }, y - 4.4);
		t.mass(0, 0, w * 1.12, l, -Math.max(46, t.deep - 26), { skin: LOFTS });
	},
	drum(t: Tower) {
		const { r, w } = t;
		const a = w / 2;
		t.drum(0, 0, a, 0, { skin: r.pick([FINS, RIBBON, CURTAIN]) });
		t.drum(0, 0, a * 1.06, 0.5, { skin: BLANK }, -1.6);
		t.drum(0, 0, a * 0.62, r(4, 7), { skin: r.pick([FINS, BLANK]) });
		if (t.detail)
			for (let y = -15; y > -Math.min(t.deep, 70); y -= 16) t.drum(0, 0, a * 1.04, y, { skin: BLANK }, y - 1);
		if (r.chance(0.6)) mast(t, 0, 5, 0, r(8, 18));
	},
	obelisk(t: Tower) {
		const { r, w } = t;
		const k = r(0.45, 0.65);
		t.mass(0, 0, w, w, 0, { skin: r.pick([CURTAIN, FINS]), taper: [k, k] });
		t.piece(0, w * 0.55, 0, w * k, w * 1.1, w * k, { skin: CURTAIN, taper: [0, 0] });
		mast(t, 0, w * 1.0, 0, w * 0.6);
	},
	bundle(t: Tower) {
		const { r, w, l } = t;
		const plan = r.pick([
			[-22, 0, -34, -8, 4, 0, -34, -8, -22],
			[-40, -18, -40, 0, 6, -18, -26, 0, -26],
			[0, -12, -30, 0, -12, -30, -12, -30, -44],
		]);
		plan.forEach((top, i) => {
			const [x, z] = [(i % 3) - 1, Math.floor(i / 3) - 1];
			if (top > -t.deep) t.mass((x * w) / 3, (z * l) / 3, w / 3 - 0.12, l / 3 - 0.12, top);
		});
		if (r.chance(0.6)) mast(t, 0, 4, 0, r(12, 20));
	},
	split(t: Tower) {
		const { r, w, l } = t;
		const core = r(0.14, 0.22) * w;
		const half = (w - core) / 2;
		const s = r.chance(0.5) ? 1 : -1;
		t.mass((-s * (core + half)) / 2, 0, half, l, 0);
		t.mass((s * (core + half)) / 2, 0, half, l * 0.88, -r(5, 12));
		t.mass(0, 0, core + 0.4, l * 0.8, -r(1.5, 4), { skin: CURTAIN });
	},
	wedge(t: Tower) {
		const { r, w, l } = t;
		const rise = w * r(0.5, 0.9);
		const lean = r.chance(0.5) ? 1 : -1;
		t.mass(0, 0, w, l, 0, { skin: r.pick([CURTAIN, RIBBON]) });
		t.piece(0, rise / 2 - 0.02, 0, w, rise, l, { skin: BLANK, taper: [0.04, 1], lean });
		mast(t, lean * w * 0.4, rise * 0.9, 0, r(5, 9));
	},
	/** Still being built: bare floors on columns, and a crane at work. */
	frame(t: Tower) {
		const { r, w, l } = t;
		const floors = 4;
		t.mass(0, 0, w, l, -floors * 3.4 - 0.4);
		t.mass(0, 0, w * 0.3, l * 0.3, r(1, 4), { skin: BLANK });
		for (let f = 1; f <= floors; f++) t.piece(0, -(f - 1) * 3.4 - 0.2, 0, w, 0.4, l, PALE);
		for (const x of [-0.45, -0.15, 0.15, 0.45])
			for (const z of [-0.45, 0, 0.45]) t.piece(x * w, -floors * 1.7, z * l, 0.5, floors * 3.4, 0.5, PALE);
		crane(t, -w * 0.32, -floors * 3.4, l * 0.3, r(34, 46), r(26, 36));
	},
} satisfies Record<string, (t: Tower) => void>;
type Kind = keyof typeof KINDS;

/** A tower crane. All but its mast turns slowly, on world time. */
function crane(t: Tower, x: number, y: number, z: number, height: number, jib: number) {
	const wide = 0.95;
	const corners = [v(-wide, 0, -wide), v(wide, 0, -wide), v(wide, 0, wide), v(-wide, 0, wide)];
	const at = (c: Vector3, h: number) => v(x + c.x, y + h, z + c.z);
	for (const c of corners) t.beam(at(c, 0), at(c, height), 0.22, PALE);
	const brace = t.detail ? 3 : 6;
	for (let h = 0; h < height - 1; h += brace)
		corners.forEach((c, i) => t.beam(at(c, h), at(corners[(i + 1) % 4], Math.min(height, h + brace)), 0.12, PALE));
	const turning = t.parts.length;
	const top = y + height;
	const bar = (a: [number, number, number], b: [number, number, number], thick: number, look = PALE) =>
		t.beam(v(x + a[0], top + a[1], z + a[2]), v(x + b[0], top + b[1], z + b[2]), thick, look);
	t.piece(x, top + 1.2, z, 2.4, 2.4, 2.4, { paint: RED, tone: 1 });
	t.piece(x, top + 1.6, z + 1.25, 1.7, 1, 0.12, GREY);
	// the long arm, the short one with its weights, and the ropes that hold them
	const back = jib * 0.36;
	for (const s of [-0.8, 0.8]) bar([s, 2.6, -back], [s, 2.6, jib], 0.18);
	bar([0, 4.1, 0], [0, 4.1, jib], 0.18);
	for (let d = 0; d < jib - 1; d += brace) {
		const next = Math.min(jib, d + brace);
		for (const s of [-0.8, 0.8]) bar([s, 2.6, d], [0, 4.1, next], 0.11);
		bar([-0.8, 2.6, next], [0.8, 2.6, d], 0.11);
	}
	for (let d = 0; d < back; d += 2.4) bar([-0.8, 2.6, -d], [0.8, 2.6, -d], 0.14);
	t.piece(x, top + 1.6, z - back + 1.6, 2, 2.6, 2.6, { ...GREY, tone: 0.5 });
	bar([0, 2.4, 0], [0, 9, 0], 0.4);
	for (const end of [-back + 1, jib * 0.4, jib * 0.86]) bar([0, 9, 0], [0, end < 0 ? 2.6 : 4.1, end], 0.09, GREY);
	const load = t.r(0.45, 0.8) * jib;
	const hang = t.r(10, 20);
	bar([0, 2.6, load], [0, 2.6 - hang, load], 0.08, GREY);
	t.piece(x, top + 2 - hang, z + load, 2.6, 0.9, 1.4, { ...GREY, tone: 0.7 });
	t.piece(x, top + 9.2, z, 0.36, 0.36, 0.36, { paint: LAMP });
	// turn it to face some way, then let it swing about there
	const yaw = t.r(0, TAU);
	const pivot = t.point(x, 0, z);
	const slew = { x: pivot.x, z: pivot.z, reach: t.r(0.5, 0.9) };
	const facing = new Quaternion().setFromAxisAngle(UP, yaw);
	for (const p of t.parts.slice(turning)) {
		const o = yawed(v3(p.x - pivot.x, 0, p.z - pivot.z), yaw);
		p.x = pivot.x + o.x;
		p.z = pivot.z + o.z;
		p.turn = facing.clone().multiply(p.turn);
		p.slew = slew;
	}
}

/** A tall round mast with decks near its top: something to run toward. */
function needle(t: Tower) {
	const a = t.w / 2;
	const cone = (y0: number, y1: number, r0: number, r1: number, skin = BLANK) =>
		t.piece(0, (y0 + y1) / 2, 0, a * r0 * 2, y1 - y0, a * r0 * 2, { round: true, skin, taper: [r1 / r0, r1 / r0] });
	cone(-t.deep, -56, 1, 0.42, FINS);
	for (const y of [-96, -76])
		t.drum(0, 0, a * lerp(0.42, 1, (-56 - y) / (t.deep - 56)) * 1.12, y, { skin: BLANK }, y - 1.6);
	cone(-56, -46, 0.42, 0.98);
	t.drum(0, 0, a, -39, { skin: CURTAIN }, -46);
	t.drum(0, 0, a * 1.05, -37.5, { skin: BLANK }, -39);
	cone(-37.5, -31, 0.8, 0.4);
	t.drum(0, 0, a * 0.36, 0, { skin: FINS }, -34);
	cone(-6, 0, 0.36, 0.62);
	t.drum(0, 0, a * 0.62, 4, { skin: CURTAIN }, 0);
	cone(4, 9, 0.5, 0.24);
	cone(9, 40, 0.16, 0.05);
	mast(t, 0, 38, 0, 24);
	for (const s of [-1, 1]) t.piece(s * a * 1.08, -38, 0, 1, 1, 1, { paint: LAMP });
}

/** Two towers that carry a third across the gap between them: a gate to run through with your eyes. */
function gate(t: Tower) {
	const { w, l } = t;
	const leg = w * 0.27;
	for (const s of [-1, 1]) t.mass((s * (w - leg)) / 2, 0, leg, l, -20.5, { skin: PUNCHED });
	t.mass(0, 0, w + 1.6, l * 1.06, 0, { skin: CURTAIN }, -20);
	t.mass(w * 0.12, 0, w * 0.4, l * 0.6, 7, { skin: BLANK }, -1);
	t.mass(0, 0, w - leg * 2 + 1, l * 0.4, -64, { skin: CURTAIN }, -70);
	for (const s of [-1, 1]) mast(t, s * w * 0.42, 0, 0, 16);
}

// --- where things go ----------------------------------------------------------

/** A piece of ground seen from above. */
interface Rect {
	x0: number;
	x1: number;
	z0: number;
	z1: number;
}
interface Block extends Rect {
	y0: number;
	y1: number;
}

const rect = (x: number, z: number, w = 0, l = 0): Rect => ({
	x0: x - w / 2,
	x1: x + w / 2,
	z0: z - l / 2,
	z1: z + l / 2,
});
const spot = (p: Vector3) => rect(p.x, p.z);
const middle = (r: Rect) => ({
	x: (r.x0 + r.x1) / 2,
	z: (r.z0 + r.z1) / 2,
	half: Math.hypot(r.x1 - r.x0, r.z1 - r.z0) / 2,
});
/** Metres between two of them. */
const apart = (a: Rect, b: Rect) =>
	Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.z0 - b.z1, b.z0 - a.z1));

interface Leg {
	from: Vector3;
	to: Vector3;
	dir: Vector3;
}

/** The level as the city sees it: what to stay away from, and which way the runner looks. */
class Site {
	readonly level: Level;
	readonly weather: Weather;
	/** Everything solid, and the route itself in steps. */
	readonly solids: Block[];
	readonly route: Vector3[] = [];
	readonly bounds: Rect;
	/** The first and the last long straight of the route. */
	readonly legs: Leg[] = [];
	/** Lines of sight to keep open, and how wide they are at their far end. */
	readonly views: { from: Vector3; to: Vector3; wide: number }[] = [];
	private readonly flocks: Flock[];

	constructor(level: Level, weather: Weather) {
		this.level = level;
		this.weather = weather;
		const bodies = level.things.flatMap(t => ('body' in t ? [t.body] : []));
		this.solids = [...level.solids.map(s => s.body), ...bodies].map(({ min: a, max: b }) => ({
			...{ x0: a.x, x1: b.x, z0: a.z, z1: b.z },
			...{ y0: a.y, y1: b.y },
		}));
		const nodes = level.nodes.map(n => n.p);
		for (let i = 1; i < nodes.length; i++) {
			const steps = Math.ceil(Math.hypot(nodes[i].x - nodes[i - 1].x, nodes[i].z - nodes[i - 1].z));
			for (let k = 0; k < steps; k++) this.route.push(nodes[i - 1].clone().lerp(nodes[i], k / steps));
		}
		for (const p of this.route) p.y = this.ground(p);
		const all = this.solids;
		this.bounds = {
			x0: Math.min(...all.map(s => s.x0)),
			x1: Math.max(...all.map(s => s.x1)),
			z0: Math.min(...all.map(s => s.z0)),
			z1: Math.max(...all.map(s => s.z1)),
		};
		this.flocks = flocks(level);
		const legs = this.straights();
		const [first, last] = [legs[0], legs[legs.length - 1]];
		if (first) this.legs.push(first);
		if (last && last.dir.dot(first.dir) < 0.8) this.legs.push(last);
		for (const { from, dir } of this.legs)
			this.views.push({ from, to: from.clone().addScaledVector(dir, 460), wide: 60 });
	}

	/** The highest surface under a point of the route, or of the nearest piece. */
	private ground(p: Vector3): number {
		let best = 0;
		let near = Infinity;
		for (const s of this.solids) {
			const d = apart(s, spot(p));
			if (d > near + 0.01 || (d > near - 0.01 && s.y1 < best)) continue;
			near = d;
			best = s.y1;
		}
		return best;
	}

	private straights(): Leg[] {
		const legs: Leg[] = [];
		const { route } = this;
		let start = 0;
		const close = (end: number) => {
			const [from, to] = [route[start], route[end]];
			const dir = to.clone().sub(from).setY(0);
			if (dir.length() > 24) legs.push({ from, to, dir: dir.normalize() });
			start = end;
		};
		const heading = (i: number) => route[Math.min(route.length - 1, i + 9)].clone().sub(route[i]).setY(0).normalize();
		let along = heading(0);
		for (let i = 1; i < route.length - 9; i++)
			if (heading(i).dot(along) < 0.75) {
				close(i);
				along = heading(Math.min(route.length - 1, i + 6));
			}
		close(route.length - 1);
		return legs;
	}

	/** How far a place is from the level, and the lowest and highest things to stand on around there. */
	around(r: Rect): { away: number; low: number; high: number } {
		let away = Infinity;
		let low = Infinity;
		let high = -Infinity;
		for (const s of this.solids) away = Math.min(away, apart(r, s));
		for (const p of this.route) away = Math.min(away, apart(r, spot(p)));
		for (const s of this.solids) {
			if (apart(r, s) > Math.max(away + 26, 50)) continue;
			low = Math.min(low, s.y1);
			high = Math.max(high, s.y1);
		}
		return { away, low, high };
	}

	/** The highest something may be here without taking the runner's sun, or crowding it. */
	sunlit(r: Rect): number {
		const { sun } = this.weather;
		const flat = Math.hypot(sun.x, sun.z);
		const rise = sun.y / flat;
		const { x, z, half } = middle(r);
		let max = Infinity;
		for (let i = 0; i < this.route.length; i += 4) {
			const p = this.route[i];
			const along = ((x - p.x) * sun.x + (z - p.z) * sun.z) / flat;
			if (along < 0) continue;
			const beside = Math.abs((x - p.x) * sun.z - (z - p.z) * sun.x) / flat;
			if (beside < half + 7) max = Math.min(max, p.y + (along - half) * rise * 0.85 - 6);
			if (beside < half + along * 0.2 && along < 420) max = Math.min(max, p.y + along * rise * 0.42);
		}
		return max;
	}

	/** The highest a tower may be here, so that it also stays out of the birds' way and the views at the end of a straight. */
	ceiling(r: Rect): number {
		const { x, z, half } = middle(r);
		let max = this.sunlit(r);
		for (const { from, to, wide } of this.views) {
			const dir = to.clone().sub(from).setY(0);
			const long = dir.length();
			dir.divideScalar(long);
			const along = (x - from.x) * dir.x + (z - from.z) * dir.z;
			const beside = Math.abs((x - from.x) * dir.z - (z - from.z) * dir.x);
			if (along > 0 && along < long + 90 && beside < half + 12 + wide * Math.min(1, along / long))
				max = Math.min(max, from.y - 17 + Math.max(0, along - 200) * 0.06);
		}
		for (const { centre, radius } of this.flocks) {
			const d = Math.abs(Math.hypot(x - centre.x, z - centre.z) - radius);
			if (d < half + 9) max = Math.min(max, centre.y - 9);
		}
		return max;
	}
}

/** The landmarks at the end of the views, then towers in rings, larger and simpler with distance. */
function* skyline(site: Site, r: Dice): Work<Tower[]> {
	const { cloudTop } = site.weather;
	const towers: Tower[] = [];
	const plots: { x: number; z: number; w: number; l: number; yaw: number }[] = [];
	const free = (x: number, z: number, w: number, l: number, yaw: number, street: number) =>
		plots.every(p => {
			if (p.yaw === yaw) {
				const d = yawed(v3(p.x - x, 0, p.z - z), -yaw);
				return Math.abs(d.x) > (p.w + w) / 2 + street || Math.abs(d.z) > (p.l + l) / 2 + street;
			}
			return Math.hypot(p.x - x, p.z - z) > (Math.hypot(p.w, p.l) + Math.hypot(w, l)) / 2 + street * 0.5;
		});
	const raise = (t: Tower, kind: (t: Tower) => void) => {
		plots.push({ x: t.x, z: t.z, w: t.w, l: t.l, yaw: t.yaw });
		kind(t);
		stack(t);
		if (t.detail)
			for (const m of t.masses) {
				if (!m.boxy || m.top - m.bottom < 8 || m.w < 5 || m.l < 5) continue;
				if (!m.above || m.above.w * m.above.l < m.w * m.l * 0.8) roof(t, m);
				if (t.detail === 2) walls(t, m);
			}
		towers.push(t);
	};

	for (const [i, { to, dir }] of site.legs.entries()) {
		const size = i ? 62 : 46;
		const height = i ? 74 : 128;
		// straight ahead, or as little to the side as leaves the sun free, and past everything there is to run on
		for (let k = 0; k < 40; k++) {
			const aside = (k % 2 ? 1 : -1) * Math.ceil((k % 10) / 2) * 0.09;
			const p = yawed(dir, aside)
				.multiplyScalar(140 + Math.floor(k / 10) * 45)
				.add(to);
			const plot = rect(p.x, p.z, size, size);
			if (site.sunlit(plot) < to.y + height + 60 || site.around(plot).away < 100) continue;
			site.views.push({ from: site.legs[i].from, to: p.clone(), wide: size / 2 + 12 });
			p.y = to.y + height;
			raise(new Tower(p, Math.atan2(-dir.x, -dir.z), size, i ? 26 : size, 1, 150, r, cloudTop), i ? gate : needle);
			break;
		}
		yield;
	}

	// where the city is tallest
	const heart = site.route[Math.floor(site.route.length / 2)];
	const hills = Array.from({ length: 7 }, (_, i) => {
		const a = (i / 7) * TAU + r(-0.3, 0.3);
		const d = r(150, 430);
		return {
			x: heart.x + Math.cos(a) * d,
			z: heart.z + Math.sin(a) * d,
			size: r(60, 120),
			top: r(50, 95) + d * 0.16,
		};
	});
	const mean = site.route.reduce((s, p) => s + p.y, 0) / site.route.length;
	const rings = [
		{ pitch: 27, from: 20, to: 78, size: [11, 19], street: 7 },
		{ pitch: 38, from: 78, to: 230, size: [15, 28], street: 9 },
		{ pitch: 62, from: 230, to: 640, size: [24, 46], street: 12 },
	];
	const { bounds: b } = site;
	let cranes = 0;
	for (const ring of rings)
		for (let gx = b.x0 - ring.to; gx < b.x1 + ring.to; gx += ring.pitch) {
			for (let gz = b.z0 - ring.to; gz < b.z1 + ring.to; gz += ring.pitch) {
				const x = gx + r(-0.2, 0.2) * ring.pitch;
				const z = gz + r(-0.2, 0.2) * ring.pitch;
				const w = r(ring.size[0], ring.size[1]);
				const l = r(ring.size[0], ring.size[1]);
				// districts far from the route lie on streets of their own
				const district = Math.sin(x * 0.011 + 1.7) * Math.cos(z * 0.009 - 0.6);
				const yaw = ring.from > 200 ? Math.round(district * 2.4) * 0.3 : 0;
				const across = yaw ? Math.hypot(w, l) : 0;
				const plot = rect(x, z, across || w, across || l);
				const { away, low, high } = site.around(plot);
				if (away < Math.max(ring.from, 24) || away > ring.to || r.chance(0.1)) continue;
				if (!free(x, z, w, l, yaw, ring.street)) continue;
				let top: number;
				const under = Math.max(cloudTop + 12, low - r(12, 28));
				if (away < 34) top = r.chance(0.7) ? under : high + r(16, 44);
				else if (away < 78) top = r.chance(0.42) ? under : high + r(14, 56);
				else {
					const hill = hills.reduce(
						(s, h) => Math.max(s, h.top * Math.exp(-((x - h.x) ** 2 + (z - h.z) ** 2) / (2 * h.size ** 2))),
						0,
					);
					top = mean + r(-24, 26) + hill * r(0.6, 1.15) + (away > 230 ? r(0, 30) : 0);
				}
				const most = site.ceiling(plot);
				if (top > most) top = away < 78 ? Math.min(most, under) : most - r(0, 14);
				if (away < 78 && top > low - 8 && top < high + 12) continue;
				if (top < cloudTop + 3) continue;
				const shows = top - cloudTop;
				const kinds: Kind[] = ['slab', 'slab', 'steps', 'split'];
				if (shows > 34) kinds.push('setback', 'setback', 'twin', 'bundle', 'drum', 'wedge');
				if (shows > 60) kinds.push('obelisk', 'setback', 'bundle');
				if (shows > 26 && away < 230) kinds.push('drum');
				// a crane's arm must stay well away from the route
				if (shows > 26 && away > 62 && away < 230 && cranes < 7) kinds.push('frame', 'frame');
				const detail = away < 58 ? 2 : away < 230 ? 1 : 0;
				const kind = r.pick(kinds);
				if (kind === 'frame') cranes++;
				raise(new Tower(v3(x, top, z), yaw, w, l, detail, away, r, cloudTop), KINDS[kind]);
				yield;
			}
			yield;
		}
	return towers;
}

/** Note which volumes of a tower carry others. */
function stack(t: Tower) {
	for (const m of t.masses)
		for (const o of t.masses) {
			if (o === m || o.top <= m.top || (m.above && m.above.top >= o.top)) continue;
			const d = yawed(v3(o.x - m.x, 0, o.z - m.z), -t.yaw);
			if (Math.abs(d.x) < (o.w + m.w) / 2 && Math.abs(d.z) < (o.l + m.l) / 2) m.above = o;
		}
}

/** The room a part takes. Everything on the level's own towers is square to the world. */
function room(q: Part): Block {
	const across = Math.abs(q.turn.y) > 0.1 && Math.abs(q.turn.y) < 0.9;
	const [w, l] = across ? [q.l, q.w] : [q.w, q.l];
	return { ...rect(q.x, q.z, w, l), y0: q.y - q.h / 2, y1: q.y + q.h / 2 };
}

/** Things on the level's own towers, below their roofs and out of the runner's way, and what holds up its loose blocks. */
function* dress(site: Site, r: Dice): Work<Tower[]> {
	const { level } = site;
	const towers: Tower[] = [];
	for (const own of level.solids.keys()) {
		towers.push(dressed(site, own, r));
		yield;
	}
	return towers;
}

function dressed(site: Site, own: number, r: Dice): Tower {
	const { level, solids, route, weather } = site;
	const s = level.solids[own];
	const { body, size } = s;
	const box = solids[own];
	const others = solids.filter((_, i) => i !== own);
	const free = (q: Part, gap: number) => {
		const a = room(q);
		return !others.some(o => o.y0 < a.y1 + 1 && o.y1 > a.y0 - 2 && apart(a, o) < gap);
	};
	const m = massOf(s);
	// its own bulk is what shades its far side
	m.sunward = m;
	const t = new Tower(v3(m.x, m.top, m.z), m.yaw, m.w, m.l, 2, 0, r, weather.cloudTop);
	if (s.tower) {
		hang(t, m, weather.cloudTop);
		const spots = route.map(spot);
		const beside = spots.filter(p => apart(box, p) > 0 && apart(box, p) < 2.6);
		const open = t.parts.filter(q => {
			const taken = room(q);
			return free(q, 1) && !spots.some(p => apart(taken, p) < 3.4);
		});
		t.parts.length = 0;
		// where the route runs along its walls they stay bare
		if (beside.length < 14)
			for (const f of [1, 6, 11]) {
				const ledge = t.piece(0, -f * 3.1, 0, m.w + 0.4, 0.24, m.l + 0.4, { skin: BLANK, tone: 0.98 }, m);
				if (!free(ledge, 0.3)) t.parts.pop();
			}
		t.parts.push(...open);
		return t;
	}
	// loose blocks stand on slender columns, unless they rest on something
	if (body.tilted || others.some(o => o.y1 > box.y0 - 0.4 && o.y0 < box.y0 - 0.1 && apart(o, box) < 0.05)) return t;
	const long = Math.max(m.w, m.l);
	const thick = Math.min(0.7, Math.min(m.w, m.l) * 0.7);
	for (const k of long > 7 ? [-0.32, 0.32] : [0]) {
		const [x, z] = m.w > m.l ? [k * long, 0] : [0, k * long];
		const h = t.deep - size.y;
		const column = t.piece(x, -size.y - h / 2, z, thick, h, thick, { skin: BLANK, tone: 0.9 });
		if (free(column, 1.4)) t.piece(x, -size.y - 0.35, z, thick * 1.7, 0.7, thick * 1.7, { ...PALE, tone: 0.85 });
		else t.parts.pop();
	}
	return t;
}

/** Balconies, coolers, pipes and banners between the windows of one of the level's towers. See blockMaterial. */
function hang(t: Tower, m: Mass, cloudTop: number) {
	const { r } = t;
	const [cell, floor] = [1.5, 3.1];
	const deep = Math.floor((m.top - cloudTop) / floor);
	for (let side = 0; side < 4; side++) {
		const long = run(m, side);
		const cells = Math.floor(long / cell / 2 - 1);
		const column = () => (Math.floor(r(-cells, cells)) + 0.5) * cell;
		if (r.chance(0.7)) {
			const u = column() + cell / 2;
			const first = Math.floor(r(1, 4));
			for (let f = first; f < Math.min(deep, first + r(3, 9)); f++) balcony(t, m, side, u, -(f + 0.92) * floor, 3);
		}
		for (let i = 0; i < long / 3; i++) {
			const f = Math.floor(r(1, Math.min(deep, 9)));
			cooler(t, m, side, column(), -(f + 0.86) * floor);
		}
		if (r.chance(0.75)) pipes(t, m, side, (r.chance(0.5) ? 1 : -1) * (long / 2 - 0.6), -0.7);
		if (r.chance(0.4)) banner(t, m, side, r(-0.35, 0.35) * long, -r(2.4, 4));
	}
}

/** Cables that sag from the walls of the level's towers to their neighbours, well below the roofs. */
function* cables(site: Site, city: Tower[], r: Dice): Work<Tower> {
	const lines = new Tower(v3(), 0, 1, 1, 2, 0, r, site.weather.cloudTop);
	const string = (a: Vector3, b: Vector3) => {
		const [parts, sag] = [9, a.distanceTo(b) * r(0.06, 0.12)];
		const at = (i: number) =>
			a
				.clone()
				.lerp(b, i / parts)
				.add(v3(0, -Math.sin((i / parts) * Math.PI) * sag, 0));
		for (let i = 0; i < parts; i++) lines.wire(at(i), at(i + 1), 0.045, { ...GREY, tone: 0.42 });
	};
	for (const { body, tower } of site.level.solids) {
		if (!tower) continue;
		yield;
		const { min: lo, max: hi, pos } = body;
		const near = city.filter(t => t.away < 40 && t.y > hi.y - 22 && Math.hypot(t.x - pos.x, t.z - pos.z) < 62);
		for (const t of near.slice(0, 2)) {
			const to = v3(t.x, Math.min(t.y, hi.y) - r(5, 11), t.z);
			const from = v3(limit(to.x, lo.x, hi.x), hi.y - r(5, 9), limit(to.z, lo.z, hi.z));
			const crosses = (p: Vector3) => {
				const k = limit(p.clone().sub(from).dot(to.clone().sub(from)) / from.distanceToSquared(to), 0.04, 1);
				const q = from.clone().lerp(to, k);
				return Math.hypot(q.x - p.x, q.z - p.z) < 3;
			};
			if (site.route.some(crosses)) continue;
			string(from, to);
			string(from.clone().setY(from.y - 0.5), to.clone().setY(to.y - 1.4));
		}
	}
	return lines;
}

/** For each volume, find the one that takes most of its sun. */
function* shadows(towers: Tower[], { level, weather: { sun } }: Site): Work<void> {
	const flat = Math.hypot(sun.x, sun.z);
	const masses = towers.flatMap(t => t.masses.filter(m => m.w > 5 && m.l > 5));
	for (const s of level.solids) if (s.tower) masses.push(massOf(s));
	const blockers = masses.map(m => {
		const [c, s] = [Math.cos(m.yaw), Math.sin(m.yaw)];
		// one over the way to the sun, in its own frame
		const [kx, kz] = [1 / (sun.x * c - sun.z * s + 1e-6), 1 / (sun.x * s + sun.z * c + 1e-6)];
		return { m, c, s, kx, kz };
	});
	type Blocker = (typeof blockers)[number];
	/** How far below the shadow's edge a place is. Negative in the sun. */
	const depth = ({ m, c, s, kx, kz }: Blocker, x: number, z: number): number => {
		const [dx, dz] = [x - m.x, z - m.z];
		const [qx, qz] = [(dx * c - dz * s) * kx, (dx * s + dz * c) * kz];
		const [rx, rz] = [Math.abs((m.w / 2) * kx), Math.abs((m.l / 2) * kz)];
		const enter = Math.max(-qx - rx, -qz - rz, 0);
		return enter < Math.min(rx - qx, rz - qz) ? m.top - enter * sun.y : -Infinity;
	};
	for (const t of towers) {
		yield;
		const near = blockers.filter(({ m }) => {
			const [dx, dz] = [m.x - t.x, m.z - t.z];
			const along = (dx * sun.x + dz * sun.z) / flat;
			const beside = Math.abs(dx * sun.z - dz * sun.x) / flat;
			return along > 2 && along < 180 && beside < 40 && !t.masses.includes(m);
		});
		for (const m of t.masses) {
			if (m.top - m.bottom < 5) continue;
			let most = 0;
			const [c, s] = [Math.cos(m.yaw), Math.sin(m.yaw)];
			for (const b of near) {
				let taken = 0;
				for (let i = 0; i < 5; i++) {
					// the middle, then the corners
					const x = i && (i & 1 ? m.w : -m.w) / 2;
					const z = i && (i & 2 ? m.l : -m.l) / 2;
					taken += limit(depth(b, m.x + x * c + z * s, m.z + z * c - x * s) - (m.top - 45), 0, 45);
				}
				if (taken <= most) continue;
				most = taken;
				m.sunward = b.m;
			}
		}
	}
}

/** A tower of the level as a volume that throws shadows. */
function massOf({ body, size }: Solid): Mass {
	const yaw = 2 * Math.atan2(body.quat.y, body.quat.w);
	const { x, z } = body.pos;
	return { x, z, w: size.x, l: size.z, top: body.max.y, bottom: body.min.y, yaw, boxy: true };
}

// --- drawing -----------------------------------------------------------------

const FACETS = 20;

/** A drum of flat facets, 2 m across and 2 m high. */
function drumShape(): BufferGeometry {
	const position: number[] = [];
	const normal: number[] = [];
	const index: number[] = [];
	const rim = (i: number) => [Math.sin((i / FACETS) * TAU), Math.cos((i / FACETS) * TAU)];
	for (let i = 0; i < FACETS; i++) {
		const [n0, n1] = rim(i + 0.5);
		const base = position.length / 3;
		for (const { x: k, z: y } of CORNERS) {
			const [x, z] = rim(k > 0 ? i + 1 : i);
			position.push(x, y, z);
			normal.push(n0, 0, n1);
		}
		index.push(base, base + 1, base + 2, base, base + 2, base + 3);
	}
	for (const y of [1, -1]) {
		const base = position.length / 3;
		for (let i = 0; i < FACETS; i++) {
			const [x, z] = rim(i);
			position.push(x, y, z);
			normal.push(0, y, 0);
			if (i > 1) index.push(base, base + (y > 0 ? i - 1 : i), base + (y > 0 ? i : i - 1));
		}
	}
	const g = new BufferGeometry();
	g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
	g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
	g.setIndex(index);
	return g;
}

/** Four numbers each, in this order. See `cityMaterial` for what they mean. */
const FIELDS = ['place', 'turn', 'extent', 'shape', 'skin', 'sunward', 'above', 'tops'] as const;
const NOWHERE = -1e4;

function* draw(parts: Part[], shape: BufferGeometry, material: NodeMaterial): Work<Mesh> {
	const stride = FIELDS.length * 4;
	const data = new Float32Array(parts.length * stride);
	const shadow = (m?: Mass) => (m ? [m.x, m.z, m.w / 2, m.l / 2] : [0, 0, 0, 0]);
	for (const [i, p] of parts.entries()) {
		if (i % 200 === 0) yield;
		const { slew, mass, turn: q, taper = [1, 1] } = p;
		const [a, b] = [mass?.sunward, mass?.above];
		data.set(
			[
				...[p.x, p.y, p.z, p.seed + (p.sunk ? 1 : 0)],
				...[q.x, q.y, q.z, q.w],
				...[p.w / 2, p.h / 2, p.l / 2, p.tone ?? 1],
				...[taper[0], taper[1], p.lean ?? 0, p.paint ?? WALL],
				...(p.skin ?? BLANK),
				// a piece that turns keeps its axis and reach where others keep their shadow
				...(slew ? [slew.x, slew.z, -1, slew.reach] : shadow(a)),
				...shadow(b),
				...[a && !slew ? a.top : NOWHERE, a?.yaw ?? slew?.x ?? 0, b?.top ?? NOWHERE, b?.yaw ?? 0],
			],
			i * stride,
		);
	}
	const g = new InstancedBufferGeometry();
	g.index = shape.index;
	for (const name of ['position', 'normal']) g.setAttribute(name, shape.attributes[name]);
	const buffer = new InstancedInterleavedBuffer(data, stride);
	FIELDS.forEach((name, i) => g.setAttribute(name, new InterleavedBufferAttribute(buffer, 4, i * 4)));
	g.instanceCount = parts.length;
	const mesh = new Mesh(g, material);
	mesh.frustumCulled = false;
	mesh.matrixAutoUpdate = false;
	return mesh;
}

/** Turn p by the unit quaternion q. */
const turned = Fn(([p, q]: [Vec3, Vec4]) => p.add(cross(q.xyz, cross(q.xyz, p).add(p.mul(q.w))).mul(2)));

/** Turn a flat vector by minus yaw: from the world into a volume's own frame. */
const into = Fn(([p, yaw]: [Vec2, Float]) => {
	const c = cos(yaw).toVar();
	const s = sin(yaw).toVar();
	return vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
});

/** How much of a pixel at x, w wide, lies between `gap` and 1 - `gap` of a whole cell. Exact, so it never shimmers. */
const share = Fn(([x, w, gap]: [Float, Float, Float]) => {
	const open = max(gap.mul(2).oneMinus(), 0).toVar();
	const upTo = (a: Float) =>
		floor(a)
			.mul(open)
			.add(clamp(fract(a).sub(gap), 0, open));
	return upTo(x.add(w.mul(0.5)) as Float)
		.sub(upTo(x.sub(w.mul(0.5)) as Float))
		.div(w);
});

/** 1 where a volume (half size `half`, `rise` higher than here) hides the sun. `q` and `sun` are in its own frame. */
const hides = Fn(([q, sun, half, rise, eye]: [Vec2, Vec2, Vec2, Float, Float]) => {
	const k = vec2(1).div(sun.add(1e-5)).toVar();
	const a = half.negate().sub(q).mul(k).toVar();
	const b = half.sub(q).mul(k).toVar();
	const lo = min(a, b).toVar();
	const hi = max(a, b).toVar();
	const enter = max(max(lo.x, lo.y), 0).toVar();
	const leave = min(hi.x, hi.y);
	const soft = enter.mul(0.012).add(eye.mul(0.0014)).add(0.03).toVar();
	return smoothstep(soft.negate(), soft, rise.sub(enter.mul(world.sunDir.y))).mul(
		smoothstep(soft.mul(0.5), soft.mul(2), leave.sub(enter)),
	);
});

/** Light for what is far from the runner: like shade(), without the shadow map and the lamps. */
const distant = Fn(([color, n, p, sun, open, glow]: [Vec3, Vec3, Vec3, Float, Float, Vec3]) => {
	const facing = max(dot(n, world.sunDir), 0).mul(sun);
	const light = world.sunColor.mul(facing.add(0.12)).add(domeLight(n).mul(open));
	return hazed(color.mul(light).add(glow) as Vec3, p);
});

/** Near the runner, further off, and the feet of towers, which dissolve into the clouds. */
const BANDS = ['near', 'far', 'mist'] as const;
type Band = (typeof BANDS)[number];

/**
 * Walls, windows and roofs. Speaks the same language as the level's blocks: panels, floors, thin ink on the edges, and
 * panes that mirror the sky, each tilted a little differently, so a facade glitters as you run past.
 */
function cityMaterial(band: Band, round: boolean): NodeMaterial {
	const near = band === 'near';
	const m = new NodeMaterial();
	if (band === 'mist') m.transparent = true;
	const [place, turn, extent, shape, skin, sunward, above, tops] = FIELDS.map(name => attribute(name, 'vec4') as Vec4);
	const unit = attribute('position', 'vec3') as Vec3;
	const side = attribute('normal', 'vec3') as Vec3;

	// thin things never get thinner than a pixel: they fade instead
	const away = place.xyz.distance(world.runner);
	const least = away.mul(select(shape.w.greaterThan(2.5), float(0.0014), float(0.0007)));
	const size = max(extent.xyz, vec3(least));
	const narrow = shape.xy.oneMinus();
	const shrink = mix(vec2(1), shape.xy, step(0, unit.y));
	const local = vec3(
		unit.x.mul(shrink.x).add(shape.z.mul(shrink.x.oneMinus())).mul(size.x),
		unit.y.mul(size.y),
		unit.z.mul(shrink.y).mul(size.z),
	);
	const slope = narrow.mul(size.xz).div(size.y.mul(2));
	const leaning = vec3(
		side.x,
		side.y.add(abs(side.x).mul(slope.x).mul(side.x.mul(shape.z).oneMinus())).add(abs(side.z).mul(slope.y)),
		side.z,
	);
	// cranes turn, on world time
	const slews = sunward.z.lessThan(-0.5);
	const angle = select(slews, sin(world.wtime.mul(0.09).add(tops.y)).mul(sunward.w), float(0));
	const about = (q: Vec3, axis: Vec2) => {
		const c = cos(angle);
		const s = sin(angle);
		const d = q.xz.sub(axis);
		return vec3(d.x.mul(c).add(d.y.mul(s)).add(axis.x), q.y, d.y.mul(c).sub(d.x.mul(s)).add(axis.y)) as Vec3;
	};
	const still = turned(local as Vec3, turn).add(place.xyz) as Vec3;
	const p0 = about(still, sunward.xy as Vec2);
	m.positionNode = p0;

	const here = varying(vec4(local, place.w)) as Vec4;
	const half4 = varying(vec4(size, extent.w)) as Vec4;
	const form = varying(shape) as Vec4;
	const cells = varying(skin) as Vec4;
	const flat = varying(side) as Vec3;
	const thin = max(extent.x.div(size.x), extent.z.div(size.z));
	const normal4 = varying(vec4(about(turned(normalize(leaning) as Vec3, turn) as Vec3, vec2(0) as Vec2), thin)) as Vec4;
	const sunFlat = world.sunDir.xz as unknown as Vec2;
	const frame = (box: Vec4, yaw: Float) => varying(vec4(into(p0.xz.sub(box.xy), yaw), into(sunFlat, yaw))) as Vec4;
	const a4 = frame(sunward, tops.y as Float);
	const b4 = frame(above, tops.w as Float);
	const halves = varying(vec4(sunward.zw, above.zw)) as Vec4;
	const rises = varying(vec2(tops.x, tops.z)) as Vec2;

	m.fragmentNode = Fn(() => {
		const p = positionWorld as Vec3;
		const seed = fract(here.w).toVar();
		const stands = step(here.w, 1);
		const n = normalize(normal4.xyz).toVar() as Vec3;
		const toEye = cameraPosition.sub(p).toVar();
		const eye = toEye.length().toVar();
		const view = toEye.div(max(eye, 0.001)).toVar() as Vec3;
		const paint = form.w;
		const wall = step(paint, 0.5).toVar();
		const onTop = step(0.5, abs(flat.y)).toVar();
		const isX = step(0.5, abs(flat.x)).toVar();

		// where on its face: `across` and `down` in metres, and how far to the nearest edge
		const t = here.y.div(half4.y).mul(0.5).add(0.5);
		const wide = mix(vec2(1), form.xy, t).mul(half4.xz).toVar();
		const mid = form.z.mul(half4.x.sub(wide.x));
		const flank = select(isX.greaterThan(0.5), wide.y, wide.x);
		const reach = (round ? wide.x.mul(Math.sin(Math.PI / FACETS)) : flank).toVar() as Float;
		const across = (
			round ? here.x.mul(flat.z).sub(here.z.mul(flat.x)) : select(isX.greaterThan(0.5), here.z, here.x.sub(mid))
		).toVar() as Float;
		const down = half4.y.sub(here.y).toVar();
		const roofEdge = round
			? wide.x.sub(length(here.xz))
			: min(wide.x.sub(abs(here.x.sub(mid))), wide.y.sub(abs(here.z)));
		const ends = half4.y.sub(abs(here.y));
		const edge = mix(round ? ends : min(ends, reach.sub(abs(across))), roofEdge, onTop).toVar() as Float;
		const small = min(half4.x, min(half4.y, half4.z));

		const color = vec3(0.86, 0.868, 0.88).mul(half4.w).toVar();
		const glow = vec3(0).toVar();
		const rough = float(0.78).toVar();

		// windows: whole ones only, so the last cell never gets cut
		const count = max(floor(reach.mul(2).div(cells.x).add(0.5)), 1).toVar();
		const grid = vec2(across.div(reach.mul(2)).add(0.5).mul(count), down.div(cells.y)).toVar();
		const fw = max(fwidth(grid), vec2(0.004)).toVar();
		const cell = floor(grid).toVar();
		const crisp = clamp(max(fw.x, fw.y).mul(1.7).oneMinus()).toVar();
		const id = cell
			.add(floor(seed.mul(91)))
			.add(flat.xz.mul(19))
			.toVar();
		// a few floors are machinery behind louvres
		const turnOf = mod(cell.y.add(floor(seed.mul(13))), 13);
		const machines = step(turnOf, 0.5).mul(step(1, cell.y)).mul(step(cells.z, 0.49)).toVar();
		const glazed = wall.mul(onTop.oneMinus()).mul(step(0.95, grid.y)).mul(machines.oneMinus()).toVar();
		const pane = share(grid.x, fw.x, cells.z)
			.mul(share(grid.y, fw.y, cells.w))
			.mul(glazed)
			.toVar();

		// sun: hidden by the tower next door, or by what stands on this roof
		const sun = hides(a4.xy, a4.zw, halves.xy, rises.x.sub(p.y) as Float, eye)
			.oneMinus()
			.toVar();
		sun.mulAssign(hides(b4.xy, b4.zw, halves.zw, rises.y.sub(p.y) as Float, eye).oneMinus());
		sun.mulAssign(patches(p));

		if (band === 'mist') {
			// seen through haze and drawn in many layers: only what still shows there
			const lines = max(seam(grid.x, float(0.004)), seam(grid.y, float(0.006)))
				.mul(wall)
				.mul(0.26);
			const bright = smoothstep(-0.02, 0.1, dot(n, world.sunDir)).mul(0.3).add(0.62).toVar();
			const slant = dot(n, view).clamp(0, 1).oneMinus().toVar();
			const plain = mix(color.mul(0.97).mul(lines.oneMinus()), vec3(0.31, 0.35, 0.405).mul(bright), pane);
			const image = mix(world.horizon, world.zenith, 0.45)
				.mul(slant.mul(slant).mul(slant).mul(slant).mul(0.62).add(0.19))
				.mul(bright)
				.mul(pane);
			const foot = distant(plain as Vec3, n, p, sun, float(1), image as Vec3);
			return vec4(mix(world.haze, foot, normal4.w), misty(p).oneMinus());
		}

		// panels and floors
		const tone = hash(mix(id, floor(here.xz.div(3).add(0.5)).add(seed.mul(71)), onTop) as Vec2).toVar();
		color.mulAssign(tone.mul(0.06).mul(crisp).mul(wall).oneMinus());
		const joints = max(
			seam(select(onTop.greaterThan(0.5), here.x.div(3), grid.x) as Float, float(0.004)),
			seam(select(onTop.greaterThan(0.5), here.z.div(3), grid.y) as Float, float(0.006)),
		);
		color.mulAssign(joints.mul(wall).mul(0.26).oneMinus());
		const louvre = share(grid.y.mul(7) as Float, fw.y.mul(7) as Float, float(0.28));
		color.mulAssign(machines.mul(wall).mul(onTop.oneMinus()).mul(louvre.mul(0.34).add(0.06)).oneMinus());

		// ink along the edges, and a coping around each roof
		const aa = fwidth(edge).toVar();
		const ink = smoothstep(aa.mul(0.6).add(0.004), aa.mul(1.7).add(0.008), edge)
			.oneMinus()
			.mul(smoothstep(190, 20, eye).mul(0.75).add(0.25))
			.mul(smoothstep(0.03, 0.4, small));
		color.mulAssign(ink.mul(0.4).oneMinus());
		const big = wall.mul(onTop).mul(smoothstep(1.5, 3, min(half4.x, half4.z)));
		color.mulAssign(
			smoothstep(0.45, 0.5, roofEdge)
				.mul(smoothstep(2.6, 0.5, roofEdge).mul(0.16).add(0.05))
				.mul(big)
				.oneMinus(),
		);

		// sky: less in corners, and less the deeper between the towers
		const corner = length(max(abs(b4.xy).sub(halves.zw), 0));
		const open = exp(corner.mul(-0.42)).mul(0.5).mul(onTop).mul(step(-5000, rises.y)).oneMinus().toVar();
		open.mulAssign(
			mix(smoothstep(0, min(4, half4.y), here.y.add(half4.y)).mul(0.35).add(0.65), 1, max(onTop, stands.oneMinus())),
		);

		// glass
		const tint = mix(0.5, hash(id), crisp).toVar();
		const curtain = smoothstep(0.24, 0.08, cells.z.add(cells.w)).toVar();
		const room = mix(vec3(0.2, 0.235, 0.29), vec3(0.42, 0.46, 0.52), tint).toVar();
		if (near) {
			const f = fract(grid);
			const drop = hash(id.add(41));
			const blind = step(0.52, hash(id.add(53))).mul(step(f.y, drop.mul(0.7).add(0.1)));
			room.assign(mix(room, vec3(0.7, 0.72, 0.74), blind.mul(crisp).mul(0.75)));
			const bar = seam(grid.x.sub(0.5) as Float, float(0.012));
			pane.mulAssign(bar.mul(0.55).oneMinus());
		}
		// the wall is thick: it throws a shadow on the glass set into it
		const east = normalize(vec3(n.z, 0, n.x.negate()).add(1e-5));
		const handed = round ? float(1) : flat.z.sub(flat.x);
		const deepness = float(0.2).div(max(dot(world.sunDir, n), 0.25));
		const shift = vec2(
			dot(world.sunDir, east).mul(handed).mul(deepness).mul(count).div(reach.mul(2)),
			world.sunDir.y.negate().mul(deepness).div(cells.y),
		);
		const lit = share(grid.x.add(shift.x) as Float, fw.x, cells.z).mul(
			share(grid.y.add(shift.y) as Float, fw.y, cells.w),
		);
		const recess = clamp(lit)
			.oneMinus()
			.mul(smoothstep(0.02, 0.1, cells.z.add(cells.w)));
		room.mulAssign(recess.mul(0.4).oneMinus());

		const tilt = vec3(tint.sub(0.5), hash(id.add(17)).sub(0.5), hash(id.add(31)).sub(0.5)).mul(crisp.mul(0.075));
		const mirror = normalize(reflect(view.negate(), normalize(n.add(tilt)))).toVar() as Vec3;
		const fresnel = pow(dot(n, view).clamp(0, 1).oneMinus(), 4)
			.mul(0.72)
			.add(mix(0.2, 0.36, curtain));
		const image = skyColor(mirror).toVar();
		if (near) {
			// the city across the street, as a mirror would show it
			const bearing = atan(mirror.x, mirror.z).mul(11).toVar();
			const skyline = hash(vec2(floor(bearing), 3))
				.mul(0.34)
				.sub(0.02);
			image.mulAssign(smoothstep(0.012, -0.012, mirror.y.sub(skyline)).mul(0.3).oneMinus());
		}
		const flash = pow(max(dot(mirror, world.sunDir), 0), 420)
			.mul(5)
			.mul(sun);
		const reflected = image.mul(0.86).add(world.sunColor.mul(flash));
		color.assign(mix(color, room, pane));
		rough.assign(mix(rough, 1, pane));
		glow.addAssign(reflected.mul(fresnel).mul(pane).mul(recess.mul(0.35).oneMinus()));
		glow.addAssign(lamplight(hash(id.add(67)) as Float).mul(pane));

		const isRed = step(1.5, paint).mul(step(paint, 2.5));
		color.assign(mix(color, red.mul(0.85), isRed));

		const result = (
			near
				? shade({
						color: color as Vec3,
						normal: n,
						position: p,
						rough,
						baked: vec4(open, 0.12, 0, sun) as Vec4,
						glow: glow as Vec3,
					})
				: distant(color as Vec3, n, p, sun, open, glow as Vec3)
		).toVar();
		// lights for aircraft breathe, and carry further through the haze than anything else
		const breath = pow(
			sin(world.wtime.mul(1.7).add(seed.mul(TAU)))
				.mul(0.5)
				.add(0.5),
			3,
		)
			.mul(1.6)
			.add(0.35);
		const lamp = red.mul(breath).mul(exp(eye.mul(-0.006)));
		result.assign(select(paint.greaterThan(2.5), result.mul(0.4).add(lamp), result));
		return vec4(mix(skyColor(view.negate()), result, normal4.w), 1);
	})();
	return m;
}

/** What the city is drawn with, one draw call each. The materials are the same for every level. */
const DRAWS = BANDS.flatMap(band =>
	[false, true].map(round => ({ band, round, material: once(() => cityMaterial(band, round)) })),
);

/** Cut what stands in the clouds at a floor just above them. The lower half goes to `feet`, the rest is returned. */
function wade(parts: Part[], feet: Part[], cloudTop: number): Part[] {
	const line = waterline(cloudTop);
	const end = cloudTop - 6;
	return parts.filter(p => {
		const top = p.y + p.h / 2;
		const bottom = p.y - p.h / 2;
		if (bottom > line || p.slew || p.paint === LAMP) return true;
		if (top < line || Math.abs(p.turn.x) + Math.abs(p.turn.z) > 0.001) {
			if (p.y > line - 7) return true;
			feet.push({ ...p, sunk: p.h > 8 });
			return false;
		}
		const floor = (p.skin ?? BLANK)[1];
		const y = top - Math.floor((top - line) / floor) * floor;
		const low = Math.max(bottom, end);
		const [tx, tz] = p.taper ?? [1, 1];
		const at = (h: number) => [lerp(1, tx, (h - bottom) / p.h), lerp(1, tz, (h - bottom) / p.h)];
		const [cut, foot] = [at(y), at(low)];
		if (y > low + 0.5)
			feet.push({
				...p,
				y: (y + low) / 2,
				h: y - low,
				w: p.w * foot[0],
				l: p.l * foot[1],
				taper: [cut[0] / foot[0], cut[1] / foot[1]],
				sunk: true,
			});
		p.y = (top + y) / 2;
		p.h = top - y;
		p.w *= cut[0];
		p.l *= cut[1];
		p.taper = [tx / cut[0], tz / cut[1]];
		p.sunk = true;
		return p.h > 0.01;
	});
}

/** The city around a level. The same seed always gives the same city. */
export function* buildCity(level: Level, seed: number, weather: Weather): Work<Group> {
	const r = dice(seed * 7 + 3);
	const site = new Site(level, weather);
	yield;
	const city = (yield* skyline(site, r)).sort((a, b) => a.away - b.away);
	const own = yield* dress(site, r);
	yield* shadows(city, site);
	const all = [...own, yield* cables(site, city, r), ...city];
	const parts: Record<Band, Part[]> = { near: [], far: [], mist: [] };
	// the near ones first, whose feet are then drawn last
	for (const near of [true, false])
		for (const t of all) {
			if (t.away < 46 !== near) continue;
			const dry = near || t.detail ? wade(t.parts, parts.mist, weather.cloudTop) : t.parts;
			parts[near ? 'near' : 'far'].push(...dry);
			yield;
		}
	// far ones first, so the clouds between them show
	parts.mist.reverse();
	const group = new Group();
	const box = new BoxGeometry(2, 2, 2);
	const drum = drumShape();
	for (const { band, round, material } of DRAWS) {
		const mesh = yield* draw(
			parts[band].filter(p => !!p.round === round),
			round ? drum : box,
			material(),
		);
		if (band === 'near') mesh.layers.enable(CASTS);
		// after the level, so what it hides is not drawn; the see-through feet before any other glass
		mesh.renderOrder = { near: 1, far: 2, mist: -1 }[band];
		group.add(mesh);
	}
	return group;
}
