import { UP, Vector3, clamp, ease, flat, flatDistance, along, lerp, lerpAngle, v3 } from './math.ts';
import type { Act } from './builder.ts';
import type { Death, Level } from './level.ts';
import { ROLL_FALL, STATE_NAMES, State } from './player.ts';

const at = (q: Vector3) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, f${(-q.z).toFixed(1)})`;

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
	private node = 1;
	private prev = v3();
	private hold = 0;
	private crouch = false;
	private rollHold = 0;
	private stuck = 0;
	private closest = Infinity;
	private readonly level: Level;
	/** Fall once at the start and at every checkpoint, then carry on from a standstill. */
	private readonly falling: boolean;

	constructor(level: Level, falling = false) {
		this.level = level;
		this.falling = falling;
		const { player } = level;
		player.onState = (from, to) =>
			this.log.push(`      ${STATE_NAMES[from]} -> ${STATE_NAMES[to]} @${at(player.pos)} v=${player.speed.toFixed(1)}`);
		this.restart(0);
	}

	/** Pick the route up again after a fall. */
	restart(node: number) {
		this.node = Math.max(node, 1);
		this.prev.copy(this.level.player.pos);
		this.stuck = 0;
		this.closest = Infinity;
		this.crouch = false;
		this.hold = 0;
		this.level.player.inWish = null;
	}

	/** Call before each step. */
	tick(dt: number) {
		const { level } = this;
		const { player, nodes } = level;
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
		const beside = () => Math.abs(n.p.clone().sub(q).dot(player.wallN)) < 2;
		if (n.act === 'go') {
			const heading = flat(player.velocity).normalize();
			if (player.state === State.WALL && beside() && flat(n.p).sub(flat(q)).dot(heading) < 0.6) rem = -1;
			if (rem <= 0 && rem > -4 && player.state === State.GROUND && flatDistance(n.p, q) > 1.8) rem = 1;
		}
		if (rem <= 0) {
			act = n.act;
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
					level.kill('locked');
					return;
				}
			}
			n = nodes[this.node];
		}
		const to = flat(n.p).sub(flat(q));
		if (to.length() > 0.3) player.inWish = to.normalize();
		if (
			player.state === State.WALL &&
			act === null &&
			(n.act === 'go' || n.act === 'jump') &&
			player.speed > 1 &&
			beside()
		) {
			player.inWish = flat(player.velocity).normalize();
		}
		if (act === 'jump') {
			player.inJump = true;
			this.hold = 0.7;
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
		if (player.inWish && player.inWish.length() > 0.1) {
			let w: Vector3 = player.inWish;
			if (player.state === State.WALL) w = flat(player.velocity).normalize().lerp(w, 0.25);
			player.yaw = lerpAngle(player.yaw, Math.atan2(-w.x, -w.z), ease(9, dt));
		}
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
			level.kill('stuck');
		}
	}

	private fallOnce() {
		const { spawn, time } = this.level;
		const here = at(spawn.pos);
		if (this.fallenAt.has(here) || time <= 0.3) return;
		this.fallenAt.add(here);
		this.level.kill('test');
	}

	/** Call when the runner dies, before the respawn. */
	died(why: Death) {
		const { nodes, spawnNode } = this.level;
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
