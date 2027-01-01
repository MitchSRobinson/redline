import { UP, Vector3, atan2, hypot, turned, v3, yawed } from './math.ts';
import { Body, Space } from './physics.ts';
import {
	type AnyThing,
	Bar,
	Check,
	Core,
	Crumble,
	Exit,
	Flip,
	Glass,
	Hazard,
	type HazardKind,
	Platform,
	Say,
	Spring,
	Zip,
} from './things.ts';

/** A white block, as it is drawn. Its `body` is where it is. */
export interface Solid {
	body: Body;
	size: Vector3;
	/** 0..1, how strongly it turns red as the runner approaches: 1 means "this is the way". */
	path: number;
	/** A whole building that falls away into the white: draw windows and a lip under the roof line. */
	tower: boolean;
}

/** Decoration from the kit, without collision. */
export interface Prop {
	name: string;
	pos: Vector3;
	yaw: number;
}

/** Lettering painted on the floor. */
export interface Paint {
	text: string;
	pos: Vector3;
	yaw: number;
	/** Letter height, metres. */
	size: number;
	red: boolean;
}

export type Act = 'go' | 'jump' | 'crouch' | 'stand' | 'drop';

export interface RouteNode {
	p: Vector3;
	act: Act;
	/** How it was written in the level file, for the autopilot's log. */
	code: string;
}

export interface Place {
	pos: Vector3;
	yaw: number;
}

const RAD = Math.PI / 180;

/**
 * The language levels are written in. `Level` extends this with the rules of play.
 *
 * Coordinates are (x right, y up, f forward) in metres, inside a frame that at() and rel() move around, so a level can
 * turn a corner and carry on counting from zero. Sizes are w (across), h (up), l (along the run).
 * x is a piece's centre, f its near edge, and y its TOP for things you stand on (plat, mover, crumble, flip) but its
 * BOTTOM for things you go around or over (wall, vbox, glass, flipwall, hazard).
 * A flat jump covers about 6.9 m at sprint speed, 9 m in full flow and 10 m or more out of a slide. Runners arrive at 9
 * to 15 m/s, so give landings 6 m or more. Two walls up to 7 m apart can be kicked between without aiming.
 * Gain height with ramps, wall runs, bars and springs, which keep speed; a climb breaks the run.
 *
 * `path` (0..1) is how strongly a surface turns red as the runner approaches: 1 means "this is the way".
 * `nowall` stops wall runs on a surface.
 */
export class LevelBuilder {
	/** Something repeats the run a couple of seconds behind. */
	hasHunter = false;
	start: Place = { pos: v3(), yaw: 0 };
	readonly space = new Space();
	readonly solids: Solid[] = [];
	readonly props: Prop[] = [];
	readonly paint: Paint[] = [];
	readonly things: AnyThing[] = [];
	readonly cores: Core[] = [];
	coresLeft = 0;
	exit!: Exit;
	/** The route, which drives the autopilot. */
	readonly nodes: RouteNode[] = [];
	/** Lowest walkable height, for deciding when a fall is final. */
	minY = 0;

	private origin = v3();
	private yaw = 0;

	/**
	 * Which way the autopilot goes. false: the clean line that the echo shows. true: the fast one, with the shortcut:
	 *   if (b.red) b.jump(3, 40);
	 *   else b.go(0, 48);
	 * Only the route may depend on it, never the pieces.
	 */
	readonly red: boolean;

	constructor(red = false) {
		this.red = red;
	}

	// --- frame -------------------------------------------------------------------
	/** Put the frame at an absolute position. yaw is in degrees, clockwise seen from above. */
	at(x: number, y: number, f: number, yaw = 0) {
		this.origin = v3(x, y, -f);
		this.yaw = -yaw * RAD;
	}

	/** Move the frame relative to where it is now: rel(0, 0, 40, 90) is "after 40 m, turn right". */
	rel(x: number, y: number, f: number, yaw = 0) {
		this.origin = this.point(x, y, f);
		this.yaw -= yaw * RAD;
	}

	/** Frame coordinates to world space. */
	point(x: number, y: number, f: number): Vector3 {
		return yawed(v3(x, y, -f), this.yaw).add(this.origin);
	}

	// --- solids ------------------------------------------------------------------
	private block(pos: Vector3, quat: Body['quat'], size: Vector3, path: number, tower: boolean, nowall: boolean) {
		const body = this.space.add(new Body(pos, quat, size));
		body.nowall = nowall;
		this.solids.push({ body, size, path, tower });
	}

	/** The box every solid piece is made of, by its centre. `tower` draws windows. */
	solid(x: number, y: number, f: number, size: Vector3, path = 0, tower = false, nowall = false) {
		const quat = turned(UP, this.yaw);
		this.block(this.point(x, y, f), quat, size, path, tower, nowall);
	}

	/** A roof to run on: top at y, near edge at f. With h = 0 it is a whole building that falls away into the white. */
	plat(x: number, y: number, f: number, w: number, l: number, h = 0, path = 0) {
		const tower = h <= 0;
		if (tower) h = 70;
		this.minY = Math.min(this.minY, this.point(x, y, f).y);
		this.solid(x, y - h / 2, f + l / 2, v3(w, h, l), path, tower, tower);
	}

	/** A free-standing block, bottom at y. Runnable and climbable unless nowall. */
	wall(x: number, y: number, f: number, w: number, h: number, l: number, path = 1, nowall = false) {
		this.solid(x, y + h / 2, f + l / 2, v3(w, h, l), path, false, nowall);
	}

	/** A low block to vault: a wall you cannot wall-run. */
	vbox(x: number, y: number, f: number, w: number, h: number, l: number) {
		this.wall(x, y, f, w, h, l, 1, true);
	}

	/** A slope from (y0, f0) to (y1, f1). Sliding down one builds speed. */
	ramp(x: number, y0: number, f0: number, y1: number, f1: number, w: number, path = 1) {
		const rise = y1 - y0;
		const run = f1 - f0;
		const tilt = atan2(rise, run);
		const quat = turned(UP, this.yaw).multiply(turned(v3(1, 0, 0), tilt));
		const top = this.point(x, (y0 + y1) / 2, (f0 + f1) / 2);
		const pos = top.add(v3(0, -0.25, 0).applyQuaternion(quat));
		this.block(pos, quat, v3(w, 0.5, hypot(rise, run) + 0.3), path, false, true);
	}

	// --- things ------------------------------------------------------------------
	private add<T extends AnyThing>(t: T): T {
		if ('body' in t) this.space.add(t.body);
		this.things.push(t);
		return t;
	}

	/** A red core. The exit stays locked until every core is taken. A bigger `size` is easier to catch. */
	core(x: number, y: number, f: number, size?: number) {
		this.cores.push(this.add(new Core(this.point(x, y, f), this.yaw, size)));
		this.coresLeft++;
	}

	/** The exit. */
	goal(x: number, y: number, f: number, yaw = 0) {
		this.exit = this.add(new Exit(this.point(x, y, f), this.yaw - yaw * RAD));
	}

	/** A pane that only breaks at `need` m/s or more. */
	glass(x: number, y: number, f: number, w: number, h: number, need = 8) {
		this.add(new Glass(this.point(x, y + h / 2, f), this.yaw, v3(w, h, 0.1), need));
	}

	/** A horizontal pane, broken by falling through it. */
	floorGlass(x: number, y: number, f: number, w: number, l: number) {
		this.add(new Glass(this.point(x, y, f + l / 2), this.yaw, v3(w, 0.1, l), 9));
	}

	/** A launch pad: vy up, vf forward. */
	spring(x: number, y: number, f: number, vy: number, vf = 0) {
		this.minY = Math.min(this.minY, this.point(x, y, f).y);
		this.add(new Spring(this.point(x, y, f), this.yaw, vy, vf));
	}

	/** A zip line between two points. Reach is about 2 m above the feet. */
	zip(x0: number, y0: number, f0: number, x1: number, y1: number, f1: number) {
		this.add(new Zip(this.point(x0, y0, f0), this.point(x1, y1, f1)));
	}

	/** A bar to swing on, across the run, y at the bar. */
	bar(x: number, y: number, f: number, w = 3.2) {
		this.add(new Bar(this.point(x, y, f), this.yaw, w / 2));
	}

	/**
	 * A platform that drifts by (dx, dy, df) and back once per `period`.
	 * `phase` is 0..1: where in its cycle it starts.
	 */
	mover(
		x: number,
		y: number,
		f: number,
		w: number,
		l: number,
		dx: number,
		dy: number,
		df: number,
		period = 4,
		phase = 0,
	) {
		const h = 0.6;
		const a = this.point(x, y - h / 2, f + l / 2);
		const b = this.point(x + dx, y + dy - h / 2, f + df + l / 2);
		this.add(new Platform(this.yaw, v3(w, h, l), a, b, period, phase));
		this.minY = Math.min(this.minY, a.y, b.y);
	}

	/**
	 * Black, so it kills. slam drops hard and rises slowly, slide goes back and forth by [dx, dy, df], spin turns,
	 * still stays where it is.
	 * `period` is seconds per cycle, `phase` is 0..1: where in its cycle it starts.
	 */
	hazard(
		kind: HazardKind,
		x: number,
		y: number,
		f: number,
		w: number,
		h: number,
		l: number,
		[dx, dy, df]: readonly [number, number, number] = [0, 0, 0],
		period = 2,
		phase = 0,
	) {
		const a = this.point(x, y + h / 2, f + l / 2);
		const b = this.point(x + dx, y + dy + h / 2, f + df + l / 2);
		this.add(new Hazard(kind, this.yaw, v3(w, h, l), a, b, period, phase));
	}

	/** A platform that falls `delay` seconds after you land on it. */
	crumble(x: number, y: number, f: number, w: number, l: number, delay = 0.55) {
		this.add(new Crumble(this.point(x, y - 0.225, f + l / 2), this.yaw, v3(w, 0.45, l), delay));
		this.minY = Math.min(this.minY, this.point(x, y, f).y);
	}

	/** A platform that is solid only while the number of jumps so far is even (g = 0) or odd (g = 1). */
	flip(g: 0 | 1, x: number, y: number, f: number, w: number, l: number) {
		this.add(new Flip(this.point(x, y - 0.3, f + l / 2), this.yaw, v3(w, 0.6, l), g));
		this.minY = Math.min(this.minY, this.point(x, y, f).y);
	}

	/** The same, as a wall: bottom at y. */
	flipwall(g: 0 | 1, x: number, y: number, f: number, w: number, h: number, l: number) {
		this.add(new Flip(this.point(x, y + h / 2, f + l / 2), this.yaw, v3(w, h, l), g));
	}

	/** A checkpoint line. Cores built before it must be taken first, so build pieces in the order they are met. */
	check(x: number, y: number, f: number, w = 9) {
		this.add(new Check(this.point(x, y, f), this.yaw, w, this.cores.length, this.nodes.length));
	}

	/**
	 * Flash `words` one by one across the screen, and show `hint` below, when the runner gets here.
	 * {jump}, {slide}, {run}, {look}, {line}, {respawn} and {restart} in a hint become the key or button in use.
	 */
	say(x: number, y: number, f: number, words: string[], hint = '') {
		this.add(new Say(this.point(x, y, f), this.yaw, words, hint));
	}

	/** Decoration from the kit, without collision. Names are in tools/make_models.py. */
	prop(name: string, x: number, y: number, f: number, yaw = 0) {
		this.props.push({ name, pos: this.point(x, y, f), yaw: this.yaw - yaw * RAD });
	}

	/** Lettering painted on the floor: black, or red where the floor is not. '>>>' and '<<<' mark a turn. */
	text(text: string, x: number, y: number, f: number, size = 2, red = false) {
		this.paint.push({ text, pos: this.point(x, y, f), yaw: this.yaw, size, red });
	}

	// --- route ---------------------------------------------------------------------
	// What the autopilot does, in order. It proves the level can be finished and records the echo, so a level change
	// nearly always needs a matching route change. Points have no height: the run decides that.
	private route(x: number, f: number, act: Act) {
		this.nodes.push({ p: this.point(x, 0, f), act, code: `${act}(${+x.toFixed(2)}, ${+f.toFixed(2)})` });
	}

	/** Run through this point. */
	go(x: number, f: number) {
		this.route(x, f, 'go');
	}

	/** Press jump here and hold it: a full jump, a wall kick, a climb. */
	jump(x: number, f: number) {
		this.route(x, f, 'jump');
	}

	/** Crouch from f for l metres. Use crouch() alone when something else, like a jump, ends the slide. */
	slide(x: number, f: number, l: number) {
		this.route(x, f, 'crouch');
		this.route(x, f + l, 'stand');
	}

	crouch(x: number, f: number) {
		this.route(x, f, 'crouch');
	}

	/** Let go of a wire here. */
	drop(x: number, f: number) {
		this.route(x, f, 'drop');
	}

	/** Where the run starts. Call it first: it is also the first point of the route. */
	begin(x: number, y: number, f: number) {
		this.start = { pos: this.point(x, y, f), yaw: this.yaw };
		this.nodes.push({ p: this.start.pos.clone(), act: 'go', code: 'begin' });
	}
}
