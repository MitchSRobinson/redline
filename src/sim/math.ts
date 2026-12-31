import { Quaternion, Vector3 } from 'three';

// --- the same answer everywhere -------------------------------------------------
// A run is judged by playing its tape again on another machine, so the simulation must come out the same to the last
// bit. Browsers only agree on + - * / and square roots: their Math.sin() and the like differ in the last digits. So
// src/sim and src/levels use these instead, and tools/check fails if they do not.

const HALF_PI = 1.5707963267948966;
// pi / 2 in two parts, so that taking off many turns loses nothing
const HALF_PI_HIGH = 1.5707963267341256;
const HALF_PI_LOW = 6.077100506506192e-11;

const sine = (x: number) => {
	const z = x * x;
	return (
		x +
		x *
			z *
			(-1 / 6 +
				z *
					(1 / 120 +
						z * (-1 / 5040 + z * (1 / 362880 + z * (-1 / 39916800 + z * (1 / 6227020800 - z / 1307674368000))))))
	);
};
const cosine = (x: number) => {
	const z = x * x;
	return (
		1 -
		z / 2 +
		z *
			z *
			(1 / 24 +
				z *
					(-1 / 720 +
						z * (1 / 40320 + z * (-1 / 3628800 + z * (1 / 479001600 + z * (-1 / 87178291200 + z / 20922789888000))))))
	);
};

/** x radians as a quarter turn, 0..3, and what is left of it, within 45 degrees. */
const quarter = (x: number): [number, number] => {
	const k = Math.round(x / HALF_PI);
	return [((k % 4) + 4) % 4, x - k * HALF_PI_HIGH - k * HALF_PI_LOW];
};

export function sin(x: number): number {
	const [q, r] = quarter(x);
	return q === 0 ? sine(r) : q === 1 ? cosine(r) : q === 2 ? -sine(r) : -cosine(r);
}

export function cos(x: number): number {
	const [q, r] = quarter(x);
	return q === 0 ? cosine(r) : q === 1 ? -sine(r) : q === 2 ? -cosine(r) : sine(r);
}

const TAN_PI_8 = 0.41421356237309503;

/** For 0 <= x <= 1. */
function arctangent(x: number): number {
	// halve the angle twice, which leaves little for the series
	let from = 0;
	if (x > TAN_PI_8) {
		x = (x - 1) / (x + 1);
		from = HALF_PI / 2;
	}
	x /= 1 + Math.sqrt(1 + x * x);
	const z = x * x;
	let sum = 0;
	for (let k = 21; k >= 1; k -= 2) sum = 1 / k - z * sum;
	return from + 2 * x * sum;
}

export function atan2(y: number, x: number): number {
	const [ax, ay] = [Math.abs(x), Math.abs(y)];
	if (ax === 0 && ay === 0) return 0;
	let a = ay <= ax ? arctangent(ay / ax) : HALF_PI - arctangent(ax / ay);
	if (x < 0) a = Math.PI - a;
	return y < 0 ? -a : a;
}

export const acos = (x: number) => atan2(Math.sqrt(Math.max(0, 1 - x * x)), x);

const LN2 = 0.6931471805599453;

export function exp(x: number): number {
	const k = Math.round(x / LN2);
	if (k < -1000) return 0;
	const r = x - k * LN2;
	let sum = 1;
	for (let i = 14; i >= 1; i--) sum = 1 + (r * sum) / i;
	const by = k < 0 ? 0.5 : 2;
	for (let i = Math.abs(k); i > 0; i--) sum *= by;
	return sum;
}

/** x to the power of p, for x >= 0. */
export function pow(x: number, p: number): number {
	if (x <= 0) return p === 0 ? 1 : 0;
	let k = 0;
	for (; x > 1.4142135623730951; x /= 2) k++;
	for (; x < 0.7071067811865476; x *= 2) k--;
	const s = (x - 1) / (x + 1);
	const z = s * s;
	let sum = 0;
	for (let i = 23; i >= 1; i -= 2) sum = 1 / i + z * sum;
	return exp(p * (k * LN2 + 2 * s * sum));
}

export const hypot = (x: number, y: number, z = 0) => Math.sqrt(x * x + y * y + z * z);

/** A turn of `angle` about a unit vector. */
export function turned(axis: Readonly<Vector3>, angle: number): Quaternion {
	const s = sin(angle / 2);
	return new Quaternion(axis.x * s, axis.y * s, axis.z * s, cos(angle / 2));
}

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
export const ease = (k: number, dt: number) => 1 - exp(-k * dt);
export const wrapAngle = (a: number) => mod(a + Math.PI, TAU) - Math.PI;
export const lerpAngle = (a: number, b: number, t: number) => a + wrapAngle(b - a) * t;
export const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
export const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

/** A copy of v without its height. */
export const flat = (v: Vector3) => new Vector3(v.x, 0, v.z);
export const flatLength = (v: Vector3) => hypot(v.x, v.z);
export const flatDistance = (a: Vector3, b: Vector3) => hypot(a.x - b.x, a.z - b.z);
export const cross = (a: Vector3, b: Vector3) => new Vector3().crossVectors(a, b);
/** a + b * k */
export const along = (a: Vector3, b: Vector3, k: number) => a.clone().addScaledVector(b, k);

/** Turn a flat unit vector toward another by share t of the angle between them. */
export function turnToward(d: Vector3, to: Vector3, t: number): Vector3 {
	const angle = atan2(d.z * to.x - d.x * to.z, d.x * to.x + d.z * to.z) * t;
	const c = cos(angle);
	const s = sin(angle);
	return new Vector3(d.x * c + d.z * s, 0, d.z * c - d.x * s);
}

/** Rotate v about the vertical by yaw, counterclockwise seen from above. Forward (-Z) at yaw 0. */
export function yawed(v: Vector3, yaw: number): Vector3 {
	const c = cos(yaw);
	const s = sin(yaw);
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
