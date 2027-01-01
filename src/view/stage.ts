import {
	ColorManagement,
	type Mesh,
	type Object3D,
	PerspectiveCamera,
	Scene,
	type Texture,
	WebGPURenderer,
} from 'three/webgpu';
import { type Work, work } from '../game/work.ts';
import { Vector3 } from '../sim/math.ts';
import { Post, lens, showAll } from './post.ts';
import { CASTS, drawShadows } from './shadow.ts';
import { buildClouds, buildSky } from './sky.ts';

/** Let the canvas show Display P3 colours. False if it cannot. */
function widen(renderer: WebGPURenderer): boolean {
	const { context } = renderer.backend as unknown as { context?: GPUCanvasContext };
	const now = context?.getConfiguration?.();
	if (context && now) {
		context.configure({ ...now, colorSpace: 'display-p3' });
		return true;
	}
	const gl = (renderer.domElement as HTMLCanvasElement).getContext('webgl2');
	if (!gl || !('drawingBufferColorSpace' in gl)) return false;
	gl.drawingBufferColorSpace = 'display-p3';
	return true;
}

/** The canvas, the camera, and what is always in view: sky and clouds. */
export class Stage {
	readonly renderer: WebGPURenderer;
	readonly scene = new Scene();
	readonly camera = new PerspectiveCamera(72, 1, 0.04, 1200);
	readonly post: Post;
	/** The canvas does not show what was drawn last: it was resized since, or put aside by the browser. */
	stale = true;
	private readonly ahead = new Vector3();
	/** Materials whose shaders have been made. */
	private readonly made = new WeakSet<object>();

	private constructor(renderer: WebGPURenderer) {
		this.renderer = renderer;
		this.post = new Post(renderer);
		this.scene.add(buildSky(), buildClouds());
	}

	/**
	 * `onLost` is called if the graphics card lets go of the page: after a fault in its driver, or on a phone that needs
	 * the memory. Nothing can be drawn after that.
	 */
	static async open(canvas: HTMLCanvasElement, forceWebGL = false, onLost = () => {}): Promise<Stage> {
		const renderer = new WebGPURenderer({ canvas, antialias: false, forceWebGL, powerPreference: 'high-performance' });
		renderer.outputColorSpace = ColorManagement.workingColorSpace;
		const { onDeviceLost } = renderer;
		renderer.onDeviceLost = info => {
			onDeviceLost.call(renderer, info);
			renderer.setAnimationLoop(null);
			onLost();
		};
		await renderer.init();
		if (matchMedia('(color-gamut: p3)').matches && widen(renderer)) lens.wide.value = 1;
		return new Stage(renderer);
	}

	resize(width: number, height: number, scale: number) {
		this.renderer.setPixelRatio(scale);
		this.renderer.setSize(width, height, false);
		this.camera.aspect = width / height;
		this.camera.updateProjectionMatrix();
		this.stale = true;
	}

	/**
	 * Compile the shaders of things, in the scene or not yet, so that nothing stutters when it first appears. Pictures can
	 * go on being drawn meanwhile. Stops if they are not `wanted` any more, and then they can be disposed of.
	 */
	async warm(things: readonly Object3D[], wanted = () => true) {
		const meshes: Mesh[] = [];
		for (const thing of things) {
			thing.updateMatrixWorld();
			thing.traverse(o => void ((o as Mesh).isMesh && meshes.push(o as Mesh)));
		}
		const ready: Promise<unknown>[] = [];
		const { post, scene, camera, made } = this;
		// putting a shader together cannot be cut up, and takes this long or longer
		const needs = ({ material }: Mesh) => (made.has(material) ? 0 : 5);
		const colours = function* (): Work<void> {
			for (const mesh of meshes) {
				yield needs(mesh);
				ready.push(post.warm(mesh, scene, camera));
			}
		};
		const shadow = (mesh: Mesh) => this.warmShadow(mesh);
		const shadows = function* (): Work<void> {
			for (const mesh of meshes) {
				if (!mesh.layers.isEnabled(CASTS)) continue;
				yield needs(mesh);
				shadow(mesh);
			}
			for (const { material } of meshes) made.add(material);
		};
		await work(colours(), wanted);
		await Promise.all(ready);
		// not before: WebGL waits for the shader of a shadow, and for every other one it has been given by then
		await work(shadows(), wanted);
	}

	/**
	 * The same for its shadow. That can only be compiled by drawing it, so the map gets drawn with nothing else in the
	 * scene. The next picture draws it again.
	 */
	private warmShadow(mesh: Object3D) {
		const { scene } = this;
		const { children } = scene;
		scene.children = [mesh];
		showAll(mesh, () => drawShadows(this.renderer, scene, scene.position, this.ahead));
		scene.children = children;
	}

	/** Hand a texture to the graphics card before it is first seen. */
	upload(texture: Texture) {
		this.renderer.initTexture(texture);
	}

	/** Draw everything once, out of sight, even what is hidden, so that all of it is on the graphics card. */
	rehearse(runner: Vector3) {
		showAll(this.scene, () => {
			drawShadows(this.renderer, this.scene, runner, this.ahead);
			this.post.draw(this.scene, this.camera);
		});
	}

	render(runner: Vector3) {
		this.camera.updateMatrixWorld();
		this.camera.getWorldDirection(this.ahead).setY(0).normalize();
		drawShadows(this.renderer, this.scene, runner, this.ahead);
		this.post.render(this.scene, this.camera);
		this.stale = false;
	}
}
