import { LEVELS, levelId } from '../levels/index.ts';
import { Run } from '../sim/run.ts';
import { playTape } from '../sim/verify.ts';
import { get } from './get.ts';
import { record, tapesOf } from './records.ts';

/** Recorded runs: the ghosts that ship with the game (public/ghosts) and those played back from tapes. */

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

/** The player's best runs, by board and time. Playing a tape back takes a few milliseconds. */
let mine: { of: string; run: Run } | null = null;

/** The player's best run of a level, or null. */
export function best(level: number): Run | null {
	const { id } = LEVELS[level];
	const of = `${id} ${record(id)?.ms}`;
	if (mine?.of === of) return mine.run;
	const tape = tapesOf(id)?.[0];
	const played = tape && playTape(LEVELS[level], tape);
	if (!played) return null;
	mine = { of, run: new Run(played.recording) };
	return mine.run;
}
