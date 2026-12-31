import {
	DepthTexture,
	LessEqualCompare,
	LinearFilter,
	Matrix4,
	NodeMaterial,
	OrthographicCamera,
	RenderTarget,
	Vector3,
	WebGLCoordinateSystem,
	type Node,
	type Scene,
	type WebGPURenderer,
} from 'three/webgpu';
import { Fn, float, max, mix, smoothstep, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { world } from './world.ts';

/** Objects on this layer cast shadows. */
export const CASTS = 1;

const SIZE = 2048;
/** Half the width of the ground the map covers, metres. Beyond it the baked sun takes over. */
const REACH = 30;

const depth = new DepthTexture(SIZE, SIZE);
depth.compareFunction = LessEqualCompare;
depth.magFilter = depth.minFilter = LinearFilter;
const target = new RenderTarget(SIZE, SIZE, { depthTexture: depth });
const matrix = uniform(new Matrix4());
const camera = new OrthographicCamera(-REACH, REACH, REACH, -REACH, 1, 160);
camera.layers.set(CASTS);

/**
 * How much sun reaches p: 0..1. A soft-edged map near the runner, and `baked` further away.
 * The kernel is the 3x3 tent of bilinear taps from Castaño's "Shadow Mapping Summary".
 */
export const sunlight = Fn(([p, n, baked]: [Node<'vec3'>, Node<'vec3'>, Node<'float'>]) => {
	const slope = max(n.dot(world.sunDir), 0).oneMinus();
	const at = matrix.mul(vec4(p.add(n.mul(slope.mul(0.05).add(0.015))), 1)).xyz.toVar();
	const uv = at.xy.mul(vec2(0.5, -0.5)).add(0.5).toVar();
	const z = at.z.sub(0.0004);
	const texel = 1 / SIZE;
	const tap = (x: number, y: number) =>
		texture(depth, uv.add(vec2(x * texel, y * texel))).compare(z) as unknown as Node<'float'>;
	const near = tap(0, 0)
		.mul(4)
		.add(tap(-1.5, 0).mul(2), tap(1.5, 0).mul(2), tap(0, -1.5).mul(2), tap(0, 1.5).mul(2))
		.add(tap(-1.5, -1.5), tap(1.5, -1.5), tap(-1.5, 1.5), tap(1.5, 1.5))
		.div(16);
	const edge = at.xy.abs();
	const k = smoothstep(0.8, 0.98, max(edge.x, edge.y));
	return mix(near, float(baked), k);
});

/** WebGL measures depth from -1 to 1, but a depth map holds 0 to 1. */
const toMap = new Matrix4().makeScale(1, 1, 0.5).setPosition(0, 0, 0.5);

const depthOnly = new NodeMaterial();
depthOnly.fragmentNode = vec4(vec3(1), 1);
depthOnly.colorWrite = false;

const right = new Vector3();
const up = new Vector3();
const centre = new Vector3();

/** Draw the shadow map around a point. Snapped to whole texels, so edges do not crawl as the runner moves. */
export function drawShadows(renderer: WebGPURenderer, scene: Scene, around: Vector3, ahead: Vector3) {
	const sun = world.sunDir.value;
	right.crossVectors(sun, up.set(0, 1, 0)).normalize();
	up.crossVectors(right, sun).normalize();
	const texel = (2 * REACH) / SIZE;
	centre.copy(around).addScaledVector(ahead, REACH * 0.55);
	const x = Math.round(centre.dot(right) / texel) * texel;
	const y = Math.round(centre.dot(up) / texel) * texel;
	const z = centre.dot(sun);
	centre.set(0, 0, 0).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(sun, z);
	camera.position.copy(centre).addScaledVector(sun, 80);
	camera.up.copy(up);
	camera.lookAt(centre);
	camera.coordinateSystem = renderer.coordinateSystem;
	camera.updateProjectionMatrix();
	camera.updateMatrixWorld();
	matrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
	if (renderer.coordinateSystem === WebGLCoordinateSystem) matrix.value.premultiply(toMap);
	const before = scene.overrideMaterial;
	const background = scene.background;
	scene.overrideMaterial = depthOnly;
	scene.background = null;
	renderer.setRenderTarget(target);
	renderer.render(scene, camera);
	renderer.setRenderTarget(null);
	scene.overrideMaterial = before;
	scene.background = background;
}
