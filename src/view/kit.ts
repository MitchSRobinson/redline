import {
	type BufferAttribute,
	BufferGeometry,
	Float32BufferAttribute,
	type Matrix4,
	type Mesh,
	Vector3,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** What a face of a model is painted with. The generator, tools/make_models.py, names them. */
export const PAINTS = ['white', 'red', 'black', 'grey'] as const;
export type Paint = (typeof PAINTS)[number];

/**
 * The low-poly models: props, towers, crystals and the runner's body parts. Each is one geometry with position, normal
 * and a `paint` attribute (index into PAINTS), so a whole mixture of models can share one material and one draw call.
 */
export class Kit {
	readonly models = new Map<string, BufferGeometry>();

	/** Read kit.glb. */
	static async read(file: ArrayBuffer): Promise<Kit> {
		const kit = new Kit();
		const { scene } = await new GLTFLoader().parseAsync(file, '');
		for (const node of scene.children) {
			const pieces: Piece[] = [];
			node.traverse(o => {
				const mesh = o as Mesh;
				if (!mesh.isMesh) return;
				const name = (mesh.material as { name: string }).name as Paint;
				pieces.push({ geometry: mesh.geometry, paint: Math.max(0, PAINTS.indexOf(name)) });
			});
			kit.models.set(node.name, merge(pieces));
		}
		return kit;
	}

	get(name: string): BufferGeometry {
		const g = this.models.get(name);
		if (!g) throw new Error(`no model called ${name} in kit.glb`);
		return g;
	}
}

/** One value, made when first asked for. Used for materials: compiling one takes a while, so levels share them. */
export function once<T>(make: () => T): () => T {
	let made: T | undefined;
	return () => (made ??= make());
}

export interface Piece {
	geometry: BufferGeometry;
	/** Where to put it. */
	matrix?: Matrix4;
	/** Give every vertex this paint; otherwise the geometry's own `paint` is kept. */
	paint?: number;
	/** Extra per-vertex numbers, the same for the whole piece. */
	extra?: Record<string, number>;
}

/** Join geometries into one, without an index: flat-shaded models share no vertices anyway. */
export function merge(pieces: readonly Piece[]): BufferGeometry {
	const position: number[] = [];
	const normal: number[] = [];
	const paint: number[] = [];
	const extra: Record<string, number[]> = {};
	const v = new Vector3();
	for (const { geometry, matrix, paint: painted, extra: numbers } of pieces) {
		const p = geometry.attributes.position as BufferAttribute;
		const n = geometry.attributes.normal as BufferAttribute;
		const own = geometry.attributes.paint as BufferAttribute | undefined;
		const count = geometry.index ? geometry.index.count : p.count;
		for (let i = 0; i < count; i++) {
			const k = geometry.index ? geometry.index.getX(i) : i;
			v.fromBufferAttribute(p, k);
			if (matrix) v.applyMatrix4(matrix);
			position.push(v.x, v.y, v.z);
			v.fromBufferAttribute(n, k);
			if (matrix) v.transformDirection(matrix);
			normal.push(v.x, v.y, v.z);
			paint.push(painted ?? own?.getX(k) ?? 0);
			for (const name in numbers) (extra[name] ??= []).push(numbers[name]);
		}
	}
	const g = new BufferGeometry();
	g.setAttribute('position', new Float32BufferAttribute(position, 3));
	g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
	g.setAttribute('paint', new Float32BufferAttribute(paint, 1));
	for (const name in extra) g.setAttribute(name, new Float32BufferAttribute(extra[name], 1));
	g.computeBoundingSphere();
	return g;
}
