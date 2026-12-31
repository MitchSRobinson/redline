import { constants, deflateRawSync } from 'node:zlib';
import { type Face, type Layout, guess } from '../../src/view/lightmap.ts';

/** Texels nobody can see, because another block covers them, take on the light next to them. */
export function fill({ w, h }: Face, light: Float32Array) {
	const known = Uint8Array.from({ length: w * h }, (_, i) => (light[i * 4 + 3] < 0 ? 0 : 1));
	let missing = known.reduce((n, k) => n + 1 - k, 0);
	if (missing === w * h) light.fill(0);
	if (missing === w * h) return;
	while (missing) {
		const found: number[] = [];
		for (let y = 0; y < h; y++)
			for (let x = 0; x < w; x++) {
				const i = y * w + x;
				if (known[i]) continue;
				const sum = [0, 0, 0, 0];
				let n = 0;
				for (const [dx, dy] of AROUND) {
					const j = i + dy * w + dx;
					if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h || !known[j]) continue;
					for (let c = 0; c < 4; c++) sum[c] += light[j * 4 + c];
					n++;
				}
				if (!n) continue;
				for (let c = 0; c < 4; c++) light[i * 4 + c] = sum[c] / n;
				found.push(i);
			}
		for (const i of found) known[i] = 1;
		missing -= found.length;
	}
}

const AROUND = [-1, 0, 1].flatMap(y => [-1, 0, 1].map(x => [x, y] as const)).filter(([x, y]) => x || y);

/** A level's light as a file. src/view/lightmap.ts says how it is laid out. */
export function pack({ width, height, faces }: Layout, light: Float32Array[], hash: string): Buffer {
	const head = Uint16Array.from([width, height, faces.length, ...faces.flatMap(f => [f.x, f.y, f.w, f.h])]);
	const body: Buffer[] = [Buffer.from(head.buffer)];
	for (let c = 0; c < 4; c++)
		faces.forEach(({ w, h }, f) => {
			const bytes = Uint8Array.from({ length: w * h }, (_, i) => Math.round(255 * Math.min(1, light[f][i * 4 + c])));
			body.push(Buffer.from(bytes.map((byte, i) => byte - guess(bytes, i, w))));
		});
	const packed = deflateRawSync(Buffer.concat(body), { level: 9, memLevel: 9, strategy: constants.Z_FILTERED });
	return Buffer.concat([Buffer.from(hash), packed]);
}
