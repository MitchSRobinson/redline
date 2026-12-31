import { levelId } from '../levels/index.ts';
import { FLOATS, Run } from '../sim/run.ts';
import { get } from './get.ts';
import { save } from './settings.ts';

/** Recorded runs: the ghosts that ship with the game (public/ghosts) and the player's own best, kept in the browser. */

const key = (level: number) => `redline.best.${levelId(level)}`;
const ghosts = new Map<number, Promise<Run>>();

/**
 * The recorded run of a level: the par time, the film behind the menu, and the echo until there is a better one. If it
 * cannot be fetched the run is empty, and the level can be played all the same.
 */
export function ghost(level: number): Promise<Run> {
	let run = ghosts.get(level);
	if (!run) {
		run = get(`ghosts/${levelId(level)}.run`)
			.then(b => new Run(new Float32Array(b)))
			.catch(error => {
				console.warn('playing without an echo:', error);
				ghosts.delete(level);
				return new Run();
			});
		ghosts.set(level, run);
	}
	return run;
}

export function best(level: number): Run | null {
	try {
		const kept = localStorage.getItem(key(level));
		if (!kept) return null;
		const bytes = Uint8Array.from(atob(kept), c => c.charCodeAt(0));
		const data = new Float32Array(bytes.buffer);
		return data.length >= FLOATS * 2 && data.length % FLOATS === 0 ? new Run(data) : null;
	} catch {
		return null;
	}
}

export function keepBest(level: number, recording: readonly number[]) {
	if (!save.enabled) return;
	const bytes = new Uint8Array(new Float32Array(recording).buffer);
	let text = '';
	for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
	try {
		localStorage.setItem(key(level), btoa(text));
	} catch {
		// no room: the time still counts, only its echo is lost
	}
}
