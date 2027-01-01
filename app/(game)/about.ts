import type { Metadata } from 'next';
import { type Place, pathOf, titleOf } from '../../src/game/places.ts';
import { telling } from '../common.ts';

const DESCRIPTION =
	'Run, slide and wall-kick across a white city above the clouds, against the clock. The world moves only while you do.';

type Said = { title: string; description: string; picture?: Parameters<typeof telling>[0]['picture'] };

/**
 * What a page of the game says about itself. Search engines are to list the title only: to them all the others are the same
 * loading page, and what is on a board is on a page of its own, in app/(site)/. A page that is about one run has more to
 * `say`.
 */
export function about(place: Place, say?: Said): Metadata {
	const url = pathOf(place);
	const title = titleOf(place);
	const first = url === '/';
	return telling({
		url,
		title,
		description: say?.description ?? `A first-person parkour game in your browser. ${DESCRIPTION}`,
		shared: {
			title: say?.title ?? (first ? 'REDLINE: first-person parkour in your browser' : title),
			description: say?.description ?? `${DESCRIPTION} Nothing to install.`,
		},
		picture: say?.picture,
		listed: first,
	});
}
