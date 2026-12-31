import { Matrix4, Mesh, type NodeMaterial } from 'three/webgpu';
import { Fn, attribute, int, normalGeometry, positionGeometry, uniformArray, varying, vec4 } from 'three/tsl';
import { type Kit, merge } from './kit.ts';
import type { Vec3 } from './shading.ts';

/**
 * A figure made of rigid parts that is drawn in one call: every part's matrix goes to the shader. Set `parts[i]`, in
 * world space, each frame. The order is that of the names given.
 */
export class Puppet extends Mesh {
	readonly parts: Matrix4[];
	/** Which way a corner faces, for the shader. */
	readonly facing: Vec3;

	/**
	 * `paint` makes the material. It is given the world position and normal, as varyings, and must light with those:
	 * the mesh's own matrix is not used.
	 */
	constructor(kit: Kit, names: readonly string[], paint: (position: Vec3, normal: Vec3) => NodeMaterial) {
		const parts = names.map(() => new Matrix4());
		const matrices = uniformArray(parts, 'mat4');
		const part = matrices.element(int(attribute('part', 'float'))) as unknown as import('three/webgpu').Node<'mat4'>;
		// from the geometry itself: three has already moved positionLocal by the time varyings are worked out
		const position = Fn(() => part.mul(vec4(positionGeometry, 1)).xyz)();
		const normal = Fn(() => part.mul(vec4(normalGeometry, 0)).xyz.normalize())() as unknown as Vec3;
		const material = paint(varying(position) as Vec3, varying(normal) as Vec3);
		material.positionNode = position;
		super(merge(names.map((name, i) => ({ geometry: kit.get(name), extra: { part: i } }))), material);
		this.parts = parts;
		this.facing = normal;
		this.frustumCulled = false;
		this.matrixAutoUpdate = false;
	}
}
