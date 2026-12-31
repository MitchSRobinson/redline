import {
	CustomBlending,
	HalfFloatType,
	LinearFilter,
	NodeMaterial,
	type Object3D,
	OneFactor,
	QuadMesh,
	RGBAFormat,
	RenderTarget,
	Vector2,
	Vector3,
	type PerspectiveCamera,
	type Scene,
	type Texture,
	type WebGPURenderer,
	ZeroFactor,
} from 'three/webgpu';
import {
	Fn,
	If,
	array,
	clamp,
	dot,
	float,
	fract,
	int,
	luminance,
	max,
	min,
	mix,
	screenCoordinate,
	screenUV,
	smoothstep,
	texture,
	textureSize,
	uniform,
	vec2,
	vec3,
	vec4,
	vertexIndex,
} from 'three/tsl';
import { smoothstep as ramp } from '../sim/math.ts';
import { type Float, type Vec2, type Vec3, type Vec4, red } from './shading.ts';
import { world } from './world.ts';

/**
 * From the lit scene to the screen: a bloom built by shrinking and growing the picture, then one pass that does the rest
 * (speed blur, stillness, death, tone, vignette, grain).
 */

/** What the game changes from frame to frame, all 0..1 unless noted. */
export const lens = {
	/** Speed: smears the edges of the picture. */
	rush: uniform(0),
	/** The world is standing still: colour drains to pencil grey, except red. */
	still: uniform(0),
	/** Death: red floods in from the edges. */
	dead: uniform(0),
	/** An impact: a brief outward punch. */
	punch: uniform(0),
	/** Something is behind you: the edges close in. */
	dread: uniform(0),
	exposure: uniform(1),
	bloom: uniform(0.55),
	vignette: uniform(0.16),
	/** 1 when the canvas shows Display P3 colours. */
	wide: uniform(0),
};

const LEVELS = 5;
/** The step of the way back up that also draws the sun's shafts. */
const SUNNY = 2;

const targetOptions = {
	type: HalfFloatType,
	format: RGBAFormat,
	depthBuffer: false,
	magFilter: LinearFilter,
	minFilter: LinearFilter,
} as const;

export class Post {
	readonly scene: RenderTarget;
	private readonly steps: RenderTarget[] = [];
	private readonly down: QuadMesh[] = [];
	private readonly up: QuadMesh[] = [];
	private readonly final: QuadMesh;
	private readonly size = new Vector2();
	private readonly seed = uniform(0);
	/** Where the sun is in the picture, and how much of its light gets there: 0 behind you or far out of view. */
	private readonly sun = uniform(new Vector3());
	private readonly renderer: WebGPURenderer;

	constructor(renderer: WebGPURenderer, samples = 4) {
		this.renderer = renderer;
		this.scene = new RenderTarget(4, 4, { ...targetOptions, depthBuffer: true, samples });
		for (let i = 0; i < LEVELS; i++) this.steps.push(new RenderTarget(4, 4, targetOptions));
		const quad = (node: Vec4, add?: 'keep alpha' | 'replace alpha') => {
			const m = new NodeMaterial();
			m.fragmentNode = node;
			// QuadMesh.render() puts exactly this here itself; compileAsync() must see it too, or it compiles for nothing
			m.vertexNode = vec4(corner([-1, -1, 3]), corner([3, -1, -1]), 0, 1);
			m.depthTest = m.depthWrite = false;
			if (add) {
				// colours add up; alpha has its own meaning, see shrink() and grow()
				m.transparent = true;
				m.blending = CustomBlending;
				m.blendSrc = m.blendDst = OneFactor;
				m.blendSrcAlpha = add === 'keep alpha' ? ZeroFactor : OneFactor;
				m.blendDstAlpha = add === 'keep alpha' ? OneFactor : ZeroFactor;
			}
			return new QuadMesh(m);
		};
		for (let i = 0; i < LEVELS; i++)
			this.down.push(quad(shrink(i ? this.steps[i - 1].texture : this.scene.texture, i === 0)));
		for (let i = LEVELS - 1; i > 0; i--) {
			const node = grow(this.steps[i].texture, i === SUNNY ? this.sun : null);
			this.up.push(quad(node, i > SUNNY ? 'keep alpha' : 'replace alpha'));
		}
		this.final = quad(finish(this.scene.texture, this.steps[0].texture, this.seed));
	}

	private resize() {
		this.renderer.getDrawingBufferSize(this.size);
		const w = Math.max(8, Math.floor(this.size.x));
		const h = Math.max(8, Math.floor(this.size.y));
		if (this.scene.width === w && this.scene.height === h) return;
		this.scene.setSize(w, h);
		this.steps.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
	}

	/** Draw the scene, but do not show it. */
	draw(scene: Scene, camera: PerspectiveCamera) {
		this.resize();
		this.renderer.setRenderTarget(this.scene);
		this.renderer.render(scene, camera);
		this.renderer.setRenderTarget(null);
	}

	render(scene: Scene, camera: PerspectiveCamera) {
		const r = this.renderer;
		this.draw(scene, camera);
		this.seed.value = (this.seed.value + 0.61803) % 1;
		this.findSun(camera);
		this.steps.forEach((t, i) => {
			r.setRenderTarget(t);
			this.down[i].render(r);
		});
		r.autoClear = false;
		for (let i = LEVELS - 1; i > 0; i--) {
			r.setRenderTarget(this.steps[i - 1]);
			this.up[LEVELS - 1 - i].render(r);
		}
		r.autoClear = true;
		r.setRenderTarget(null);
		this.final.render(r);
	}

	private findSun(camera: PerspectiveCamera) {
		const at = this.sun.value.copy(world.sunDir.value).transformDirection(camera.matrixWorldInverse);
		const ahead = at.z < -0.05;
		at.applyMatrix4(camera.projectionMatrix);
		const out = Math.max(Math.abs(at.x), Math.abs(at.y));
		at.set(at.x / 2 + 0.5, 0.5 - at.y / 2, ahead ? 1 - ramp(1, 1.6, out) : 0);
	}

	/** Compile what is needed to draw a thing in a scene. */
	async warm(thing: Object3D, scene: Scene, camera: PerspectiveCamera) {
		this.resize();
		this.renderer.setRenderTarget(this.scene);
		let ready: Promise<unknown> | undefined;
		// what to compile is decided at once, and compiling goes on after that
		showAll(thing, () => (ready = this.renderer.compileAsync(thing, camera, scene)));
		this.renderer.setRenderTarget(null);
		await ready;
	}

	/** Compile what turns the scene into the picture. Without this the first frame would wait for it. */
	async warmPasses(): Promise<void> {
		this.resize();
		const r = this.renderer;
		const jobs: Promise<unknown>[] = [];
		const compile = (quad: QuadMesh, to: RenderTarget | null) => {
			r.setRenderTarget(to);
			// compileAsync() asks this whether there is a depth buffer, render() asks the target: they must agree
			r.depth = !to;
			jobs.push(r.compileAsync(quad, quad.camera));
		};
		this.down.forEach((quad, i) => compile(quad, this.steps[i]));
		r.autoClear = false;
		this.up.forEach((quad, i) => compile(quad, this.steps[LEVELS - 2 - i]));
		r.autoClear = true;
		compile(this.final, null);
		await Promise.all(jobs);
	}
}

const corner = (at: number[]) => array(at.map(x => float(x))).element(vertexIndex) as unknown as Float;

/** Do something while everything counts as visible, also what is hidden or outside the picture. */
export function showAll(root: Object3D, act: () => void) {
	const changed: [Object3D, boolean, boolean][] = [];
	root.traverse(o => {
		if (o.visible && !o.frustumCulled) return;
		changed.push([o, o.visible, o.frustumCulled]);
		o.visible = true;
		o.frustumCulled = false;
	});
	act();
	for (const [o, visible, culled] of changed) {
		o.visible = visible;
		o.frustumCulled = culled;
	}
}

const texel = (t: Texture) => vec2(1).div(vec2(textureSize(texture(t), int(0)) as never)) as Vec2;

/**
 * Half the size: 13 taps in 5 overlapping boxes, so nothing shimmers. The first step keeps only what glows, and in alpha
 * how much sun comes through the sky there.
 */
function shrink(t: Texture, first: boolean) {
	return Fn(() => {
		const px = texel(t).toVar();
		const at = (x: number, y: number) => texture(t, screenUV.add(vec2(x, y).mul(px))).toVar() as Vec4;
		const inner = [at(-1, -1), at(1, -1), at(-1, 1), at(1, 1)];
		const c = at(0, 0);
		const box = (a: Vec4, b: Vec4, d: Vec4, e: Vec4) => a.add(b).add(d).add(e).mul(0.25) as Vec4;
		if (first) {
			// weighted against single bright pixels, which would flicker
			const keep = (v: Vec4) => {
				const l = max(v.r, max(v.g, v.b));
				// red glows from much lower down than white: it is the light source of this world
				const hot = max(v.r.sub(max(v.g, v.b).mul(1.25)), 0);
				const over = max(l.sub(1.05), 0).mul(0.6).add(hot.mul(0.55));
				return vec4(v.rgb.mul(clamp(over.div(max(l, 0.001)), 0, 1)), 1).div(l.add(1));
			};
			const sum = keep(inner[0]).add(keep(inner[1])).add(keep(inner[2])).add(keep(inner[3])).add(keep(c)).toVar();
			return vec4(sum.xyz.div(max(sum.w, 0.0001)), box(inner[0], inner[1], inner[2], inner[3]).a.oneMinus());
		}
		const a = at(-2, -2);
		const b = at(0, -2);
		const d = at(2, -2);
		const e = at(-2, 0);
		const f = at(2, 0);
		const g = at(-2, 2);
		const h = at(0, 2);
		const i = at(2, 2);
		const sum = box(inner[0], inner[1], inner[2], inner[3]).mul(0.5);
		const outer = box(a, b, e, c)
			.add(box(b, d, c, f))
			.add(box(e, c, g, h))
			.add(box(c, f, h, i))
			.mul(0.125);
		return sum.add(outer);
	})();
}

/** Even noise, so that few samples look like many. */
const grain = () =>
	fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))
		.mul(52.9829189)
		.fract() as Float;

const SHAFTS = 10;

/** Sunlight in the haze: how open the way to the sun is, seen from a place in the picture. Towers cut it into shafts. */
const shafts = (sky: Texture, sun: Vec3) => {
	const open = float(0).toVar();
	// most of the time the sun is out of the picture
	If(sun.z.greaterThan(0), () => {
		const way = sun.xy.sub(screenUV).div(SHAFTS).toVar();
		// every pixel starts a little further along, so that the samples do not show as rings
		const start = grain().toVar();
		for (let i = 0; i < SHAFTS; i++) {
			open.addAssign(texture(sky, screenUV.add(way.mul(start.add(i)))).level(float(0)).a);
		}
		open.mulAssign(sun.z.div(SHAFTS));
	});
	return open;
};

/**
 * Twice the size, with a 3x3 tent, to be added to the step above. Alpha takes the shafts along: drawn at a quarter of the
 * size they cost next to nothing.
 */
function grow(t: Texture, sun: Vec3 | null) {
	return Fn(() => {
		const px = texel(t).toVar();
		const at = (x: number, y: number) => texture(t, screenUV.add(vec2(x, y).mul(px)));
		const sum = at(0, 0)
			.mul(4)
			.add(at(-1, 0).add(at(1, 0)).add(at(0, -1)).add(at(0, 1)).mul(2))
			.add(at(-1, -1).add(at(1, -1)).add(at(-1, 1)).add(at(1, 1)))
			.div(16);
		return vec4(sum.rgb.mul(0.85), sun ? shafts(t, sun) : sum.a);
	})();
}

/** Bright values bend over instead of clipping. Up to 0.72 colours pass unchanged, so white and red stay themselves. */
const tone = Fn(([c]: [Vec3]) => {
	const knee = 0.72;
	const peak = max(c.r, max(c.g, c.b)).toVar();
	const over = max(peak.sub(knee), 0);
	const bent = over.div(over.div(1 - knee).add(1)).add(knee);
	const k = mix(float(1), bent.div(max(peak, 0.0001)), smoothstep(knee, knee + 0.0001, peak));
	const kept = c.mul(k).toVar();
	// far beyond white, like the sun, colour burns out; red never does
	const pale = min(c.g, c.b).div(max(peak, 0.0001));
	return mix(kept, vec3(bent), smoothstep(1.3, 7, peak).mul(smoothstep(0.14, 0.26, pale)));
});

const encode = Fn(([c]: [Vec3]) =>
	mix(
		c.mul(12.92),
		c
			.max(0.0031308)
			.pow(1 / 2.4)
			.mul(1.055)
			.sub(0.055),
		smoothstep(0.003, 0.0032, c),
	),
);

function finish(scene: Texture, glow: Texture, seed: Float) {
	return Fn(() => {
		const uv = screenUV.toVar();
		const from = uv.sub(0.5).toVar();
		const r2 = dot(from, from).toVar();
		uv.subAssign(from.mul(lens.punch).mul(r2.mul(0.35)));
		const noise = grain().add(seed).fract().toVar();
		// speed smears the edges outward; the middle, where you are looking, stays sharp
		const smear = lens.rush
			.mul(smoothstep(0.05, 0.5, r2))
			.mul(0.055)
			.add(lens.punch.mul(r2).mul(0.05))
			.toVar();
		const color = texture(scene, uv).rgb.toVar() as unknown as Vec3;
		const sum = color.mul(1).toVar();
		for (let i = 1; i <= 5; i++) {
			const k = noise.add(i - 1).div(5);
			sum.addAssign(texture(scene, uv.sub(from.mul(smear).mul(k))).rgb);
		}
		color.assign(sum.div(6));
		const light = texture(glow, uv).toVar();
		color.addAssign(light.rgb.mul(lens.bloom));
		// the shafts in alpha are multiplied and not added: what is black stays black, and red stays red
		color.addAssign(
			min(color, vec3(0.7))
				.mul(mix(world.sunColor, vec3(1.5), 0.5))
				.mul(light.a),
		);
		color.mulAssign(lens.exposure);

		const grey = luminance(color).toVar();
		const isRed = smoothstep(0.12, 0.5, color.r.sub(max(color.g, color.b)).div(max(color.r, 0.001))).toVar();
		const pencil = vec3(grey)
			.mul(vec3(0.94, 0.965, 1.0))
			.mul(0.93);
		color.assign(mix(color, pencil, lens.still.mul(isRed.oneMinus()).mul(0.75)));
		color.mulAssign(
			r2
				.mul(lens.vignette.add(lens.still.mul(0.35)).add(lens.dread.mul(1.3)))
				.mul(2)
				.oneMinus(),
		);
		const flood = smoothstep(0.55, -0.1, r2.oneMinus().mul(0.9).sub(lens.dead.mul(0.8)).add(noise.mul(0.03)));
		color.assign(mix(color, red.mul(mix(0.9, grey.add(0.25), 0.6)), max(flood, lens.dead.mul(0.45)).mul(lens.dead)));
		const toned = tone(color as unknown as Vec3).toVar();
		// on a wide-gamut screen everything keeps its colour, except red, which takes all the red there is
		const p3 = vec3(
			dot(toned, vec3(0.8224621, 0.177538, 0)),
			dot(toned, vec3(0.0331941, 0.9668058, 0)),
			dot(toned, vec3(0.0170827, 0.0723974, 0.9105199)),
		);
		toned.assign(mix(toned, mix(p3, toned, isRed), lens.wide));
		const out = encode(clamp(toned, 0, 1) as Vec3).toVar();
		out.addAssign(noise.sub(0.5).mul(0.012));
		return vec4(out, 1);
	})();
}

export { Vector3 };
