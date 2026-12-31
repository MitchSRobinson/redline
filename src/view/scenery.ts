import { type EventDispatcher, Group, type Material, type Mesh, type Texture } from 'three/webgpu';
import { levelId } from '../levels/index.ts';
import type { Level } from '../sim/level.ts';
import { Air } from './air.ts';
import { buildBlocks, openLight } from './blocks.ts';
import { buildCity } from './city.ts';
import type { Frame } from './frame.ts';
import { Panes } from './glass.ts';
import type { Kit } from './kit.ts';
import { loadLight } from './light.ts';
import { Props } from './props.ts';
import { Things } from './things.ts';

/**
 * The light of the levels used last, newest at the end. Each takes up to 8 MB, so only a few are kept: what a series run
 * needs at once is its first level, this one, and the next two.
 */
const lights = new Map<number, Promise<Texture>>();
const KEPT = 4;
/** Each level has a city of its own, whatever its number. */
const seedOf = (index: number) => [...levelId(index)].reduce((n, c) => Math.imul(n, 31) + c.charCodeAt(0), 7) >>> 0;
/** The level in the scene. Its light stays. */
let shown = -1;

/** Everything seen of one level: its blocks with their baked light, its pieces, and the city around it. */
export class Scenery extends Group {
	readonly index: number;
	private readonly things: Things;
	private readonly panes: Panes;
	private readonly air: Air;
	private readonly props: Props;
	private readonly blocks: Group;
	private readonly city: Group;

	constructor(index: number, level: Level, kit: Kit, light: Texture) {
		super();
		this.index = index;
		this.things = new Things(level, kit);
		this.panes = new Panes(level);
		this.air = new Air(level);
		this.props = new Props(level, kit);
		this.blocks = buildBlocks(level.solids, light);
		this.city = buildCity(level, seedOf(index));
		this.add(this.blocks, this.city, this.air, this.props, this.things, this.panes.object);
		// built out of sight, and maybe never shown
		this.addEventListener('added', () => {
			shown = index;
			this.props.show();
		});
	}

	/** The baked light of a level. Asking early makes loading instant. */
	static light(index: number): Promise<Texture> {
		const known = lights.get(index);
		const light =
			known ??
			loadLight(index).catch(e => {
				// still playable, only plainer; the next visit asks again
				console.warn(`no baked light for level ${index + 1}:`, e);
				lights.delete(index);
				return openLight();
			});
		lights.delete(index);
		lights.set(index, light);
		for (const [old, texture] of lights) {
			if (lights.size <= KEPT) break;
			if (old === shown) continue;
			lights.delete(old);
			void texture.then(t => t.dispose());
		}
		return light;
	}

	update(f: Frame) {
		this.things.update(f);
		this.panes.update(f);
		this.air.update(f);
	}

	dispose() {
		this.things.dispose();
		this.panes.dispose();
		this.props.dispose();
		for (const group of [this.blocks, this.city, this.air])
			for (const mesh of group.children as Mesh[]) mesh.geometry.dispose();
		// only the blocks have materials of their own, with their light in them; the rest shares them with other levels
		for (const mesh of this.blocks.children as Mesh[]) (mesh.material as Material).dispose();
		// three keeps a drawn mesh for as long as its material lives, unless it hears that the mesh is gone
		this.traverse(o => (o as unknown as EventDispatcher<{ dispose: object }>).dispatchEvent({ type: 'dispose' }));
	}
}
