import { BufferAttribute, BufferGeometry, Mesh, NodeMaterial, type Object3D } from 'three/webgpu';
import {
	Fn,
	abs,
	attribute,
	cameraPosition,
	clamp,
	cross,
	exp,
	float,
	fract,
	fwidth,
	max,
	min,
	mix,
	normalize,
	positionLocal,
	smoothstep,
	uniform,
	varying,
	vec3,
	vec4,
} from 'three/tsl';
import { Vector3, clamp as limit, lerp, smoothstep as smooth, v3 } from '../sim/math.ts';
import { State } from '../sim/player.ts';
import { FLOATS, type Run, SAMPLE_HZ } from '../sim/run.ts';
import type { Frame } from './frame.ts';
import { type Float, type Vec2, type Vec3, red } from './shading.ts';

/** How much of the echo's run it shows, and how long it stays, seconds. */
const AHEAD = 5;
const SHOWN = 4;
/** Seconds it takes to run out ahead, and to follow itself away again. */
const APPEAR = 0.7;
const LEAVE = 0.9;
const POINTS = AHEAD * SAMPLE_HZ;
/** The line starts at the runner's feet and joins the path after this many points. */
const JOIN = 8;
/** Half the width of the ribbon that the line and its glow are drawn on, metres. */
const HALF = 0.34;

/**
 * "Show the line": the next few seconds of the echo's run as a thread of light over the ground, with a diamond wherever
 * it jumps. It is help for the player, not a part of the world, so it runs on real time even when the world stands still.
 */
export class GuideLine {
	readonly object: Object3D;
	private readonly geometry = new BufferGeometry();
	private readonly at = points(3);
	private readonly along = points(3);
	/** Metres from the start, and metres past the nearest jump. */
	private readonly reach = points(2);
	private readonly age = uniform(9);
	/** The part of the line that is there now, metres from its start. */
	private readonly tail = uniform(0);
	private readonly head = uniform(0);
	private length = 0;

	constructor() {
		const g = this.geometry;
		g.setAttribute('position', this.at);
		g.setAttribute('along', this.along);
		g.setAttribute('reach', this.reach);
		const edges = Float32Array.from({ length: POINTS * 2 }, (_, i) => (i % 2 ? 1 : -1));
		g.setAttribute('brink', new BufferAttribute(edges, 1));
		const index: number[] = [];
		for (let i = 0; i < (POINTS - 1) * 2; i += 2) index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
		g.setIndex(index);
		const mesh = new Mesh(g, this.light());
		mesh.frustumCulled = false;
		mesh.matrixAutoUpdate = false;
		mesh.renderOrder = 5;
		mesh.visible = false;
		this.object = mesh;
	}

	private light(): NodeMaterial {
		const m = new NodeMaterial();
		m.transparent = true;
		m.depthWrite = false;
		m.side = 2;
		const brink = attribute('brink', 'float') as Float;
		const eye = cameraPosition.sub(positionLocal);
		const far = eye.length();
		// wide enough to be seen far away
		const half = max(float(HALF), far.mul(0.012));
		m.positionNode = Fn(() => {
			const across = normalize(cross(attribute('along', 'vec3') as Vec3, eye));
			// drawn a little nearer than it is, so that the ground does not cut its glow in half
			const lift = normalize(eye).mul(min(far.mul(0.1), 1));
			return positionLocal.add(across.mul(brink).mul(half)).add(lift);
		})();
		const side = varying(brink.mul(half)) as Float;
		const distance = varying(far) as Float;
		const reach = varying(attribute('reach', 'vec2')) as Vec2;
		m.fragmentNode = Fn(() => {
			const s = reach.x.toVar();
			const a = abs(side).toVar();
			const fine = fwidth(side).toVar();
			const thick = max(float(0.014), distance.mul(0.0011)).toVar();
			const thread = smoothstep(thick.add(fine.mul(1.2)), thick, a).toVar();
			// diamonds where the echo jumps
			const d = abs(reach.y).add(a).toVar();
			const gem = smoothstep(fine.mul(1.5).add(0.028), float(0.02), abs(d.sub(0.2)))
				.add(smoothstep(fine.mul(1.5).add(0.075), float(0.07), d))
				.min(1);
			// light runs along it, bright in front with a long tail
			const run = fract(s.div(9).sub(this.age.mul(1.9))).toVar();
			const pulse = exp(run.oneMinus().mul(-7))
				.mul(smoothstep(1, 0.985, run))
				.toVar();
			const front = exp(abs(this.head.sub(s)).mul(-1.4)).toVar();
			const hot = clamp(pulse.add(front), 0, 1).toVar();
			const halo = exp(a.div(HALF).mul(-5)).mul(smoothstep(HALF, HALF * 0.4, a.mul(HALF).div(max(half, HALF))));
			const line = max(thread, gem).toVar();
			const color = mix(red.mul(0.95), vec3(3.2, 0.7, 0.3), hot.mul(line));
			const there = smoothstep(this.tail, this.tail.add(1.2), s)
				.mul(smoothstep(this.head, this.head.sub(0.25), s))
				.mul(smoothstep(0.25, 1.4, s));
			const alpha = max(line, halo.mul(hot.mul(0.7).add(0.18)));
			return vec4(color, alpha.mul(there));
		})();
		return m;
	}

	/** Lay the line along `run`, from where it comes closest to `from` before `until`. False if there is nothing to show. */
	lay(run: Run, from: Vector3, until: number): boolean {
		if (run.count < 20) return false;
		const start = Math.round(run.timeNearest(from, until) * SAMPLE_HZ);
		const { data } = run;
		const last = run.count - 1;
		const jumps: number[] = [];
		let s = 0;
		let stopped = false;
		for (let i = 0; i < POINTS; i++) {
			const k = Math.min(start + i, last) * FLOATS;
			if (!stopped) p.set(data[k], data[k + 1] + 0.05, data[k + 2]);
			if (i < JOIN) p.lerp(q.copy(from).setY(from.y + 0.05), 1 - smooth(0, JOIN, i));
			const step = i ? p.distanceTo(before) : 0;
			// the run was put back at a checkpoint here
			if (step > 3) {
				stopped = true;
				p.copy(before);
			} else s += step;
			const inAir = (at: number) => Math.floor(data[at + 5]) === State.AIR;
			const jumped = i > 1 && inAir(k) && !inAir(k - FLOATS) && data[k + 8] > 4;
			if (jumped && !stopped) jumps.push(s);
			before.copy(p);
			for (let e = 0; e < 2; e++) {
				this.at.setXYZ(i * 2 + e, p.x, p.y, p.z);
				this.reach.setX(i * 2 + e, s);
			}
		}
		this.length = s;
		q.set(0, 0, -1);
		for (let i = 0; i < POINTS; i++) {
			const [a, b] = [Math.max(i - 1, 0) * 2, Math.min(i + 1, POINTS - 1) * 2];
			p.fromBufferAttribute(this.at, b).sub(before.fromBufferAttribute(this.at, a));
			if (p.lengthSq() > 1e-4) q.copy(p).normalize();
			const here = this.reach.getX(i * 2);
			const past = jumps.reduce((best, at) => (Math.abs(here - at) < Math.abs(best) ? here - at : best), 9);
			for (let e = 0; e < 2; e++) {
				this.along.setXYZ(i * 2 + e, q.x, q.y, q.z);
				this.reach.setY(i * 2 + e, past);
			}
		}
		this.at.needsUpdate = this.along.needsUpdate = this.reach.needsUpdate = true;
		this.age.value = 0;
		this.object.visible = true;
		return true;
	}

	clear() {
		this.object.visible = false;
	}

	update(f: Frame) {
		if (!this.object.visible) return;
		const age = (this.age.value += f.dt);
		this.object.visible = age < SHOWN;
		const out = limit(age / APPEAR, 0, 1);
		this.head.value = lerp(0, this.length + 1, 1 - (1 - out) ** 2);
		const gone = limit((age - SHOWN + LEAVE) / LEAVE, 0, 1);
		this.tail.value = lerp(-2, this.length + 1, gone * gone);
	}
}

function points(size: number): BufferAttribute {
	return new BufferAttribute(new Float32Array(POINTS * 2 * size), size);
}

const p = v3();
const q = v3();
const before = v3();
