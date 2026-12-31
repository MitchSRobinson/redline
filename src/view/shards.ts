import {
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	NodeMaterial,
	type Object3D,
} from 'three/webgpu';
import {
	Fn,
	attribute,
	cameraPosition,
	cos,
	cross,
	dot,
	exp,
	float,
	max,
	min,
	mix,
	normalLocal,
	normalize,
	positionLocal,
	pow,
	reflect,
	sin,
	smoothstep,
	step,
	varying,
	varyingProperty,
	vec3,
	vec4,
} from 'three/tsl';
import type { Burst } from '../sim/host.ts';
import { TAU, UP, Vector3, clamp, rand } from '../sim/math.ts';
import type { Space } from '../sim/physics.ts';
import type { Player } from '../sim/player.ts';
import type { Frame } from './frame.ts';
import type { Kit } from './kit.ts';
import { type Float, type Vec3, type Vec4, hash, red, shade } from './shading.ts';
import { CASTS } from './shadow.ts';
import { world } from './world.ts';

/**
 * Crystal shards, thrown by everything that breaks. A shard is written once, when it is born; from then on the vertex
 * shader works out where it is from its age in world time. So when the runner stops, every shard hangs where it is.
 */

/** Pull on everything that flies, m/s². A little less than the runner feels, so debris floats. */
const G = 12;
/** How fast the air stops things, per second. */
const DRAG = 0.55;
/** What a bounce leaves of the speed: along the ground, and up from it. */
const SLIDE = 0.6;
const BOUNCE = 0.34;

/** v turned about a unit axis, counterclockwise. */
export const turned = Fn(([v, axis, angle]: [Vec3, Vec3, Float]) => {
	const c = cos(angle).toVar();
	return v
		.mul(c)
		.add(cross(axis, v).mul(sin(angle)))
		.add(axis.mul(dot(axis, v)).mul(c.oneMinus()));
});

/**
 * A thrown thing `age` seconds after it left `from`: it falls, bounces once on the floor and slides to a halt.
 * `spun` is how long it has been free to spin. `rest` goes from 0 at the first touch of the floor to 1 when it lies.
 */
export function flight(from: Vec3, velocity: Vec3, age: Float, floorY: Float) {
	const vy = velocity.y;
	const flat = velocity.mul(vec3(1, 0, 1)).toVar();
	const drop = max(from.y.sub(floorY), 0);
	const land = vy
		.add(
			vy
				.mul(vy)
				.add(drop.mul(2 * G))
				.sqrt(),
		)
		.div(G)
		.toVar();
	const rise = land.mul(G).sub(vy).mul(BOUNCE).toVar();
	const hop = rise.mul(2 / G).toVar();
	const air = min(age, land).toVar();
	const after = max(age.sub(land), 0).toVar();
	const up = min(after, hop).toVar();
	const lying = after.sub(up);
	const slow = exp(air.mul(-DRAG)).toVar();
	const run = slow
		.oneMinus()
		.div(DRAG)
		.add(slow.mul(SLIDE).mul(up.add(exp(lying.mul(-6)).oneMinus().mul(0.09))));
	const y = from.y
		.add(vy.mul(air))
		.sub(air.mul(air).mul(G / 2))
		.add(rise.mul(up))
		.sub(up.mul(up).mul(G / 2));
	const at = from.add(flat.mul(run));
	return {
		position: vec3(at.x, y, at.z) as Vec3,
		spun: air.add(up.mul(0.5)) as Float,
		rest: up.div(max(hop, 0.001)) as Float,
	};
}

const deep = new Vector3();
const start = new Vector3();
const thrown = new Vector3();

/** Stands for the height of the floor where there is none. */
const NOWHERE = -1e4;

/** Height of the floor under a point, or far below everything where there is none. */
export function floorUnder(space: Space, x: number, y: number, z: number): number {
	return space.ray(start.set(x, y, z), deep.set(x, y - 14, z))?.point.y ?? NOWHERE;
}

/**
 * Height of the floor where something thrown from (x, y, z) will land, or far below where it misses every roof.
 * `level` is the height of the floor it starts above, to work out how far it gets.
 */
export function landing(space: Space, level: number, x: number, y: number, z: number, v: Vector3): number {
	const t = (v.y + Math.sqrt(v.y * v.y + 2 * G * clamp(y - level, 0, 14))) / G;
	const run = (1 - Math.exp(-DRAG * t)) / DRAG;
	return floorUnder(space, x + v.x * run, y, z + v.z * run);
}

const MAX = 2048;
/** Numbers per shard: place and birth, velocity and life, spin and first angle, size and floor, look. */
const STRIDE = 17;
const LOOKS = { red: 0, black: 1, grey: 2 } as const;

export class Shards {
	readonly object: Object3D;
	private readonly data = new Float32Array(MAX * STRIDE);
	private readonly buffer = new InstancedInterleavedBuffer(this.data, STRIDE);
	private readonly geometry = new InstancedBufferGeometry();
	/** Where the next shard goes. The oldest are overwritten first. */
	private head = 0;
	/** Shards thrown since the last frame: they are born, and sent to the graphics card, in the next one. */
	private fresh = 0;
	/** World time when the last of them is gone. */
	private until = 0;

	constructor(kit: Kit) {
		const { geometry, buffer } = this;
		const shape = kit.get('shard_0');
		geometry.setAttribute('position', shape.attributes.position);
		geometry.setAttribute('normal', shape.attributes.normal);
		['born', 'thrown', 'spin', 'girth'].forEach((name, i) =>
			geometry.setAttribute(name, new InterleavedBufferAttribute(buffer, 4, i * 4)),
		);
		geometry.setAttribute('look', new InterleavedBufferAttribute(buffer, 1, 16));
		geometry.instanceCount = 0;
		const mesh = new Mesh(geometry, material());
		mesh.layers.enable(CASTS);
		mesh.frustumCulled = false;
		mesh.matrixAutoUpdate = false;
		this.object = mesh;
	}

	burst(b: Burst) {
		const { data } = this;
		const c = Math.cos(b.yaw ?? 0);
		const s = Math.sin(b.yaw ?? 0);
		for (let i = 0; i < b.count; i++) {
			const x = rand(-1, 1) * b.extent.x;
			const z = rand(-1, 1) * b.extent.z;
			const px = b.at.x + x * c + z * s;
			const py = b.at.y + rand(-1, 1) * b.extent.y;
			const pz = b.at.z + z * c - x * s;
			let dx = px - b.from.x;
			let dy = py - b.from.y;
			let dz = pz - b.from.z;
			const d = Math.hypot(dx, dy, dz);
			if (d > 0.02) {
				dx /= d;
				dy /= d;
				dz /= d;
			} else dy = 1;
			const power = b.power * rand(0.25, 1);
			// a few outrun whoever threw them, so there is always something ahead
			const carried = 0.35 + 2.1 * Math.random() ** 2;
			const size = b.size * 1.7 * Math.pow(rand(0.25, 1), 2);
			let k = this.head * STRIDE;
			data[k++] = px;
			data[k++] = py;
			data[k++] = pz;
			data[k++] = 0;
			data[k++] = (dx + rand(-0.6, 0.6)) * power + b.push.x * carried;
			data[k++] = (dy + rand(-0.2, 0.9)) * power + b.push.y * carried;
			data[k++] = (dz + rand(-0.6, 0.6)) * power + b.push.z * carried;
			data[k++] = (b.life ?? 2.6) * rand(0.75, 1);
			// a random direction, as long as the spin is fast
			const h = rand(-1, 1);
			const a = rand(0, TAU);
			const w = rand(2, 11);
			data[k++] = Math.sqrt(1 - h * h) * Math.cos(a) * w;
			data[k++] = h * w;
			data[k++] = Math.sqrt(1 - h * h) * Math.sin(a) * w;
			data[k++] = rand(0, TAU);
			data[k++] = size * rand(0.7, 1.15);
			data[k++] = size * rand(0.7, 1.5);
			data[k++] = size * rand(0.6, 1.3);
			data[k++] = 0;
			data[k] = LOOKS[b.look ?? 'red'];
			this.head = (this.head + 1) % MAX;
		}
		this.fresh = Math.min(this.fresh + b.count, MAX);
	}

	update(f: Frame) {
		const { data, buffer, geometry } = this;
		if (this.fresh > 0) {
			const { space } = f.session.level;
			let floor = NOWHERE;
			for (let n = this.fresh; n > 0; n--) {
				const k = ((this.head - n + MAX) % MAX) * STRIDE;
				if (floor === NOWHERE) floor = floorUnder(space, data[k], data[k + 1], data[k + 2]);
				data[k + 3] = f.wtime;
				floor = landing(space, floor, data[k], data[k + 1], data[k + 2], thrown.fromArray(data, k + 4));
				data[k + 15] = floor + data[k + 13] * 0.2;
				this.until = Math.max(this.until, f.wtime + data[k + 7]);
			}
			const first = this.head - this.fresh;
			if (first < 0) buffer.addUpdateRange((first + MAX) * STRIDE, -first * STRIDE);
			if (this.head > 0) buffer.addUpdateRange(Math.max(first, 0) * STRIDE, (this.head - Math.max(first, 0)) * STRIDE);
			buffer.needsUpdate = true;
			geometry.instanceCount = first < 0 ? MAX : Math.max(geometry.instanceCount, this.head);
			this.fresh = 0;
		} else if (f.wtime > this.until) this.clear();
	}

	/** Remove them all. */
	clear() {
		this.head = this.fresh = 0;
		this.until = 0;
		this.geometry.instanceCount = 0;
	}
}

function material(): NodeMaterial {
	const m = new NodeMaterial();
	const born = attribute('born', 'vec4') as Vec4;
	const thrown = attribute('thrown', 'vec4') as Vec4;
	const spin = attribute('spin', 'vec4') as Vec4;
	const girth = attribute('girth', 'vec4') as Vec4;
	const position = varyingProperty('vec3', 'shardPosition') as Vec3;
	const normal = varyingProperty('vec3', 'shardNormal') as Vec3;

	m.positionNode = Fn(() => {
		const age = max(world.wtime.sub(born.w), 0).toVar();
		const { position: at, spun } = flight(born.xyz, thrown.xyz, age, girth.w);
		const rate = spin.xyz.length().toVar();
		const axis = spin.xyz.div(rate).toVar();
		const angle = spun.mul(rate).add(spin.w).toVar();
		// they end by shrinking, and never fill the picture on their way past the eye
		const size = girth.xyz
			.mul(smoothstep(0.62, 1, age.div(thrown.w)).oneMinus())
			.mul(smoothstep(0.1, 1.1, at.distance(cameraPosition)));
		normal.assign(turned(normalLocal.div(girth.xyz), axis, angle));
		position.assign(at.add(turned(positionLocal.mul(size), axis, angle)));
		return position;
	})();

	const look = varying(attribute('look', 'float')) as Float;
	// each face of each shard its own red, as if it were cut from one crystal
	const facet = varying(hash(normalLocal.xy.mul(3.1).add(spin.w))) as Float;
	m.fragmentNode = Fn(() => {
		const n = normalize(normal).toVar();
		const view = normalize(cameraPosition.sub(position)).toVar();
		const black = step(0.5, look).mul(step(look, 1.5));
		const grey = step(1.5, look);
		const isRed = black.add(grey).oneMinus().toVar();
		const color = mix(
			mix(red.mul(facet.mul(facet).mul(0.8).add(0.12)), vec3(0.4, 0.41, 0.44).mul(facet.mul(0.5).add(0.75)), grey),
			vec3(0.016, 0.017, 0.02),
			black,
		) as Vec3;
		const rim = pow(dot(n, view).clamp(0, 1).oneMinus(), 2.5);
		const flash = pow(max(dot(reflect(view.negate(), n), world.sunDir), 0), 48);
		const through = pow(max(dot(view, world.sunDir).negate(), 0), 3);
		const glow = red
			.mul(facet.mul(facet).mul(0.35).add(0.02).add(rim.mul(0.5)).add(through.mul(0.3)))
			.mul(isRed)
			.add(world.sunColor.mul(flash).mul(isRed.mul(2.2).add(0.12))) as Vec3;
		return vec4(shade({ color, normal: n, position, rough: mix(float(0.92), float(0.25), isRed), glow }), 1);
	})();
	return m;
}

const puff: Burst = {
	at: new Vector3(),
	extent: new Vector3(),
	count: 0,
	from: new Vector3(),
	push: new Vector3(),
	power: 0,
	size: 0,
};

/** Chips from the ground and walls underfoot: red specks when running in full flow, grey dust on a landing. */
export function dust(shards: Shards, player: Player, what: string, amount: number) {
	const b = puff;
	if (what === 'step' && player.flow > 0.85) {
		b.at.copy(player.pos).addScaledVector(UP, 0.06);
		b.extent.set(0.1, 0.02, 0.1);
		b.from.copy(b.at).addScaledVector(UP, -0.05);
		b.push.copy(player.velocity).multiplyScalar(0.22);
		b.count = 3;
		b.power = 1.5;
		b.size = 0.045;
		b.life = 0.7;
		b.look = 'red';
	} else if (what === 'wallstep' && player.flow > 0.85) {
		b.at.copy(player.handPoint).addScaledVector(UP, -0.7);
		b.extent.set(0.05, 0.05, 0.05);
		b.from.copy(b.at);
		b.push.copy(player.velocity).multiplyScalar(0.2).add(player.wallN);
		b.count = 3;
		b.power = 1;
		b.size = 0.045;
		b.life = 0.7;
		b.look = 'red';
	} else if ((what === 'land' || what === 'land_hard' || what === 'roll') && amount > 6) {
		b.at.copy(player.pos).addScaledVector(UP, 0.06);
		b.extent.set(0.35, 0.03, 0.35);
		b.from.copy(b.at).addScaledVector(UP, -0.1);
		b.push.copy(player.velocity).multiplyScalar(0.35);
		b.count = Math.floor(clamp(amount, 6, 26));
		b.power = 1.6 + amount * 0.07;
		b.size = 0.05 + amount * 0.002;
		b.life = 0.9;
		b.look = 'grey';
	} else return;
	shards.burst(b);
}
