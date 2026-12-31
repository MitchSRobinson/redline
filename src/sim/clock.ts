import { ease, lerp, smoothstep } from './math.ts';

/** Its speed while the runner stands still. */
const STILL = 0.035;

/**
 * The world clock is the central rule: it runs at full speed only while the runner does.
 * Anything in the world that moves must be a function of `time`, never of real time.
 */
export class Clock {
	/** Seconds of world time so far. */
	time = 0;
	/** The same, one tick ago, so that drawing can fall between ticks. */
	before = 0;
	/** How fast the world is moving right now, 0.03 .. 1. */
	speed = STILL;

	reset() {
		this.time = 0;
		this.before = 0;
		this.speed = STILL;
	}

	tick(runnerSpeed: number, dt: number) {
		const to = lerp(STILL, 1, smoothstep(0.3, 7, runnerSpeed));
		this.speed = lerp(this.speed, to, ease(9, dt));
		this.time += dt * this.speed;
	}

	/** World time at `alpha` (0..1) between the last two ticks. */
	at(alpha: number): number {
		return lerp(this.before, this.time, alpha);
	}
}
