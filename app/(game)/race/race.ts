import { cache } from 'react';
import { raceOf } from '../../../server/boards.ts';
import { boardKey } from '../../../server/handler.ts';
import { courseAt, runOf } from '../../../src/game/places.ts';
import { clock } from '../../../src/game/settings.ts';

/** A shared run, as its page and its picture tell of it. Null if it is gone, or what it was run on is. */
export const raceAt = cache(async (code: string) => {
	const run = await raceOf(code);
	const place = run && runOf(run.board);
	if (!place) return null;
	return {
		run,
		place: { ...place, at: 'race' as const, code, name: run.name },
		name: run.name,
		course: courseAt(place),
		time: clock(run.ms),
		/** How wide the name is, in letters: a W takes the place of more than one. */
		letters: run.name.replaceAll(/[WM]/g, '$&.').length,
		/** The run cannot be played back on the level as it is now. */
		changed: boardKey(run.board) !== `${run.board}:${run.rev}`,
	};
});
export type Race = NonNullable<Awaited<ReturnType<typeof raceAt>>>;
