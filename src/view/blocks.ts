import {
	BufferAttribute,
	BufferGeometry,
	DataTexture,
	Group,
	LinearFilter,
	Mesh,
	type Node,
	NodeMaterial,
	RGBAFormat,
	type Texture,
} from 'three/webgpu';
import {
	Fn,
	abs,
	attribute,
	cameraPosition,
	clamp,
	cross,
	dot,
	float,
	floor,
	fract,
	fwidth,
	max,
	min,
	mix,
	normalLocal,
	normalize,
	positionWorld,
	pow,
	reflect,
	select,
	sign,
	smoothstep,
	step,
	texture,
	uv,
	varying,
	vec2,
	vec3,
	vec4,
} from 'three/tsl';
import type { Work } from '../game/work.ts';
import type { Solid } from '../sim/builder.ts';
import { Vector3 } from '../sim/math.ts';
import { once } from './kit.ts';
import { type Face, type Layout, TOWER_LIT, faceUV, layoutLightmap } from './lightmap.ts';
import {
	type Float,
	type Vec2,
	type Vec3,
	type Vec4,
	hash,
	lamplight,
	misty,
	red,
	seam,
	shade,
	skyColor,
	waterline,
} from './shading.ts';
import { CASTS } from './shadow.ts';
import { world } from './world.ts';

/**
 * The white city's blocks: every solid of a level in one draw call, and one more for the feet of towers in the clouds. Edges are chamfered so they catch the
 * light, and lines, panels, windows and the red of a path are drawn in each block's own space.
 */

/** Collects chamfered boxes into one geometry. */
class Boxes {
	readonly position: number[] = [];
	readonly normal: number[] = [];
	readonly local: number[] = [];
	readonly half: number[] = [];
	readonly info: number[] = [];
	readonly uv: number[] = [];
	readonly index: number[] = [];

	/** Add a block. What a tower has below the waterline, at height `water`, goes to `feet`. */
	add(s: Solid, seed: number, faces: Face[], layout: Layout, feet: Boxes, water: number) {
		const h = s.body.half;
		const chamfer = Math.min(0.035, Math.min(h.x, h.y, h.z) * 0.45);
		const { quat, pos } = s.body;
		const n = new Vector3();
		const p = new Vector3();

		const vertex = (to: Boxes, l: Vector3, normal: Vector3, face: Face | undefined) => {
			p.copy(l).applyQuaternion(quat).add(pos);
			n.copy(normal).applyQuaternion(quat);
			to.position.push(p.x, p.y, p.z);
			to.normal.push(n.x, n.y, n.z);
			to.local.push(l.x, l.y, l.z);
			to.half.push(h.x, h.y, h.z);
			to.info.push(s.path, s.tower ? 1 : 0, seed);
			to.uv.push(...(face ? faceUV(layout, face, h, l) : ([0, 0] as const)));
			return to.position.length / 3 - 1;
		};
		const put = (to: Boxes, corners: Vector3[], normal: Vector3, face: Face | undefined) => {
			const [a, b, c, d] = corners.map(v => vertex(to, v, normal, face));
			const [ca, cb, cc] = corners;
			const facing = new Vector3().subVectors(cb, ca).cross(new Vector3().subVectors(cc, ca)).dot(normal) > 0;
			to.index.push(...(facing ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
		};
		const line = s.tower ? water - pos.y : -Infinity;
		const quad = (corners: Vector3[], normal: Vector3, face: Face | undefined) => {
			const heights = corners.map(v => v.y);
			const above = Math.min(...heights) >= line;
			if (above || Math.max(...heights) <= line) {
				put(above ? this : feet, corners, normal, face);
				return;
			}
			// the sides of a tower stand straight up, so cutting one only moves its corners up or down
			const cut = (limit: (a: number, b: number) => number) => corners.map(v => v.clone().setY(limit(v.y, line)));
			put(this, cut(Math.max), normal, face);
			put(feet, cut(Math.min), normal, face);
		};
		const at = (axis: number, x: number, b: number, y: number, c: number, z: number) => {
			const v = new Vector3();
			v.setComponent(axis, x);
			v.setComponent(b, y);
			return v.setComponent(c, z);
		};
		const find = (axis: number, sign: number) => faces.find(f => f.axis === axis && f.sign === sign);
		const dims = h.toArray();

		for (let a = 0; a < 3; a++) {
			const b = (a + 1) % 3;
			const c = (a + 2) % 3;
			for (const sa of [-1, 1]) {
				const face = find(a, sa);
				const normal = at(a, sa, b, 0, c, 0);
				// a tower's flank is cut where its own light ends
				const cut = s.tower && a !== 1 && h.y * 2 > TOWER_LIT ? h.y - TOWER_LIT : null;
				const spans = (axis: number): [number, number][] => {
					const e = dims[axis] - chamfer;
					return cut !== null && axis === 1
						? [
								[-e, cut],
								[cut, e],
							]
						: [[-e, e]];
				};
				for (const [b0, b1] of spans(b))
					for (const [c0, c1] of spans(c)) {
						const x = sa * dims[a];
						quad(
							[at(a, x, b, b0, c, c0), at(a, x, b, b1, c, c0), at(a, x, b, b1, c, c1), at(a, x, b, b0, c, c1)],
							normal,
							face,
						);
					}
				// the chamfer between this face and the next
				for (const sb of [-1, 1]) {
					const n2 = at(a, sa, b, sb, c, 0).normalize();
					const e = dims[c] - chamfer;
					const x0 = sa * dims[a];
					const x1 = sa * (dims[a] - chamfer);
					const y0 = sb * (dims[b] - chamfer);
					const y1 = sb * dims[b];
					const lit = face?.axis === 1 && face.sign === 1 ? face : (find(b, sb) ?? face);
					quad(
						[at(a, x0, b, y0, c, -e), at(a, x0, b, y0, c, e), at(a, x1, b, y1, c, e), at(a, x1, b, y1, c, -e)],
						n2,
						lit,
					);
				}
			}
		}
		for (const sx of [-1, 1])
			for (const sy of [-1, 1])
				for (const sz of [-1, 1]) {
					const k = chamfer;
					const normal = new Vector3(sx, sy, sz).normalize();
					const face = find(1, sy) ?? find(0, sx);
					const v = [
						new Vector3(sx * h.x, sy * (h.y - k), sz * (h.z - k)),
						new Vector3(sx * (h.x - k), sy * h.y, sz * (h.z - k)),
						new Vector3(sx * (h.x - k), sy * (h.y - k), sz * h.z),
					];
					const to = sy * h.y < line ? feet : this;
					const i = v.map(q => vertex(to, q, normal, face));
					to.index.push(...(sx * sy * sz > 0 ? [i[0], i[1], i[2]] : [i[0], i[2], i[1]]));
				}
	}

	build(): BufferGeometry {
		const g = new BufferGeometry();
		const put = (name: string, data: number[], size: number) =>
			g.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
		put('position', this.position, 3);
		put('normal', this.normal, 3);
		put('local', this.local, 3);
		put('extent', this.half, 3);
		put('info', this.info, 3);
		put('uv', this.uv, 2);
		g.setIndex(this.index);
		g.computeBoundingSphere();
		return g;
	}
}

/**
 * What is behind a window: a pale room, 2 windows wide and 4 m deep, found by following the line of sight to its back
 * wall, side, floor or ceiling. `grid` counts windows across and floors down.
 */
function rooms(grid: Vec2, lp: Vec3, n: Vec3, view: Vec3, isX: Node<'bool'>, tint: Float, eye: Float): Vec3 {
	const across = cross(vec3(0, 1, 0), n);
	const way = select(isX, sign(lp.x).negate(), sign(lp.z));
	const into = vec3(dot(view, across).mul(way).negate(), view.y, dot(view, n).max(0.02)).toVar();
	// inside the room: x and y run 0..1 from its left and its ceiling, and grow along the line of sight
	const at = vec2(fract(grid.x.mul(0.5)), fract(grid.y)).toVar();
	const speed = vec2(into.x.div(3), into.y.div(3.1)).toVar();
	const side = max(speed.x.sign().mul(0.5).add(0.5).sub(at.x).div(speed.x.add(0.00001)), 0);
	const slab = max(speed.y.sign().mul(0.5).add(0.5).sub(at.y).div(speed.y.add(0.00001)), 0);
	const back = float(4).div(into.z);
	const far = min(back, min(side, slab)).toVar();
	const deep = far.div(back).toVar();
	const wall = select(
		back.lessThanEqual(min(side, slab)),
		float(0.62),
		select(side.lessThan(slab), float(0.5), select(into.y.greaterThan(0), float(0.38), float(0.72))),
	);
	const lit = wall.mul(mix(1, 0.42, deep)).mul(tint.mul(0.5).add(0.6));
	// some have a blind half down
	const blind = step(at.y, fract(tint.mul(7.7)).mul(0.75)).mul(step(0.55, tint));
	const slats = fract(at.y.mul(26)).sub(0.5).abs().mul(0.3).add(0.62);
	const near = mix(lit, slats, blind);
	const plain = tint.mul(0.2).add(0.26);
	return vec3(0.82, 0.9, 1).mul(mix(near, plain, smoothstep(25, 70, eye)));
}

type LightMap = ReturnType<typeof texture>;

/** What a block is made of: panels, ink lines, windows, and red where the path is. `sunk` ones dissolve into the clouds. */
function blockMaterial(light: LightMap, sunk: boolean): NodeMaterial {
	const m = new NodeMaterial();
	const lp = varying(attribute('local', 'vec3')) as Vec3;
	const half = varying(attribute('extent', 'vec3')) as Vec3;
	const info = varying(attribute('info', 'vec3')) as Vec3;
	const n = normalize(varying(normalLocal)) as Vec3;
	const p = positionWorld as Vec3;

	m.fragmentNode = Fn(() => {
		const tower = info.y;
		const seed = info.z;
		const inside = half.sub(abs(lp)).toVar();
		const near = min(inside.x, min(inside.y, inside.z)).toVar();
		const far = max(inside.x, max(inside.y, inside.z));
		const edge = inside.x.add(inside.y).add(inside.z).sub(near).sub(far).toVar();
		const face = step(near, 0.0015).toVar();
		// which way this face looks, in the block's own space
		const isY = inside.y.lessThan(inside.x).and(inside.y.lessThan(inside.z));
		const isX = inside.x.lessThan(inside.z);
		const onTop = select(isY, float(1), float(0)).toVar();
		// a red tower has a white roof: its flanks say where to climb, and what stands on the roof stays readable
		const path = info.x.mul(tower.mul(onTop).oneMinus()).toVar();
		const q = select(isY, lp.xz, select(isX, lp.zy, lp.xy)).toVar() as Vec2;

		const d = p.distance(world.runner).toVar();
		const eye = p.distance(cameraPosition).toVar();
		const view = normalize(cameraPosition.sub(p)).toVar();
		const color = vec3(0.86, 0.868, 0.88).toVar();
		const rough = float(0.78).toVar();
		const bend = vec3(0).toVar();
		const glow = vec3(0).toVar();

		// panels: each a slightly different white, with a fine groove between
		const tile = q.div(select(isY, vec2(3, 3), vec2(3, 2))).toVar();
		const id = floor(tile.add(0.5)).add(seed.mul(7.31)).toVar();
		const tone = hash(id).toVar();
		color.mulAssign(tone.mul(0.055).oneMinus());
		rough.subAssign(tone.mul(0.16));
		const groove = max(seam(tile.x, float(0.004)), seam(tile.y, float(0.004)))
			.mul(face)
			.toVar();
		color.mulAssign(groove.mul(0.5).oneMinus());

		// windows down the flanks of towers
		const below = half.y.sub(lp.y);
		const grid = vec2(q.x.div(1.5), below.div(3.1)).toVar();
		const cell = floor(grid).toVar();
		const f = fract(grid).toVar();
		const fw = fwidth(grid).mul(1.2).toVar();
		const pane = smoothstep(fw.x.negate().add(0.14), fw.x.add(0.14), f.x)
			.mul(smoothstep(fw.x.add(0.86), fw.x.negate().add(0.86), f.x))
			.mul(smoothstep(fw.y.negate().add(0.2), fw.y.add(0.2), f.y))
			.mul(smoothstep(fw.y.add(0.82), fw.y.negate().add(0.82), f.y))
			.mul(step(1, cell.y))
			.mul(tower)
			.mul(onTop.oneMinus())
			.mul(face)
			.mul(clamp(float(1.5).sub(max(fw.x, fw.y).mul(1.5)), 0.4, 1))
			.toVar();
		const tint = hash(cell.add(seed.mul(3.7)));
		const tilt = vec3(tint.sub(0.5), hash(cell.add(17)).sub(0.5), hash(cell.add(31)).sub(0.5)).mul(0.06);
		const mirror = reflect(view.negate(), normalize(n.add(tilt)));
		const facing = pow(dot(n, view).clamp(0, 1).oneMinus(), 4).mul(0.75).add(0.2);
		const room = rooms(grid, lp, n, view, isX, tint, eye);

		// ink: a thin line along every edge
		const aa = fwidth(edge).toVar();
		const ink = smoothstep(aa.mul(0.6).add(0.004), aa.mul(1.7).add(0.006), edge)
			.oneMinus()
			.mul(face)
			.mul(smoothstep(150, 20, eye).mul(0.8).add(0.2))
			.toVar();
		color.mulAssign(ink.mul(0.42).oneMinus());

		// runner vision: triangles of a path turn red as the runner comes near
		const t = q.mul(1.6).toVar();
		const corner = floor(t).toVar();
		const half2 = step(1, fract(t.x).add(fract(t.y)));
		const h = hash(corner.add(half2.mul(17)).add(seed)).toVar();
		const want = path.mul(smoothstep(world.reveal.y, world.reveal.x, d)).toVar();
		const bloom = smoothstep(h.mul(0.85), h.mul(0.85).add(0.12), want.mul(1.02)).mul(step(0.001, path)).toVar();
		const spark = bloom.mul(bloom.oneMinus()).mul(4);
		// each triangle is a facet: its own shade and tilt, with light running along the grooves and edges
		const facet = hash(corner.add(half2.mul(31)).add(seed.add(3))).toVar();
		color.assign(mix(color, red.mul(facet.mul(0.36).add(0.26)), bloom));
		const lines = groove.mul(0.5).add(ink.mul(0.9));
		glow.assign(red.mul(bloom.mul(facet.mul(0.1).add(0.03).add(lines)).add(spark.mul(1.4))));
		bend.assign(vec3(h.sub(0.5), facet.sub(0.5), h.add(facet).fract().sub(0.5)).mul(0.22).mul(bloom));
		rough.assign(mix(rough, 0.55, bloom));

		const baked = light.sample(uv()) as unknown as Vec4;
		// glass replaces the wall it is set in. Mixed before the light and not after, so that light is worked out only once
		const lit = shade({
			color: mix(color, room, pane) as Vec3,
			normal: normalize(n.add(bend.mul(pane.oneMinus()))) as Vec3,
			position: p,
			rough: mix(rough, 1, pane) as Float,
			baked,
			glow: mix(
				glow,
				skyColor(mirror)
					.mul(facing)
					.mul(0.85)
					.add(room.mul(lamplight(tint)).mul(1.6)),
				pane,
			) as Vec3,
		});
		return vec4(lit, sunk ? misty(p).oneMinus() : 1);
	})();
	m.transparent = sunk;
	return m;
}

/** Plain light for a level whose light has not been baked: open sky everywhere. */
export function openLight(): DataTexture {
	const t = new DataTexture(new Uint8Array([225, 40, 0, 255]), 1, 1, RGBAFormat);
	// the shader is made with this, and would not smooth the light of any level if this asked for no smoothing
	t.magFilter = t.minFilter = LinearFilter;
	t.needsUpdate = true;
	return t;
}

/** All levels share the materials of their blocks, so their light is put in only when a level is shown. */
const materials = once(() => {
	const light = texture(openLight());
	return { light, dry: blockMaterial(light, false), sunk: blockMaterial(light, true) };
});

export function showLight(light: Texture) {
	materials().light.value = light;
}

export function* buildBlocks(solids: readonly Solid[], cloudTop: number): Work<Group> {
	const layout = layoutLightmap(solids);
	const boxes = new Boxes();
	const feet = new Boxes();
	const water = waterline(cloudTop);
	for (const [i, s] of solids.entries()) {
		const faces = layout.faces.filter(f => f.solid === i);
		boxes.add(s, (i * 0.618) % 1, faces, layout, feet, water);
		if (i % 8 === 7) yield;
	}
	const group = new Group();
	const { dry, sunk } = materials();
	const solid = new Mesh(boxes.build(), dry);
	solid.layers.enable(CASTS);
	group.add(solid);
	if (feet.index.length) {
		const below = new Mesh(feet.build(), sunk);
		// before anything else that is see-through
		below.renderOrder = -1;
		group.add(below);
	}
	for (const mesh of group.children) {
		mesh.frustumCulled = false;
		mesh.matrixAutoUpdate = false;
	}
	return group;
}
