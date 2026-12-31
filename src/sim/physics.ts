import { Quaternion, UP, Vector3, acos, clamp, cos, hypot } from './math.ts';

/**
 * Collision for a world made only of boxes: rays against boxes, and one upright capsule that slides along them.
 * Everything is exact and allocation-light, so it needs no physics library and gives the same run every time.
 */

export interface Hit {
	body: Body;
	point: Vector3;
	normal: Vector3;
	distance: number;
}

/** A solid box. `size` is its full extent; it may be turned any way, though only ramps are tilted. */
export class Body {
	readonly pos: Vector3;
	readonly quat: Quaternion;
	readonly half: Vector3;
	/** Its velocity, for platforms that carry the runner. */
	readonly velocity = new Vector3();
	/** Off: rays and the runner pass through. */
	enabled = true;
	/** The runner cannot wall-run on it. */
	nowall = false;
	/** The runner cannot climb it. */
	glass = false;
	readonly ax = new Vector3();
	readonly ay = new Vector3();
	readonly az = new Vector3();
	readonly min = new Vector3();
	readonly max = new Vector3();
	tilted = false;

	constructor(pos: Vector3, quat: Quaternion, size: Vector3) {
		this.pos = pos.clone();
		this.quat = quat.clone();
		this.half = size.clone().multiplyScalar(0.5);
		this.update();
	}

	/** Call after changing pos or quat. */
	update() {
		this.ax.set(1, 0, 0).applyQuaternion(this.quat);
		this.ay.set(0, 1, 0).applyQuaternion(this.quat);
		this.az.set(0, 0, 1).applyQuaternion(this.quat);
		this.tilted = Math.abs(this.ay.y) < 0.99999;
		const { ax, ay, az, half: h } = this;
		const ex = Math.abs(ax.x) * h.x + Math.abs(ay.x) * h.y + Math.abs(az.x) * h.z;
		const ey = Math.abs(ax.y) * h.x + Math.abs(ay.y) * h.y + Math.abs(az.y) * h.z;
		const ez = Math.abs(ax.z) * h.x + Math.abs(ay.z) * h.y + Math.abs(az.z) * h.z;
		this.min.set(this.pos.x - ex, this.pos.y - ey, this.pos.z - ez);
		this.max.set(this.pos.x + ex, this.pos.y + ey, this.pos.z + ez);
	}

	/** Move it there over the coming tick, carrying whoever stands on it. */
	moveTo(p: Vector3, dt: number) {
		this.velocity.subVectors(p, this.pos).divideScalar(dt);
		this.pos.copy(p);
		this.update();
	}
}

const _d = new Vector3();
const _c = new Vector3();

/** Closest point of the box to p, in _c; returns the distance (0 inside). */
function closestOnBox(b: Body, px: number, py: number, pz: number): number {
	const dx = px - b.pos.x;
	const dy = py - b.pos.y;
	const dz = pz - b.pos.z;
	const x = clamp(dx * b.ax.x + dy * b.ax.y + dz * b.ax.z, -b.half.x, b.half.x);
	const y = clamp(dx * b.ay.x + dy * b.ay.y + dz * b.ay.z, -b.half.y, b.half.y);
	const z = clamp(dx * b.az.x + dy * b.az.y + dz * b.az.z, -b.half.z, b.half.z);
	_c.set(
		b.pos.x + b.ax.x * x + b.ay.x * y + b.az.x * z,
		b.pos.y + b.ax.y * x + b.ay.y * y + b.az.y * z,
		b.pos.z + b.ax.z * x + b.ay.z * y + b.az.z * z,
	);
	return hypot(px - _c.x, py - _c.y, pz - _c.z);
}

/**
 * Distance from an upright segment (x, y0..y1, z) to the box. `normal` points from the box to the segment.
 * Negative, along the shallowest way out, when the segment is inside.
 */
function segmentToBox(b: Body, x: number, y0: number, y1: number, z: number, normal: Vector3): number {
	let y: number;
	if (b.tilted) {
		// the distance is convex along the segment: narrow in on its lowest point
		let lo = y0;
		let hi = y1;
		for (let i = 0; i < 26; i++) {
			const a = lo + (hi - lo) * 0.382;
			const c = lo + (hi - lo) * 0.618;
			if (closestOnBox(b, x, a, z) < closestOnBox(b, x, c, z)) hi = c;
			else lo = a;
		}
		y = (lo + hi) / 2;
	} else {
		const bottom = b.pos.y - b.half.y;
		const top = b.pos.y + b.half.y;
		y = y0 > top ? y0 : y1 < bottom ? y1 : (Math.max(y0, bottom) + Math.min(y1, top)) / 2;
	}
	const distance = closestOnBox(b, x, y, z);
	if (distance > 1e-7) {
		normal.set((x - _c.x) / distance, (y - _c.y) / distance, (z - _c.z) / distance);
		return distance;
	}
	// inside: leave through the nearest face
	_d.set(x - b.pos.x, 0, z - b.pos.z);
	const px = b.half.x - Math.abs(_d.dot(b.ax));
	const pz = b.half.z - Math.abs(_d.dot(b.az));
	const up = b.pos.y + b.half.y - y0;
	const down = y1 - (b.pos.y - b.half.y);
	const least = Math.min(px, pz, up, down);
	if (least === up) normal.set(0, 1, 0);
	else if (least === down) normal.set(0, -1, 0);
	else if (least === px) normal.copy(b.ax).multiplyScalar(Math.sign(_d.dot(b.ax)) || 1);
	else normal.copy(b.az).multiplyScalar(Math.sign(_d.dot(b.az)) || 1);
	return -least;
}

export class Space {
	readonly bodies: Body[] = [];

	add(b: Body): Body {
		this.bodies.push(b);
		return b;
	}

	/** The first box between a and b, or null. A ray that starts inside a box ignores that box. */
	ray(a: Vector3, b: Vector3): Hit | null {
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const dz = b.z - a.z;
		let best = 1;
		let body: Body | null = null;
		let axis = 0;
		let sign = 0;
		for (const q of this.bodies) {
			if (!q.enabled) continue;
			if (Math.max(a.x, b.x) < q.min.x || Math.min(a.x, b.x) > q.max.x) continue;
			if (Math.max(a.y, b.y) < q.min.y || Math.min(a.y, b.y) > q.max.y) continue;
			if (Math.max(a.z, b.z) < q.min.z || Math.min(a.z, b.z) > q.max.z) continue;
			const ox = a.x - q.pos.x;
			const oy = a.y - q.pos.y;
			const oz = a.z - q.pos.z;
			let near = -Infinity;
			let far = Infinity;
			let nearAxis = 0;
			let nearSign = 0;
			for (let i = 0; i < 3; i++) {
				const u = i === 0 ? q.ax : i === 1 ? q.ay : q.az;
				const h = i === 0 ? q.half.x : i === 1 ? q.half.y : q.half.z;
				const o = ox * u.x + oy * u.y + oz * u.z;
				const d = dx * u.x + dy * u.y + dz * u.z;
				if (Math.abs(d) < 1e-9) {
					if (Math.abs(o) > h) {
						near = Infinity;
						break;
					}
					continue;
				}
				const s = d > 0 ? -1 : 1;
				const t0 = (s * h - o) / d;
				const t1 = (-s * h - o) / d;
				if (t0 > near) {
					near = t0;
					nearAxis = i;
					nearSign = s;
				}
				if (t1 < far) far = t1;
			}
			if (near > far || near < 0 || near >= best) continue;
			best = near;
			body = q;
			axis = nearAxis;
			sign = nearSign;
		}
		if (!body) return null;
		const n = axis === 0 ? body.ax : axis === 1 ? body.ay : body.az;
		return {
			body,
			point: new Vector3(a.x + dx * best, a.y + dy * best, a.z + dz * best),
			normal: n.clone().multiplyScalar(sign),
			distance: hypot(dx, dy, dz) * best,
		};
	}

	/** True if an upright capsule standing at `feet` touches nothing. */
	free(feet: Vector3, radius: number, height: number): boolean {
		for (const b of this.bodies) {
			if (!b.enabled || !near(b, feet, height, radius)) continue;
			if (segmentToBox(b, feet.x, feet.y + radius, feet.y + height - radius, feet.z, _n) < radius) return false;
		}
		return true;
	}
}

const _n = new Vector3();

function near(b: Body, feet: Vector3, height: number, pad: number): boolean {
	return (
		feet.x + pad > b.min.x &&
		feet.x - pad < b.max.x &&
		feet.z + pad > b.min.z &&
		feet.z - pad < b.max.z &&
		feet.y + height + pad > b.min.y &&
		feet.y - pad < b.max.y
	);
}

interface Contact {
	body: Body;
	normal: Vector3;
	depth: number;
}

interface Travel {
	travel: Vector3;
	rest: Vector3;
	contacts: Contact[];
}

const FLOOR_ANGLE = cos((48 * Math.PI) / 180 + 0.01);
const SNAP = 0.35;
const WALL_SLIDE_ANGLE = (8 * Math.PI) / 180;
const MAX_SLIDES = 5;
const MARGIN = 0.012;
/** Two surfaces this close to equally deep both count as touched. */
const TOUCH = 0.004;

/** How steeply (sine of the angle) something must be met to be in the way. */
const GRAZE = 0.1;

/** Catching the upright edge of a block on the way past: worth sliding round, not worth losing speed over. */
function clips(c: Contact, motion: Vector3): boolean {
	if (c.body.tilted || Math.abs(c.normal.y) > 0.1) return false;
	const facing = Math.max(Math.abs(c.normal.dot(c.body.ax)), Math.abs(c.normal.dot(c.body.az)));
	return facing < 0.985 && c.normal.dot(motion) < 0;
}

const slideAlong = (v: Vector3, n: Vector3) => v.clone().addScaledVector(n, -v.dot(n));
const tiny = (v: Vector3) => v.lengthSq() < 1e-12;

/** An upright capsule, standing on its feet at `pos`, that moves by its velocity and slides along what it meets. */
export class Capsule {
	readonly pos = new Vector3();
	readonly velocity = new Vector3();
	height: number;
	onFloor = false;
	onWall = false;
	onCeiling = false;
	readonly floorNormal = new Vector3(0, 1, 0);
	readonly wallNormal = new Vector3();
	readonly platformVelocity = new Vector3();
	private platform: Body | null = null;

	readonly space: Space;
	readonly radius: number;

	constructor(space: Space, radius: number, height: number) {
		this.space = space;
		this.radius = radius;
		this.height = height;
	}

	place(p: Vector3) {
		this.pos.copy(p);
		this.velocity.set(0, 0, 0);
		this.platformVelocity.set(0, 0, 0);
		this.platform = null;
		this.onFloor = this.onWall = this.onCeiling = false;
		this.floorNormal.set(0, 1, 0);
		this.wallNormal.set(0, 0, 0);
	}

	/** Slide `motion` from where it stands until something is in the way. Moves pos. */
	private cast(motion: Vector3, skip: Body | null = null): Travel {
		const start = this.pos.clone();
		this.recover(skip);
		const p = this.pos;
		const r = this.radius + MARGIN;
		const length = motion.length();
		let t = 1;
		if (length > 1e-9) {
			const pad = r + 0.02;
			for (const b of this.space.bodies) {
				if (!b.enabled || b === skip) continue;
				if (Math.min(p.x, p.x + motion.x) - pad > b.max.x || Math.max(p.x, p.x + motion.x) + pad < b.min.x) continue;
				if (Math.min(p.z, p.z + motion.z) - pad > b.max.z || Math.max(p.z, p.z + motion.z) + pad < b.min.z) continue;
				if (Math.min(p.y, p.y + motion.y) - pad > b.max.y) continue;
				if (Math.max(p.y, p.y + motion.y) + this.height + pad < b.min.y) continue;
				// step to where the plane between the two would be reached; both are convex, so this never overshoots
				let at = 0;
				for (let i = 0; i < 24 && at < t; i++) {
					const y = p.y + motion.y * at;
					const gap =
						segmentToBox(
							b,
							p.x + motion.x * at,
							y + this.radius,
							y + this.height - this.radius,
							p.z + motion.z * at,
							_n,
						) - r;
					const closing = -_n.dot(motion);
					if (closing <= 1e-7 * length) {
						at = 1;
						break;
					}
					if (gap < 1e-5) {
						// only grazing it: pass, and let recover() ease us off. Otherwise seams between blocks would trip us
						if (closing < GRAZE * length && gap > -MARGIN) at = 1;
						break;
					}
					at += gap / closing;
				}
				if (at < t) t = Math.max(at, 0);
			}
		}
		p.addScaledVector(motion, t);
		return { travel: p.clone().sub(start), rest: motion.clone().multiplyScalar(1 - t), contacts: this.contacts(skip) };
	}

	/** Push out of anything that has moved into us. */
	private recover(skip: Body | null) {
		for (let i = 0; i < 4; i++) {
			let moved = false;
			for (const b of this.space.bodies) {
				if (!b.enabled || b === skip || !near(b, this.pos, this.height, this.radius)) continue;
				const p = this.pos;
				const gap =
					segmentToBox(b, p.x, p.y + this.radius, p.y + this.height - this.radius, p.z, _n) - this.radius - MARGIN;
				if (gap > -0.001) continue;
				p.addScaledVector(_n, -gap);
				moved = true;
			}
			if (!moved) return;
		}
	}

	private contacts(skip: Body | null): Contact[] {
		const found: Contact[] = [];
		const p = this.pos;
		for (const b of this.space.bodies) {
			if (!b.enabled || b === skip || !near(b, p, this.height, this.radius + 0.05)) continue;
			const gap = segmentToBox(b, p.x, p.y + this.radius, p.y + this.height - this.radius, p.z, _n) - this.radius;
			if (gap < MARGIN + TOUCH) found.push({ body: b, normal: _n.clone(), depth: MARGIN + TOUCH - gap });
		}
		return found.sort((a, b) => b.depth - a.depth);
	}

	/** Sort contacts into floor, wall and ceiling. Returns what this set of contacts alone amounts to. */
	private sort(contacts: Contact[], floorOnly = false) {
		const kinds = { floor: false, wall: false, ceiling: false };
		let floorDepth = -1;
		let wallDepth = -1;
		for (const c of contacts) {
			if (c.normal.y >= FLOOR_ANGLE) {
				kinds.floor = true;
				if (c.depth > floorDepth) {
					floorDepth = c.depth;
					this.onFloor = true;
					this.floorNormal.copy(c.normal);
					this.platform = c.body;
				}
			} else if (c.normal.y <= -FLOOR_ANGLE) {
				kinds.ceiling = true;
				if (!floorOnly) this.onCeiling = true;
			} else {
				kinds.wall = true;
				if (!floorOnly && c.depth > wallDepth) {
					wallDepth = c.depth;
					this.onWall = true;
					this.wallNormal.copy(c.normal);
				}
			}
		}
		return kinds;
	}

	/** Move by velocity for dt, slide along walls, stay on slopes and ride platforms. */
	moveAndSlide(dt: number) {
		const carried = new Vector3();
		if (this.onFloor && this.platform?.enabled) carried.copy(this.platform.velocity);
		const wasOnFloor = this.onFloor;
		const rising = this.velocity.y > 0;
		const oldFloor = this.floorNormal.clone();
		const ridden = this.platform;
		this.onFloor = this.onWall = this.onCeiling = false;
		if (!tiny(carried)) this.sort(this.cast(carried.clone().multiplyScalar(dt), ridden).contacts);
		this.platform = null;

		let motion = this.velocity.clone().multiplyScalar(dt);
		const intended = new Vector3(motion.x, 0, motion.z);
		const intendedLength = intended.length();
		const travelled = new Vector3();
		let sliding = false;
		let keepSpeed = false;
		let first = true;
		let wallHit: Contact | null = null;

		for (let i = 0; i < MAX_SLIDES; i++) {
			const from = this.pos.clone();
			const result = this.cast(motion);
			const met = result.contacts.length > 0;
			let going = met;
			if (met) {
				const kinds = this.sort(result.contacts);
				if (!wallHit && kinds.wall) wallHit = result.contacts.find(c => Math.abs(c.normal.y) < FLOOR_ANGLE) ?? null;
				if (tiny(result.rest)) break;
				let slide = true;
				if (kinds.wall && intended.dot(this.wallNormal) <= 0 && wasOnFloor && intendedLength > 0) {
					const n = new Vector3(this.wallNormal.x, 0, this.wallNormal.z).normalize();
					const angle = acos(clamp(-n.dot(intended) / intendedLength, -1, 1));
					if (angle < WALL_SLIDE_ANGLE) {
						// close to head on: stop, rather than creep along the wall
						motion.set(0, motion.y, 0);
						this.velocity.set(0, this.velocity.y, 0);
						slide = false;
					}
				}
				if (slide) {
					if (sliding || !this.onFloor) {
						const n = this.blocking(result.contacts, result.rest);
						let next = slideAlong(result.rest, n);
						const edge = result.contacts.find(c => c.normal.equals(n) && clips(c, result.rest));
						// whip round it at full speed
						if (edge && next.lengthSq() > 1e-8) next.setLength(result.rest.length());
						if (this.onFloor && !this.onWall && intendedLength > 0) {
							// keep heading the same way over a change of slope
							const length = next.length();
							next = new Vector3().crossVectors(UP, result.rest).cross(n.y >= FLOOR_ANGLE ? n : this.floorNormal);
							next.normalize().multiplyScalar(length);
						}
						motion = next.dot(this.velocity) > 0 ? next : new Vector3();
						if (kinds.ceiling) {
							if (rising) this.velocity.copy(slideAlong(this.velocity, n));
							else this.velocity.set(0, this.velocity.y, 0);
						}
					} else {
						motion = result.rest;
					}
				}
				travelled.add(result.travel);
				if (wasOnFloor && keepSpeed && this.onFloor && !tiny(motion)) {
					const left = Math.max(0, intendedLength - hypot(travelled.x, travelled.z));
					motion.normalize().multiplyScalar(left);
				}
			} else if (first && wasOnFloor && !rising && this.floorBelow()) {
				// walking onto a downward slope: follow it instead of stepping into the air
				keepSpeed = false;
				sliding = true;
				this.pos.copy(from);
				motion = new Vector3().crossVectors(UP, motion).cross(oldFloor).normalize().multiplyScalar(intendedLength);
				going = true;
			}
			if (!going || tiny(motion)) break;
			keepSpeed = !keepSpeed && !sliding;
			sliding = true;
			first = false;
		}

		if (!this.onFloor && wasOnFloor && !rising) this.snap();

		if (this.onWall && !this.onFloor && wallHit && intended.dot(wallHit.normal) < 0 && !clips(wallHit, intended)) {
			const s = slideAlong(this.velocity, wallHit.normal);
			if (intended.dot(s) < 0) this.velocity.set(0, this.velocity.y, 0);
			else this.velocity.set(s.x, this.velocity.y, s.z);
		}
		if (this.onFloor && !rising) this.velocity.y = 0;
		// stepping off something that moves keeps its speed
		if (!this.onFloor && !this.onWall) this.velocity.add(carried);
		const under = this.platform as Body | null;
		this.platformVelocity.copy(this.onFloor && under ? under.velocity : carried);
	}

	/** Move by `motion` and stop at the first thing in the way. */
	push(motion: Vector3) {
		this.cast(motion);
	}

	/** The contact that is most in the way of a motion. */
	private blocking(contacts: Contact[], motion: Vector3): Vector3 {
		let best = contacts[0].normal;
		let most = 0;
		for (const c of contacts) {
			const into = -c.normal.dot(motion);
			if (into > most) {
				most = into;
				best = c.normal;
			}
		}
		return best;
	}

	private floorBelow(): boolean {
		const at = this.pos.clone();
		const down = this.cast(new Vector3(0, -SNAP, 0));
		this.pos.copy(at);
		return down.contacts.some(c => c.normal.y >= FLOOR_ANGLE);
	}

	/** Stay on the ground over small drops and down slopes. */
	private snap() {
		const at = this.pos.clone();
		const down = this.cast(new Vector3(0, -SNAP, 0));
		this.sort(down.contacts, true);
		if (this.onFloor) this.pos.set(at.x, down.travel.length() > MARGIN ? at.y + down.travel.y : at.y, at.z);
		else this.pos.copy(at);
	}
}
