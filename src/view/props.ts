import {
	BufferGeometry,
	CanvasTexture,
	Float32BufferAttribute,
	Group,
	Matrix4,
	Mesh,
	NodeMaterial,
	NoColorSpace,
	Quaternion,
	Texture,
	Vector3,
} from 'three/webgpu';
import {
	Fn,
	abs,
	attribute,
	cameraPosition,
	clamp,
	float,
	fwidth,
	length,
	max,
	min,
	mix,
	normalLocal,
	normalize,
	positionWorld,
	smoothstep,
	step,
	texture,
	uv,
	varying,
	vec3,
	vec4,
} from 'three/tsl';
import { UP } from '../sim/math.ts';
import type { Level } from '../sim/level.ts';
import { type Kit, once } from './kit.ts';
import { cloudNoise } from './noise.ts';
import { type Float, type Vec2, type Vec3, red, shade } from './shading.ts';
import { CASTS } from './shadow.ts';

/** What stands and lies on the roofs without mattering to play: vents, tanks, sheds, and lettering on the floor. */

/** For each corner of each triangle, its distance to the three edges. Edges inside a flat or rounded face are 9 away. */
const FAR = 9;
const rims = new WeakMap<BufferGeometry, Float32Array>();

/** Finds the hard edges of a flat-shaded model, so that a shader can draw them. `round` is the angle that still counts as smooth. */
export function hardEdges(g: BufferGeometry, round = 40): Float32Array {
	const known = rims.get(g);
	if (known) return known;
	const p = g.attributes.position.array;
	const n = g.attributes.normal.array;
	const corners = g.attributes.position.count;
	const smooth = Math.cos((round * Math.PI) / 180);
	const ids = new Map<string, number>();
	const id = new Int32Array(corners);
	for (let i = 0; i < corners; i++) {
		const key = `${Math.round(p[i * 3] * 2000)},${Math.round(p[i * 3 + 1] * 2000)},${Math.round(p[i * 3 + 2] * 2000)}`;
		if (!ids.has(key)) ids.set(key, ids.size);
		id[i] = ids.get(key)!;
	}
	// the triangles on each edge; `side` is the corner opposite it
	const sharing = new Map<number, number[]>();
	const edge = (t: number, side: number) => {
		const a = id[t + ((side + 1) % 3)];
		const b = id[t + ((side + 2) % 3)];
		return Math.min(a, b) * 65536 + Math.max(a, b);
	};
	for (let t = 0; t < corners; t += 3)
		for (let side = 0; side < 3; side++) {
			const e = edge(t, side);
			const list = sharing.get(e);
			if (list) list.push(t);
			else sharing.set(e, [t]);
		}
	const rim = new Float32Array(corners * 3).fill(FAR);
	const dot = (a: number, b: number) => n[a * 3] * n[b * 3] + n[a * 3 + 1] * n[b * 3 + 1] + n[a * 3 + 2] * n[b * 3 + 2];
	const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
	for (let t = 0; t < corners; t += 3)
		for (let side = 0; side < 3; side++) {
			if (sharing.get(edge(t, side))!.some(o => o !== t && dot(o, t) > smooth)) continue;
			a.fromArray(p, (t + side) * 3);
			b.fromArray(p, (t + ((side + 1) % 3)) * 3).sub(a);
			c.fromArray(p, (t + ((side + 2) % 3)) * 3).sub(a);
			const height = a.crossVectors(b, c).length() / Math.max(b.distanceTo(c), 1e-6);
			for (let k = 0; k < 3; k++) rim[(t + k) * 3 + side] = k === side ? height : 0;
		}
	rims.set(g, rim);
	return rim;
}

const upright = new Quaternion();
const one = new Vector3(1, 1, 1);

/** Joins models that never move into one mesh with one draw call. */
export class Assembly {
	private readonly position: number[] = [];
	private readonly normal: number[] = [];
	private readonly rim: number[] = [];
	private readonly look: number[] = [];

	/** Add a model at a place. `paint` repaints it. */
	add(g: BufferGeometry, place: Matrix4, paint?: number): this {
		const rim = hardEdges(g);
		const v = new Vector3();
		const own = g.attributes.paint;
		const { position, normal } = g.attributes;
		for (let i = 0; i < position.count; i++) {
			v.fromArray(position.array, i * 3);
			const lift = v.y;
			v.applyMatrix4(place);
			this.position.push(v.x, v.y, v.z);
			v.fromArray(normal.array, i * 3).transformDirection(place);
			this.normal.push(v.x, v.y, v.z);
			this.rim.push(rim[i * 3], rim[i * 3 + 1], rim[i * 3 + 2]);
			this.look.push(paint ?? own?.getX(i) ?? 0, lift);
		}
		return this;
	}

	/** Add a model standing at `at`, turned by `yaw`. */
	stand(g: BufferGeometry, at: Vector3, yaw: number, paint?: number): this {
		return this.add(g, new Matrix4().compose(at, upright.setFromAxisAngle(UP, yaw), one), paint);
	}

	get empty(): boolean {
		return !this.position.length;
	}

	build(): Mesh {
		const g = new BufferGeometry();
		g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
		g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
		g.setAttribute('rim', new Float32BufferAttribute(this.rim, 3));
		g.setAttribute('look', new Float32BufferAttribute(this.look, 2));
		const mesh = new Mesh(g, propMaterial());
		mesh.layers.enable(CASTS);
		mesh.matrixAutoUpdate = false;
		return mesh;
	}
}

/** Distance to the nearest hard edge of a face, metres. */
export const rimDistance = () => {
	const r = varying(attribute('rim', 'vec3')) as Vec3;
	return min(r.x, min(r.y, r.z)) as Float;
};

/** 0..1, a thin line along the edges of a face. It fades with distance, and where a part is too small to outline. */
export const inkLine = Fn(([edge, p]: [Float, Vec3]) => {
	const aa = fwidth(edge).toVar();
	return smoothstep(aa.mul(0.6).add(0.003), aa.mul(1.7).add(0.005), edge)
		.oneMinus()
		.mul(smoothstep(110, 12, p.distance(cameraPosition)))
		.mul(clamp(aa.mul(28).negate().add(1.5), 0.2, 1));
});

/** The four paints of the kit, lit like the blocks, with an ink line on every edge. Shared by all levels. */
const propMaterial = once(() => {
	const m = new NodeMaterial();
	const look = varying(attribute('look', 'vec2')) as Vec2;
	const n = normalize(varying(normalLocal)) as Vec3;
	m.fragmentNode = Fn(() => {
		const is = (k: number) => step(k - 0.5, look.x).mul(step(look.x, k + 0.5));
		const isRed = is(1).toVar();
		const isBlack = is(2).toVar();
		const isGrey = is(3).toVar();
		const color = vec3(0.86, 0.868, 0.88).toVar();
		color.assign(mix(color, red.mul(0.82), isRed));
		color.assign(mix(color, vec3(0.012), isBlack));
		color.assign(mix(color, vec3(0.25, 0.27, 0.3), isGrey));
		const line = inkLine(rimDistance(), positionWorld as Vec3);
		color.mulAssign(line.mul(0.45).oneMinus());
		// the roof it stands on takes light from its foot
		const open = clamp(look.y.mul(1.3).add(max(n.y, 0).mul(0.5)).add(0.5), 0, 1);
		const rough = float(0.75).sub(isGrey.mul(0.25)).sub(isRed.mul(0.35)).sub(isBlack.mul(0.3));
		const glow = red.mul(isRed.mul(0.1)) as Vec3;
		return vec4(shade({ color, normal: n, position: positionWorld as Vec3, rough, open, glow }), 1);
	})();
	return m;
});

// --- on the floor --------------------------------------------------------------------------------------------------

const EM = 440;
const ROW = [1024, 512] as const;
/** The page's own font, see src/ui/cover.css. */
const FONT = `900 ${EM}px "Barlow Condensed"`;

/** Words, one per row, white on black. They appear once the font has loaded. */
function lettering(words: readonly string[]): Texture {
	const canvas = document.createElement('canvas');
	canvas.width = ROW[0];
	canvas.height = ROW[1] * words.length;
	const c = canvas.getContext('2d')!;
	c.fillRect(0, 0, canvas.width, canvas.height);
	const t = new CanvasTexture(canvas);
	t.colorSpace = NoColorSpace;
	t.anisotropy = 8;
	void document.fonts.load(FONT).then(() => {
		c.font = FONT;
		c.textAlign = 'center';
		c.textBaseline = 'alphabetic';
		c.fillStyle = '#fff';
		words.forEach((w, i) => c.fillText(w, ROW[0] / 2, ROW[1] * (i + 0.5) + EM * 0.35, ROW[0] - 16));
		t.needsUpdate = true;
	});
	return t;
}

/** Flat things on floors: lettering, and the soft dark where a prop meets the roof. */
class Decals {
	private readonly position: number[] = [];
	private readonly uv: number[] = [];
	private readonly look: number[] = [];
	private readonly index: number[] = [];

	/**
	 * A rectangle on the floor around `at`, from x0, z0 to x1, z1 in its own frame, with the texture `u0`..`v1` over it.
	 * `look` is what the shader makes of it: half width and half length of a prop, or 0 and how red a word is.
	 */
	add(at: Vector3, yaw: number, [x0, z0, x1, z1]: number[], [u0, v0, u1, v1]: number[], look: [number, number]) {
		const first = this.position.length / 3;
		const c = Math.cos(yaw);
		const s = Math.sin(yaw);
		for (const [x, z, u, v] of [
			[x0, z0, u0, v1],
			[x1, z0, u1, v1],
			[x1, z1, u1, v0],
			[x0, z1, u0, v0],
		]) {
			this.position.push(at.x + x * c + z * s, at.y + 0.012, at.z + z * c - x * s);
			this.uv.push(u, v);
			this.look.push(...look);
		}
		this.index.push(first, first + 2, first + 1, first, first + 3, first + 2);
	}

	build(): Mesh {
		const g = new BufferGeometry();
		g.setAttribute('position', new Float32BufferAttribute(this.position, 3));
		g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
		g.setAttribute('look', new Float32BufferAttribute(this.look, 2));
		g.setIndex(this.index);
		return new Mesh(g, decalMaterial().material);
	}
}

const decalMaterial = once(() => {
	const letters = texture(new Texture());
	const material = new NodeMaterial();
	material.transparent = true;
	material.depthWrite = false;
	material.polygonOffset = true;
	material.polygonOffsetFactor = material.polygonOffsetUnits = -2;
	const look = varying(attribute('look', 'vec2')) as Vec2;
	material.fragmentNode = Fn(() => {
		const p = positionWorld as Vec3;
		const at = uv();
		const isWord = step(look.x, 0.001).toVar();
		// a word: sharpened where its pixels would show, with a few flakes missing
		const cover = letters.sample(at).r.toVar();
		const px = max(fwidth(at.x.mul(ROW[0])), 0.02).toVar();
		const sharp = smoothstep(px.mul(-0.7).add(0.5), px.mul(0.7).add(0.5), cover);
		const wear = smoothstep(
			0.62,
			0.72,
			cloudNoise(p.xz.mul(1.7))
				.mul(0.55)
				.add(cloudNoise(p.zx.mul(5.3)).mul(0.45)),
		);
		const word = mix(cover, sharp, clamp(px.oneMinus().mul(3), 0, 1)).mul(wear.mul(-0.22).add(1));
		// a prop: dark at its foot, gone within half a metre
		const out = max(abs(at).sub(look), 0);
		const shadow = clamp(length(out).mul(-2).add(1), 0, 1);
		const color = mix(vec3(0.03, 0.04, 0.06), mix(vec3(0.03, 0.032, 0.038), red.mul(0.92), look.y), isWord);
		const lit = shade({ color, normal: vec3(0, 1, 0), position: p, rough: float(0.9) });
		return vec4(lit, mix(shadow.mul(shadow).mul(0.6), word, isWord));
	})();
	return { material, letters };
});

/** Props that lie so close to the roof, or stand on so little of it, that a dark patch would look wrong. */
const NO_PATCH = new Set(['antenna', 'rail']);

const NO_WORDS = new Texture();

/** Everything decorative of a level: the props as one mesh, and what is painted on the floor as another. */
export class Props extends Group {
	private readonly words: Texture;

	constructor(level: Level, kit: Kit) {
		super();
		const props = new Assembly();
		const floor = new Decals();
		for (const { name, pos, yaw } of level.props) {
			const g = kit.get(name);
			props.stand(g, pos, yaw);
			if (NO_PATCH.has(name)) continue;
			g.computeBoundingBox();
			const { min: lo, max: hi } = g.boundingBox!;
			const x = (hi.x - lo.x) / 2;
			const z = (hi.z - lo.z) / 2;
			const centre = new Vector3((lo.x + hi.x) / 2, 0, (lo.z + hi.z) / 2).applyAxisAngle(UP as Vector3, yaw).add(pos);
			const [w, l] = [x + 0.5, z + 0.5];
			floor.add(centre, yaw, [-w, -l, w, l], [-w, l, w, -l], [Math.max(x - 0.1, 0.01), Math.max(z - 0.1, 0.01)]);
		}
		// a word that is there twice is drawn once
		const words = [...new Set(level.paint.map(p => p.text))];
		const row = 1 / words.length;
		for (const { text, pos, yaw, size, red } of level.paint) {
			const i = words.indexOf(text);
			const w = ((ROW[0] / EM) * size) / 2;
			const h = ((ROW[1] / EM) * size) / 2;
			floor.add(pos, yaw, [-w, -h, w, h], [0, 1 - (i + 1) * row, 1, 1 - i * row], [0, red ? 1 : 0]);
		}
		this.words = words.length ? lettering(words) : NO_WORDS;
		if (!props.empty) this.add(props.build());
		if (props.empty && !words.length) return;
		const decals = floor.build();
		decals.renderOrder = 1;
		this.add(decals);
	}

	/** All levels share the material of their words, so the words are put in it only when the level is shown. */
	show() {
		decalMaterial().letters.value = this.words;
	}

	dispose() {
		for (const o of this.children) (o as Mesh).geometry.dispose();
		if (this.words !== NO_WORDS) this.words.dispose();
	}
}
