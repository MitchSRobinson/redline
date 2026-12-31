import { parentPort } from 'node:worker_threads';
import { openScene } from './bake-scene.ts';
import { Light, bakeFace } from './bake-trace.ts';

/** One thread of tools/bake. First a level's light is solved in coarse cells, then its texels are done in parts. */

export interface Job {
	level: number;
	/** The solved cells, and which rows of every face to bake: each `parts`th from `part`. Left out, it solves. */
	bake?: { cells: Float32Array; part: number; parts: number };
}

/** Directions looked in from each texel, and from each cell. */
const RAYS = 1024;
const CELL_RAYS = 256;
const BOUNCES = 4;

parentPort!.on('message', ({ level, bake }: Job) => {
	const scene = openScene(level);
	const light = new Light(scene, bake?.cells);
	if (!bake) {
		light.solve(CELL_RAYS, BOUNCES);
		parentPort!.postMessage(light.cells);
		return;
	}
	const { part, parts } = bake;
	parentPort!.postMessage(scene.layout.faces.map((f, i) => bakeFace(scene, light, f, RAYS, (part + i) % parts, parts)));
});
