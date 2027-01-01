import type { Metadata } from 'next';
import { type Place, pathOf, titleOf } from '../../src/game/places.ts';

const DESCRIPTION =
	'Run, slide and wall-kick across a white city above the clouds, against the clock. The world moves only while you do.';

/**
 * What a page of the game says about itself to browsers, search engines and chat apps. Search engines are to list the title
 * only: to them all the others are the same loading page, and what is on a board will be on a page of its own.
 */
export function about(place: Place): Metadata {
	const url = pathOf(place);
	const title = titleOf(place);
	return {
		title,
		description: `A first-person parkour game in your browser. ${DESCRIPTION}`,
		alternates: { canonical: url },
		robots: url === '/' ? undefined : { index: false },
		// The preview of a shared link. Apps remember a picture by its address: give a new one a new name.
		openGraph: {
			type: 'website',
			siteName: 'REDLINE',
			locale: 'en_US',
			url,
			title: url === '/' ? 'REDLINE: first-person parkour in your browser' : title,
			description: `${DESCRIPTION} Nothing to install.`,
			images: {
				url: '/dont-look-down.jpg',
				type: 'image/jpeg',
				width: 1600,
				height: 840,
				alt: "REDLINE. Don't look down. A red runner leaps between platforms high above the clouds.",
			},
		},
		twitter: { card: 'summary_large_image' },
	};
}
