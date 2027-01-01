import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, type Texture } from 'three/webgpu';
import { get } from '../game/get.ts';
import { type Work, work } from '../game/work.ts';
import { levelId } from '../levels/index.ts';
import { HASH, MIPS, PAD, guess } from './lightmap.ts';

/** Loads the light of a level, baked by tools/bake into public/light/. src/view/lightmap.ts describes the file. */

interface Picture {
	data: Uint8Array<ArrayBuffer>;
	width: number;
	height: number;
}

function* unpack(file: ArrayBuffer): Work<Texture> {
	const [width, height, count] = new Uint16Array(file, 0, 3);
	const places = new Uint16Array(file, 6, count * 4);
	const light = new Uint8Array(file, 6 + count * 8);
	const map = new Uint8Array(width * height * 4);
	let at = 0;
	for (let c = 0; c < 4; c++)
		for (let f = 0; f < count; f++) {
			const [x0, y0, w, h] = places.subarray(f * 4, f * 4 + 4);
			const bytes = light.subarray(at, (at += w * h));
			for (let i = 0; i < bytes.length; i++) bytes[i] += guess(bytes, i, w);
			// the edges of a face carry on into the space around it
			const right = Math.ceil(w / PAD) * PAD + PAD;
			const bottom = Math.ceil(h / PAD) * PAD + PAD;
			for (let y = -PAD; y < bottom; y++) {
				const row = Math.max(0, Math.min(h - 1, y)) * w;
				let to = ((y0 + y) * width + x0 - PAD) * 4 + c;
				for (let x = -PAD; x < right; x++, to += 4) map[to] = bytes[row + Math.max(0, Math.min(w - 1, x))];
			}
			yield;
		}
	const sizes: Picture[] = [{ data: map, width, height }];
	for (let i = 0; i < MIPS; i++) sizes.push(yield* halved(sizes[i]));
	const t = new DataTexture(map, width, height, RGBAFormat);
	t.mipmaps = sizes;
	t.magFilter = LinearFilter;
	t.minFilter = LinearMipmapLinearFilter;
	t.anisotropy = 4;
	t.needsUpdate = true;
	return t;
}

function* halved({ data, width, height }: Picture): Work<Picture> {
	const w = width / 2;
	const h = height / 2;
	const half = new Uint8Array(w * h * 4);
	for (let y = 0, to = 0; y < h; y++) {
		if (y % 64 === 0) yield;
		for (let i = y * 2 * width * 4, end = i + width * 4; i < end; i += 8)
			for (let c = i; c < i + 4; c++)
				half[to++] = (data[c] + data[c + 4] + data[c + width * 4] + data[c + width * 4 + 4] + 2) >> 2;
	}
	return { data: half, width: w, height: h };
}

/** The light of a level, counted from 0, for showLight(). */
export async function loadLight(level: number): Promise<Texture> {
	const file = await get(`/light/${levelId(level)}.bin`);
	const packed = new Blob([file.slice(HASH)]).stream();
	const plain = await new Response(packed.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
	return (await work(unpack(plain)))!;
}
