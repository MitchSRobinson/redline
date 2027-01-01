import {
	BufferAttribute,
	type BufferGeometry,
	DoubleSide,
	Group,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	NodeMaterial,
	PlaneGeometry,
} from 'three/webgpu';
import {
	Fn,
	abs,
	attribute,
	cameraPosition,
	clamp,
	cos,
	cross,
	dot,
	float,
	max,
	min,
	mix,
	mod,
	normalize,
	positionWorld,
	select,
	sign,
	sin,
	smoothstep,
	step,
	varying,
	vec3,
	vec4,
} from 'three/tsl';
import type { Level } from '../sim/level.ts';
import { TAU, Vector3, seeded, v3 } from '../sim/math.ts';
import type { Frame } from './frame.ts';
import { once } from './kit.ts';
import { type Float, type Vec3, type Vec4, shade } from './shading.ts';
import { lens } from './post.ts';
import { world } from './world.ts';

/**
 * What hangs in the air: dust and scraps of paper around the runner, and birds that circle above the route. All of it
 * is a formula of world time, so when the runner stops, a bird stops with its wings half open.
 */

/** A flock circles here. The city leaves this ring free. */
export interface Flock {
	centre: Vector3;
	radius: number;
}

/** One flock around each half of the route, where it can fly lowest without meeting the level. */
export function flocks(level: Level): Flock[] {
	const nodes = level.nodes.map(n => n.p);
	const half = Math.ceil(nodes.length / 2);
	return [nodes.slice(0, half), nodes.slice(half)].map(part => {
		const middle = part.reduce((s, p) => s.add(p), v3()).divideScalar(part.length);
		const spans = level.solids.map(({ body: { min, max } }) => {
			const [x0, x1, z0, z1] = [min.x - middle.x, max.x - middle.x, min.z - middle.z, max.z - middle.z];
			return {
				bottom: min.y,
				top: max.y,
				near: Math.hypot(Math.max(0, x0, -x1), Math.max(0, z0, -z1)),
				far: Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1)),
			};
		});
		spans.sort((a, b) => a.top - b.top);
		const floor = Math.min(...spans.filter(s => s.near < 30).map(s => s.top)) + 9;
		const choices = [27, 33, 40].map(radius => {
			let y = floor;
			for (const s of spans)
				if (s.near < radius + 7 && s.far > radius - 7 && s.top > y - 7 && s.bottom < y + 7) y = s.top + 8;
			return { centre: middle.clone().setY(y), radius };
		});
		return choices.reduce((a, b) => (b.centre.y < a.centre.y - 3 ? b : a));
	});
}

const BIRDS = 19;
const MOTES = 1000;
/** Rain needs more. */
const DROPS = 3000;

export class Air extends Group {
	constructor(level: Level, rain: boolean) {
		super();
		this.add(birds(level), motes(rain ? DROPS : MOTES));
	}

	/** Everything here follows `world.wtime` and the camera by itself. */
	update(_: Frame) {}
}

/** Make copies of a small shape in one draw call, each with its own numbers. */
function swarm(shape: BufferGeometry, own: Record<string, number[]>, count: number, material: NodeMaterial): Mesh {
	const g = new InstancedBufferGeometry();
	g.index = shape.index;
	for (const name in shape.attributes) g.setAttribute(name, shape.attributes[name]);
	for (const name in own) g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(own[name]), 4));
	g.instanceCount = count;
	const mesh = new Mesh(g, material);
	mesh.frustumCulled = false;
	mesh.matrixAutoUpdate = false;
	return mesh;
}

/** A folded-paper bird, flying toward -z. `bend` is 0 on the body, 1 on the wings. */
function birdShape(): BufferGeometry {
	const position: number[] = [];
	const bend: number[] = [];
	const face = (wing: number, ...points: [number, number, number][]) => {
		position.push(...points.flat());
		for (let i = 0; i < 3; i++) bend.push(wing);
	};
	const beak: [number, number, number] = [0, 0.01, -0.34];
	const tail: [number, number, number] = [0, 0.03, 0.2];
	const keel: [number, number, number] = [0, -0.07, -0.06];
	const back: [number, number, number] = [0, 0.05, -0.08];
	for (const s of [-1, 1]) {
		const rib: [number, number, number] = [s * 0.055, 0, -0.08];
		face(0, beak, rib, back);
		face(0, back, rib, tail);
		face(0, beak, keel, rib);
		face(0, rib, keel, tail);
		face(0, [0, 0.03, 0.16], [s * 0.09, 0.03, 0.36], [0, 0.02, 0.31]);
		// inner wing, then the hand
		face(1, [s * 0.03, 0.03, -0.17], [s * 0.3, 0.03, -0.22], [s * 0.03, 0.03, 0.08]);
		face(1, [s * 0.3, 0.03, -0.22], [s * 0.3, 0.03, 0.02], [s * 0.03, 0.03, 0.08]);
		face(1, [s * 0.3, 0.03, -0.22], [s * 0.78, 0.03, 0.04], [s * 0.3, 0.03, 0.02]);
	}
	const g = new PlaneGeometry();
	g.setIndex(null);
	for (const name of ['normal', 'uv']) g.deleteAttribute(name);
	g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
	g.setAttribute('bend', new BufferAttribute(new Float32Array(bend), 1));
	g.computeVertexNormals();
	return g;
}

function birds(level: Level): Mesh {
	const rand = seeded(level.nodes.length * 13 + 5);
	const ring: number[] = [];
	const own: number[] = [];
	const phase: number[] = [];
	const spread = (k: number) => (rand() + rand() + rand() - 1.5) * k;
	for (const [i, { centre, radius }] of flocks(level).entries())
		for (let k = 0; k < BIRDS; k++) {
			ring.push(centre.x, centre.y, centre.z, i ? -radius : radius);
			// how far ahead in the circle, out, and up; and its size
			own.push(spread(0.7) + i * 2 + 0.9, spread(9), spread(5.5), 0.85 + rand() * 0.35);
			phase.push(rand() * TAU, rand() * TAU, 0.9 + rand() * 0.25, rand());
		}
	return swarm(birdShape(), { ring, own, phase }, ring.length / 4, birdMaterial());
}

const birdMaterial = once(() => {
	const m = new NodeMaterial();
	m.side = DoubleSide;
	const at = attribute('ring', 'vec4') as Vec4;
	const mine = attribute('own', 'vec4') as Vec4;
	const ph = attribute('phase', 'vec4') as Vec4;
	const shape = attribute('position', 'vec3') as Vec3;
	const wing = attribute('bend', 'float') as Float;
	const wtime = world.wtime;

	// wings beat for a while, then glide
	const beat = wtime.mul(11).mul(ph.z).add(ph.x);
	const gliding = smoothstep(0.1, 0.7, sin(wtime.mul(0.55).mul(ph.z).add(ph.y)));
	const flap = (lag: number) => mix(sin(beat.sub(lag)).mul(0.62).add(0.12), float(0.16), gliding);
	const inner = flap(0).mul(wing);
	const outer = flap(0.9).mul(1.25).sub(0.12).mul(wing);
	const s = sign(shape.x);
	const near = min(abs(shape.x), 0.3);
	const past = max(abs(shape.x).sub(0.3), 0);
	const folded = vec3(
		s.mul(cos(inner).mul(near).add(cos(outer).mul(past))),
		shape.y.add(sin(inner).mul(near)).add(sin(outer).mul(past)).sub(flap(0).mul(0.08)),
		shape.z,
	).mul(mine.w);
	const lift = select(abs(shape.x).greaterThan(0.31), outer, inner);
	const facing = attribute('normal', 'vec3') as Vec3;
	const flat = mix(facing, vec3(s.mul(sin(lift)).negate(), cos(lift), 0), wing) as Vec3;

	// round the circle, each bird wandering a little
	const turns = sign(at.w);
	const speed = float(8.5).div(abs(at.w));
	const angle = wtime
		.mul(speed)
		.mul(turns)
		.add(mine.x.mul(turns))
		.add(sin(wtime.mul(0.31).add(ph.x)).mul(0.07));
	const radius = abs(at.w)
		.add(mine.y)
		.add(sin(wtime.mul(0.43).add(ph.y)).mul(1.8));
	const height = mine.z.add(sin(wtime.mul(0.37).add(ph.x.mul(2))).mul(1.6));
	const ahead = vec3(sin(angle).negate(), 0, cos(angle)).mul(turns);
	const climb = cos(wtime.mul(0.37).add(ph.x.mul(2))).mul(0.12);
	const front = normalize(ahead.add(vec3(0, climb, 0)));
	const bank = sin(wtime.mul(0.43).add(ph.y)).mul(0.25).add(0.38);
	const inward = vec3(cos(angle), 0, sin(angle)).negate();
	const up = normalize(vec3(0, 1, 0).add(inward.mul(bank)));
	const right = normalize(cross(front, up));
	const top = cross(right, front);
	const place = (q: Vec3) => right.mul(q.x).add(top.mul(q.y)).sub(front.mul(q.z));
	m.positionNode = at.xyz
		.add(vec3(cos(angle).mul(radius), height, sin(angle).mul(radius)))
		.add(place(folded as unknown as Vec3));

	const n0 = varying(place(flat)) as Vec3;
	const dark = varying(mix(float(0.86), mix(0.62, 0.3, smoothstep(0.3, 0.75, abs(shape.x))), wing)) as Float;
	m.fragmentNode = Fn(() => {
		const p = positionWorld as Vec3;
		const n = normalize(n0).toVar();
		n.mulAssign(sign(dot(n, cameraPosition.sub(p))).add(0.001));
		return vec4(shade({ color: vec3(dark), normal: normalize(n) as Vec3, position: p, rough: float(1) }), 1);
	})();
	return m;
});

/** Dust and paper in a box of air that stays around the camera: what leaves on one side comes back on the other. */
function motes(count: number): Mesh {
	const rand = seeded(11);
	const seat: number[] = [];
	const own: number[] = [];
	for (let i = 0; i < count; i++) {
		const paper = i % 10 === 0;
		seat.push(rand(), rand(), rand(), rand() * TAU);
		own.push(
			paper ? 0.012 + rand() * 0.02 : 0.006 + rand() * 0.008,
			(paper ? 0.85 : 0.6) + rand() * 0.3,
			0.3 + rand() * 0.7,
			0.5 + rand(),
		);
	}
	// a torn scrap: no two corners alike
	const scrap = new PlaneGeometry(1, 1);
	scrap.attributes.position.setXY(0, -0.32, 0.5).setXY(3, 0.44, -0.24);
	const mesh = swarm(scrap, { seat, own }, count, moteMaterial());
	mesh.renderOrder = 20;
	return mesh;
}

const moteMaterial = once(() => {
	const m = new NodeMaterial();
	m.side = DoubleSide;
	m.transparent = true;
	m.depthWrite = false;
	const at = attribute('seat', 'vec4') as Vec4;
	const mine = attribute('own', 'vec4') as Vec4;
	const corner = attribute('position', 'vec3') as Vec3;
	const wtime = world.wtime;

	const room = vec3(26, 12, 26);
	const falls = normalize(vec3(0.16, -1, 0.1));
	const wind = mix(vec3(0.5, -0.13, 0.32).mul(mine.w), falls.mul(mine.w.mul(3).add(9)), world.rain).mul(wtime);
	const sway = vec3(
		sin(wtime.mul(0.9).add(at.w)),
		sin(wtime.mul(0.6).add(at.w.mul(3))),
		cos(wtime.mul(0.7).add(at.w)),
	).mul(world.rain.oneMinus().mul(0.3));
	const rel = mod(at.xyz.mul(room).add(wind).add(sway).sub(cameraPosition), room).sub(room.mul(0.5));
	const away = rel.length();
	const wall = abs(rel).div(room.mul(0.5));
	const shown = smoothstep(1, 0.7, max(wall.x, max(wall.y, wall.z))).mul(smoothstep(0.4, 1.3, away));
	const least = away.mul(0.0009);
	const size = max(mine.x, least);

	const spin = wtime.mul(mine.w.mul(1.9)).add(at.w);
	const tip = wtime.mul(mine.w.mul(1.3)).add(at.w.mul(2));
	const u = vec3(cos(spin), sin(spin).mul(0.6), sin(spin).mul(0.8));
	const n = normalize(cross(u, vec3(sin(tip), cos(tip), 0.3)));
	const w = cross(n, u);
	const scrap = u.mul(corner.x).add(w.mul(corner.y).mul(mine.z)).mul(size).mul(2);
	// rain: streaks while time runs, and drops that hang in the air when it stops
	const thick = max(float(0.003), away.mul(0.0006));
	const long = mix(float(0.42), thick.mul(11), lens.still);
	const wide = thick.mul(lens.still.mul(2).add(2));
	const streak = falls.mul(corner.y.mul(long)).add(normalize(cross(rel, falls)).mul(corner.x.mul(wide)));
	m.positionNode = cameraPosition.add(rel).add(mix(scrap, streak, world.rain));
	const light = varying(
		vec4(
			mix(world.horizon.mul(0.8), world.sunColor.add(world.horizon.mul(0.25)), abs(dot(n, world.sunDir))).mul(mine.y),
			shown.mul(clamp(mine.x.div(least))).mul(step(0.001, shown)),
		),
	);
	m.fragmentNode = light;
	return m;
});
