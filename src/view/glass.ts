import {
	BufferAttribute,
	BufferGeometry,
	CustomBlending,
	Group,
	Mesh,
	NodeMaterial,
	type Object3D,
	OneFactor,
	OneMinusSrcAlphaFactor,
	Vector2,
} from 'three/webgpu';
import {
	Fn,
	abs,
	attribute,
	cameraPosition,
	cross,
	dot,
	exp,
	float,
	fract,
	fwidth,
	max,
	min,
	mix,
	normalLocal,
	normalize,
	positionLocal,
	pow,
	reflect,
	select,
	sign,
	smoothstep,
	step,
	uniform,
	varying,
	varyingProperty,
	vec3,
	vec4,
} from 'three/tsl';
import type { Work } from '../game/work.ts';
import type { Level } from '../sim/level.ts';
import { Quaternion, Vector3, clamp, seeded } from '../sim/math.ts';
import { Glass } from '../sim/things.ts';
import type { Frame } from './frame.ts';
import { once } from './kit.ts';
import { type Float, type Vec2, type Vec3, type Vec4, hazed, red, skyColor } from './shading.ts';
import { flight, floorUnder, landing, turned } from './shards.ts';
import { world } from './world.ts';

/**
 * Panes of glass. A pane is always drawn as the pieces it will break into; until it is hit they stand edge to edge and
 * look like one sheet. The hit cuts it again around the place it struck, and the pieces fly in the vertex shader on
 * world time, those near the hit first and fastest.
 */

/** How thick the glass looks, metres. */
const THICK = 0.032;
/** World seconds until the last piece is gone. */
const LIFE = 3.4;
/** Pieces and corners a pane can have at most. */
const MAX_PIECES = 170;
const MAX_CORNERS = MAX_PIECES * 7;
const MAX_VERTICES = MAX_CORNERS * 6 + MAX_PIECES * 2;

interface Piece {
	/** Its middle. */
	x: number;
	y: number;
	/** Corners, x and y in turn, counterclockwise. */
	corners: number[];
}

/** Keep the part of a convex outline that is nearer to (ax, ay) than to (bx, by). */
function clip(outline: number[], ax: number, ay: number, bx: number, by: number): number[] {
	const nx = bx - ax;
	const ny = by - ay;
	const limit = (nx * (ax + bx) + ny * (ay + by)) / 2;
	const n = outline.length;
	let whole = true;
	for (let i = 0; i < n && whole; i += 2) whole = outline[i] * nx + outline[i + 1] * ny <= limit;
	if (whole) return outline;
	const out: number[] = [];
	for (let i = 0; i < n; i += 2) {
		const x0 = outline[i];
		const y0 = outline[i + 1];
		const x1 = outline[(i + 2) % n];
		const y1 = outline[(i + 3) % n];
		const d0 = x0 * nx + y0 * ny - limit;
		const d1 = x1 * nx + y1 * ny - limit;
		if (d0 <= 0) out.push(x0, y0);
		if (d0 * d1 < 0) {
			const t = d0 / (d0 - d1);
			out.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
		}
	}
	return out;
}

/**
 * Cut a w by h pane into pieces around (hx, hy), all measured from its middle. Seeds stand on rings around the hit,
 * further apart the further out, which gives splinters that point at it and plates at the edges.
 */
function cut(w: number, h: number, hx: number, hy: number, random: () => number): Piece[] {
	const seeds: number[] = [];
	for (let r = 0.09, n = 8; r < Math.hypot(w, h) && seeds.length < MAX_PIECES * 2;) {
		const turn = random() * 6.28;
		for (let k = 0; k < n; k++) {
			const a = turn + ((k + random() * 0.5) / n) * Math.PI * 2;
			const d = r * (0.8 + random() * 0.4);
			const x = hx + Math.cos(a) * d;
			const y = hy + Math.sin(a) * d;
			if (Math.abs(x) < w / 2 && Math.abs(y) < h / 2 && seeds.length < MAX_PIECES * 2) seeds.push(x, y);
		}
		r = r * 1.55 + 0.12;
		n = Math.min(n + 4, 32);
	}
	const pieces: Piece[] = [];
	for (let i = 0; i < seeds.length; i += 2) {
		const x = seeds[i];
		const y = seeds[i + 1];
		let outline = [-w / 2, -h / 2, w / 2, -h / 2, w / 2, h / 2, -w / 2, h / 2];
		let reach = Infinity;
		// seeds that were set one after the other are neighbours: cutting by them first leaves little to do for the rest
		for (let n = 2; n <= seeds.length / 2 + 1; n++) {
			const k = (i + (n % 2 ? seeds.length - n + 1 : n)) % seeds.length;
			if (Math.hypot(seeds[k] - x, seeds[k + 1] - y) > reach) continue;
			const rest = clip(outline, x, y, seeds[k], seeds[k + 1]);
			if (rest === outline) continue;
			outline = rest;
			reach = 0;
			for (let c = 0; c < outline.length; c += 2)
				reach = Math.max(reach, 2 * Math.hypot(outline[c] - x, outline[c + 1] - y));
		}
		if (outline.length < 6) continue;
		let mx = 0;
		let my = 0;
		for (let c = 0; c < outline.length; c += 2) {
			mx += outline[c];
			my += outline[c + 1];
		}
		pieces.push({ x: (mx * 2) / outline.length, y: (my * 2) / outline.length, corners: outline });
	}
	return pieces;
}

const FLAT = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
const middle = new Vector3();
const speed = new Vector3();

class Pane extends Mesh<BufferGeometry, NodeMaterial> {
	readonly glass: Glass;
	/** Half its width and height. */
	readonly half = new Vector2();
	readonly hit = new Vector3();
	/** World seconds since it broke, or -1 while it stands. */
	age = -1;
	/** The way it faces, in the world. */
	readonly out = new Vector3(0, 0, 1);
	/** Along its width and height, in the world. */
	private readonly across = new Vector3(1, 0, 0);
	private readonly tall = new Vector3(0, 1, 0);
	private readonly random: () => number;
	/** The hit it is cut for, by its world time. */
	private cutFor = -1;

	constructor(glass: Glass, level: Level, material: NodeMaterial, seed: number) {
		const g = new BufferGeometry();
		// not marked as dynamic: three would send all of it to the graphics card on every draw, changed or not
		for (const [name, size] of [
			['position', 3],
			['normal', 3],
			['centre', 4],
			['cell', 4],
		] as const)
			g.setAttribute(name, new BufferAttribute(new Float32Array(MAX_VERTICES * size), size));
		g.setIndex(new BufferAttribute(new Uint16Array(MAX_CORNERS * 18), 1));
		super(g, material);
		this.glass = glass;
		this.random = seeded(seed);
		const { size, body } = glass;
		this.half.set(size.x / 2, (glass.floor ? size.z : size.y) / 2);
		const q = body.quat.clone();
		if (glass.floor) q.multiply(FLAT);
		for (const v of [this.across, this.tall, this.out]) v.applyQuaternion(q);
		this.frustumCulled = false;
		this.matrixAutoUpdate = false;
		this.cut(glass.pos, level);
	}

	update(f: Frame) {
		const { glass } = this;
		if (glass.broken && glass.brokenAt !== this.cutFor) {
			this.cutFor = glass.brokenAt;
			const local = middle.subVectors(glass.hitPoint, glass.pos);
			const x = clamp(local.dot(this.across), 0.2 - this.half.x, this.half.x - 0.2);
			const y = clamp(local.dot(this.tall), 0.2 - this.half.y, this.half.y - 0.2);
			this.hit.copy(glass.pos).addScaledVector(this.across, x).addScaledVector(this.tall, y);
			this.cut(this.hit, f.session.level);
		}
		this.age = glass.broken ? Math.max(0, f.wtime - glass.brokenAt) : -1;
		this.visible = this.age < LIFE;
	}

	/** Cut it around a point on it, and find the floor each piece will land on. */
	cut(around: Vector3, level: Level) {
		const { half, across: right, tall: up, out, glass, geometry } = this;
		const local = middle.subVectors(around, glass.pos);
		const hx = local.dot(right);
		const hy = local.dot(up);
		const pieces = cut(half.x * 2, half.y * 2, hx, hy, this.random);
		const { position, normal, centre, cell } = geometry.attributes as Record<string, BufferAttribute>;
		const index = geometry.index!;
		const p = position.array as Float32Array;
		const n = normal.array as Float32Array;
		const c = centre.array as Float32Array;
		const e = cell.array as Float32Array;
		const order = index.array as Uint16Array;
		const under = floorUnder(level.space, around.x, around.y, around.z);
		speed.copy(glass.hitVelocity).multiplyScalar(0.4);
		let v = 0;
		let o = 0;
		for (const { x, y, corners } of pieces) {
			const edgeOn = corners.some((q, i) => Math.abs(q) > (i % 2 ? half.y : half.x) - 0.001);
			// some of what the frame holds stays in it, like teeth
			const stuck = edgeOn && Math.hypot(x - hx, y - hy) > 0.9 && this.random() < 0.6;
			const seed = this.random() * (stuck ? -1 : 1);
			middle.copy(glass.pos).addScaledVector(right, x).addScaledVector(up, y);
			const floor = landing(level.space, under, middle.x, middle.y, middle.z, speed);
			/** `part`: 0..1 from the middle of a face to its rim, 2 on a cut side, 3 on the edge of the whole pane. */
			const vertex = (dx: number, dy: number, dz: number, nx: number, ny: number, nz: number, part: number) => {
				const i = v * 3;
				const k = v * 4;
				p[i] = right.x * dx + up.x * dy + out.x * dz;
				p[i + 1] = right.y * dx + up.y * dy + out.y * dz;
				p[i + 2] = right.z * dx + up.z * dy + out.z * dz;
				n[i] = right.x * nx + up.x * ny + out.x * nz;
				n[i + 1] = right.y * nx + up.y * ny + out.y * nz;
				n[i + 2] = right.z * nx + up.z * ny + out.z * nz;
				c[k] = middle.x;
				c[k + 1] = middle.y;
				c[k + 2] = middle.z;
				c[k + 3] = floor;
				e[k] = x + dx;
				e[k + 1] = y + dy;
				e[k + 2] = seed;
				e[k + 3] = part;
				return v++;
			};
			const count = corners.length / 2;
			for (const side of [1, -1]) {
				const hub = vertex(0, 0, (side * THICK) / 2, 0, 0, side, 0);
				for (let i = 0; i < count; i++) {
					vertex(corners[i * 2] - x, corners[i * 2 + 1] - y, (side * THICK) / 2, 0, 0, side, 1);
					const a = hub + 1 + i;
					const b = hub + 1 + ((i + 1) % count);
					order[o++] = hub;
					order[o++] = side > 0 ? a : b;
					order[o++] = side > 0 ? b : a;
				}
			}
			for (let i = 0; i < count; i++) {
				const x0 = corners[i * 2] - x;
				const y0 = corners[i * 2 + 1] - y;
				const x1 = corners[((i + 1) % count) * 2] - x;
				const y1 = corners[((i + 1) % count) * 2 + 1] - y;
				const long = Math.hypot(x1 - x0, y1 - y0) || 1;
				const nx = (y1 - y0) / long;
				const ny = (x0 - x1) / long;
				const onEdge = Math.abs(nx * (x + x0)) > half.x - 0.001 || Math.abs(ny * (y + y0)) > half.y - 0.001 ? 3 : 2;
				const a = vertex(x0, y0, THICK / 2, nx, ny, 0, onEdge);
				vertex(x0, y0, -THICK / 2, nx, ny, 0, onEdge);
				vertex(x1, y1, -THICK / 2, nx, ny, 0, onEdge);
				vertex(x1, y1, THICK / 2, nx, ny, 0, onEdge);
				// both ways round, so the far edges show through the glass
				for (const k of [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]) order[o++] = a + k;
			}
		}
		for (const a of [position, normal, centre, cell]) {
			a.clearUpdateRanges();
			a.addUpdateRange(0, v * a.itemSize);
			a.needsUpdate = true;
		}
		index.needsUpdate = true;
		geometry.setDrawRange(0, o);
	}
}

/** Every pane of a level. */
export class Panes {
	readonly object: Object3D = new Group();
	private readonly panes: Pane[] = [];

	static *build(level: Level): Work<Panes> {
		const all = new Panes();
		const { panes } = all;
		for (const t of level.things) {
			if (!(t instanceof Glass)) continue;
			panes.push(new Pane(t, level, glassMaterial(), panes.length + 1));
			yield;
		}
		// the last pane of the run first: seen from the runner that is back to front
		panes.reverse();
		panes.forEach((p, i) => {
			p.renderOrder = i;
			all.object.add(p);
		});
		// practice: the browser only runs this fast after a few tries, and the frame of a hit must not stutter
		for (let i = 0; i < 12 && panes.length; i++) {
			const p = panes[i % panes.length];
			p.cut(p.glass.pos, level);
			yield;
		}
		return all;
	}

	update(f: Frame) {
		for (const p of this.panes) p.update(f);
	}

	dispose() {
		for (const p of this.panes) p.geometry.dispose();
	}
}

/** 1 on a band `width` wide around x = at, with soft edges. */
const band = (x: Float, at: number, width: number) => smoothstep(width / 2 + 0.01, width / 2 - 0.01, abs(x.sub(at)));

const glassMaterial = once(() => {
	const m = new NodeMaterial();
	m.transparent = true;
	m.depthWrite = false;
	// light the glass gives is added, what it hides is given by alpha
	m.blending = CustomBlending;
	m.blendSrc = OneFactor;
	m.blendDst = OneMinusSrcAlphaFactor;

	const of = (f: { object: Object3D | null }) => f.object as Pane;
	const age = uniform(-1).onObjectUpdate(f => of(f).age);
	const half = uniform(new Vector2()).onObjectUpdate(f => of(f).half);
	const hit = uniform(new Vector3()).onObjectUpdate(f => of(f).hit);
	const push = uniform(new Vector3()).onObjectUpdate(f => of(f).glass.hitVelocity);
	const out = uniform(new Vector3()).onObjectUpdate(f => of(f).out);
	const centre = attribute('centre', 'vec4') as Vec4;
	const cell = attribute('cell', 'vec4') as Vec4;
	const position = varyingProperty('vec3', 'glassPosition') as Vec3;
	const normal = varyingProperty('vec3', 'glassNormal') as Vec3;
	/** Metres from the hit, before anything moved. */
	const reach = varyingProperty('float', 'glassReach') as Float;

	m.positionNode = Fn(() => {
		const from = centre.xyz;
		const seed = abs(cell.z);
		const any = (k: number) => fract(seed.mul(k)) as Float;
		const away = from.sub(hit).toVar();
		const d = away.length().toVar();
		away.divAssign(d.add(0.15));
		const near = exp(d.mul(-0.85)).toVar();
		// it lets go when the crack has reached it, and hangs a moment longer the further out it is
		const wait = d.mul(0.034).add(any(13.7).mul(0.05).mul(d)).toVar();
		const t = max(age.sub(wait), 0).mul(step(0, cell.z)).toVar();
		const velocity = push
			.mul(
				exp(d.mul(-0.4))
					.mul(pow(any(31.1), 1.7).mul(1.5).add(0.4))
					.add(0.06),
			)
			.add(away.mul(near.mul(4.2).add(0.7)).mul(any(57.3).add(0.4)))
			.add(vec3(0, any(77.7).mul(2.6).sub(0.3).mul(near.add(0.25)), 0))
			.toVar();
		const { position: at, spun, rest } = flight(from, velocity, t, centre.w.add(THICK / 2 + 0.004));

		// it tips over the way it was pushed, then lies down flat
		const face = normalize(
			cross(hit.sub(from).add(vec3(0.01, 0.02, 0)), push).add(vec3(any(5.1), any(9.7), any(3.3)).sub(0.5).mul(2.2)),
		);
		const rate = near
			.mul(9)
			.add(1.2)
			.mul(any(43.9).mul(1.2).add(0.4))
			.mul(sign(any(23.9).sub(0.3)));
		const angle = spun.mul(rate).toVar();
		const n = turned(normalLocal, face, angle).toVar();
		const offset = turned(positionLocal, face, angle).toVar();
		const lid = turned(out, face, angle).toVar();
		const level = vec3(0, sign(lid.y), 0).toVar();
		const hinge = cross(lid, level)
			.add(vec3(0.0001, 0, 0))
			.toVar();
		const fall = abs(lid.y).clamp(0, 1).acos().mul(rest);
		const axis = normalize(hinge).toVar();
		normal.assign(turned(n, axis, fall));
		offset.assign(turned(offset, axis, fall));
		// inner sides stay folded away until the piece moves
		const shown = max(step(cell.w, 1.5), max(step(2.5, cell.w), step(0.0001, t)));
		const size = smoothstep(0.72, 1, age.div(LIFE)).oneMinus().mul(shown);
		position.assign(at.add(offset.mul(size)));
		reach.assign(from.add(positionLocal).distance(hit));
		return position;
	})();

	const at = varying(cell.xy) as Vec2;
	const seed = varying(abs(cell.z)) as Float;
	const part = varying(cell.w) as Float;

	m.fragmentNode = Fn(() => {
		const n = normalize(normal).toVar();
		const eye = cameraPosition.sub(position).toVar();
		const distance = eye.length().toVar();
		const view = eye.div(distance).toVar();
		const facing = abs(dot(n, view)).min(1).toVar();
		const side = step(1.5, part).toVar();
		const broken = step(0, age).toVar();
		// cracks run out from the hit faster than the pieces let go
		const ran = smoothstep(0, 0.3, age.mul(60).sub(reach)).mul(broken).toVar();

		// the sheet: faintly red, more so toward its frame, along the cracks, and where you look through it at a slant
		const inside = min(half.x.sub(abs(at.x)), half.y.sub(abs(at.y))).toVar();
		const slant = fract(at.x.add(at.y.mul(0.55)).mul(0.31)).toVar();
		const streak = band(slant, 0.4, 0.13).add(band(slant, 0.6, 0.035));
		const body = exp(inside.mul(-9))
			.mul(0.3)
			.add(streak.mul(0.05))
			.add(seed.mul(0.1).add(pow(part, 6).mul(0.16)).mul(ran))
			.add(0.12)
			.div(facing.mul(0.75).add(0.25));
		const frame = smoothstep(fwidth(inside).mul(1.2).add(0.02), 0.02, inside);
		const thin = fwidth(part);
		const crack = smoothstep(thin.mul(-1.8).add(1), thin.mul(-0.6).add(1), part).mul(ran);
		const line = max(frame.mul(0.9), crack.mul(0.95)).mul(side.oneMinus()).toVar();
		const solid = max(max(body, line), side.mul(0.97)).clamp(0, 1).toVar();

		// cut edges gather light: hot where they face the sun, deep where they do not
		const lean = dot(n, world.sunDir).mul(0.5).add(0.5);
		const heat = mix(mix(0.85, 1.1, line), lean.mul(lean).mul(1.15).add(0.2), side);
		const mirror = reflect(view.negate(), select(dot(n, view).lessThan(0), n.negate(), n)).toVar();
		const fresnel = pow(facing.oneMinus(), 5).mul(0.9).add(0.07).mul(side.mul(-0.7).add(1)).toVar();
		const s = max(dot(mirror, world.sunDir), 0).toVar();
		const flash = pow(s, 260).mul(6).add(pow(s, 22).mul(0.35).mul(ran));
		const shine = skyColor(mirror as Vec3)
			.mul(fresnel)
			.add(world.sunColor.mul(flash));

		const hidden = solid.oneMinus().mul(fresnel.oneMinus()).oneMinus().toVar();
		const color = red.mul(heat).mul(solid).add(shine);
		const fogged = hazed(color.div(max(hidden, 0.01)) as Vec3, position).mul(hidden);
		// pieces about to pass the eye fade, so none ever fills the picture
		const close = smoothstep(0.12, 0.7, distance).toVar();
		return vec4(fogged, hidden).mul(mix(float(1), close, broken));
	})();
	return m;
});
