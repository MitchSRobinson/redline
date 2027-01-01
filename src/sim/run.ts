import { Vector3, atan2, clamp, hypot, lerp, lerpAngle, v3 } from './math.ts';
import { type Player, ROLL_TIME, State } from './player.ts';

/** Numbers per sample. Ghosts and best runs are stored like this, so changing it makes them unreadable. */
export const FLOATS = 10;
export const SAMPLE_HZ = 30;

/** One moment of a run. */
export interface Pose {
	pos: Vector3;
	yaw: number;
	pitch: number;
	state: State;
	rolling: boolean;
	/** Radians, two steps per turn. */
	stride: number;
	speed: number;
	/** Vertical speed. */
	vy: number;
	/** Depends on the state: side of the wall, angle on the bar, or progress through a roll. */
	aux: number;
}

export const newPose = (): Pose => ({
	pos: v3(),
	yaw: 0,
	pitch: 0,
	state: State.GROUND,
	rolling: false,
	stride: 0,
	speed: 0,
	vy: 0,
	aux: 0,
});

/**
 * The runner right now, as FLOATS numbers in the order of Pose. The state is +0.5 while rolling, and +0.25 after an odd
 * number of jumps, which is what Flip pieces go by.
 */
export function sample(p: Player, jumps: number): number[] {
	let aux = 0;
	if (p.state === State.WALL) aux = p.wallSide();
	else if (p.state === State.SWING) aux = p.barAngle;
	else if (p.rolling > 0) aux = 1 - p.rolling / ROLL_TIME;
	const yaw = p.speed > 3 ? atan2(-p.velocity.x, -p.velocity.z) : p.yaw;
	// whoever has fallen hangs in the air until they stand again
	const doing = p.state === State.FROZEN ? State.AIR : p.state;
	const state = doing + (p.rolling > 0 ? 0.5 : 0) + (jumps % 2) * 0.25;
	return [p.pos.x, p.pos.y, p.pos.z, yaw, p.pitch, state, p.stride, p.speed, p.velocity.y, aux];
}

/** A recorded run: the echo, the hunter's trail, a replay. */
export class Run {
	/** FLOATS numbers per sample. May still be growing. */
	data: ArrayLike<number>;
	/** World time at each sample. A run that was stored has none. */
	private readonly world: ArrayLike<number> | null;

	constructor(data: ArrayLike<number> = [], world: ArrayLike<number> | null = null) {
		this.data = data;
		this.world = world;
	}

	get count(): number {
		return Math.floor(this.data.length / FLOATS);
	}

	/** Seconds. */
	get length(): number {
		return Math.max(this.count - 1, 0) / SAMPLE_HZ;
	}

	/**
	 * When the run comes closest to a point, looking no further than `until`. If it was there more than once, as after a
	 * fall, the last time counts: that is the attempt which went on.
	 */
	timeNearest(to: Vector3, until = Infinity): number {
		let closest = Infinity;
		let at = 0;
		for (let i = 0; i < this.count && i / SAMPLE_HZ <= until; i++) {
			const k = i * FLOATS;
			const d = hypot(this.data[k] - to.x, this.data[k + 1] - to.y, this.data[k + 2] - to.z);
			if (d < closest + 0.01) {
				closest = Math.min(closest, d);
				at = i;
			}
		}
		return at / SAMPLE_HZ;
	}

	/** 1 if the runner had jumped an odd number of times at sample i, else 0. */
	parityAt(i: number): 0 | 1 {
		return this.data[i * FLOATS + 5] % 0.5 > 0.1 ? 1 : 0;
	}

	/** Was the runner put back at a checkpoint just before sample i? */
	brokenAt(i: number): boolean {
		const { data } = this;
		const [a, b] = [(i - 1) * FLOATS, i * FLOATS];
		return hypot(data[b] - data[a], data[b + 1] - data[a + 1], data[b + 2] - data[a + 2]) > 3;
	}

	private frame(time: number): [number, number, number] {
		const f = clamp(time * SAMPLE_HZ, 0, Math.max(this.count - 1.001, 0));
		const i = Math.floor(f);
		const j = Math.min(i + 1, this.count - 1);
		// nobody runs from where they fell back to the checkpoint
		return [i * FLOATS, j * FLOATS, this.brokenAt(j) ? 0 : f - i];
	}

	posAt(time: number, out = v3()): Vector3 {
		if (!this.count) return out.set(0, 0, 0);
		const d = this.data;
		const [i, j, k] = this.frame(time);
		return out.set(lerp(d[i], d[j], k), lerp(d[i + 1], d[j + 1], k), lerp(d[i + 2], d[j + 2], k));
	}

	/** World time then, if it is known. */
	worldAt(time: number): number | null {
		if (!this.world) return null;
		const [i, j, k] = this.frame(time);
		return lerp(this.world[i / FLOATS], this.world[j / FLOATS], k);
	}

	/** Was the runner down after a fall? The world waits then. */
	downAt(time: number): boolean {
		const d = this.data;
		const [i] = this.frame(time);
		return Math.floor(d[i + 5]) === State.AIR && d[i + 7] === 0 && d[i + 8] === 0;
	}

	/** How fast the runner moved, as the world clock counts it. */
	paceAt(time: number): number {
		const d = this.data;
		const [i, j, k] = this.frame(time);
		const speed = lerp(d[i + 7], d[j + 7], k);
		return Math.floor(d[i + 5]) === State.SCRIPT ? Math.max(speed, 7) : hypot(speed, lerp(d[i + 8], d[j + 8], k));
	}

	/** Everything about the runner `time` seconds in. False if there is nothing recorded. */
	poseAt(time: number, out: Pose): boolean {
		if (this.count < 2) return false;
		const d = this.data;
		const [i, j, k] = this.frame(time);
		this.posAt(time, out.pos);
		out.yaw = lerpAngle(d[i + 3], d[j + 3], k);
		out.pitch = lerp(d[i + 4], d[j + 4], k);
		out.state = Math.floor(d[i + 5]) as State;
		out.rolling = d[i + 5] % 1 > 0.25;
		out.stride = lerp(d[i + 6], d[j + 6], k);
		out.speed = lerp(d[i + 7], d[j + 7], k);
		out.vy = lerp(d[i + 8], d[j + 8], k);
		out.aux = d[i + 5] === d[j + 5] ? lerp(d[i + 9], d[j + 9], k) : d[i + 9];
		return true;
	}
}
