import { BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from 'three/webgpu';
import { clamp, lerp } from '../sim/math.ts';
import { type Kit, PAINTS, type Paint, type Piece, merge } from './kit.ts';

/**
 * Arms and legs that bend at the right place. The limbs are posed in a space of your choice (a chest, or a whole
 * figure) and written as world matrices into the `parts` of a Puppet.
 */

const UPPER_ARM = 0.3;
const FOREARM = 0.27;
const THIGH = 0.46;
const SHIN = 0.46;
/** Finger joints per hand: four fingers of three, and a thumb of two. */
const JOINTS = 14;

/** The models an Arm drives, in the order it expects them. */
export const ARM_PARTS: readonly string[] = [
	'upper_arm',
	'forearm',
	'palm',
	...Array.from({ length: JOINTS }, () => 'finger'),
];
/** The models a Leg drives, in the order it expects them. */
export const LEG_PARTS: readonly string[] = ['thigh', 'shin', 'foot'];

const BACK = new Vector3(0, 0, 1);
const RIGHT = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);
const dir = new Vector3();
const side = new Vector3();
const xAxis = new Vector3();
const yAxis = new Vector3();
const zAxis = new Vector3();
const joint = new Vector3();
const end = new Vector3();
const local = new Matrix4();
const turn = new Matrix4();

/**
 * Two bones of length a and b from `root` toward `target`, bending toward `pole`. Fills in `mid`, where they meet, and
 * `tip`, which is the target unless that is out of reach.
 */
export function solve(root: Vector3, target: Vector3, pole: Vector3, a: number, b: number, mid: Vector3, tip: Vector3) {
	dir.subVectors(target, root);
	const reach = dir.length();
	const length = clamp(reach, 0.06, (a + b) * 0.998);
	if (reach > 0.001) dir.divideScalar(reach);
	else dir.set(0, -1, 0);
	const x = (a * a - b * b + length * length) / (2 * length);
	const h = Math.sqrt(Math.max(a * a - x * x, 0));
	side.copy(pole).addScaledVector(dir, -pole.dot(dir));
	if (side.lengthSq() > 1e-6) side.normalize();
	else side.copy(BACK);
	mid.copy(root).addScaledVector(dir, x).addScaledVector(side, h);
	tip.copy(root).addScaledVector(dir, length);
}

/** Place a part at `at` with its -y along the way to `to`, and its +z as near `hint` as that allows. */
export function aim(out: Matrix4, at: Vector3, to: Vector3, hint: Vector3): Matrix4 {
	yAxis.subVectors(at, to).normalize();
	zAxis.copy(hint).addScaledVector(yAxis, -hint.dot(yAxis));
	if (zAxis.lengthSq() < 1e-6) zAxis.crossVectors(yAxis, RIGHT);
	zAxis.normalize();
	xAxis.crossVectors(yAxis, zAxis);
	return out.makeBasis(xAxis, yAxis, zAxis).setPosition(at);
}

/** From the index to the little finger: how thick and long it is, and where it leaves the palm. */
const FINGERS = [
	{ thick: 1, long: 1, root: -0.094 },
	{ thick: 1.02, long: 1.1, root: -0.098 },
	{ thick: 1, long: 1.02, root: -0.095 },
	{ thick: 0.88, long: 0.82, root: -0.087 },
];

/** A palm and five fingers. The palm looks along its +z, the fingers point along -y. */
export class Hand {
	private readonly palm: Matrix4;
	private readonly fingers: Matrix4[];
	private readonly side: number;

	/** `side` is 1 for a right hand, -1 for a left one. `first` is the index of its palm in `parts`. */
	constructor(parts: Matrix4[], first: number, side: number) {
		this.palm = parts[first];
		this.fingers = parts.slice(first + 1, first + 1 + JOINTS);
		this.side = side;
	}

	/** `at` is in `space`. `curl` goes from 0, flat, to 1, a fist. `spread` 0..1 fans the fingers out. */
	apply(space: Matrix4, at: Matrix4, curl: number, spread: number) {
		const { palm, fingers, side } = this;
		palm.multiplyMatrices(space, at);
		for (let i = 0; i < 4; i++) {
			const { thick, long, root } = FINGERS[side > 0 ? i : 3 - i];
			const k = curl * (1 + 0.1 * (side > 0 ? i : 3 - i) * (1 - curl));
			const first = fingers[i * 3];
			const second = fingers[i * 3 + 1];
			bend(first, palm, -0.034 + i * 0.0225, root, 0, -k * 1.45, (i - 1.5) * 0.16 * spread, thick, long);
			bend(second, first, 0, -0.04, 0, -k * 1.75, 0, 0.93, 0.84);
			bend(fingers[i * 3 + 2], second, 0, -0.04, 0, -k * 1.15, 0, 0.93, 0.84);
		}
		const out = -side * lerp(0.95, 0.35, curl);
		bend(fingers[12], palm, -side * 0.04, -0.028, 0.004, -0.25 - curl * 0.75, out, 1.2, 1);
		bend(fingers[13], fingers[12], 0, -0.04, 0, -curl * 0.9, 0, 1, 1);
	}
}

/** One finger joint, hinged on `parent` at x, y, z and turned about its x and z axes. */
function bend(
	out: Matrix4,
	parent: Matrix4,
	x: number,
	y: number,
	z: number,
	pitch: number,
	fan: number,
	thick: number,
	long: number,
) {
	turn.makeRotationX(pitch);
	if (fan) turn.multiply(local.makeRotationZ(fan));
	out.multiplyMatrices(parent, turn.scale(joint.set(thick, long, thick)).setPosition(x, y, z));
}

/** An arm whose hand moves to where it is asked to. Everything is relative to the space given to apply(). */
export class Arm {
	/** Where the wrist is. */
	readonly pos = new Vector3();
	/** Where the fingers point. */
	readonly fingers = new Vector3(0, 0, -1);
	/** Where the palm looks. */
	readonly palm = new Vector3(0, -1, 0);
	curl = 0.5;
	spread = 0;
	private readonly upper: Matrix4;
	private readonly fore: Matrix4;
	private readonly hand: Hand;

	/** Drives the ARM_PARTS of a Puppet that start at index `first`. `side` is 1 for right, -1 for left. */
	constructor(parts: Matrix4[], first: number, side: number) {
		this.upper = parts[first];
		this.fore = parts[first + 1];
		this.hand = new Hand(parts, first + 2, side);
		this.pos.set(side * 0.25, -0.6, -0.1);
	}

	/** Move share k of the way to a pose. */
	blend(pos: Vector3, fingers: Vector3, palm: Vector3, curl: number, spread: number, k: number) {
		this.pos.lerp(pos, k);
		this.fingers.lerp(fingers, k);
		this.palm.lerp(palm, k);
		this.curl = lerp(this.curl, curl, k);
		this.spread = lerp(this.spread, spread, k);
	}

	/** Write the matrices. The elbow bends toward `pole`. */
	apply(space: Matrix4, shoulder: Vector3, pole: Vector3) {
		solve(shoulder, this.pos, pole, UPPER_ARM, FOREARM, joint, end);
		this.upper.multiplyMatrices(space, aim(local, shoulder, joint, this.palm));
		this.fore.multiplyMatrices(space, aim(local, joint, end, this.palm));
		joint.copy(end).add(this.fingers);
		aim(wrist, end, joint, this.palm);
		this.hand.apply(space, wrist, this.curl, this.spread);
	}
}
const wrist = new Matrix4();

/** A leg whose ankle moves to where it is asked to. Everything is relative to the space given to apply(). */
export class Leg {
	/** Where the ankle is. */
	readonly pos = new Vector3(0, -0.88, 0);
	/** Where the toes point. */
	readonly toe = new Vector3(0, 0, -1);
	private readonly thigh: Matrix4;
	private readonly shin: Matrix4;
	private readonly foot: Matrix4;

	/** Drives the LEG_PARTS of a Puppet that start at index `first`. */
	constructor(parts: Matrix4[], first: number) {
		this.thigh = parts[first];
		this.shin = parts[first + 1];
		this.foot = parts[first + 2];
	}

	/** Move share k of the way to a pose. */
	blend(pos: Vector3, toe: Vector3, k: number) {
		this.pos.lerp(pos, k);
		this.toe.lerp(toe, k);
	}

	/** Write the matrices. The knee bends toward `forward`. */
	apply(space: Matrix4, hip: Vector3, forward: Vector3) {
		solve(hip, this.pos, forward, THIGH, SHIN, joint, end);
		this.thigh.multiplyMatrices(space, aim(local, hip, joint, forward));
		this.shin.multiplyMatrices(space, aim(local, joint, end, forward));
		// the sole lies between flat on the ground and square to the shin
		zAxis.copy(this.toe).normalize();
		yAxis.subVectors(joint, end).normalize().lerp(UP, 0.5);
		yAxis.addScaledVector(zAxis, -yAxis.dot(zAxis)).normalize();
		xAxis.crossVectors(yAxis, zAxis);
		this.foot.multiplyMatrices(space, local.makeBasis(xAxis, yAxis, zAxis).setPosition(end));
	}
}

/**
 * Where a running foot is, from the hip. `phase` 0: pushing off behind. 0..PI: lifted, swinging forward (-z).
 * PI: touching down in front. PI..2 PI: planted, passing back under the body.
 */
export function footPath(out: Vector3, phase: number, reach: number, lift: number): Vector3 {
	const up = Math.max(Math.sin(phase), 0);
	const c = Math.cos(phase);
	return out.set(0, -0.87 + up * lift + Math.max(c, 0) * up * lift * 0.6, c * reach);
}

// --- close-up models -----------------------------------------------------------

/** One ring of a lofted shape: how far along y, half its width in x and z, and how far its middle is off the axis. */
type Ring = readonly [y: number, x: number, z: number, cx?: number, cz?: number];

/** A faceted skin over a row of rings, closed at both ends. `square` goes from 2, round, upward to boxy. */
function loft(paint: Paint, sides: number, square: number, rings: readonly Ring[]): Piece {
	const position: number[] = [];
	const normal: number[] = [];
	const at = ([y, x, z, cx = 0, cz = 0]: Ring, i: number) => {
		const a = ((i + 0.5) / sides) * Math.PI * 2;
		const round = (c: number) => Math.sign(c) * Math.pow(Math.abs(c), 2 / square);
		return new Vector3(cx + x * round(Math.cos(a)), y, cz + z * round(Math.sin(a)));
	};
	const middle = ([y, , , cx = 0, cz = 0]: Ring) => new Vector3(cx, y, cz);
	const inside = new Vector3();
	const face = (a: Vector3, b: Vector3, c: Vector3) => {
		const n = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)).normalize();
		const outward = n.dot(new Vector3().subVectors(a, inside)) > 0;
		if (!outward) n.negate();
		for (const p of outward ? [a, b, c] : [a, c, b]) {
			position.push(p.x, p.y, p.z);
			normal.push(n.x, n.y, n.z);
		}
	};
	for (let r = 0; r < rings.length - 1; r++) {
		inside.addVectors(middle(rings[r]), middle(rings[r + 1])).multiplyScalar(0.5);
		for (let i = 0; i < sides; i++) {
			const [a, b] = [at(rings[r], i), at(rings[r], i + 1)];
			const [c, d] = [at(rings[r + 1], i), at(rings[r + 1], i + 1)];
			face(a, b, d);
			face(a, d, c);
		}
	}
	for (const r of [0, rings.length - 1])
		for (let i = 0; i < sides; i++) face(middle(rings[r]), at(rings[r], i), at(rings[r], i + 1));
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
	geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
	return { geometry, paint: PAINTS.indexOf(paint) };
}

/**
 * Models of the body for seeing it from up close, added to the kit. Returns their names: ARM_PARTS for the right arm and
 * for the left, LEG_PARTS for each leg, torso and pelvis. The right hand wears the red glove.
 */
export function addCloseUps(kit: Kit): string[] {
	const add = (name: string, ...pieces: Piece[]) => {
		kit.models.set(name, merge(pieces));
		return name;
	};
	const upper = add(
		'close upper arm',
		loft('grey', 10, 2.2, [
			[0.045, 0.03, 0.03],
			[0.03, 0.055, 0.055],
			[0, 0.066, 0.066],
			[-0.05, 0.064, 0.066],
			[-0.12, 0.058, 0.061],
			[-0.2, 0.052, 0.054],
			[-0.262, 0.05, 0.05],
			[-0.305, 0.05, 0.049],
			[-0.33, 0.04, 0.04],
			[-0.344, 0.024, 0.024],
		]),
	);
	const fore = add(
		'close forearm',
		loft('grey', 10, 2.2, [
			[0.046, 0.022, 0.022],
			[0.034, 0.04, 0.039],
			[0.01, 0.0505, 0.049],
			[-0.02, 0.053, 0.05],
			[-0.06, 0.053, 0.05],
			[-0.105, 0.048, 0.045],
			[-0.15, 0.042, 0.038],
			[-0.182, 0.038, 0.034],
			[-0.192, 0.04, 0.036],
			[-0.205, 0.038, 0.034],
		]),
		loft('red', 10, 2.6, [
			[-0.197, 0.036, 0.031],
			[-0.203, 0.044, 0.038],
			[-0.222, 0.045, 0.039],
			[-0.25, 0.041, 0.035],
			[-0.257, 0.034, 0.028],
		]),
		loft('black', 10, 2.6, [
			[-0.221, 0.044, 0.038],
			[-0.223, 0.047, 0.041],
			[-0.235, 0.046, 0.04],
			[-0.237, 0.042, 0.036],
		]),
	);
	const arm = (side: number) => {
		const glove = side > 0 ? 'red' : 'black';
		const which = side > 0 ? 'right' : 'left';
		const palm = add(
			`close ${which} palm`,
			loft(glove, 10, 2.8, [
				[0.02, 0.014, 0.012],
				[0.014, 0.024, 0.019],
				[0, 0.027, 0.0195],
				[-0.022, 0.034, 0.0185],
				[-0.05, 0.0415, 0.0175],
				[-0.078, 0.0445, 0.0165],
				[-0.094, 0.0445, 0.0145],
				[-0.102, 0.041, 0.009],
			]),
			// the ball of the thumb
			loft(glove, 8, 2.2, [
				[0.002, 0.008, 0.008, -side * 0.012, 0.006],
				[-0.012, 0.0165, 0.0155, -side * 0.022, 0.007],
				[-0.032, 0.0165, 0.0155, -side * 0.032, 0.007],
				[-0.055, 0.011, 0.012, -side * 0.034, 0.006],
				[-0.066, 0.004, 0.005, -side * 0.032, 0.005],
			]),
			// a guard over the back of the hand, which also shows the hand on a red wall
			loft('black', 8, 5, [
				[-0.03, 0.022, 0.003, 0, -0.018],
				[-0.034, 0.027, 0.005, 0, -0.0185],
				[-0.074, 0.036, 0.005, 0, -0.0165],
				[-0.082, 0.034, 0.003, 0, -0.0155],
			]),
		);
		const finger = add(
			`close ${which} finger`,
			loft(glove, 8, 2.4, [
				[0.006, 0.0065, 0.0065],
				[0, 0.0108, 0.0106],
				[-0.012, 0.0104, 0.01],
				[-0.03, 0.0097, 0.0094],
				[-0.041, 0.0103, 0.01],
				[-0.046, 0.006, 0.006],
			]),
		);
		const tip = add(
			`close ${which} fingertip`,
			loft(glove, 8, 2.4, [
				[0.006, 0.0065, 0.0065],
				[0, 0.0108, 0.0106],
				[-0.02, 0.0104, 0.01],
				[-0.036, 0.0092, 0.0086],
				[-0.044, 0.0055, 0.005],
			]),
		);
		return [upper, fore, palm, ...Array.from({ length: 4 }, () => [finger, finger, tip]).flat(), finger, tip];
	};
	const thigh = add(
		'close thigh',
		loft('grey', 10, 2.2, [
			[0.05, 0.06, 0.06],
			[0.02, 0.092, 0.097],
			[-0.05, 0.096, 0.104],
			[-0.16, 0.09, 0.097],
			[-0.28, 0.076, 0.081],
			[-0.38, 0.065, 0.069],
			[-0.44, 0.062, 0.066],
			[-0.475, 0.05, 0.052],
			[-0.49, 0.02, 0.02],
		]),
	);
	const shin = add(
		'close shin',
		loft('grey', 10, 2.2, [
			[0.04, 0.03, 0.03],
			[0.025, 0.054, 0.057],
			[-0.01, 0.06, 0.063],
			[-0.06, 0.057, 0.063, 0, -0.004],
			[-0.14, 0.057, 0.065, 0, -0.012],
			[-0.25, 0.048, 0.052, 0, -0.008],
			[-0.36, 0.038, 0.042],
			[-0.41, 0.043, 0.048],
			[-0.432, 0.038, 0.043],
		]),
	);
	// along the foot: how wide it is and how high the shoe comes
	const last = [
		[-0.097, 0.026, 0.012],
		[-0.088, 0.036, 0.03],
		[-0.06, 0.042, 0.048],
		[-0.02, 0.043, 0.05],
		[0.035, 0.045, 0.034],
		[0.08, 0.049, 0.002],
		[0.13, 0.052, -0.02],
		[0.172, 0.047, -0.036],
		[0.196, 0.036, -0.05],
		[0.206, 0.022, -0.06],
	];
	const forward = new Matrix4().makeRotationX(Math.PI / 2);
	const shoe = add(
		'close shoe',
		{
			...loft(
				'red',
				10,
				2.7,
				last.map(([z, w, top]) => [z, w, (top + 0.08) / 2, 0, (0.08 - top) / 2] as const),
			),
			matrix: forward,
		},
		{
			...loft(
				'white',
				10,
				5,
				last.map(([z, w]) => [z * 1.04, w + 0.005, 0.014, 0, 0.088] as const),
			),
			matrix: forward,
		},
		loft('black', 10, 2.2, [
			[0.075, 0.03, 0.034],
			[0.068, 0.041, 0.046],
			[0.03, 0.041, 0.047],
			[0.01, 0.03, 0.03],
		]),
	);
	const torso = add(
		'close torso',
		loft('grey', 12, 2.6, [
			[-0.03, 0.1, 0.06],
			[0, 0.135, 0.085],
			[0.1, 0.14, 0.088],
			[0.23, 0.17, 0.108, 0, 0.008],
			[0.33, 0.195, 0.11, 0, 0.006],
			[0.4, 0.17, 0.09],
			[0.44, 0.09, 0.07],
			[0.47, 0.06, 0.055],
		]),
	);
	const pelvis = add(
		'close pelvis',
		loft('grey', 12, 2.6, [
			[0.11, 0.12, 0.075],
			[0.05, 0.138, 0.09],
			[-0.03, 0.155, 0.104],
			[-0.09, 0.15, 0.1],
			[-0.14, 0.09, 0.07],
		]),
	);
	return [...arm(1), ...arm(-1), thigh, shin, shoe, thigh, shin, shoe, torso, pelvis];
}
