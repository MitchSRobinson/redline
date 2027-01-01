import {
	BoxGeometry,
	BufferGeometry,
	CylinderGeometry,
	DoubleSide,
	Float32BufferAttribute,
	Group,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Matrix4,
	Mesh,
	NodeMaterial,
	Vector4,
} from 'three/webgpu';
import {
	Discard,
	Fn,
	If,
	abs,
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
	int,
	length,
	max,
	min,
	mix,
	normalize,
	positionWorld,
	pow,
	reflect,
	refract,
	select,
	sign,
	sin,
	smoothstep,
	step,
	uniform,
	uniformArray,
	varying,
	vec2,
	vec3,
	vec4,
} from 'three/tsl';
import type { Work } from '../game/work.ts';
import type { Solid } from '../sim/builder.ts';
import type { Level } from '../sim/level.ts';
import {
	Quaternion,
	UP,
	Vector3,
	clamp as clampTo,
	ease,
	moveToward,
	seeded,
	smoothstep as ramp,
} from '../sim/math.ts';
import {
	type Bar,
	type Check,
	type Core,
	type Crumble,
	type Exit,
	type Flip,
	type Hazard,
	type Platform,
	type Spring,
	type Zip,
} from '../sim/things.ts';
import type { Frame } from './frame.ts';
import { type Kit, once } from './kit.ts';
import { cloudNoise } from './noise.ts';
import { Assembly, hardEdges, inkLine, rimDistance } from './props.ts';
import { type Float, type Vec2, type Vec3, type Vec4, hash, hazed, red, seam, shade, skyColor } from './shading.ts';
import { CASTS } from './shadow.ts';
import { LAMPS, world } from './world.ts';

/**
 * The interactive pieces of a level, drawn. What they do is in src/sim/things.ts; here is how they look and move
 * between ticks. Pieces of one sort share one mesh and one material, so a level costs about a dozen draw calls.
 */

const WHITE = 0;
const RED = 1;
const GREY = 3;

const q1 = new Quaternion();
const q2 = new Quaternion();
const v1 = new Vector3();
const v2 = new Vector3();

/** Rotate v by the quaternion q. */
const turned = Fn(([q, v]: [Vec4, Vec3]) => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2)));
/** Rotate v about the upright, counterclockwise seen from above. */
const yawed = Fn(([v, yaw]: [Vec3, Float]) => {
	const c = cos(yaw);
	const s = sin(yaw);
	return vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
});

/**
 * Numbers for each instance of a mesh, sent to the shader when `needsUpdate` says so. Do not mark them as dynamic: three
 * then sends them on every draw, changed or not.
 */
function perInstance(g: InstancedBufferGeometry, name: string, size: number): InstancedBufferAttribute {
	const a = new InstancedBufferAttribute(new Float32Array(g.instanceCount * size), size);
	g.setAttribute(name, a);
	return a;
}

function drawn(g: BufferGeometry, m: NodeMaterial, casts: boolean): Mesh {
	const mesh = new Mesh(g, m);
	mesh.frustumCulled = false;
	mesh.matrixAutoUpdate = false;
	if (casts) mesh.layers.enable(CASTS);
	return mesh;
}

/** A see-through material that leaves no mark in the depth buffer. */
function sheer(): NodeMaterial {
	const m = new NodeMaterial();
	m.transparent = true;
	m.depthWrite = false;
	return m;
}

// --- moving boxes ------------------------------------------------------------------------------------------------

/**
 * One chamfered box to be stretched to any size. A position holds only signs: 1 along the axis of the face a corner
 * belongs to, a half along the others, where the chamfer is taken off.
 */
const boxTemplate = once(() => {
	const position: number[] = [];
	const normal: number[] = [];
	type Corner = { signs: Vector3; own: number };
	const add = (corners: Corner[], n: Vector3) => {
		const p = corners.map(({ signs, own }) =>
			signs.clone().multiplyScalar(0.5).setComponent(own, signs.getComponent(own)),
		);
		const outward = v1.subVectors(p[1], p[0]).cross(v2.subVectors(p[2], p[0])).dot(n) > 0;
		for (const i of outward ? [0, 1, 2] : [0, 2, 1]) {
			position.push(...p[i].toArray());
			normal.push(...n.toArray());
		}
	};
	const at = (a: number, x: number, b: number, y: number, c: number, z: number) =>
		new Vector3().setComponent(a, x).setComponent(b, y).setComponent(c, z);
	for (let a = 0; a < 3; a++) {
		const b = (a + 1) % 3;
		const c = (a + 2) % 3;
		for (const s of [-1, 1]) {
			const face = [at(a, s, b, -1, c, -1), at(a, s, b, 1, c, -1), at(a, s, b, 1, c, 1), at(a, s, b, -1, c, 1)];
			const quad = face.map(signs => ({ signs, own: a }));
			const n = at(a, s, b, 0, c, 0);
			add([quad[0], quad[1], quad[2]], n);
			add([quad[0], quad[2], quad[3]], n);
			for (const t of [-1, 1]) {
				const ends = [at(a, s, b, t, c, -1), at(a, s, b, t, c, 1)];
				const n2 = at(a, s, b, t, c, 0).normalize();
				add(
					[
						{ signs: ends[0], own: a },
						{ signs: ends[1], own: a },
						{ signs: ends[1], own: b },
					],
					n2,
				);
				add(
					[
						{ signs: ends[0], own: a },
						{ signs: ends[1], own: b },
						{ signs: ends[0], own: b },
					],
					n2,
				);
				if (a === 0)
					for (const u of [-1, 1]) {
						const signs = at(a, s, b, t, c, u);
						add(
							[0, 1, 2].map(own => ({ signs, own })),
							signs.clone().normalize(),
						);
					}
			}
		}
	}
	return { position: new Float32BufferAttribute(position, 3), normal: new Float32BufferAttribute(normal, 3) };
});

/** Many boxes of different sizes that move, in one draw call. */
class Boxes {
	readonly mesh: Mesh;
	/** Centre, and scale: 0 hides a box. */
	private readonly place: InstancedBufferAttribute;
	private readonly turn: InstancedBufferAttribute;
	private readonly extent: InstancedBufferAttribute;
	/** Whatever the material wants to know. */
	readonly state: InstancedBufferAttribute;

	constructor(count: number, material: NodeMaterial) {
		const g = new InstancedBufferGeometry();
		g.instanceCount = count;
		g.setAttribute('position', boxTemplate().position);
		g.setAttribute('normal', boxTemplate().normal);
		this.place = perInstance(g, 'place', 4);
		this.turn = perInstance(g, 'turn', 4);
		this.extent = perInstance(g, 'extent', 4);
		this.state = perInstance(g, 'state', 4);
		this.mesh = drawn(g, material, true);
	}

	/** The half size of box i, and a number that makes its surface its own. */
	size(i: number, half: Vector3, seed: number) {
		this.extent.setXYZW(i, half.x, half.y, half.z, seed);
		this.extent.needsUpdate = true;
	}

	move(i: number, at: Vector3, turn: Quaternion, scale = 1) {
		this.place.setXYZW(i, at.x, at.y, at.z, scale);
		this.turn.setXYZW(i, turn.x, turn.y, turn.z, turn.w);
		this.place.needsUpdate = this.turn.needsUpdate = true;
	}
}

const CHAMFER = 0.035;

/** The shader's side of Boxes: moves the corners of `m`, and gives what its colour needs. */
function box(m: NodeMaterial) {
	const corner = attribute('position', 'vec3') as Vec3;
	const place = attribute('place', 'vec4') as Vec4;
	const turn = attribute('turn', 'vec4') as Vec4;
	const extent = attribute('extent', 'vec4') as Vec4;
	const cut = min(CHAMFER, min(extent.x, min(extent.y, extent.z)).mul(0.45));
	const local = sign(corner).mul(extent.xyz.sub(step(abs(corner), vec3(0.75)).mul(cut))) as Vec3;
	m.positionNode = turned(turn, local.mul(place.w) as Vec3).add(place.xyz);
	return {
		local: varying(local) as Vec3,
		half: varying(extent.xyz) as Vec3,
		seed: varying(extent.w) as Float,
		state: varying(attribute('state', 'vec4')) as Vec4,
		normal: normalize(varying(turned(turn, attribute('normal', 'vec3') as Vec3))) as Vec3,
	};
}

/** Where a pixel lies on its box: `q` metres across the face, `edge` metres from its border, `room` its half size. */
function onFace(local: Vec3, half: Vec3) {
	const inside = half.sub(abs(local)).toVar();
	const near = min(inside.x, min(inside.y, inside.z)).toVar();
	const far = max(inside.x, max(inside.y, inside.z));
	const isY = inside.y.lessThan(inside.x).and(inside.y.lessThan(inside.z));
	const isX = inside.x.lessThan(inside.z);
	return {
		q: select(isY, local.xz, select(isX, local.zy, local.xy)).toVar() as Vec2,
		room: select(isY, half.xz, select(isX, half.zy, half.xy)).toVar() as Vec2,
		edge: inside.x.add(inside.y).add(inside.z).sub(near).sub(far).toVar() as Float,
		flat: step(near, 0.0015).toVar() as Float,
		top: select(isY, float(1), float(0)).toVar() as Float,
	};
}

/** 1 along a line `w` metres either side of d = 0, never thinner than a pixel. */
const stroke = Fn(([d, w]: [Float, Float]) => {
	const aa = fwidth(d);
	return smoothstep(w, w.add(aa.mul(1.4)), abs(d))
		.oneMinus()
		.mul(clamp(w.mul(3).div(aa.add(0.0001)).add(0.35), 0, 1));
});

/** Red breaks up into small triangles, as on the paths in blocks.ts. For the one at q: when it turns, and its shade. */
const triangle = Fn(([q, seed]: [Vec2, Float]) => {
	const t = q.mul(1.6);
	const corner = floor(t).toVar();
	const half = step(1, fract(t.x).add(fract(t.y))).toVar();
	return vec2(hash(corner.add(half.mul(17)).add(seed)), hash(corner.add(half.mul(31)).add(seed.add(3))));
});

/** How each triangle leans, so that they catch the light one by one. */
const tilt = (t: Vec2) => vec3(t.x.sub(0.5), t.y.sub(0.5), fract(t.x.add(t.y)).sub(0.5)).mul(0.22) as Vec3;

/** Distance to the nearest crack in a sheet of them. */
const cracks = Fn(([p]: [Vec2]) => {
	const cell = floor(p).toVar();
	const f = fract(p).toVar();
	const first = float(9).toVar();
	const second = float(9).toVar();
	for (let y = -1; y <= 1; y++)
		for (let x = -1; x <= 1; x++) {
			const o = vec2(x, y);
			const id = cell.add(o);
			const d = o.add(vec2(hash(id), hash(id.add(41.7)))).sub(f);
			const l = length(d).toVar();
			second.assign(min(second, max(first, l)));
			first.assign(min(first, l));
		}
	return second.sub(first);
});

/**
 * Platforms you can ride and platforms that will not hold: white blocks that turn red as you come near, like the rest
 * of the way. State: how broken it is (0 whole, 1 gone), where you landed on it, and 1 if it can break.
 */
const deckMaterial = once(() => {
	const m = new NodeMaterial();
	const { local, half, seed, state, normal } = box(m);
	m.fragmentNode = Fn(() => {
		const p = positionWorld as Vec3;
		const { q, room, edge, top } = onFace(local, half);
		const d = p.distance(world.runner).toVar();
		const tone = hash(floor(q.div(vec2(3, 3)).add(0.5)).add(seed.mul(7.31)));
		const color = vec3(0.86, 0.868, 0.88).mul(tone.mul(0.055).oneMinus()).toVar();
		const ink = inkLine(edge, p).toVar();
		color.mulAssign(ink.mul(0.42).oneMinus());

		const t = triangle(q, seed).toVar();
		const bloom = smoothstep(
			t.x.mul(0.85),
			t.x.mul(0.85).add(0.12),
			smoothstep(world.reveal.y, world.reveal.x, d).mul(1.02),
		);
		const spark = bloom.mul(bloom.oneMinus()).mul(4);
		color.assign(mix(color, red.mul(t.y.mul(0.36).add(0.26)), bloom));
		const glow = red.mul(bloom.mul(t.y.mul(0.1).add(0.03).add(ink.mul(0.7))).add(spark.mul(1.4))).toVar();
		const n = normalize(normal.add(tilt(t).mul(bloom))) as Vec3;

		If(state.w.greaterThan(0.5), () => {
			// hairlines at rest; once you land they open, outward from your feet
			const c = cracks(q.mul(0.95).add(seed.mul(13)) as Vec2).toVar();
			const reach = state.x.mul(6);
			const open = smoothstep(reach.add(0.3), reach.sub(0.9), length(local.xz.sub(state.yz)))
				.mul(step(0.0001, state.x))
				.toVar();
			const w = open.mul(0.085).add(0.006);
			const crack = stroke(c as Float, w as Float).mul(open.mul(0.55).add(0.4));
			color.mulAssign(crack.oneMinus());
			glow.mulAssign(crack.oneMinus());
		}).Else(() => {
			// a ride: framed on top
			const frame = stroke(edge.sub(0.3) as Float, float(0.03))
				.mul(top)
				.mul(step(0.6, min(room.x, room.y)));
			color.assign(mix(color, vec3(0.9), frame.mul(bloom).mul(0.85)));
			color.mulAssign(frame.mul(bloom.oneMinus()).mul(0.4).oneMinus());
			glow.mulAssign(frame.oneMinus());
		});
		const rough = mix(float(0.75), float(0.55), bloom) as Float;
		return vec4(shade({ color, normal: n, position: p, rough, glow }), 1);
	})();
	return m;
});

/** A platform between a and b, which drifts, and the pieces of one that falls. */
class Decks {
	readonly boxes: Boxes;
	private readonly rides: Platform[];
	private readonly tiles: { of: Crumble; at: Vector3; spin: Vector3; late: number }[] = [];
	private readonly landed = new Map<Crumble, Vector3>();

	constructor(rides: Platform[], crumbles: Crumble[], fixtures: Assembly) {
		this.rides = rides;
		const rand = seeded(5);
		for (const c of crumbles) {
			const across = Math.max(1, Math.round(c.size.x / 1.6));
			const along = Math.max(1, Math.round(c.size.z / 1.6));
			this.landed.set(c, new Vector3());
			for (let x = 0; x < across; x++)
				for (let z = 0; z < along; z++)
					this.tiles.push({
						of: c,
						at: new Vector3(((x + 0.5) / across - 0.5) * c.size.x, 0, ((z + 0.5) / along - 0.5) * c.size.z),
						spin: new Vector3(rand() - 0.5, (rand() - 0.5) * 0.6, rand() - 0.5).multiplyScalar(4.5),
						late: rand() * 0.12,
					});
		}
		this.boxes = new Boxes(rides.length + this.tiles.length, deckMaterial());
		const half = new Vector3();
		rides.forEach((r, i) => {
			this.boxes.size(i, half.copy(r.size).multiplyScalar(0.5), i * 0.37);
			track(fixtures, r.a, r.b, r.yaw, half);
		});
		this.tiles.forEach(({ of }, i) => {
			const across = Math.max(1, Math.round(of.size.x / 1.6));
			const along = Math.max(1, Math.round(of.size.z / 1.6));
			half.set(of.size.x / across / 2, of.size.y / 2, of.size.z / along / 2);
			this.boxes.size(rides.length + i, half, 0.11 + i * 0.283);
		});
	}

	update(f: Frame) {
		const { boxes, rides, tiles } = this;
		rides.forEach((r, i) => boxes.move(i, r.at(f.wtime, v1), q1.setFromAxisAngle(UP, r.yaw)));
		tiles.forEach(({ of, at, spin, late }, k) => {
			const i = rides.length + k;
			const foot = this.landed.get(of)!;
			if (of.t < 0) foot.copy(f.runner).sub(of.pos).applyAxisAngle(UP, -of.yaw);
			const far = Math.hypot(at.x - foot.x, at.z - foot.z);
			// the tiles let go one after another, nearest first
			const fall = Math.max(0, of.t - of.delay - far * 0.045 - late);
			const cracked = clampTo(of.t / of.delay, 0, 1);
			v1.copy(at);
			if (of.t >= 0 && fall === 0) {
				const shake = 0.008 + cracked * 0.022;
				v1.x += Math.sin(of.t * 71 + k * 2.1) * shake;
				v1.z += Math.sin(of.t * 83 + k * 3.7) * shake;
				v1.y -= Math.abs(Math.sin(of.t * 57 + k * 5.3)) * shake * 1.4;
			}
			v1.applyAxisAngle(UP, of.yaw).add(of.pos);
			v1.y -= 10 * fall * fall;
			q1.setFromAxisAngle(UP, of.yaw);
			const turn = spin.length();
			q1.multiply(q2.setFromAxisAngle(v2.copy(spin).divideScalar(turn), turn * fall));
			boxes.move(i, v1, q1, fall < 2.5 ? 1 : 0);
			boxes.state.setXYZW(i, of.t < 0 ? 0 : 0.02 + cracked, foot.x - at.x, foot.z - at.z, 1);
		});
		if (tiles.length) boxes.state.needsUpdate = true;
	}
}

/** A box model between two points, `w` wide and `h` high. */
function beam(to: Assembly, a: Vector3, b: Vector3, w: number, h: number, paint: number) {
	const long = a.distanceTo(b);
	const g = new BoxGeometry(w, h, long).toNonIndexed();
	const m = new Matrix4().lookAt(a, b, Math.abs(b.y - a.y) > long * 0.9 ? v2.set(1, 0, 0) : (UP as Vector3));
	to.add(g, m.setPosition(v1.addVectors(a, b).multiplyScalar(0.5)), paint);
}

/** Shorten a line on the floor to where there is floor under it. */
function trim(from: Vector3, until: Vector3, solids: readonly Solid[]) {
	const way = v1.subVectors(until, from).normalize();
	let [first, last] = [Infinity, -Infinity];
	for (const { body } of solids) {
		if (Math.abs(body.max.y - from.y) > 0.1) continue;
		let [a, b] = [0, from.distanceTo(until)];
		for (const axis of ['x', 'z'] as const) {
			const [lo, hi] = [body.min[axis] - from[axis], body.max[axis] - from[axis]];
			if (Math.abs(way[axis]) < 1e-6) {
				if (lo > 0 || hi < 0) b = -1;
				continue;
			}
			a = Math.max(a, Math.min(lo / way[axis], hi / way[axis]));
			b = Math.min(b, Math.max(lo / way[axis], hi / way[axis]));
		}
		if (b < a) continue;
		first = Math.min(first, a);
		last = Math.max(last, b);
	}
	if (last < first) return;
	until.copy(from).addScaledVector(way, last);
	from.addScaledVector(way, first);
}

/** The two rails a platform runs on, so you can see where it is going. */
function track(to: Assembly, a: Vector3, b: Vector3, yaw: number, half: Vector3) {
	const way = new Vector3().subVectors(b, a);
	const upright = Math.abs(way.y) > Math.hypot(way.x, way.z);
	way.normalize();
	const right = new Vector3(1, 0, 0).applyAxisAngle(UP, yaw);
	const ahead = new Vector3(0, 0, -1).applyAxisAngle(UP, yaw);
	const across = Math.abs(way.dot(right)) > 0.7 ? ahead : right;
	const [long, wide] = across === ahead ? [half.x, half.z] : [half.z, half.x];
	const over = upright ? half.y + 0.6 : long + 0.1;
	const aside = upright ? wide + 0.09 : wide - 0.5;
	for (const s of [-1, 1]) {
		const from = a
			.clone()
			.addScaledVector(across, s * aside)
			.addScaledVector(way, -over);
		const until = b
			.clone()
			.addScaledVector(across, s * aside)
			.addScaledVector(way, over);
		if (!upright) from.y = until.y = Math.min(from.y, until.y) - half.y - 0.07;
		beam(to, from, until, 0.12, 0.12, GREY);
		for (const end of [from, until]) {
			const g = new BoxGeometry(0.3, 0.3, 0.3).toNonIndexed();
			to.stand(g, end, yaw, WHITE);
		}
	}
}

// --- parity --------------------------------------------------------------------------------------------------------

/** How long a platform takes to be printed or dissolved, seconds. */
const PRINT = 0.18;

/** The colour of each parity: a red and a warmer red, and one line or two around the border. */
const parityColor = (group: Float) => mix(red, vec3(1, 0.02, 0.008), group) as Vec3;

/** Where the print front reaches a pixel, 0..1: it runs along the piece, from the side you come from, in triangles. */
const printed = (local: Vec3, half: Vec3, axis: Float, h: Float) => {
	const l = local.div(half);
	const along = select(axis.lessThan(0.5), l.y.negate(), l.z);
	return along.mul(-0.5).add(0.5).mul(0.7).add(h.mul(0.28)).add(0.01) as Float;
};

const frames = (edge: Float, room: Vec2, group: Float) =>
	stroke(edge.sub(0.26) as Float, float(0.035))
		.max(stroke(edge.sub(0.44) as Float, float(0.035)).mul(group))
		.mul(step(0.7, min(room.x, room.y))) as Float;

/** A parity platform while it is there. State: how far it is printed, its group, 1 if it lies flat. */
const flipMaterial = once(() => {
	const m = new NodeMaterial();
	const { local, half, seed, state, normal } = box(m);
	m.fragmentNode = Fn(() => {
		const p = positionWorld as Vec3;
		const { q, room, edge, flat } = onFace(local, half);
		const t = triangle(q, seed).toVar();
		const front = printed(local, half, state.z as Float, t.x as Float).toVar();
		Discard(front.greaterThan(state.x));
		const wet = smoothstep(0.3, 0, state.x.sub(front)).mul(step(state.x, 0.999));
		const base = parityColor(state.y as Float);
		const line = frames(edge, room, state.y as Float)
			.mul(flat)
			.toVar();
		const color = mix(base.mul(t.y.mul(0.36).add(0.26)), vec3(0.9), line);
		const shine = t.y.mul(0.1).add(0.03).add(inkLine(edge, p).mul(0.7));
		const glow = base.mul(line.oneMinus().mul(shine).add(wet.mul(2.2))) as Vec3;
		const n = normalize(normal.add(tilt(t))) as Vec3;
		return vec4(shade({ color, normal: n, position: p, rough: float(0.55), glow }), 1);
	})();
	return m;
});

/** The same platform while it is not: its outline, and stripes that drift with world time. */
const outlineMaterial = once(() => {
	const m = sheer();
	m.side = DoubleSide;
	m.forceSinglePass = true;
	const { local, half, seed, state } = box(m);
	m.fragmentNode = Fn(() => {
		const p = positionWorld as Vec3;
		const { q, room, edge } = onFace(local, half);
		const front = printed(local, half, state.z as Float, triangle(q, seed).x as Float);
		Discard(front.lessThan(state.x));
		const base = parityColor(state.y as Float);
		const outer = stroke(edge, float(0.045)).toVar();
		const inner = frames(edge, room, state.y as Float).mul(0.55);
		const stripe = seam(
			local.x.add(local.y).add(local.z).mul(0.7).add(world.wtime.mul(0.25)) as Float,
			float(0.06),
		).mul(0.12);
		const alpha = clamp(outer.mul(0.95).max(inner).add(stripe).add(0.07), 0, 1);
		return vec4(hazed(base.mul(0.85) as Vec3, p), alpha);
	})();
	return m;
});

class Flips {
	readonly boxes: Boxes;
	readonly outlines: Mesh;
	private readonly flips: Flip[];
	/** How far each is printed, 0..1. */
	private readonly k: number[];

	constructor(flips: Flip[]) {
		this.flips = flips;
		this.k = flips.map(f => (f.on ? 1 : 0));
		this.boxes = new Boxes(flips.length, flipMaterial());
		this.outlines = drawn(this.boxes.mesh.geometry, outlineMaterial(), false);
		flips.forEach((f, i) => {
			this.boxes.size(i, v1.copy(f.size).multiplyScalar(0.5), i * 0.41);
			this.boxes.move(i, f.pos, q1.setFromAxisAngle(UP, f.yaw));
		});
	}

	update(f: Frame) {
		this.flips.forEach((flip, i) => {
			this.k[i] = moveToward(this.k[i], flip.on ? 1 : 0, f.dt / PRINT);
			const lies = flip.size.y < flip.size.z ? 1 : 0;
			this.boxes.state.setXYZW(i, this.k[i], flip.group, lies, 0);
		});
		this.boxes.state.needsUpdate = true;
	}
}

// --- black ---------------------------------------------------------------------------------------------------------

/** What kills: black that swallows light, with bright hard edges and stripes that show only as gloss. State: 1 for teeth. */
const hazardMaterial = once(() => {
	const m = new NodeMaterial();
	const { local, half, state, normal: n } = box(m);
	m.fragmentNode = Fn(() => {
		const p = positionWorld as Vec3;
		const { q, room, edge, flat } = onFace(local, half);
		const view = normalize(cameraPosition.sub(p)).toVar();
		const slant = q.x.add(q.y).div(0.9);
		const stripe = smoothstep(0.02, 0.05, abs(fract(slant).sub(0.5)).sub(0.23)).mul(step(0.5, min(room.x, room.y)));
		// teeth along the foot of what drops
		const tooth = abs(fract(q.x.div(0.6)).sub(0.5)).mul(0.9);
		const teeth = smoothstep(0, 0.02, tooth.sub(q.y.add(room.y)))
			.mul(state.x)
			.mul(abs(n.y).oneMinus());
		const color = mix(vec3(0.004), vec3(0.09, 0.093, 0.1), teeth);
		const facing = pow(dot(n, view).clamp(0, 1).oneMinus(), 4);
		// the chamfers catch the sky like the edge of a blade
		const gloss = facing.mul(stripe.mul(0.2).add(0.09)).add(stripe.mul(0.011)).add(flat.oneMinus().mul(0.3));
		const glow = skyColor(reflect(view.negate(), n)).mul(gloss.add(stroke(edge, float(0.005)).mul(0.07)));
		return vec4(shade({ color, normal: n, position: p, rough: float(0.9), glow: glow as Vec3 }), 1);
	})();
	return m;
});

/** Hazards, the rods that drive the slams and the hubs that turn the sweepers. */
class Hazards {
	readonly boxes: Boxes;
	private readonly hazards: Hazard[];
	/** Boxes that ride along: how far above the hazard, and to its side. */
	private readonly riders: { on: Hazard; at: Vector3 }[] = [];

	constructor(hazards: Hazard[], solids: readonly Solid[], fixtures: Assembly, marks: Marks) {
		this.hazards = hazards;
		const sizes: Vector3[] = [];
		const ride = (on: Hazard, at: Vector3, half: Vector3) => {
			this.riders.push({ on, at });
			sizes.push(half);
		};
		for (const h of hazards) {
			const { half, a, b, yaw } = h;
			const drop = a.distanceTo(b);
			if (h.move === 'slam') {
				const long = drop + 1.1;
				for (const s of [-1, 1])
					ride(h, new Vector3(s * half.x * 0.62, half.y + long / 2 - 0.05, 0), new Vector3(0.16, long / 2, 0.16));
				// the shaft it drops in: grey, as only what kills is black
				for (const s of [-1, 1])
					for (const z of [-0.5, 0.5]) {
						const foot = new Vector3(s * (half.x + 0.05), -half.y, z * half.z).applyAxisAngle(UP, yaw);
						const head = foot.clone().add(a);
						head.y += half.y * 2;
						beam(fixtures, foot.add(b), head, 0.12, 0.09, GREY);
					}
				marks.slam(h);
			} else if (h.move === 'slide') {
				const way = new Vector3().subVectors(b, a).normalize();
				const side = new Vector3().crossVectors(way, UP);
				const over =
					Math.abs(way.x * Math.cos(yaw) - way.z * Math.sin(yaw)) > 0.7 ? [half.x, half.z] : [half.z, half.x];
				for (const s of [-1, 1]) {
					const from = a
						.clone()
						.addScaledVector(way, -over[0])
						.addScaledVector(side, s * over[1] * 0.7);
					const until = b
						.clone()
						.addScaledVector(way, over[0])
						.addScaledVector(side, s * over[1] * 0.7);
					from.y = until.y = a.y - half.y + 0.012;
					trim(from, until, solids);
					beam(fixtures, from, until, 0.14, 0.06, GREY);
				}
			} else {
				ride(h, new Vector3(), new Vector3(0.82, half.y + 0.14, 0.82));
				marks.sweep(h);
			}
		}
		this.boxes = new Boxes(hazards.length + this.riders.length, hazardMaterial());
		hazards.forEach((h, i) => {
			this.boxes.size(i, h.half, i * 0.3);
			this.boxes.state.setX(i, h.move === 'slam' ? 1 : 0);
		});
		sizes.forEach((half, i) => this.boxes.size(hazards.length + i, half, i * 0.7));
	}

	update(f: Frame) {
		const { boxes, hazards, riders } = this;
		hazards.forEach((h, i) => boxes.move(i, h.at(f.wtime, v1), q1.setFromAxisAngle(UP, h.yawAt(f.wtime))));
		riders.forEach(({ on, at }, i) => {
			const yaw = on.yawAt(f.wtime);
			on.at(f.wtime, v1).add(v2.copy(at).applyAxisAngle(UP, yaw));
			boxes.move(hazards.length + i, v1, q1.setFromAxisAngle(UP, yaw));
		});
	}
}

/**
 * Warnings on the floor, all driven by the world clock in the shader: where a slam lands, how near it is and the dust
 * it throws, and the circle a sweeper covers, darkest just behind the bar.
 */
class Marks {
	private readonly position: number[] = [];
	private readonly on: number[] = [];
	private readonly mark: number[] = [];
	private readonly size: number[] = [];

	private add(at: Vector3, yaw: number, half: [number, number], reach: number, h: Hazard, sweeps: boolean) {
		const [w, l] = [half[0] + reach, half[1] + reach];
		for (const [x, z] of [
			[-w, -l],
			[-w, l],
			[w, l],
			[-w, -l],
			[w, l],
			[w, -l],
		]) {
			v1.set(x, 0, z).applyAxisAngle(UP, yaw).add(at);
			this.position.push(v1.x, v1.y + 0.014, v1.z);
			this.on.push(x, z);
			this.size.push(half[0], half[1]);
			this.mark.push(h.period, h.phase, sweeps ? 1 : 0);
		}
	}

	slam(h: Hazard) {
		const at = h.b.clone();
		at.y -= h.half.y;
		this.add(at, h.yaw, [h.half.x, h.half.z], 1.6, h, false);
	}

	sweep(h: Hazard) {
		const at = h.a.clone();
		at.y -= h.half.y + 0.35;
		this.add(at, h.yawAt(0) - h.phase * Math.PI * 2, [h.half.x, h.half.x], 0.1, h, true);
	}

	build(): Mesh | null {
		if (!this.position.length) return null;
		const g = new BufferGeometry();
		g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
		g.setAttribute('on', new Float32BufferAttribute(this.on, 2));
		g.setAttribute('span', new Float32BufferAttribute(this.size, 2));
		g.setAttribute('mark', new Float32BufferAttribute(this.mark, 3));
		const mesh = drawn(g, markMaterial(), false);
		mesh.renderOrder = 1;
		return mesh;
	}
}

const markMaterial = once(() => {
	const m = sheer();
	m.polygonOffset = true;
	m.polygonOffsetFactor = m.polygonOffsetUnits = -2;
	const on = varying(attribute('on', 'vec2')) as Vec2;
	const span = varying(attribute('span', 'vec2')) as Vec2;
	const mark = varying(attribute('mark', 'vec3')) as Vec3;
	m.fragmentNode = Fn(() => {
		const u = fract(world.wtime.div(mark.x).add(mark.y)).toVar();
		const ink = float(0).toVar();
		If(mark.z.lessThan(0.5), () => {
			const out = max(abs(on).sub(span), 0);
			const beyond = length(out).toVar();
			const inside = min(span.x.sub(abs(on.x)), span.y.sub(abs(on.y))).toVar();
			// how far down it is, as in Hazard.at
			const down = select(
				u.lessThan(0.1),
				pow(u.mul(10), 3),
				select(u.lessThan(0.28), float(1), smoothstep(0.28, 0.8, u).oneMinus()),
			);
			const border = stroke(inside.sub(0.05) as Float, float(0.035));
			const hatch = smoothstep(0.03, 0.07, abs(fract(on.x.add(on.y).mul(0.9)).sub(0.5)).sub(0.32))
				.mul(step(0.16, inside))
				.mul(0.4);
			const dark = clamp(beyond.mul(-1.4).add(1), 0, 1).mul(down.mul(down)).mul(0.8);
			// the dust runs outward from the edge and thins
			const age = u.sub(0.1).mul(mark.x).toVar();
			const run = sqrtish(age.max(0)).mul(1.35);
			const dust = smoothstep(0.42, 0, abs(beyond.sub(run)))
				.mul(step(0, age))
				.mul(step(0.001, beyond))
				.mul(clamp(age.mul(-1.7).add(1), 0, 1))
				.mul(smoothstep(0.25, 0.75, cloudNoise(on.mul(0.23))))
				.mul(0.75);
			ink.assign(max(max(border.mul(0.9), hatch), max(dark, dust)));
		}).Else(() => {
			const r = length(on).toVar();
			// the bar has two arms, so half a turn is the whole story
			const turn = world.wtime.div(mark.x).add(mark.y).mul(2);
			const a = fract(atanTurns(on).sub(turn)).toVar();
			const trail = pow(a, 3)
				.mul(0.85)
				.mul(smoothstep(0.9, 1.6, r))
				.mul(step(r, span.x));
			const border = stroke(r.sub(span.x.sub(0.06)) as Float, float(0.035)).mul(
				step(0.35, fract(atanTurns(on).mul(24))),
			);
			ink.assign(max(trail, border.mul(0.9)));
		});
		return vec4(hazed(vec3(0.012, 0.013, 0.016), positionWorld as Vec3), ink);
	})();
	return m;
});

const sqrtish = (x: Float) => pow(x.add(0.0001), 0.5) as Float;
/** The angle of a point on the floor in half turns, counterclockwise seen from above, 0 along x. */
const atanTurns = (at: Vec2) => at.y.negate().atan(at.x).div(Math.PI) as Float;

// --- crystal -------------------------------------------------------------------------------------------------------

/** Most crystals a level can have: its cores, and the five pieces of the exit. */
const CRYSTALS = 16;
const SLABS = 5;

const four = () =>
	uniformArray(
		Array.from({ length: CRYSTALS }, () => new Vector4()),
		'vec4',
	);
/** For each crystal: where and how big, which way, and (heat 0..1, flash 0..1, 1 for a piece of the exit). */
const crystals = { at: four(), turn: four(), heat: four() };

/**
 * Red crystal with a light inside. Looking into a facet, the bent view passes near the heart or misses it, so every
 * facet shows its own piece of the glow, and they trade places as it turns. Cold, it is grey stone.
 */
const crystalMaterial = once(() => {
	const m = new NodeMaterial();
	const part = int(attribute('part', 'float'));
	const at = crystals.at.element(part) as unknown as Vec4;
	const turn = crystals.turn.element(part) as unknown as Vec4;
	const orbit = attribute('orbit', 'vec3') as Vec3;
	// splinters circle the crystal, on the world clock
	const swing = world.wtime.mul(orbit.z).add(orbit.y);
	const local = select(
		orbit.x.greaterThan(0),
		yawed(attribute('position', 'vec3').add(vec3(orbit.x, sin(swing.mul(1.7)).mul(0.16), 0)) as Vec3, swing as Float),
		attribute('position', 'vec3'),
	) as Vec3;
	const own = select(
		orbit.x.greaterThan(0),
		yawed(attribute('normal', 'vec3') as Vec3, swing as Float),
		attribute('normal', 'vec3'),
	) as Vec3;
	m.positionNode = turned(turn, local.mul(at.w) as Vec3).add(at.xyz);

	const n = normalize(varying(turned(turn, own))) as Vec3;
	const nl = normalize(varying(own)) as Vec3;
	const pl = varying(local) as Vec3;
	const way = varying(turn) as Vec4;
	const heat = varying(crystals.heat.element(part)) as unknown as Vec4;
	m.fragmentNode = Fn(() => {
		const p = positionWorld as Vec3;
		const eye = cameraPosition.sub(p).toVar();
		const far = length(eye).toVar();
		const view = eye.div(far).toVar();
		const edge = rimDistance().toVar();

		const into = turned(vec4(way.xyz.negate(), way.w), refract(view.negate(), n, 1 / 1.5) as Vec3).toVar();
		const squash = mix(vec3(2.6, 1.45, 2.6), vec3(1.25, 0, 3.1), heat.z).toVar();
		const q = pl.mul(squash).toVar();
		const ray = normalize(into.mul(squash)).toVar();
		const nearest = (from: Vec3, to: Vec3) => {
			const miss = from.sub(to.mul(dot(from, to))) as Vec3;
			return dot(miss, miss);
		};
		const heart = exp(nearest(q, ray).mul(-3.4)).toVar();
		// the same view after it has bounced off the far side, which is cut into facets of its own
		const back = normalize(floor(ray.mul(3.1).add(nl.mul(1.3))).add(0.5)).toVar();
		const bounced = reflect(ray, back).toVar() as unknown as Vec3;
		const behind = q.sub(ray.mul(dot(q, ray).mul(2))) as Vec3;
		const echo = exp(nearest(behind, bounced).mul(-6)).toVar();
		const facet = hash(floor(nl.mul(5)).xy.add(back.xz.mul(7.7))).toVar();

		const line = smoothstep(fwidth(edge).mul(1.6).add(0.007), fwidth(edge).mul(0.4), edge).toVar();
		const lit = red
			.mul(facet.mul(facet).mul(0.16).add(0.04))
			.add(red.mul(echo).mul(facet.mul(facet).mul(0.75).add(0.1)))
			.add(red.mul(heart).mul(facet.mul(0.7).add(0.14)))
			.add(vec3(2.4, 0.5, 0.27).mul(pow(heart, 14)).mul(heat.z.mul(-0.75).add(1)))
			.add(
				vec3(0.75, 0.06, 0.025)
					.mul(line)
					.mul(clamp(far.mul(-0.03).add(1), 0.15, 1)),
			)
			.toVar();
		// sparks of sun off the facets
		const mirror = reflect(view.negate(), n).toVar();
		lit.addAssign(world.sunColor.mul(pow(max(dot(mirror, world.sunDir), 0), 60).mul(1.5)));
		lit.addAssign(vec3(1.2, 0.8, 0.7).mul(heat.y));

		const h = heat.x.toVar();
		const stone = vec3(0.3, 0.315, 0.34).mul(facet.mul(0.12).add(0.9)).mul(inkLine(edge, p).mul(0.5).oneMinus());
		const color = mix(stone, red.mul(0.06), h) as Vec3;
		const out = shade({ color, normal: n, position: p, rough: mix(0.6, 0.9, h) as Float, glow: lit.mul(h) as Vec3 });
		// far away it stays a red spark in the haze
		return vec4(mix(out, red.mul(1.15), smoothstep(25, 160, far).mul(h).mul(0.6)), 1);
	})();
	return m;
});

/** The cores and the exit, as one mesh. */
class Crystals {
	readonly mesh: Mesh;
	private readonly cores: Core[];
	private readonly exit: Exit;
	private readonly gone: number[];
	/** Seconds since the exit opened. */
	openFor: number;

	constructor(cores: Core[], exit: Exit, kit: Kit) {
		this.cores = cores;
		this.exit = exit;
		this.gone = cores.map(c => (c.taken ? 1 : 0));
		this.openFor = exit.open ? 9 : 0;
		const position: number[] = [];
		const normal: number[] = [];
		const rim: number[] = [];
		const part: number[] = [];
		const orbit: number[] = [];
		const add = (g: BufferGeometry, i: number, size = 1, circle = [0, 0, 0]) => {
			const r = hardEdges(g, 4);
			const { count } = g.attributes.position;
			for (let k = 0; k < count * 3; k++) {
				position.push(g.attributes.position.array[k] * size);
				normal.push(g.attributes.normal.array[k]);
				rim.push(r[k] * size);
			}
			for (let k = 0; k < count; k++) {
				part.push(i);
				orbit.push(...circle);
			}
		};
		for (let k = 0; k < SLABS; k++) add(kit.get(`slab_${k}`), k);
		cores.forEach((_, i) => {
			add(kit.get('core'), SLABS + i);
			for (let k = 0; k < 4; k++)
				add(kit.get(`shard_${k}`), SLABS + i, 0.1 + k * 0.022, [0.6 + (k % 2) * 0.13, k * 1.7, 1.5 + (k % 3) * 0.35]);
		});
		const g = new BufferGeometry();
		g.setAttribute('position', new Float32BufferAttribute(position, 3));
		g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
		g.setAttribute('rim', new Float32BufferAttribute(rim, 3));
		g.setAttribute('part', new Float32BufferAttribute(part, 1));
		g.setAttribute('orbit', new Float32BufferAttribute(orbit, 3));
		this.mesh = drawn(g, crystalMaterial(), true);
	}

	/** Where a core hangs right now. */
	static hang(c: Core, i: number, wtime: number, out: Vector3): Vector3 {
		out.copy(c.pos).y += Math.sin(wtime * 2 + i * 2.4) * 0.12;
		return out;
	}

	private put(i: number, at: Vector3, scale: number, turn: Quaternion, heat: number, flash: number, slab: number) {
		(crystals.at.array![i] as Vector4).set(at.x, at.y, at.z, scale);
		(crystals.turn.array![i] as Vector4).set(turn.x, turn.y, turn.z, turn.w);
		(crystals.heat.array![i] as Vector4).set(heat, flash, slab, 0);
	}

	update(f: Frame) {
		const { exit, cores, gone } = this;
		this.openFor = exit.open ? this.openFor + f.dt : 0;
		for (let k = 0; k < SLABS; k++) {
			// shut, it is one stone; open, its pieces catch fire from the ground up and drift apart
			const heat = ramp(k * 0.13, k * 0.13 + 0.3, this.openFor);
			const drift = Math.sin(f.wtime * 1.1 + k * 1.9);
			v1.copy(exit.pos).y += heat * (0.1 + k * 0.13 + drift * 0.045);
			q1.setFromAxisAngle(UP, exit.yaw + heat * Math.sin(f.wtime * 0.6 + k * 2.3) * 0.16);
			const flash = heat * (1 - ramp(0, 0.5, this.openFor - k * 0.13));
			this.put(k, v1, exit.done ? 0 : 1, q1, heat, flash, 1);
		}
		cores.forEach((c, i) => {
			gone[i] = moveToward(gone[i], c.taken ? 1 : 0, f.dt / 0.09);
			Crystals.hang(c, i, f.wtime, v1);
			q1.setFromAxisAngle(UP, f.wtime * 1.3 + i * 2.1);
			this.put(SLABS + i, v1, (1 - gone[i]) * (1 + gone[i] * 1.6), q1, 1, gone[i], 0);
		});
	}
}

/** The beam over the open exit. State: how bright it is. */
const beamHeat = uniform(0);
const beamFoot = uniform(new Vector3());
const BEAM = 260;

const beamMaterial = once(() => {
	const m = sheer();
	m.side = DoubleSide;
	const corner = attribute('position', 'vec3') as Vec3;
	const away = cameraPosition.xz.distance(beamFoot.xz);
	const wide = max(away.mul(0.014), 1.1);
	const side = normalize(vec3(cameraPosition.z.sub(beamFoot.z), 0, beamFoot.x.sub(cameraPosition.x)));
	m.positionNode = beamFoot.add(side.mul(corner.x).mul(wide)).add(vec3(0, corner.y.mul(BEAM), 0));
	const x = varying(corner.x.mul(wide)) as Float;
	const y = varying(corner.y.mul(BEAM)) as Float;
	const w = varying(wide) as Float;
	const d = varying(away) as Float;
	m.fragmentNode = Fn(() => {
		const thin = max(d.mul(0.0013), 0.055).mul(sin(world.wtime.mul(5)).mul(0.12).add(1));
		const core = stroke(x, thin as Float);
		const h = x.div(w).toVar();
		const halo = exp(h.mul(h).mul(-9)).sub(0.0001).mul(0.34);
		// pulses climb it
		const pulse = pow(fract(y.div(23).sub(world.wtime.mul(0.8))), 6);
		const strength = beamHeat.mul(smoothstep(BEAM, BEAM * 0.25, y)).mul(smoothstep(1.5, 9, d).mul(0.4).add(0.6));
		const alpha = clamp(core.mul(0.92).add(halo.mul(pulse.mul(0.5).add(0.8))), 0, 1).mul(strength);
		return vec4(red.mul(core.mul(pulse.mul(0.8).add(0.5)).add(1)), alpha);
	})();
	return m;
});

function buildBeam(): Mesh {
	const g = new BufferGeometry();
	g.setAttribute('position', new Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
	const mesh = drawn(g, beamMaterial(), false);
	mesh.renderOrder = 3;
	return mesh;
}

// --- wires and bars ------------------------------------------------------------------------------------------------

/** Round bars between two points. `from` holds the radius too, `to` is followed by 1 if light runs along it. */
const wireMaterial = once(() => {
	const m = new NodeMaterial();
	const ring = attribute('position', 'vec3') as Vec3;
	const from = attribute('start', 'vec4') as Vec4;
	const to = attribute('finish', 'vec4') as Vec4;
	const way = to.xyz.sub(from.xyz);
	const along = normalize(way);
	const side = normalize(cross(along, vec3(0, 1, 0)));
	const out = side.mul(ring.x).add(cross(side, along).mul(ring.y)) as Vec3;
	const centre = mix(from.xyz, to.xyz, ring.z);
	// never thinner than about a pixel, however far
	const radius = max(from.w, centre.distance(world.runner).mul(0.0011));
	m.positionNode = centre.add(out.mul(radius));
	const n = normalize(varying(out)) as Vec3;
	const s = varying(ring.z.mul(length(way))) as Float;
	const long = varying(length(way)) as Float;
	const live = varying(to.w) as Float;
	m.fragmentNode = Fn(() => {
		const beat = fract(s.div(11).sub(world.wtime.mul(1.0))).toVar();
		const pulse = pow(beat, 14)
			.mul(smoothstep(1, 0.96, beat))
			.mul(live);
		// bars are wrapped where you hold them
		const wrap = step(abs(s.sub(long.mul(0.5))), long.mul(0.3)).mul(live.oneMinus());
		const twist = step(0.5, fract(s.mul(14))).mul(0.16);
		const color = red.mul(mix(0.85, twist.add(0.62), wrap));
		const glow = red.mul(wrap.mul(0.1).add(0.3)).add(vec3(1.6, 0.35, 0.2).mul(pulse));
		return vec4(
			shade({
				color: color as Vec3,
				normal: n,
				position: positionWorld as Vec3,
				rough: float(0.4),
				glow: glow as Vec3,
			}),
			1,
		);
	})();
	return m;
});

function buildWires(zips: Zip[], bars: Bar[], fixtures: Assembly, kit: Kit): Mesh | null {
	const count = zips.length + bars.length;
	if (!count) return null;
	const tube = new CylinderGeometry(1, 1, 1, 8, 1, true).toNonIndexed().attributes.position;
	const g = new InstancedBufferGeometry();
	g.instanceCount = count;
	const ring: number[] = [];
	for (let i = 0; i < tube.count; i++) ring.push(tube.getX(i), tube.getZ(i), tube.getY(i) + 0.5);
	g.setAttribute('position', new Float32BufferAttribute(ring, 3));
	const start = perInstance(g, 'start', 4);
	const finish = perInstance(g, 'finish', 4);
	zips.forEach(({ a, b }, i) => {
		// a little past both ends, into the wheels of the pylons
		const over = new Vector3().subVectors(b, a);
		over.multiplyScalar(0.4 / Math.hypot(over.x, over.z));
		start.setXYZW(i, a.x - over.x, a.y - over.y, a.z - over.z, 0.035);
		finish.setXYZW(i, b.x + over.x, b.y + over.y, b.z + over.z, 1);
		const way = new Vector3().subVectors(b, a).setY(0).normalize();
		const yaw = Math.atan2(-way.x, -way.z);
		for (const [end, back] of [
			[a, -0.4],
			[b, 0.4],
		] as const)
			fixtures.stand(
				kit.get('pylon'),
				end
					.clone()
					.addScaledVector(way, back)
					.setY(end.y - 3.15),
				yaw,
			);
	});
	bars.forEach(({ pos, axis, half, yaw }, i) => {
		const k = zips.length + i;
		start.setXYZW(k, pos.x - axis.x * half, pos.y, pos.z - axis.z * half, 0.05);
		finish.setXYZW(k, pos.x + axis.x * half, pos.y, pos.z + axis.z * half, 0);
		gallows(fixtures, pos, axis, half, yaw);
	});
	return drawn(g, wireMaterial(), true);
}

/** The frame a bar hangs in. */
function gallows(to: Assembly, pos: Vector3, axis: Vector3, half: number, yaw: number) {
	const point = (side: number, up: number) =>
		pos
			.clone()
			.addScaledVector(axis, side)
			.setY(pos.y + up);
	for (const s of [-1, 1]) {
		const x = s * (half + 0.08);
		beam(to, point(x, -0.3), point(x, 2.8), 0.16, 0.16, WHITE);
		to.stand(new BoxGeometry(0.1, 0.34, 0.34).toNonIndexed(), point(s * half, 0), yaw, GREY);
		beam(to, point(x - s * 0.04, 2.1), point(x - s * 0.7, 2.72), 0.07, 0.07, GREY);
	}
	beam(to, point(-half - 0.45, 2.8), point(half + 0.45, 2.8), 0.22, 0.2, WHITE);
}

// --- lines on the floor --------------------------------------------------------------------------------------------

/**
 * Checkpoints and the finish: a thin line across the way. When you cross, light runs from your feet to both ends and
 * stands up off the floor for a moment. State: half width, how lit, seconds since you crossed, and where along it.
 */
const lineMaterial = once(() => {
	const m = sheer();
	m.side = DoubleSide;
	m.forceSinglePass = true;
	const corner = attribute('position', 'vec3') as Vec3;
	const place = attribute('place', 'vec4') as Vec4;
	const state = attribute('state', 'vec4') as Vec4;
	const local = vec3(corner.x.mul(state.x.add(0.1)), corner.y, corner.z) as Vec3;
	m.positionNode = yawed(local, place.w as Float).add(place.xyz);
	const l = varying(local) as Vec3;
	const s = varying(state) as Vec4;
	const stands = varying(attribute('stands', 'float')) as Float;
	m.fragmentNode = Fn(() => {
		const off = abs(l.x.sub(s.w));
		const front = s.z.mul(16);
		const reached = smoothstep(front, front.sub(0.6), off).mul(step(0.0001, s.y)).toVar();
		const crest = exp(max(front.sub(off), 0).mul(-0.55))
			.mul(reached)
			.mul(exp(s.z.mul(-1.6)))
			.toVar();
		const lit = reached.mul(s.y).toVar();
		const ends = smoothstep(0.02, 0, abs(abs(l.x).sub(s.x)).sub(0.03)).mul(step(abs(l.z), 0.2));
		const inside = step(abs(l.x), s.x.add(0.03));
		const line = stroke(l.z, mix(0.022, 0.045, lit) as Float).mul(inside);
		const pool = exp(abs(l.z).mul(-9))
			.mul(lit.mul(0.22).add(crest.mul(0.6)))
			.mul(smoothstep(0.42, 0.25, abs(l.z)));
		const ground = max(max(line, ends).mul(mix(0.6, 1, lit)), pool);
		const curtain = pow(clamp(l.y.div(1.3).oneMinus(), 0, 1), 2)
			.mul(crest.mul(0.6).add(lit.mul(0.05)))
			.mul(inside);
		const alpha = clamp(select(stands.greaterThan(0.5), curtain, ground), 0, 1);
		const hot = red.mul(lit.mul(0.35).add(crest).add(0.95));
		return vec4(mix(hazed(hot as Vec3, positionWorld as Vec3), hot, lit.mul(0.5)), alpha);
	})();
	return m;
});

class Lines {
	readonly mesh: Mesh;
	private readonly checks: Check[];
	private readonly exit: Exit;
	private readonly state: InstancedBufferAttribute;
	/** Seconds since each was crossed, and where. */
	private readonly age: number[];
	private readonly where: number[];

	constructor(checks: Check[], exit: Exit) {
		this.checks = checks;
		this.exit = exit;
		this.age = checks.map(() => 0);
		this.where = checks.map(() => 0);
		const g = new InstancedBufferGeometry();
		g.instanceCount = checks.length + 1;
		const quad = [-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, -1, 0, -1];
		const lying = quad.map((x, i) => (i % 3 === 2 ? x * 0.45 : x));
		const standing = quad.map((x, i) => (i % 3 === 1 ? (quad[i + 1] + 1) * 0.65 : i % 3 === 2 ? 0 : x));
		g.setAttribute('position', new Float32BufferAttribute([...lying, ...standing], 3));
		g.setAttribute('stands', new Float32BufferAttribute([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1], 1));
		const place = perInstance(g, 'place', 4);
		this.state = perInstance(g, 'state', 4);
		checks.forEach((c, i) => place.setXYZW(i, c.pos.x, c.pos.y + 0.02, c.pos.z, c.yaw));
		place.setXYZW(checks.length, exit.pos.x, exit.pos.y + 0.02, exit.pos.z, exit.yaw);
		this.mesh = drawn(g, lineMaterial(), false);
		this.mesh.renderOrder = 2;
	}

	update(f: Frame, openFor: number) {
		this.checks.forEach((c, i) => {
			if (!c.hit) {
				this.age[i] = 0;
				this.where[i] = v1.copy(f.runner).sub(c.pos).applyAxisAngle(UP, -c.yaw).x;
			} else this.age[i] += f.dt;
			this.state.setXYZW(i, c.half.x, c.hit ? 1 : 0, this.age[i], this.where[i]);
		});
		this.state.setXYZW(this.checks.length, 2.3, this.exit.open ? 1 : 0, openFor, 0);
		this.state.needsUpdate = true;
	}
}

// --- launch pads ---------------------------------------------------------------------------------------------------

/** The red deck of a launch pad. State: how high it is thrown, how hot it is. */
const springMaterial = once(() => {
	const m = new NodeMaterial();
	const corner = attribute('position', 'vec3') as Vec3;
	const place = attribute('place', 'vec4') as Vec4;
	const state = attribute('state', 'vec2') as Vec2;
	// the back edge jumps highest, so it points the way it throws
	const lifted = corner.add(vec3(0, state.x.mul(corner.z.mul(0.35).add(1)), 0)) as Vec3;
	m.positionNode = yawed(lifted, place.w as Float).add(place.xyz);
	const own = attribute('normal', 'vec3') as Vec3;
	const n = normalize(varying(yawed(own, place.w as Float))) as Vec3;
	const l = varying(corner) as Vec3;
	const top = varying(own.y) as Float;
	const hot = varying(state.y) as Float;
	m.fragmentNode = Fn(() => {
		const c = l.z.sub(abs(l.x).mul(0.6)).div(0.5).add(world.wtime.mul(1.7)).toVar();
		const aa = fwidth(c).mul(1.2);
		const saw = abs(fract(c).sub(0.5));
		const chevron = smoothstep(aa.add(0.17), aa.negate().add(0.17), saw)
			.mul(smoothstep(0.76, 0.73, abs(l.x)))
			.mul(smoothstep(0.72, 0.69, abs(l.z)))
			.mul(step(0.7, top))
			.toVar();
		// brightest at the front, where it lets go of you
		const lead = smoothstep(0.8, -0.8, l.z);
		const color = mix(red.mul(0.86), vec3(0.92), chevron.mul(lead.mul(0.5).add(0.5)));
		const glow = mix(red.mul(0.2), vec3(0.5, 0.36, 0.34).mul(lead), chevron).add(vec3(1.5, 0.35, 0.2).mul(hot));
		return vec4(
			shade({
				color: color as Vec3,
				normal: n,
				position: positionWorld as Vec3,
				rough: float(0.35),
				glow: glow as Vec3,
			}),
			1,
		);
	})();
	return m;
});

class Springs {
	readonly mesh: Mesh;
	private readonly springs: Spring[];
	private readonly state: InstancedBufferAttribute;

	constructor(springs: Spring[], fixtures: Assembly, kit: Kit) {
		this.springs = springs;
		const [deck, rest] = byPaint(kit.get('spring'), RED);
		const g = new InstancedBufferGeometry();
		g.instanceCount = springs.length;
		g.setAttribute('position', deck.attributes.position);
		g.setAttribute('normal', deck.attributes.normal);
		const place = perInstance(g, 'place', 4);
		this.state = perInstance(g, 'state', 2);
		springs.forEach((s, i) => {
			place.setXYZW(i, s.pos.x, s.pos.y, s.pos.z, s.yaw);
			fixtures.stand(rest, s.pos, s.yaw);
		});
		this.mesh = drawn(g, springMaterial(), true);
	}

	update() {
		this.springs.forEach(({ since }, i) => {
			const kick = Math.exp(-since * 6) * Math.cos(since * 26) * 0.34;
			this.state.setXY(i, Math.max(kick, -0.05), Math.exp(-since * 5));
		});
		this.state.needsUpdate = true;
	}
}

/** Split a model in two: the triangles of one paint, and the rest. */
function byPaint(g: BufferGeometry, paint: number): [BufferGeometry, BufferGeometry] {
	const pick = (want: boolean) => {
		const out = new BufferGeometry();
		for (const name of ['position', 'normal', 'paint']) {
			const a = g.attributes[name];
			const data: number[] = [];
			for (let i = 0; i < a.count; i++)
				if ((g.attributes.paint.getX(i) === paint) === want)
					for (let k = 0; k < a.itemSize; k++) data.push(a.array[i * a.itemSize + k]);
			out.setAttribute(name, new Float32BufferAttribute(data, a.itemSize));
		}
		return out;
	};
	return [pick(true), pick(false)];
}

// --- red light -----------------------------------------------------------------------------------------------------

/** Hands the few lamps the shaders know to the nearest cores and the open exit, fading as they change hands. */
class Lamps {
	private readonly cores: Core[];
	private readonly exit: Exit;
	/** What each lamp lights: a core by its number, the exit as -1, nothing as -2. */
	private readonly of = Array.from({ length: LAMPS }, () => -2);
	private readonly power = new Float32Array(LAMPS);
	private readonly wanted: number[] = [];

	constructor(cores: Core[], exit: Exit) {
		this.cores = cores;
		this.exit = exit;
	}

	/** Fill `wanted` with what most deserves a lamp, nearest first. */
	private choose(runner: Vector3) {
		const { wanted, cores, exit } = this;
		wanted.length = 0;
		const place = (i: number) => (i < 0 ? exit.pos : cores[i].pos).distanceToSquared(runner);
		for (let i = exit.open && !exit.done ? -1 : 0; i < cores.length; i++) {
			if (i >= 0 && cores[i].taken) continue;
			let k = wanted.length;
			while (k > 0 && place(wanted[k - 1]) > place(i)) k--;
			if (k >= LAMPS) continue;
			wanted.splice(k, 0, i);
			if (wanted.length > LAMPS) wanted.length = LAMPS;
		}
	}

	update(f: Frame) {
		const { of, power, wanted, cores } = this;
		this.choose(f.runner);
		for (let i = 0; i < LAMPS; i++) {
			const keep = of[i] > -2 && wanted.includes(of[i]);
			const full = !keep ? 0 : of[i] < 0 ? 7 : 2.6;
			power[i] += (full - power[i]) * ease(full ? 5 : 11, f.dt);
			if (!keep && power[i] < 0.02) {
				of[i] = wanted.find(w => !of.includes(w)) ?? -2;
				power[i] = 0;
			}
			if (of[i] >= 0) Crystals.hang(cores[of[i]], of[i], f.wtime, v1);
			else v1.copy(this.exit.pos).y += 2;
			(world.lamps.array![i] as Vector4).set(v1.x, v1.y, v1.z, power[i]);
		}
	}
}

// -------------------------------------------------------------------------------------------------------------------

/** Every interactive piece of a level except its glass. */
export class Things extends Group {
	private decks: Decks | null = null;
	private flips: Flips | null = null;
	private hazards: Hazards | null = null;
	private springs: Springs | null = null;
	private readonly crystals: Crystals;
	private readonly lines: Lines;
	private readonly lamps: Lamps;
	private readonly beam = buildBeam();
	private readonly exit: Exit;

	private constructor(level: Level, kit: Kit) {
		super();
		this.exit = level.exit;
		this.crystals = new Crystals(level.cores, level.exit, kit);
		this.lines = new Lines(
			level.things.filter(t => t.kind === 'check'),
			level.exit,
		);
		this.lamps = new Lamps(level.cores, level.exit);
	}

	static *build(level: Level, kit: Kit): Work<Things> {
		const all = new Things(level, kit);
		yield;
		yield* all.furnish(level, kit);
		return all;
	}

	private *furnish(level: Level, kit: Kit): Work<void> {
		type Kinds = {
			mover: Platform;
			crumble: Crumble;
			flip: Flip;
			hazard: Hazard;
			spring: Spring;
			zip: Zip;
			bar: Bar;
		};
		const all = <K extends keyof Kinds>(kind: K) => level.things.filter(t => t.kind === kind) as unknown as Kinds[K][];
		const fixtures = new Assembly();
		const marks = new Marks();
		const [movers, crumbles, flips, hazards, springs] = [
			all('mover'),
			all('crumble'),
			all('flip'),
			all('hazard'),
			all('spring'),
		];
		this.decks = movers.length + crumbles.length ? new Decks(movers, crumbles, fixtures) : null;
		yield;
		this.flips = flips.length ? new Flips(flips) : null;
		this.hazards = hazards.length ? new Hazards(hazards, level.solids, fixtures, marks) : null;
		yield;
		this.springs = springs.length ? new Springs(springs, fixtures, kit) : null;
		yield;
		const wires = buildWires(all('zip'), all('bar'), fixtures, kit);
		yield;
		const meshes = [
			this.decks?.boxes.mesh,
			this.hazards?.boxes.mesh,
			this.flips?.boxes.mesh,
			this.springs?.mesh,
			wires,
			fixtures.empty ? null : fixtures.build(),
			this.crystals.mesh,
			marks.build(),
			this.flips?.outlines,
			this.lines.mesh,
			this.beam,
		];
		for (const mesh of meshes) if (mesh) this.add(mesh);
	}

	update(f: Frame) {
		this.decks?.update(f);
		this.flips?.update(f);
		this.hazards?.update(f);
		this.springs?.update();
		this.crystals.update(f);
		this.lines.update(f, this.crystals.openFor);
		this.lamps.update(f);
		beamHeat.value = this.exit.done ? 0 : ramp(0.3, 1.1, this.crystals.openFor);
		beamFoot.value.copy(this.exit.pos);
		// until the first update it is visible, so that its shader is compiled with the rest
		this.beam.visible = beamHeat.value > 0;
	}

	/** Let go of the geometry. The materials are kept for the next level. */
	dispose() {
		for (const o of this.children) (o as Mesh).geometry.dispose();
	}
}
