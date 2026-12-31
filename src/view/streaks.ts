import {
	BufferAttribute,
	BufferGeometry,
	CustomBlending,
	DoubleSide,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Mesh,
	NodeMaterial,
	type Object3D,
	OneFactor,
	OneMinusSrcAlphaFactor,
	Vector3,
} from 'three/webgpu';
import {
	Fn,
	attribute,
	cameraPosition,
	cameraProjectionMatrix,
	cameraViewMatrix,
	cross,
	fract,
	max,
	normalize,
	positionLocal,
	smoothstep,
	uniform,
	varyingProperty,
	vec3,
	vec4,
} from 'three/tsl';
import { seeded, smoothstep as ramp } from '../sim/math.ts';
import type { Frame } from './frame.ts';
import type { Float, Vec3, Vec4 } from './shading.ts';

const COUNT = 110;
/** They fill a tube around the runner: this far ahead and behind, metres. */
const AHEAD = 34;
const BEHIND = 4;
const LENGTH = AHEAD + BEHIND;

/**
 * Speed lines: thin strokes that stand still in the world while the runner rushes past them. Only around the edge of
 * the picture, and only when running fast.
 */
export class Streaks {
	readonly object: Object3D;
	private readonly geometry = new InstancedBufferGeometry();
	private readonly along = uniform(new Vector3(0, 0, -1));
	private readonly passed = uniform(0);
	private readonly strength = uniform(0);
	private readonly stretch = uniform(1);
	private readonly heading = new Vector3();
	private readonly last = new Vector3();

	constructor() {
		// until the first update: a new one asks for endless instances
		this.geometry.instanceCount = 0;
		const g = this.geometry;
		g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
		const random = seeded(3);
		// angle around the runner, distance from the runner, place along the way, shade
		const seeds = Float32Array.from({ length: COUNT * 4 }, random);
		g.setAttribute('seeds', new InstancedBufferAttribute(seeds, 4));
		const mesh = new Mesh<BufferGeometry, NodeMaterial>(g, this.material());
		mesh.frustumCulled = false;
		mesh.matrixAutoUpdate = false;
		mesh.renderOrder = 100;
		this.object = mesh;
	}

	/** `rush` is how strongly speed shows, 0..1. */
	update(f: Frame, rush: number) {
		const v = this.heading.copy(f.session.level.player.velocity);
		const speed = v.length();
		const show = ramp(8.5, 14.5, speed) * rush;
		this.geometry.instanceCount = show > 0.01 ? COUNT : 0;
		if (show <= 0.01) return;
		this.along.value.lerp(v.divideScalar(speed), 1 - Math.exp(-9 * f.dt)).normalize();
		this.passed.value = (this.passed.value + this.last.subVectors(f.runner, this.last).dot(this.along.value)) % LENGTH;
		this.last.copy(f.runner);
		this.strength.value = show;
		this.stretch.value = 0.35 + speed * 0.07;
	}

	private material(): NodeMaterial {
		const m = new NodeMaterial();
		m.transparent = true;
		m.depthWrite = false;
		m.side = DoubleSide;
		m.forceSinglePass = true;
		m.blending = CustomBlending;
		m.blendSrc = OneFactor;
		m.blendDst = OneMinusSrcAlphaFactor;
		const seeds = attribute('seeds', 'vec4') as Vec4;
		const ink = varyingProperty('vec4', 'streakInk') as Vec4;

		m.vertexNode = Fn(() => {
			const d = this.along as unknown as Vec3;
			const side = normalize(cross(d, vec3(0.01, 1, 0.02))).toVar();
			const up = cross(side, d).toVar();
			const z = fract(seeds.z.sub(this.passed.div(LENGTH)))
				.mul(LENGTH)
				.sub(BEHIND)
				.toVar();
			const a = seeds.x.mul(6.2832);
			const r = seeds.y.pow(0.7).mul(7).add(1.7);
			const at = cameraPosition
				.add(d.mul(z.add(positionLocal.y.mul(this.stretch))))
				.add(side.mul(a.cos()).add(up.mul(a.sin())).mul(r))
				.toVar();
			const eye = cameraPosition.sub(at).toVar();
			// never thinner than about a pixel
			const width = max(eye.length().mul(0.0009), 0.007);
			at.addAssign(normalize(cross(eye, d)).mul(positionLocal.x.mul(width)));
			const clip = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(at, 1)).toVar();
			const off = clip.xy.div(max(clip.w, 0.01)).length();
			const seen = (this.strength as unknown as Float)
				.mul(smoothstep(-BEHIND, 5, z))
				.mul(smoothstep(AHEAD, AHEAD - 14, z))
				.mul(smoothstep(0.4, 0.8, off));
			ink.assign(vec4(vec3(0.17, 0.18, 0.21).add(seeds.w.greaterThan(0.6).select(0.95, 0)), seen.mul(0.6)));
			return clip;
		})();
		m.fragmentNode = Fn(() => vec4(ink.xyz.mul(ink.w), ink.w))();
		return m;
	}
}
