import {
	DataTexture,
	LinearFilter,
	LinearMipmapLinearFilter,
	RedFormat,
	RepeatWrapping,
	UnsignedByteType,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { Fn, texture, vec2 } from 'three/tsl';
import { seeded } from '../sim/math.ts';

/** A tiling cloud texture: four octaves of smooth noise, 0..1, made once at start-up. */
function clouds(size: number): DataTexture {
	const rand = seeded(7);
	const out = new Float32Array(size * size);
	for (let cells = 4, gain = 1; cells <= size / 4; cells *= 2, gain *= 0.52) {
		const grid = Float32Array.from({ length: cells * cells }, rand);
		const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)];
		for (let y = 0; y < size; y++) {
			const v = (y / size) * cells;
			const y0 = Math.floor(v);
			const ty = v - y0;
			const sy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
			for (let x = 0; x < size; x++) {
				const u = (x / size) * cells;
				const x0 = Math.floor(u);
				const tx = u - x0;
				const sx = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
				const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
				const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
				out[y * size + x] += (a + (b - a) * sy) * gain;
			}
		}
	}
	let lo = Infinity;
	let hi = -Infinity;
	for (const v of out) {
		lo = Math.min(lo, v);
		hi = Math.max(hi, v);
	}
	const bytes = new Uint8Array(size * size);
	for (let i = 0; i < out.length; i++) bytes[i] = Math.round(((out[i] - lo) / (hi - lo)) * 255);
	const t = new DataTexture(bytes, size, size, RedFormat, UnsignedByteType);
	t.wrapS = t.wrapT = RepeatWrapping;
	t.magFilter = LinearFilter;
	t.minFilter = LinearMipmapLinearFilter;
	t.generateMipmaps = true;
	t.needsUpdate = true;
	return t;
}

export const noiseTexture = clouds(256);

/** Soft noise, 0..1, repeating every 1 unit of p. */
export const cloudNoise = Fn(([p]: [Node<'vec2'>]) => texture(noiseTexture, p).r);
export const fbm = Fn(([p]: [Node<'vec2'>]) =>
	texture(noiseTexture, p)
		.r.mul(0.66)
		.add(texture(noiseTexture, p.mul(3.1).add(vec2(0.37, 0.71))).r.mul(0.34)),
);
