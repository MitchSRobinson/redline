import { UP, Vector3, along, atan2, clamp, ease, flat, flatDistance, lerp, lerpAngle, v3, yawed } from './math.ts';
import type { Act, RouteNode } from './builder.ts';
import type { Death, Level } from './level.ts';
import type { Session } from './session.ts';
import { ROLL_FALL, STATE_NAMES, State } from './player.ts';

const at = (q: Vector3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, f${(-q.z).toFixed(1)})`;

/** A point of a route that tools/pace has worked on. The routes in the level files leave these out. */
export interface Step extends RouteNode {
	/** How long jump is held from here, seconds. */
	hold?: number;
	/** How much too late the autopilot is here, seconds, or too early: people are. */
	late?: number;
}

/** How the autopilot runs, if not by the level's own route. */
export interface Manner {
	route: readonly Step[];
	/** Metres before a point at which it begins to head for the next one, which rounds the corners off. */
	look: number;
}

/**
 * The autopilot. Runs a level's route (LevelBuilder.nodes) with the same inputs a player has. It proves every level can
 * be finished and records the echoes in public/ghosts/. Everything it does goes to `log`.
 */
export class Bot {
	readonly log: string[] = [];
	fails = 0;
	gaveUp = false;
	/** Checkpoints already fallen at, when falling on purpose. */
	private readonly fallenAt = new Set<string>();
	/** The point of the route it is on the way to. */
	node = 1;
	private prev = v3();
	private hold = 0;
	private crouch = false;
	private rollHold = 0;
	private stuck = 0;
	private closest = Infinity;
	/** The direction to run in. */
	private wish = v3();
	private readonly session: Session;
	private readonly level: Level;
	/** Fall once at the start and at every checkpoint, then carry on from a standstill. */
	private readonly falling: boolean;
	private nodes: readonly Step[];
	private look = 0;

	constructor(session: Session, falling = false) {
		this.session = session;
		this.level = session.level;
		this.nodes = this.level.nodes;
		this.falling = falling;
		const { player } = this.level;
		player.onState = (from, to) =>
			this.log.push(`      ${STATE_NAMES[from]} -> ${STATE_NAMES[to]} @${at(player.pos)} v=${player.speed.toFixed(1)}`);
		this.restart(0);
	}

	/** Go on by another route, which is the same up to where the runner is. */
	follow({ route, look }: Manner) {
		this.nodes = route;
		this.look = look;
	}

	/** Pick the route up again after a fall. */
	restart(node: number) {
		this.node = Math.max(node, 1);
		this.prev.copy(this.level.player.pos);
		this.stuck = 0;
		this.closest = Infinity;
		this.crouch = false;
		this.hold = 0;
		this.wish.set(0, 0, 0);
	}

	/** Call before each step. */
	tick(dt: number) {
		const { level, nodes } = this;
		const { player } = level;
		if (this.falling) this.fallOnce();
		if (player.state === State.FROZEN || level.over) return;
		let n = nodes[Math.min(this.node, nodes.length - 1)];
		const q = player.pos;
		const segment = flat(n.p).sub(flat(this.prev));
		const dir = segment.length() > 0.05 ? segment.normalize() : player.lookDir();
		let rem = flat(n.p).sub(flat(q)).dot(dir);
		this.hold -= dt;
		this.rollHold -= dt;
		let act: Act | null = null;
		let hold = 0.7;
		const beside = () => Math.abs(n.p.clone().sub(q).dot(player.wallN)) < 2;
		if (n.act === 'go') {
			const heading = flat(player.velocity).normalize();
			if (player.state === State.WALL && beside() && flat(n.p).sub(flat(q)).dot(heading) < 0.6) rem = -1;
			if (rem <= 0 && rem > -4 && player.state === State.GROUND && flatDistance(n.p, q) > 1.8) rem = 1;
		}
		if (n.late) rem += n.late * player.speed;
		if (rem <= 0) {
			act = n.act;
			hold = n.hold ?? hold;
			this.prev.set(n.p.x, 0, n.p.z);
			this.node++;
			this.log.push(
				`${level.time.toFixed(2).padStart(7)} s  ${n.code}  runner at ${at(q)}  world ${level.clock.time.toFixed(2)}`,
			);
			this.closest = Infinity;
			this.stuck = 0;
			if (this.node >= nodes.length) {
				this.node = nodes.length - 1;
				if (level.coresLeft > 0) {
					const missed = level.cores.filter(c => !c.taken).map(c => at(c.pos));
					this.log.push(`END OF ROUTE, but the exit is locked. Cores missed at ${missed.join(' ')}`);
					this.gaveUp = true;
					this.session.giveUp('locked');
					return;
				}
			}
			n = nodes[this.node];
		}
		const to = flat(n.p).sub(flat(q));
		const near = to.length();
		if (near < this.look && this.node + 1 < nodes.length)
			to.lerp(flat(nodes[this.node + 1].p).sub(flat(q)), 1 - near / this.look);
		if (to.length() > 0.3) this.wish = to.normalize();
		if (
			player.state === State.WALL &&
			act === null &&
			(n.act === 'go' || n.act === 'jump') &&
			player.speed > 1 &&
			beside()
		) {
			this.wish = flat(player.velocity).normalize();
		}
		if (act === 'jump') {
			player.inJump = true;
			this.hold = hold;
			this.crouch = false;
		} else if (act === 'crouch') {
			this.crouch = true;
		} else if (act === 'stand') {
			this.crouch = false;
		} else if (act === 'drop') {
			this.crouch = false;
			this.rollHold = 0.12;
		}
		player.inJumpHeld = this.hold > 0;
		// roll out of big falls
		if (
			player.state === State.AIR &&
			player.velocity.y < -ROLL_FALL &&
			player.ray(along(q, UP, 0.1), along(q, UP, player.velocity.y * 0.13))
		) {
			this.rollHold = 0.2;
		}
		player.inCrouch = this.crouch || this.rollHold > 0;
		// eyes: look where we are going, a little ahead, smoothly
		if (this.wish.length() > 0.1) {
			let w = this.wish;
			if (player.state === State.WALL) w = flat(player.velocity).normalize().lerp(w, 0.25);
			player.yaw = lerpAngle(player.yaw, atan2(-w.x, -w.z), ease(9, dt));
		}
		const push = yawed(this.wish, -player.yaw);
		player.inMove.x = push.x;
		player.inMove.y = -push.z;
		player.pitch = lerp(player.pitch, clamp((n.p.y - q.y) * 0.02, -0.25, 0.2) - 0.05, ease(4, dt));
		const d = flatDistance(n.p, q);
		if (d < this.closest - 0.05) {
			this.closest = d;
			this.stuck = 0;
		} else {
			this.stuck += dt;
		}
		if (this.stuck > 4) {
			this.log.push(`STUCK on the way to ${n.code}, ${this.status()}`);
			this.session.giveUp('stuck');
		}
	}

	private fallOnce() {
		const { spawn, time } = this.level;
		const here = at(spawn.pos);
		if (this.fallenAt.has(here) || time <= 0.3) return;
		if (this.session.giveUp('test')) this.fallenAt.add(here);
	}

	/** Call when the runner dies. */
	died(why: Death) {
		const { nodes } = this;
		const { spawnNode } = this.level;
		if (why === 'test') {
			this.log.push(`fell on purpose, restarting before ${nodes[spawnNode].code}`);
			return;
		}
		this.fails++;
		this.log.push(`DIED (${why}) on the way to ${nodes[this.node].code}, ${this.status()}`);
		this.gaveUp ||= this.fails > 3;
	}

	private status(): string {
		const p = this.level.player;
		return `runner at ${at(p.pos)}, ${STATE_NAMES[p.state]}, ${p.speed.toFixed(1)} m/s`;
	}
}
