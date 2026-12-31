import {
	Box3,
	Group,
	MathUtils,
	Matrix4,
	type Object3D,
	type PerspectiveCamera,
	Quaternion,
	Vector2,
} from 'three/webgpu';
import type { Level } from '../sim/level.ts';
import { TAU, UP, Vector3, along, clamp, ease, lerp, rand, smoothstep, v3, wrapAngle } from '../sim/math.ts';
import type { Body } from '../sim/physics.ts';
import { State } from '../sim/player.ts';
import { FLOATS, Run, SAMPLE_HZ } from '../sim/run.ts';
import { Figure } from './figure.ts';
import type { Kit } from './kit.ts';
import { world } from './world.ts';

/**
 * Films a recorded run, behind the menus and after every finish.
 *
 * The whole run is known, so every shot is planned before it starts: the director tries each kind of shot from both
 * sides, throws out those where the camera would touch something or lose sight of the runner, and takes one that suits
 * what is about to happen. It cuts when the runner takes off, lands or grabs something.
 */

/** Height of the runner's chest, which is what the camera watches. */
const CHEST = 1.05;
const TALL = 1.75;
/** Shots last about this long, seconds. */
const SHORTEST = 1.7;
const LONGEST = 4.6;
/** The last seconds of a run are one shot of their own, and it holds for some real seconds after the end. */
const FINALE = 2;
const HOLD = 2.2;
/** The camera stays this near the route, metres. Further out there are towers. */
const NEAR_ROUTE = 12;

/**
 * In a film the path turns red only around the runner, and not quite all of it. It follows them like a wake, and the
 * runner, who is red too, stands out.
 */
const REVEAL = new Vector2(-7, 13);

/** x, kept between two limits and slowing down toward them, so that a zoom never stops dead. */
const between = (x: number, low: number, high: number) => ((x ** 5 + low ** 5) ** -1 + high ** -5) ** -0.2;

const clean = (x: number) => (Number.isFinite(x) ? x : 0);

// --- the run, smoothed ------------------------------------------------------------

/** The run as a camera should follow it: without the bounce of every step, and with a steady idea of "ahead". */
class Track {
	readonly run: Run;
	/** Smoothed x, y, z of the chest and the heading, for every sample. */
	private readonly path: Float32Array;
	/** Times the runner was put back at a checkpoint. */
	readonly breaks: number[] = [];
	/** Times something happens that is worth cutting on. */
	readonly beats: number[] = [];
	/** Jumps: take-off, and seconds in the air. */
	readonly jumps: { at: number; air: number }[] = [];

	constructor(run: Run) {
		this.run = run;
		const n = run.count;
		this.path = new Float32Array(n * 4);
		this.findBeats(n);
		const d = run.data;
		const { path } = this;
		const cuts = [0, ...this.breaks.map(t => Math.round(t * SAMPLE_HZ)), n];
		for (let c = 1; c < cuts.length; c++) {
			const [from, to] = [cuts[c - 1], cuts[c]];
			for (let axis = 0; axis < 3; axis++)
				blur(
					i => d[i * FLOATS + axis] + (axis === 1 ? CHEST : 0),
					(i, v) => (path[i * 4 + axis] = v),
					from,
					to,
					axis === 1 ? 9 : 5,
				);
			// ahead is where the path leads over the next moments; standing still changes nothing
			const heading = new Float32Array(to - from);
			let last = d[from * FLOATS + 3] ?? 0;
			for (let i = from; i < to; i++) {
				const [a, b] = [Math.max(i - 9, from), Math.min(i + 9, to - 1)];
				const x = path[b * 4] - path[a * 4];
				const z = path[b * 4 + 2] - path[a * 4 + 2];
				if (Math.hypot(x, z) > 0.8) last += wrapAngle(Math.atan2(-x, -z) - last);
				heading[i - from] = last;
			}
			blur(
				i => heading[i - from],
				(i, v) => (path[i * 4 + 3] = v),
				from,
				to,
				18,
			);
		}
	}

	private findBeats(n: number) {
		const d = this.run.data;
		let off = -1;
		for (let i = 1; i < n; i++) {
			const [a, b] = [(i - 1) * FLOATS, i * FLOATS];
			const t = i / SAMPLE_HZ;
			if (Math.hypot(d[b] - d[a], d[b + 1] - d[a + 1], d[b + 2] - d[a + 2]) > 3) {
				this.breaks.push(t);
				off = -1;
				continue;
			}
			const [from, to] = [Math.floor(d[a + 5]), Math.floor(d[b + 5])];
			if (from === to) continue;
			this.beats.push(t);
			if (to === State.AIR) off = d[b + 8] > 4 ? t : -1;
			else if (off >= 0) {
				this.jumps.push({ at: off, air: t - off });
				off = -1;
			}
		}
	}

	/** `right`, `up` and `ahead` metres from the runner's chest at time t. */
	beside(t: number, right: number, up: number, ahead: number, out: Vector3): Vector3 {
		const { path } = this;
		const f = clamp(t * SAMPLE_HZ, 0, this.run.count - 1.001);
		const i = Math.floor(f) * 4;
		const j = Math.min(i + 4, path.length - 4);
		const k = f % 1;
		const a = lerp(path[i + 3], path[j + 3], k);
		const [s, c] = [Math.sin(a), Math.cos(a)];
		return out.set(
			lerp(path[i], path[j], k) + right * c - ahead * s,
			lerp(path[i + 1], path[j + 1], k) + up,
			lerp(path[i + 2], path[j + 2], k) - right * s - ahead * c,
		);
	}
}

/** A bell-shaped average over `reach` samples each way, within from..to. */
function blur(
	get: (i: number) => number,
	set: (i: number, v: number) => void,
	from: number,
	to: number,
	reach: number,
) {
	for (let i = from; i < to; i++) {
		let sum = 0;
		let weights = 0;
		for (let j = Math.max(from, i - reach * 2); j <= Math.min(to - 1, i + reach * 2); j++) {
			const w = Math.exp(-(((j - i) / reach) ** 2));
			sum += get(j) * w;
			weights += w;
		}
		set(i, sum / weights);
	}
}

// --- shots ---------------------------------------------------------------------------

interface Shot {
	kind: Kind;
	/** 1 films from the runner's right, -1 from the left. */
	side: number;
	/** Run time at its start and end. */
	from: number;
	to: number;
	/** Where a standing camera stands. */
	spot: Vector3;
	/** The jump it was made for. */
	jump: { at: number; air: number } | null;
	/** A number of its own, for variety. */
	chance: number;
}

interface Kind {
	/** How often it is used, against the others. */
	share: number;
	/** What it shows best, and what it shows badly: factors on `share`. */
	suits?: Partial<Record<State, number>>;
	/** Angle of the lens top to bottom, at the start and the end: small is a long lens. */
	lens: readonly [number, number];
	/** Zoom so that the runner is this much of the picture's height, between the two angles of `lens`. */
	fill?: number;
	/** Height of the runner's chest in the picture: 0 is the middle, -1 the bottom. */
	low?: number;
	/** Tilt of the horizon, degrees. */
	roll?: number;
	/** Set the shot up. False if it cannot be made here. */
	plan?(s: Shot, track: Track): boolean;
	/** Where the camera is at run time t, `k` 0..1 of the way through the shot. Leave out for a standing camera. */
	at?(s: Shot, track: Track, t: number, k: number, out: Vector3): Vector3;
}

const KINDS = {
	/** Behind the shoulder. */
	chase: {
		share: 1,
		suits: { [State.ZIP]: 1.4, [State.WALL]: 0.6 },
		lens: [60, 50],
		at: (s, track, t, k, out) =>
			track.beside(t, s.side * lerp(1.7, 0.5, k), lerp(0.95, 0.5, k), lerp(-5.2, -4.2, k), out),
	},
	/** Alongside; the runner slowly overtakes. */
	side: {
		share: 1.3,
		suits: { [State.AIR]: 1.4, [State.SLIDE]: 1.3, [State.SWING]: 1.6 },
		lens: [40, 34],
		at: (s, track, t, k, out) => track.beside(t, s.side * 6, lerp(-0.1, 0.5, k), lerp(-1.8, 2.2, k), out),
	},
	/** In front, running backward. */
	lead: {
		share: 1.1,
		suits: { [State.WALL]: 1.5, [State.SCRIPT]: 1.3 },
		lens: [40, 32],
		at: (s, track, t, k, out) => track.beside(t, s.side * lerp(0.5, 2, k), lerp(-0.2, 0.25, k), lerp(7.4, 6, k), out),
	},
	/** A hand's width over the ground, beside the feet. */
	low: {
		share: 1.4,
		suits: { [State.SLIDE]: 1.6, [State.AIR]: 0.8 },
		lens: [66, 56],
		low: -0.05,
		roll: 3,
		at: (s, track, t, k, out) => track.beside(t, s.side * lerp(2.2, 1.7, k), -0.78, lerp(3.4, 1.7, k), out),
	},
	/** Low behind the heels. */
	skim: {
		share: 1,
		lens: [70, 58],
		low: -0.02,
		at: (s, track, t, k, out) => track.beside(t, s.side * lerp(0.9, 0.35, k), -0.7, lerp(-3.7, -2.7, k), out),
	},
	/** The camera stands by the route and the runner passes close by. */
	pass: {
		share: 1.2,
		suits: { [State.SLIDE]: 1.3, [State.WALL]: 1.2 },
		lens: [26, 62],
		fill: 0.36,
		plan: (s, track) => {
			const t = lerp(s.from, s.to, 0.62);
			track.beside(t, s.side * lerp(1.9, 3.4, s.chance), lerp(-0.7, 1.1, (s.chance * 7) % 1), 0, s.spot);
			return true;
		},
	},
	/** Far down the route with a long lens: the city stacks up behind the runner. */
	long: {
		share: 1.4,
		suits: { [State.SLIDE]: 0.6 },
		lens: [7, 30],
		fill: 0.42,
		plan: (s, track) => {
			const t = Math.min(s.to + lerp(1.2, 2.6, s.chance), track.run.length);
			track.beside(t, s.side * lerp(0.6, 3.5, s.chance), lerp(0.2, 2.4, (s.chance * 5) % 1), 0, s.spot);
			return track.run.posAt(s.to).distanceTo(s.spot) > 9;
		},
	},
	/** Circling above, wide enough to see what the runner is running on, and how far down it goes. */
	drone: {
		share: 1,
		suits: { [State.AIR]: 1.2, [State.ZIP]: 1.5 },
		lens: [44, 38],
		at: (s, track, t, k, out) => {
			const a = (s.chance + (s.side * k) / 4.5) * TAU;
			const far = lerp(11.5, 9, k);
			track.beside(t, 0, lerp(8.5, 5, k), 0, out);
			return out.set(out.x + Math.sin(a) * far, out.y, out.z + Math.cos(a) * far);
		},
	},
	/** Straight down on a jump, with nothing under it. */
	above: {
		share: 0.8,
		suits: { [State.AIR]: 1.5, [State.WALL]: 1.3 },
		lens: [48, 42],
		low: 0,
		plan: (s, track) => {
			// it does not turn with the runner, which would spin the ground
			track.beside(s.from, s.side * 1.2, 0, -2.2, s.spot).sub(track.beside(s.from, 0, 0, 0, eye));
			return s.jump !== null;
		},
		at: (s, track, t, k, out) => track.beside(t, 0, lerp(8, 11, k), 0, out).add(s.spot),
	},
	/** From below the edge, in slow motion, as the runner flies over. */
	under: {
		share: 2.2,
		lens: [62, 54],
		low: 0.12,
		roll: -4,
		plan: (s, track) => {
			if (!s.jump || s.jump.air < 0.55) return false;
			const { at, air } = s.jump;
			track.beside(at + air * 0.75, s.side * lerp(1.7, 3, s.chance), -1.8, 1.8, s.spot);
			s.to = Math.min(at + air + 0.25, s.to);
			return true;
		},
	},
} satisfies Record<string, Kind>;

/** The end of the run: waiting beyond the exit. */
const finale: Kind = {
	share: 1,
	lens: [10, 42],
	fill: 0.3,
	low: -0.12,
	plan: (s, track) => {
		track.beside(track.run.length, s.side * lerp(3, 4.4, s.chance), lerp(-0.6, 0.5, s.chance), 6, s.spot);
		return true;
	},
};
const { chase, side, lead, low } = KINDS;
/** A film opens close to the runner. */
const OPENINGS: readonly Kind[] = [side, lead, low];
const ALL: readonly Kind[] = Object.values(KINDS);

const eye = v3();
const before = v3();
const chest = v3();
const probe = v3();
const target = v3();

export class ReplayDirector {
	readonly object: Object3D = new Group();
	/** The runner's feet. */
	readonly position = v3();
	/** Run seconds that the last film() played: less than real time in slow motion. */
	step = 0;
	/** How fast the runner is going, m/s. */
	speed = 0;
	private readonly kit: Kit;
	private readonly camera: PerspectiveCamera;
	private readonly actor: Figure;
	private track = new Track(new Run());
	private level: Level | null = null;
	/** Boxes around the decoration and the exit, which have no collision. */
	private readonly props: Box3[] = [];
	/** Boxes around everywhere that moving and flipping pieces get to. */
	private readonly swept: Box3[] = [];
	/** What turns red as the runner comes near. */
	private readonly reds = new Set<Body>();
	/** Points along the route, about every 2 metres. */
	private readonly route: Vector3[] = [];
	private at = 0;
	private shot: Shot | null = null;
	/** The last kinds of shot, newest first. */
	private readonly used: Kind[] = [];
	/** Seconds the runner has been out of sight. */
	private lost = 0;
	/** How far from the smooth path the camera looks, to follow the runner. */
	private readonly sway = v3();
	/** The shot has only just begun. */
	private fresh = true;
	private centre = 0;
	private ended = false;
	/** Real seconds since the run ended. */
	private over = 0;
	private real = 0;
	private lensBefore = 0;
	private readonly revealBefore = new Vector2();

	constructor(kit: Kit, camera: PerspectiveCamera) {
		this.kit = kit;
		this.camera = camera;
		this.actor = new Figure(kit, 'actor');
		this.object.add(this.actor.object);
		this.object.visible = false;
	}

	/** Seconds into the run. */
	get time(): number {
		return Math.min(this.at, this.track.run.length);
	}

	/** The runner has fallen, and is not back on their feet yet. */
	get down(): boolean {
		return this.at < this.track.run.length && this.track.run.downAt(this.time);
	}

	start(run: Run, level: Level) {
		if (!this.object.visible) {
			this.lensBefore = this.camera.fov;
			this.revealBefore.copy(world.reveal.value);
		}
		world.reveal.value.copy(REVEAL);
		this.level = level;
		this.track = new Track(run);
		this.at = 0;
		this.shot = null;
		this.used.length = 0;
		this.centre = NaN;
		this.object.visible = true;
		this.actor.visible = run.count >= 30;
		this.position.copy(level.start.pos);
		this.survey(level);
	}

	stop() {
		if (!this.object.visible) return;
		this.object.visible = false;
		world.reveal.value.copy(this.revealBefore);
		this.camera.fov = this.lensBefore;
		this.camera.updateProjectionMatrix();
	}

	/** Note what the camera must stay clear of. */
	private survey(level: Level) {
		this.props.length = 0;
		const m = new Matrix4();
		for (const p of level.props) {
			const g = this.kit.models.get(p.name);
			if (!g) continue;
			g.computeBoundingBox();
			m.compose(p.pos, new Quaternion().setFromAxisAngle(UP, p.yaw), v3(1, 1, 1));
			this.props.push(new Box3().copy(g.boundingBox!).applyMatrix4(m));
		}
		const exit = level.exit.pos;
		this.props.push(new Box3(v3(exit.x - 1.1, exit.y, exit.z - 1.1), v3(exit.x + 1.1, exit.y + 4.2, exit.z + 1.1)));
		this.reds.clear();
		for (const s of level.solids) if (s.path > 0.4) this.reds.add(s.body);
		this.swept.length = 0;
		for (const t of level.things) {
			if (t.kind === 'flip') this.swept.push(new Box3(t.body.min.clone(), t.body.max.clone()));
			if (t.kind !== 'mover' && t.kind !== 'hazard') continue;
			const reach = t.size.length() / 2;
			this.swept.push(new Box3().setFromPoints([t.a, t.b]).expandByScalar(reach));
		}
		this.route.length = 0;
		for (let t = 0; t < this.track.run.length; t += 0.2) this.route.push(this.track.run.posAt(t));
	}

	/**
	 * Play the film on by `dt` real seconds and point the camera. `centre` moves the runner off the middle, to leave room
	 * for a menu: -1 is the right edge of the picture, 1 the left.
	 */
	film(dt: number, centre: number) {
		this.real += dt;
		this.centre = Number.isNaN(this.centre) ? centre : lerp(this.centre, centre, ease(4, dt));
		const { run } = this.track;
		if (!this.level || run.count < 30) {
			this.circle(dt);
			return;
		}
		this.step = dt * this.pace();
		const end = run.length;
		this.at += this.step;
		this.over = this.at > end ? this.over + dt : 0;
		if (this.over > HOLD) {
			this.at = 0;
			this.shot = null;
		}
		if (this.at < end) {
			this.ended = false;
			// as in play, whoever falls is gone until they stand again
			this.actor.visible = !this.down;
		} else if (!this.ended) this.finish();
		run.posAt(this.time, this.position);
		run.posAt(this.time - 1 / SAMPLE_HZ, before);
		this.speed = Math.min(Math.hypot(this.position.x - before.x, this.position.z - before.z) * SAMPLE_HZ, 20);
		if (this.actor.visible) this.actor.seek(run, this.time, this.step);
		if (!this.shot || this.at >= this.shot.to) this.cut();
		this.aim(dt);
	}

	/** Slow motion at the top of a jump, and through the exit. */
	private pace(): number {
		const end = this.track.run.length;
		if (this.at > end - 0.6)
			return lerp(lerp(1, 0.2, smoothstep(end - 0.6, end - 0.1, this.at)), 0.6, smoothstep(0, 1.6, this.over));
		const { shot } = this;
		if (!shot?.jump || shot.kind !== KINDS.under) return 1;
		const { at, air } = shot.jump;
		return lerp(1, 0.32, smoothstep(at, at + air * 0.4, this.at) * (1 - smoothstep(at + air * 0.8, at + air, this.at)));
	}

	/** The runner goes through the exit, and both turn to shards. */
	private finish() {
		this.ended = true;
		const { level, track } = this;
		const exit = level!.exit;
		track.run.posAt(track.run.length, probe);
		if (probe.distanceTo(exit.pos) > 4) return;
		this.actor.visible = false;
		const push = track.run
			.posAt(track.run.length - 0.1)
			.sub(probe)
			.multiplyScalar(-8);
		level!.host.burst({
			at: along(exit.pos, UP, 1.9),
			extent: v3(0.9, 1.9, 0.3),
			yaw: exit.yaw,
			count: 210,
			from: along(probe, UP, 1).addScaledVector(push, -0.06),
			push,
			power: 6.5,
			size: 0.24,
			life: 5,
		});
		exit.done = true;
	}

	// --- choosing shots ---------------------------------------------------------------

	/** Choose the next shot. */
	private cut() {
		const { track, at } = this;
		const end = track.run.length;
		const first = this.used.length === 0;
		const last = at > end - FINALE - 0.4;
		let best: Shot | null = null;
		let most = -1;
		for (const kind of last ? [finale] : first ? OPENINGS : ALL)
			for (const side of [1, -1]) {
				const shot = this.setUp(kind, side, last);
				if (!shot) continue;
				const seen = this.rehearse(shot);
				let score = kind.share * rand(0.5, 1.5) * seen ** 6 + seen * 0.001;
				if (kind === this.used[0]) score *= 0.05;
				else if (this.used.includes(kind)) score *= 0.4;
				score *= this.suits(shot);
				if (score <= most) continue;
				most = score;
				best = shot;
			}
		this.shot = best ?? this.setUp(chase, 1, last)!;
		this.used.unshift(this.shot.kind);
		if (this.used.length > 3) this.used.pop();
		this.lost = 0;
		this.fresh = true;
	}

	private setUp(kind: Kind, side: number, last: boolean): Shot | null {
		const { track, at } = this;
		const end = track.run.length;
		const jump = track.jumps.find(j => j.at >= at - 0.1 && j.at < at + 0.8) ?? null;
		const shot: Shot = {
			kind,
			side,
			from: at,
			to: last ? Infinity : at + 3,
			spot: v3(),
			jump,
			chance: Math.random(),
		};
		if (!last) {
			// cut just after something starts, so that the movement carries the eye across
			const beats = track.beats.filter(t => t > at + SHORTEST && t < at + LONGEST);
			if (beats.length) shot.to = beats[Math.floor(Math.random() * beats.length)] + 0.07;
			shot.to = Math.min(shot.to, end - FINALE);
			const gap = track.breaks.find(t => t > at + 0.05);
			if (gap && gap < shot.to) shot.to = gap;
		}
		if (kind.plan && !kind.plan(shot, track)) return null;
		return shot;
	}

	/** How well a shot suits what happens in it. */
	private suits(shot: Shot): number {
		const { suits } = shot.kind;
		if (!suits) return 1;
		const { data } = this.track.run;
		let sum = 0;
		let n = 0;
		for (let t = shot.from; t < Math.min(shot.to, this.track.run.length); t += 0.1, n++) {
			const state = Math.floor(data[Math.floor(t * SAMPLE_HZ) * FLOATS + 5]) as State;
			sum += suits[state] ?? 1;
		}
		return n ? sum / n : 1;
	}

	/** Go through a shot in steps: the share of it in which the camera is free and sees the runner. */
	private rehearse(shot: Shot): number {
		const { track } = this;
		const steps = 22;
		const to = Math.min(shot.to, track.run.length);
		let bad = 0;
		for (let i = 0; i < steps; i++) {
			const t = lerp(shot.from, to, i / (steps - 1));
			this.stand(shot, t, eye);
			const through = i > 0 && shot.kind.at && this.level!.space.ray(before, eye);
			before.copy(eye);
			const good = !through && this.free(eye) && this.sees(eye, track.run.posAt(t, chest).addScaledVector(UP, CHEST));
			if (good) {
				bad += this.blends() * 0.4;
				continue;
			}
			// what matters most is how it starts
			bad += i < 3 ? 3 : 1;
			if (bad > steps / 2) return 0;
		}
		return 1 - bad / steps;
	}

	/** Where a shot has the camera at run time t. */
	private stand(shot: Shot, t: number, out: Vector3): Vector3 {
		if (!shot.kind.at) return out.copy(shot.spot);
		const k = clamp((t - shot.from) / Math.max(shot.to - shot.from, 0.1), 0, 1);
		return shot.kind.at(shot, this.track, t, lerp(k, k * k * (3 - 2 * k), 0.6), out);
	}

	private free(p: Vector3): boolean {
		probe.copy(p).y -= 0.35;
		if (!this.level!.space.free(probe, 0.34, 0.7)) return false;
		for (const box of this.props) if (box.distanceToPoint(p) < 0.4) return false;
		for (const box of this.swept) if (box.distanceToPoint(p) < 0.3) return false;
		for (const q of this.route) if ((q.x - p.x) ** 2 + (q.z - p.z) ** 2 < NEAR_ROUTE ** 2) return true;
		return false;
	}

	/** 1 if a red surface is close behind the runner, seen from the eye: red on red is hard to make out. */
	private blends(): number {
		probe.subVectors(chest, eye).setLength(4).add(chest);
		const hit = this.level!.space.ray(chest, probe);
		return hit && this.reds.has(hit.body) ? 1 : 0;
	}

	private sees(from: Vector3, to: Vector3): boolean {
		const hit = this.level!.space.ray(to, from);
		if (hit && !hit.body.glass) return false;
		// decoration may pass in front, but not stay there
		for (const box of this.props)
			for (let k = 0.2; k < 1; k += 0.2) if (box.containsPoint(probe.lerpVectors(from, to, k))) return false;
		return true;
	}

	// --- the camera -------------------------------------------------------------------

	private aim(dt: number) {
		const { camera, track } = this;
		const { kind } = this.shot!;
		const shot = this.shot!;
		const t = Math.min(this.at, track.run.length);
		this.stand(shot, this.at, eye);
		// between the runner and the smooth path: steps do not shake the picture, jumps still rise in it
		track.beside(t, 0, 0, 0, target);
		chest.copy(this.position).addScaledVector(UP, CHEST);
		probe.subVectors(chest, target).multiplyScalar(0.5);
		if (this.fresh) this.sway.copy(probe);
		else this.sway.lerp(probe, ease(9, this.step));
		this.fresh = false;
		target.add(this.sway);

		const far = Math.max(eye.distanceTo(target), 0.5);
		const k = clamp((this.at - shot.from) / (Math.min(shot.to, track.run.length) - shot.from), 0, 1);
		const [a, b] = kind.lens;
		let lens = lerp(a, b, k);
		if (kind.fill)
			lens = between(MathUtils.radToDeg(2 * Math.atan(TALL / (2 * kind.fill * far))), Math.min(a, b), Math.max(a, b));
		// a tall screen sees less to the sides, so step back a little
		const half = Math.tan(MathUtils.degToRad(lens / 2)) * Math.sqrt(Math.max(1, 1.15 / camera.aspect));
		camera.fov = MathUtils.radToDeg(2 * Math.atan(half));
		camera.updateProjectionMatrix();

		camera.position.copy(eye);
		camera.up.copy(UP);
		camera.lookAt(target);
		// leave room in front of the runner, unless a menu says where they must be
		track
			.beside(t + 0.4, 0, 0, 0, probe)
			.sub(target)
			.normalize();
		const across = probe.dot(eye.sub(target).normalize().cross(UP).negate().normalize());
		const x = -this.centre - clean(across) * 0.13 * Math.max(1 - Math.abs(this.centre) * 3, 0);
		camera.rotateY(Math.atan(x * half * camera.aspect));
		camera.rotateX(Math.atan(-(kind.low ?? -0.06) * half));
		// a hand on the camera
		const s = this.real;
		const loose = half * 0.012;
		camera.rotateY(Math.sin(s * 1.3) * loose + Math.sin(s * 2.9 + 1) * loose * 0.4);
		camera.rotateX(Math.sin(s * 1.7 + 2) * loose + Math.sin(s * 3.7) * loose * 0.4);
		camera.rotateZ(MathUtils.degToRad((kind.roll ?? 0) * shot.side) + Math.sin(s * 0.9) * 0.004);

		const hit = this.level!.space.ray(chest, camera.position);
		const hidden = hit !== null && !hit.body.glass;
		// something may pass in front of the runner, but not for long; then cut to a shot that sees them
		this.lost = hidden ? this.lost + dt : 0;
		if (this.lost > 0.35 && this.at < track.run.length && this.at - shot.from > 0.5) shot.to = this.at;
	}

	/** Nothing to film: circle the start. */
	private circle(dt: number) {
		this.step = dt;
		this.speed = 0;
		const { camera } = this;
		const a = this.real * 0.1;
		camera.position.copy(this.position).add(probe.set(Math.sin(a) * 16, 9, Math.cos(a) * 16));
		camera.up.copy(UP);
		camera.lookAt(target.copy(this.position).addScaledVector(UP, 2));
		camera.rotateY(Math.atan(-this.centre * Math.tan(MathUtils.degToRad(camera.fov / 2)) * camera.aspect));
	}
}
