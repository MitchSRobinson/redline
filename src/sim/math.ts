import { Quaternion, Vector3 } from 'three';

export { Quaternion, Vector3 };
export const TAU = Math.PI * 2;
export const UP: Readonly<Vector3> = new Vector3(0, 1, 0);

export const v3 = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (lo: number, hi: number, x: number) => {
	const t = clamp((x - lo) / (hi - lo), 0, 1);
	return t * t * (3 - 2 * t);
};
export const moveToward = (x: number, to: number, by: number) =>
	Math.abs(to - x) <= by ? to : x + Math.sign(to - x) * by;
/** x modulo m, never negative. */
export const mod = (x: number, m: number) => ((x % m) + m) % m;
/** How far to go toward a target this frame, for a rate of `k` per second at any frame rate. */
export const ease = (k: number, dt: number) => 1 - Math.exp(-k * dt);
export const wrapAngle = (a: number) => mod(a + Math.PI, TAU) - Math.PI;
export const lerpAngle = (a: number, b: number, t: number) => a + wrapAngle(b - a) * t;
export const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
export const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

/** A copy of v without its height. */
export const flat = (v: Vector3) => new Vector3(v.x, 0, v.z);
export const flatLength = (v: Vector3) => Math.hypot(v.x, v.z);
export const flatDistance = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);
export const cross = (a: Vector3, b: Vector3) => new Vector3().crossVectors(a, b);
/** a + b * k */
export const along = (a: Vector3, b: Vector3, k: number) => a.clone().addScaledVector(b, k);

/** Turn a flat unit vector toward another by share t of the angle between them. */
export function turnToward(d: Vector3, to: Vector3, t: number): Vector3 {
	const angle = Math.atan2(d.z * to.x - d.x * to.z, d.x * to.x + d.z * to.z) * t;
	const c = Math.cos(angle);
	const s = Math.sin(angle);
	return new Vector3(d.x * c + d.z * s, 0, d.z * c - d.x * s);
}

/** Rotate v about the vertical by yaw, counterclockwise seen from above. Forward (-Z) at yaw 0. */
export function yawed(v: Vector3, yaw: number): Vector3 {
	const c = Math.cos(yaw);
	const s = Math.sin(yaw);
	return new Vector3(v.x * c + v.z * s, v.y, v.z * c - v.x * s);
}

/** A repeatable random number generator, 0..1. Same seed, same sequence. */
export function seeded(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
