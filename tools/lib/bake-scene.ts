import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { LEVELS } from '../../src/levels/index.ts';
import { MOODS } from '../../src/levels/moods.ts';
import { LevelBuilder, type Prop } from '../../src/sim/builder.ts';
import { UP, Vector3, yawed } from '../../src/sim/math.ts';
import { type Layout, layoutLightmap } from '../../src/view/lightmap.ts';
import { Model } from './bake-model.ts';

/** What light meets in a level: boxes, the props on them, the sun and the clouds. */

export interface Box {
	pos: number[];
	/** Its x, y and z directions, one after the other. */
	axes: number[];
	half: [number, number, number];
	path: number;
	tower: boolean;
}

export interface Scene {
	boxes: Box[];
	models: Model[];
	/** Toward the sun. */
	sun: number[];
	/** Height of the clouds, which are as bright as the sky. */
	sea: number;
	layout: Layout;
	/** Changes whenever anything above does. */
	hash: string;
}

const file = readFileSync(new URL('../../public/models/kit.glb', import.meta.url));

interface Gltf {
	nodes: { name: string; mesh: number }[];
	meshes: { primitives: { attributes: { POSITION: number }; indices: number }[] }[];
	accessors: { bufferView: number; byteOffset?: number; count: number; componentType: number }[];
	bufferViews: { byteOffset?: number }[];
}

/** The corners of a model's triangles, from the kit. */
function corners(name: string): Vector3[] {
	const length = file.readUInt32LE(12);
	const kit = JSON.parse(file.toString('utf8', 20, 20 + length)) as Gltf;
	const node = kit.nodes.find(n => n.name === name);
	if (!node) throw new Error(`no model called ${name} in kit.glb`);
	const start = (index: number) => {
		const a = kit.accessors[index];
		return 28 + length + (kit.bufferViews[a.bufferView].byteOffset ?? 0) + (a.byteOffset ?? 0);
	};
	return kit.meshes[node.mesh].primitives.flatMap(({ attributes, indices }) => {
		const { count, componentType } = kit.accessors[indices];
		const wide = componentType === 5125;
		return Array.from({ length: count }, (_, i) => {
			const at = start(indices) + i * (wide ? 4 : 2);
			const p = start(attributes.POSITION) + (wide ? file.readUInt32LE(at) : file.readUInt16LE(at)) * 12;
			return new Vector3(file.readFloatLE(p), file.readFloatLE(p + 4), file.readFloatLE(p + 8));
		});
	});
}

const place = ({ name, pos, yaw }: Prop) => new Model(corners(name).flatMap(v => yawed(v, yaw).add(pos).toArray()));

export function openScene(level: number): Scene {
	const b = new LevelBuilder();
	LEVELS[level].build(b);
	const boxes = b.solids.map(({ body, path, tower }) => ({
		pos: body.pos.toArray(),
		axes: [body.ax, body.ay, body.az].flatMap(a => a.toArray()),
		half: body.half.toArray(),
		path,
		tower,
	}));
	const still: Prop[] = [...b.props, { name: 'monolith', pos: b.exit.pos, yaw: b.exit.yaw }];
	for (const t of b.things) if (t.kind === 'spring') still.push({ name: 'spring', pos: t.pos, yaw: t.yaw });
	const models = still.map(place);
	const { sun: at, cloudDepth } = MOODS[level];
	const sun = new Vector3(0, 0, -1)
		.applyAxisAngle(new Vector3(1, 0, 0), (at.elevation * Math.PI) / 180)
		.applyAxisAngle(UP, (-at.azimuth * Math.PI) / 180)
		.toArray();
	const sea = b.minY - cloudDepth;
	const layout = layoutLightmap(b.solids);
	const round = (_: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e4) : v);
	const all = [boxes, models.map(m => [...m.triangles]), sun, sea, layout];
	const hash = createHash('sha256').update(JSON.stringify(all, round)).digest('hex').slice(0, 16);
	return { boxes, models, sun, sea, layout, hash };
}
