import type { Metadata } from 'next';
import { cache } from 'react';
import { kept } from '../../../server/boards.ts';
import { boardKey } from '../../../server/handler.ts';
import type { RaceSent } from '../../../src/game/api.ts';
import { type Place, courseAt, runOf } from '../../../src/game/places.ts';
import { clock } from '../../../src/game/settings.ts';
import { TAPES } from '../../../server/store.ts';
import { about } from '../about.ts';
import { Cover, escaped } from '../cover.tsx';

/** A run that somebody comes here to race, as its page and its picture tell of it. */
export interface Race {
	/** All that the game needs to know of it. */
	run: RaceSent;
	place: Place;
	/** '' if nobody has such a run. */
	name: string;
	course: string;
	time: string;
	/** What is in the way of a race. The level can be run all the same. */
	why: string;
}

function told(run: RaceSent, why: string): Race | null {
	const { board, code, id, name, ms } = run;
	const on = runOf(board);
	if (!on) return null;
	const place: Place = { ...on, at: 'race', name, ...(code ? { code } : { runner: id }) };
	return { run, place, name, course: courseAt(on), time: clock(ms), why };
}

/** A shared run. Null if it is gone, or what it was run on is. */
export const raceAt = cache(async (code: string) => {
	const run = await kept.race(code);
	if (!run) return null;
	// it cannot be played back on the level as it is now
	const changed = boardKey(run.board) !== `${run.board}:${run.rev}`;
	return told(run, changed ? 'IT HAS CHANGED SINCE. TRY IT AS IT IS NOW.' : '');
});

/** The run that somebody has on a board now. Null if there is no such board. */
export const raceOn = cache(async (board: string, id: string) => {
	if (!runOf(board)) return null;
	const rev = boardKey(board).slice(board.length + 1);
	const on = await kept.ghost(board, id);
	if (!on) return told({ board, rev, id, name: '', ms: 0, tapes: [] }, 'WHOEVER THIS WAS IS NOT ON THE BOARD NOW.');
	const why = on.tapes ? '' : `ONLY THE FIRST ${TAPES} ON A BOARD HAVE A GHOST. IT CAN BE RUN WITHOUT.`;
	return told({ board, rev, id, name: on.name, ms: on.ms, tapes: on.tapes ?? [] }, why);
});

/** What it says about itself to chat apps. */
export function sayingOf(race: Race | null): Metadata {
	if (!race) return { ...about({ at: 'title' }), robots: { index: false } };
	const { place, name, course, time, why } = race;
	if (!name) return about(place);
	return about(place, {
		title: `${name}: ${time} ON ${course}`,
		description: why
			? `${place.code ? 'The level has changed since this run. Try it as it is now' : 'Try to beat it'}, in your browser. Nothing to install.`
			: 'Can you beat it? One press and you race this very run, in your browser. Nothing to install.',
		picture: place.code
			? {
					url: `/race/${place.code}/picture.png`,
					type: 'image/png',
					width: 1200,
					height: 630,
					alt: `REDLINE. ${name}: ${time} on ${course}.`,
				}
			: undefined,
	});
}

/** For somebody whose link leads nowhere. Next.js makes a 404 of its own without any of this page, so it is an ordinary one. */
const GONE = `
	<div class="race">
		<p class="name">GONE</p>
		<p class="why">WHOEVER SHARED THIS RUN HAS TAKEN IT BACK, OR PART OF THE LINK IS MISSING. THE GAME IS STILL HERE.</p>
	</div>`;

/** How wide a name is, in letters: a W takes the place of more than one. It sets its own size by that, so that it fits. */
const lettersOf = (name: string) => name.replaceAll(/[WM]/g, '$&.').length;

const wordsFor = ({ name, course, time, why }: Race) =>
	name
		? `
	<div class="race" style="--letters: ${lettersOf(name)}">
		<p>${why ? 'THE RUN OF' : 'CAN YOU BEAT'}</p>
		<p class="name">${escaped(name)}</p>
		<p><b class="red">${time}</b> ON <b>${course}</b></p>
		${why && `<p class="why">${why}</p>`}
	</div>`
		: `
	<div class="race">
		<p class="name">GONE</p>
		<p class="why">${why}</p>
		<p><b>${course}</b> IS STILL HERE</p>
	</div>`;

export const RacePage = ({ race }: { race: Race | null }) => (
	<>
		<Cover words={race ? wordsFor(race) : GONE} button={race && !race.why ? 'RACE' : 'RUN'} />
		{/* All that the race needs: the game asks the server for nothing, as a player may have turned that off */}
		<script
			id="race"
			type="application/json"
			dangerouslySetInnerHTML={{ __html: JSON.stringify(race?.run ?? null).replaceAll('<', '\\u003c') }}
		/>
	</>
);
