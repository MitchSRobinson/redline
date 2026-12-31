import type { Vector3 } from './math.ts';

/** A burst of shards. They live on world time, so they hang in the air when the runner stops. */
export interface Burst {
	/** Where the shards start: a box around `at`, `extent` each way, turned by `yaw`. */
	at: Vector3;
	extent: Vector3;
	yaw?: number;
	count: number;
	/** They fly away from here. */
	from: Vector3;
	/** And are carried along by this velocity. */
	push: Vector3;
	power: number;
	size: number;
	life?: number;
	look?: 'red' | 'black' | 'grey';
}

/** What the simulation needs from whatever is showing it. The checks run it with `silent`. */
export interface Host {
	/** Play a sound: a name in public/audio, gain in dB, playback rate, random variation of that rate, and where. */
	sound(name: string, db?: number, rate?: number, jitter?: number, at?: Vector3): void;
	burst(b: Burst): void;
	/** Flash words across the screen, one after the other. */
	flash(words: readonly string[]): void;
	hint(text: string): void;
	/** The name of a move, above the flow line. */
	trick(text: string): void;
	corePop(): void;
	/** Slow time to `scale` for some real seconds: near-stillness sells an impact. */
	hitstop(scale: number, seconds: number): void;
	/** Add camera shake, 0..1. */
	shake(amount: number): void;
}

export const silent: Host = {
	sound() {},
	burst() {},
	flash() {},
	hint() {},
	trick() {},
	corePop() {},
	hitstop() {},
	shake() {},
};
