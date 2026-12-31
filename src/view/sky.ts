import { BackSide, BufferGeometry, Float32BufferAttribute, Mesh, NodeMaterial, SphereGeometry } from 'three/webgpu';
import {
	Fn,
	cameraPosition,
	cameraProjectionMatrix,
	cameraViewMatrix,
	dot,
	exp,
	float,
	max,
	mix,
	normalize,
	positionLocal,
	positionWorld,
	pow,
	smoothstep,
	vec2,
	vec3,
	vec4,
} from 'three/tsl';
import { cloudNoise, fbm } from './noise.ts';
import { type Vec2, type Vec3, hazeColor, skyColor } from './shading.ts';
import { world } from './world.ts';

/** The sky: a gradient, high thin cloud that drifts on world time, and the sun. */
export function buildSky(): Mesh {
	const m = new NodeMaterial();
	m.side = BackSide;
	m.depthWrite = false;
	m.depthTest = true;
	m.vertexNode = Fn(() => {
		const clip = cameraClip(positionLocal.mul(500).add(cameraPosition) as Vec3).toVar();
		return vec4(clip.xy, clip.w.mul(0.99999), clip.w);
	})();
	const dir = normalize(positionLocal) as Vec3;
	m.fragmentNode = Fn(() => {
		const base = skyColor(dir).toVar();
		const s = max(dot(dir, world.sunDir), 0).toVar();
		// cirrus on a plane far above, stretched along the wind
		const plane = dir.xz.div(max(dir.y, 0.03).add(0.12)).toVar();
		const drift = world.wtime.mul(vec2(0.0016, 0.0006));
		const warp = fbm(plane.mul(0.05).add(drift)).sub(0.5);
		const wisps = fbm(plane.mul(vec2(0.045, 0.13)).add(warp.mul(0.35)).add(drift));
		const cover = smoothstep(0.42, 0.8, wisps)
			.mul(smoothstep(0.05, 0.35, dir.y))
			.toVar();
		const lit = mix(world.horizon.mul(1.04), world.horizon.add(world.glow), pow(s, 8));
		base.assign(mix(base, lit, cover.mul(0.6)));
		// the sun burns into the air around it
		const disc = smoothstep(0.99925, 0.99965, s);
		const halo = float(0.0016).div(s.oneMinus().add(0.0016)).toVar();
		base.addAssign(world.sunColor.mul(disc.mul(9).add(halo)));
		// what is left open tells the last pass where light can come through, see `shafts` in post.ts
		return vec4(base, float(0.012).div(s.oneMinus().add(0.012)).oneMinus());
	})();
	const mesh = new Mesh(new SphereGeometry(1, 32, 20), m);
	mesh.frustumCulled = false;
	mesh.renderOrder = 10;
	return mesh;
}

const cameraClip = Fn(([p]: [Vec3]) => cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(p, 1)));

/** From the deepest valley to the highest top, metres. */
const HEAP = 40;

/** The sea of clouds the city stands in: one lit, billowing surface that follows the runner. */
export function buildClouds(): Mesh {
	const g = new BufferGeometry();
	// rings that grow with distance: fine underfoot, coarse at the horizon
	const rings = 70;
	const spokes = 96;
	const position = new Float32Array((rings + 1) * spokes * 3);
	const index: number[] = [];
	for (let r = 0; r <= rings; r++)
		for (let s = 0; s < spokes; s++) {
			const radius = 900 * Math.pow(r / rings, 2.2);
			const a = ((s + (r % 2) * 0.5) / spokes) * Math.PI * 2;
			position.set([Math.cos(a) * radius, 0, Math.sin(a) * radius], (r * spokes + s) * 3);
			if (r === rings) continue;
			const i = r * spokes + s;
			const j = r * spokes + ((s + 1) % spokes);
			index.push(i, j, i + spokes, j, j + spokes, i + spokes);
		}
	g.setIndex(index);
	g.setAttribute('position', new Float32BufferAttribute(position, 3));

	const m = new NodeMaterial();
	/** Heaps of cloud: round tops and narrow valleys, 0..1. */
	const heap = Fn(([p]: [Vec2]) => {
		const drift = world.wtime.mul(vec2(0.0011, 0.0007)).toVar();
		const big = cloudNoise(p.mul(0.0019).add(drift));
		const mid = cloudNoise(p.mul(0.0064).sub(drift.mul(1.4)).add(big.mul(0.12)));
		const small = cloudNoise(p.mul(0.021).add(drift.mul(3)).add(mid.mul(0.1)));
		const round = mid.mul(2).sub(1).abs().oneMinus();
		return big.mul(0.5).add(round.mul(0.36)).add(small.mul(0.14));
	});
	const height = (p: Vec2) =>
		heap(p)
			.mul(HEAP)
			.sub(HEAP * 0.62);
	const centre = world.runner.xz;
	m.positionNode = Fn(() => {
		const xz = positionLocal.xz.add(centre).toVar();
		return vec3(xz.x, world.cloudTop.sub(9).add(height(xz)), xz.y);
	})();
	m.fragmentNode = Fn(() => {
		const p = positionWorld;
		const v = p.sub(cameraPosition).toVar();
		const d = v.length().toVar();
		// far away the slopes are taken over a longer step, so they do not sparkle
		const e = d.mul(0.012).add(2.2).toVar();
		const h = heap(p.xz).toVar();
		const n = normalize(
			vec3(h.sub(heap(p.xz.add(vec2(e, 0)))).mul(HEAP), e.mul(0.8), h.sub(heap(p.xz.add(vec2(0, e)))).mul(HEAP)),
		).toVar();
		const sun = smoothstep(-0.35, 0.95, dot(n, world.sunDir));
		const thick = smoothstep(0.35, 0.8, h).toVar();
		const shade = mix(world.below.mul(0.72), world.horizon.mul(0.86), thick);
		const lit = shade.mul(mix(0.78, 1, n.y)).add(world.sunColor.mul(sun).mul(thick.mul(0.3).add(0.16)));
		const far = exp(d.mul(world.hazeDensity).negate().mul(1.1)).oneMinus();
		return vec4(mix(lit, hazeColor(v.div(d) as Vec3), far), float(1));
	})();
	const mesh = new Mesh(g, m);
	mesh.frustumCulled = false;
	mesh.renderOrder = 9;
	return mesh;
}
