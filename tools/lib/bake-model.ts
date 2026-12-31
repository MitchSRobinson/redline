/** A small model as a tree of triangles, so that a ray finds what it meets in a few steps. */

/** Triangles in a leaf, at most. */
const LEAF = 3;

/** Where a ray meets the triangle whose nine numbers start at i: the distance, or infinity. */
function meet(t: Float64Array, i: number, o: readonly number[], d: readonly number[]): number {
	const ax = t[i + 3] - t[i];
	const ay = t[i + 4] - t[i + 1];
	const az = t[i + 5] - t[i + 2];
	const bx = t[i + 6] - t[i];
	const by = t[i + 7] - t[i + 1];
	const bz = t[i + 8] - t[i + 2];
	const px = d[1] * bz - d[2] * by;
	const py = d[2] * bx - d[0] * bz;
	const pz = d[0] * by - d[1] * bx;
	const det = ax * px + ay * py + az * pz;
	if (Math.abs(det) < 1e-12) return Infinity;
	const sx = o[0] - t[i];
	const sy = o[1] - t[i + 1];
	const sz = o[2] - t[i + 2];
	const u = (sx * px + sy * py + sz * pz) / det;
	if (u < 0 || u > 1) return Infinity;
	const qx = sy * az - sz * ay;
	const qy = sz * ax - sx * az;
	const qz = sx * ay - sy * ax;
	const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
	if (v < 0 || u + v > 1) return Infinity;
	const at = (bx * qx + by * qy + bz * qz) / det;
	return at > 0 ? at : Infinity;
}

export class Model {
	readonly triangles: Float64Array;
	/** The ball that holds it. */
	readonly centre: readonly number[];
	readonly radius: number;
	/** Per node, its box: lowest x, y, z, highest x, y, z. */
	private readonly bounds: number[] = [];
	/** Per node, its first triangle and how many, or for a branch its second child and 0. The first child is next. */
	private readonly links: number[] = [];
	private readonly stack = new Int32Array(64);

	/** `corners` has nine numbers per triangle. */
	constructor(corners: readonly number[]) {
		const all = Array.from({ length: corners.length / 9 }, (_, i) => corners.slice(i * 9, i * 9 + 9));
		const order: number[][] = [];
		this.split(all, order);
		this.triangles = new Float64Array(order.flat());
		const b = this.bounds;
		this.centre = [0, 1, 2].map(k => (b[k] + b[k + 3]) / 2);
		this.radius = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2;
	}

	private split(list: number[][], order: number[][]) {
		const node = this.links.length / 2;
		const side = (k: number, pick: (...n: number[]) => number) =>
			list.reduce((a, t) => pick(a, t[k], t[k + 3], t[k + 6]), list[0][k]);
		const box = [0, 1, 2, 3, 4, 5].map(k => side(k % 3, k < 3 ? Math.min : Math.max));
		this.bounds.push(...box);
		this.links.push(order.length, list.length);
		if (list.length <= LEAF) {
			order.push(...list);
			return;
		}
		const size = [0, 1, 2].map(k => box[k + 3] - box[k]);
		const long = size.indexOf(Math.max(...size));
		const middle = (t: number[]) => t[long] + t[long + 3] + t[long + 6];
		const sorted = [...list].sort((a, b) => middle(a) - middle(b));
		const half = sorted.length >> 1;
		this.split(sorted.slice(0, half), order);
		this.links[node * 2] = this.links.length / 2;
		this.links[node * 2 + 1] = 0;
		this.split(sorted.slice(half), order);
	}

	/** How far along d from o the first triangle is, if nearer than `limit`; otherwise infinity. */
	distance(o: readonly number[], d: readonly number[], limit: number): number {
		const { bounds: b, links, stack } = this;
		let best = Infinity;
		let top = 1;
		stack[0] = 0;
		while (top) {
			const node = stack[--top];
			let enter = 0;
			let leave = Math.min(limit, best);
			for (let k = 0, i = node * 6; k < 3; k++, i++) {
				const s = 1 / d[k];
				const near = (b[i] - o[k]) * s;
				const far = (b[i + 3] - o[k]) * s;
				enter = Math.max(enter, Math.min(near, far));
				leave = Math.min(leave, Math.max(near, far));
			}
			if (!(enter <= leave)) continue;
			const first = links[node * 2];
			const count = links[node * 2 + 1];
			if (!count) {
				stack[top++] = first;
				stack[top++] = node + 1;
			}
			for (let i = first; i < first + count; i++) best = Math.min(best, meet(this.triangles, i * 9, o, d));
		}
		return best < limit ? best : Infinity;
	}
}
