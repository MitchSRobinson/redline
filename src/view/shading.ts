import type { Node } from 'three/webgpu';
import {
	Fn,
	Loop,
	clamp,
	dot,
	exp,
	float,
	floor,
	fract,
	fwidth,
	max,
	mix,
	normalize,
	pow,
	reflect,
	smoothstep,
	step,
	vec2,
	vec3,
	vec4,
} from 'three/tsl';
import { cameraPosition, texture } from 'three/tsl';
import { LAMPS, RED, tint, world } from './world.ts';
import { cloudNoise } from './noise.ts';
import { sunlight } from './shadow.ts';

/**
 * The look of every surface, as TSL functions: sky, haze, light. Nothing here is physically exact, but all of it agrees
 * with itself: what the sky shows is what surfaces reflect, what the haze fades to, and what fills the shade.
 */

export type Float = Node<'float'>;
export type Vec2 = Node<'vec2'>;
export type Vec3 = Node<'vec3'>;
export type Vec4 = Node<'vec4'>;

export const red = tint(RED);

export const hash = Fn(([p]: [Vec2]) => {
	const q = fract(p.mul(vec2(123.34, 456.21))).toVar();
	q.addAssign(dot(q, q.add(45.32)));
	return fract(q.x.mul(q.y));
});

/** 1 on the lines where c is whole, `w` wide in c, never thinner than a pixel, fading out where they would crowd. */
export const seam = Fn(([c, w]: [Float, Float]) => {
	const d = fract(c.add(0.5)).sub(0.5).abs();
	const fw = fwidth(c);
	return smoothstep(w, w.add(fw.mul(1.3)), d)
		.oneMinus()
		.mul(clamp(fw.mul(2.4).oneMinus()));
});

/** The colour of distance, looking along `dir`. */
export const hazeColor = Fn(([dir]: [Vec3]) => {
	const s = max(dot(dir, world.sunDir), 0);
	return world.haze.add(world.glow.mul(pow(s, 6).mul(0.55).add(pow(s, 48).mul(0.45))));
});

/** The sky without its sun disc, looking along `dir`. Below the horizon it is haze. */
export const skyColor = Fn(([dir]: [Vec3]) => {
	const up = max(dir.y, 0);
	const high = mix(world.horizon, world.zenith, smoothstep(0, 0.9, pow(up, 0.75)));
	const s = max(dot(dir, world.sunDir), 0);
	const lit = high.add(world.glow.mul(pow(s, 10).mul(0.3).add(pow(s, 90).mul(0.6))));
	return mix(hazeColor(dir), lit, smoothstep(0.0, 0.22, dir.y));
});

/** Fade a colour into the haze, and into the sea of clouds below. */
export const hazed = Fn(([color, p]: [Vec3, Vec3]) => {
	const v = p.sub(cameraPosition).toVar();
	const d = v.length().toVar();
	const dir = v.div(max(d, 0.001)).toVar();
	// thickest between the feet of the towers, so that their tops stand clear against the sky
	const thick = mix(1.45, 0.75, smoothstep(0, 100, p.y.sub(world.cloudTop)));
	const far = exp(d.mul(world.hazeDensity).mul(thick).negate().mul(d.mul(0.004).add(0.6))).oneMinus();
	const wisps = cloudNoise(p.xz.mul(0.011).add(world.wtime.mul(vec2(0.0035, 0.002)))).mul(9);
	const depth = world.cloudTop.add(wisps).sub(p.y);
	// what is within reach keeps its colour however low it is: red must stay red, and black black
	const deep = smoothstep(-20, 3, depth)
		.mul(smoothstep(6, 45, d))
		.toVar();
	const fade = far.oneMinus().mul(deep.oneMinus()).oneMinus();
	const c = mix(hazeColor(dir), world.below, deep.mul(0.55).mul(far.oneMinus()));
	return mix(color, c, fade);
});

/** How far a place has sunk into the clouds: 0 where the haze starts to thicken, 1 where nothing is left. */
export const misty = Fn(([p]: [Vec3]) => {
	const wisps = cloudNoise(p.xz.mul(0.011).add(world.wtime.mul(vec2(0.0035, 0.002)))).mul(9);
	return smoothstep(-12, 2, world.cloudTop.add(wisps).sub(p.y));
});

/** Towers are cut here, just above the clouds: what is below is drawn see-through, to dissolve into them. */
export const waterline = (cloudTop: number) => cloudTop + 21;

/** A lamp behind a window: 0 for most, and for the rest its strength. `id` is a number of the window's own, 0..1. */
export const lamplight = Fn(([id]: [Float]) =>
	vec3(1, 0.68, 0.36)
		.mul(step(id, world.lights))
		.mul(fract(id.mul(97)).mul(0.9).add(0.35)),
);

/** Sun that gets through to the city between drifting clouds, 0..1. The way itself always lies in full sun. */
export const patches = Fn(([p]: [Vec3]) => {
	const on = p.xz.sub(world.sunDir.xz.mul(p.y.div(world.sunDir.y)));
	const cover = cloudNoise(on.mul(0.0021).add(world.wtime.mul(vec2(0.004, 0.0016))));
	return smoothstep(0.7, 0.5, cover).mul(0.55).add(0.45);
});

/** Light from the sky, the horizon and the clouds on a surface that sees all of them. */
export const domeLight = Fn(([n]: [Vec3]) => {
	const up = n.y.mul(0.5).add(0.5);
	const above = mix(world.horizon, world.zenith, up.mul(0.62));
	return mix(world.below.mul(0.82), above, smoothstep(0.1, 0.9, up)).mul(world.fill);
});

/** Light from the small red lamps: cores and the exit. */
export const lampLight = Fn(([p, n]: [Vec3, Vec3]) => {
	const sum = float(0).toVar();
	Loop(LAMPS, ({ i }) => {
		const lamp = world.lamps.element(i) as unknown as Vec4;
		const to = lamp.xyz.sub(p).toVar();
		const d2 = dot(to, to).toVar();
		const wrap = dot(normalize(to), n).mul(0.6).add(0.4).max(0);
		sum.addAssign(wrap.mul(lamp.w).div(d2.add(1.2)));
	});
	return red.mul(sum);
});

export interface Surface {
	color: Vec3;
	/** Unit normal, world space. */
	normal: Vec3;
	position: Vec3;
	/** 0 mirror .. 1 chalk. */
	rough?: Float;
	/** Baked light: sky seen, sun bounced from white, light bounced from red paths, sun seen. Leave out for moving things. */
	baked?: Vec4;
	/** Light it gives off. */
	glow?: Vec3;
	/** How much the sky and lamps reach it, for moving things. */
	open?: Float;
}

/** A lit, hazed surface: the one lighting model everything opaque uses. */
export function shade({
	color,
	normal: n,
	position: p,
	rough = float(0.7),
	baked,
	glow,
	open = float(1),
}: Surface): Vec3 {
	return Fn(() => {
		const light = (baked ?? vec4(open, 0.12, 0, 1)).toVar();
		const facing = max(dot(n, world.sunDir), 0);
		const sun = sunlight(p, n, light.w).mul(facing);
		const fill = domeLight(n).mul(light.x).toVar();
		fill.addAssign(world.sunColor.mul(light.y));
		const d = p.distance(world.runner);
		const near = light.z.mul(smoothstep(world.reveal.y.add(6), world.reveal.x, d)).toVar();
		// a red wall sends back red instead of white
		fill.mulAssign(mix(vec3(1), vec3(1, 0.3, 0.22), near));
		fill.addAssign(red.mul(near).mul(0.6));
		fill.addAssign(lampLight(p, n) as unknown as Vec3);
		const view = normalize(cameraPosition.sub(p));
		const fresnel = pow(dot(n, view).clamp(0, 1).oneMinus(), 5).mul(0.96).add(0.04);
		const shine = skyColor(reflect(view.negate(), n)).mul(fresnel).mul(rough.oneMinus()).mul(light.x);
		// red mirrors the sky in red: a white sheen would turn it pink
		const sheen = mix(vec3(1), red, clamp(color.r.sub(color.g).mul(2.2)));
		const lit = color.mul(world.sunColor.mul(sun).add(fill)).add(shine.mul(sheen));
		return hazed(glow ? lit.add(glow) : lit, p);
	})() as Vec3;
}

export { cameraPosition, clamp, floor, texture };
