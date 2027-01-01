import { Color, Vector2, Vector3, Vector4, type UniformNode } from 'three/webgpu';
import { uniform, uniformArray } from 'three/tsl';
import type { Mood } from '../levels/moods.ts';

/** A colour that shaders treat as a plain vector of light. */
export const tint = (c = new Color()) => uniform(c) as unknown as UniformNode<'vec3', Color>;

/** How many small red lights the shaders add up. The nearest cores and the exit get them. */
export const LAMPS = 4;

/**
 * What every shader knows about the world. The game writes these once a frame; materials only read them.
 * Colours are linear light. Anything that moves in a shader uses `wtime`, so the world stops when the runner does.
 */
export const world = {
	/** The runner's feet, between ticks. */
	runner: uniform(new Vector3()),
	/** World time, seconds: advances only while the runner moves. */
	wtime: uniform(0),
	/** Real time, seconds. Only for what must move in stillness, like the pulse of a menu. */
	time: uniform(0),

	/** From a surface toward the sun. */
	sunDir: uniform(new Vector3(0.4, 0.7, 0.5)),
	sunColor: tint(),
	/** Light from straight above, from the horizon, and from the clouds below. */
	zenith: tint(),
	horizon: tint(),
	below: tint(),
	/** How strongly those light things up: low for hard shadows. */
	fill: uniform(1),
	/** Colour of the haze, and how it warms toward the sun. */
	haze: tint(),
	glow: tint(),
	/** Haze: density per metre at the runner's height, and how fast it thickens going down. */
	hazeDensity: uniform(0.004),
	/** Height of the top of the sea of clouds. */
	cloudTop: uniform(-40),

	/** Share of windows with a light on behind them. */
	lights: uniform(0),
	/** 1 when it rains. */
	rain: uniform(0),

	/** Path surfaces turn red within this far of the runner: near, far. */
	reveal: uniform(new Vector2(9, 30)),
	/** Red lights: position and strength. */
	lamps: uniformArray(
		Array.from({ length: LAMPS }, () => new Vector4(0, 0, 0, 0)),
		'vec4',
	),
};

/** RED, as light. Nearly pure, so it stays red in the sun, in the haze and in bloom. */
export const RED = new Color(1, 0.008, 0.004);

/** What a level is built to fit. A level is built while another is in view, so this does not come from `world`. */
export interface Weather {
	/** Toward the sun. */
	sun: Vector3;
	cloudTop: number;
	rain: boolean;
}

/** The weather of a mood, over a level whose lowest point this is. */
export function weatherOf(m: Mood, lowest: number): Weather {
	const el = (m.sun.elevation * Math.PI) / 180;
	const az = (m.sun.azimuth * Math.PI) / 180;
	return {
		sun: new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)),
		cloudTop: lowest - m.cloudDepth,
		rain: !!m.rain,
	};
}

export function applyMood(m: Mood, lowest: number) {
	const { sun, cloudTop, rain } = weatherOf(m, lowest);
	world.sunDir.value.copy(sun);
	const put = (u: { value: Color }, hex: string, k = 1) => u.value.set(hex).multiplyScalar(k);
	put(world.sunColor, m.sun.color, m.sun.strength);
	put(world.zenith, m.zenith);
	put(world.horizon, m.horizon);
	put(world.below, m.below);
	world.fill.value = m.fill;
	put(world.haze, m.haze);
	put(world.glow, m.glow, m.glowStrength);
	world.hazeDensity.value = m.density;
	world.cloudTop.value = cloudTop;
	world.lights.value = m.lights;
	world.rain.value = rain ? 1 : 0;
}
