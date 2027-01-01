import type { Metadata } from 'next';
import { about } from '../../about.ts';
import { Cover, escaped } from '../../cover.tsx';
import { type Race, raceAt } from '../race.ts';

/**
 * The page of a shared run. It is made when somebody first asks for it, and then kept, so that the next ones do not wake
 * the database. If that is away when it is time for a new one, the old one stays, until it is too old: see next.config.ts.
 */
export const revalidate = 3600;
export const generateStaticParams = () => [];

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const race = await raceAt((await params).code);
	if (!race) return { ...about({ at: 'title' }), robots: { index: false } };
	const { place, name, course, time, changed } = race;
	return about(place, {
		title: `${name}: ${time} ON ${course}`,
		description: changed
			? 'The level has changed since this run. Try it as it is now, in your browser. Nothing to install.'
			: 'Can you beat it? One press and you race this very run, in your browser. Nothing to install.',
		picture: {
			url: `/race/${place.code}/picture.png`,
			type: 'image/png',
			width: 1200,
			height: 630,
			alt: `REDLINE. ${name}: ${time} on ${course}.`,
		},
	});
}

/** For somebody whose link leads nowhere. Next.js makes a 404 of its own without any of this page, so it is an ordinary one. */
const GONE = `
	<div class="race">
		<p class="name">GONE</p>
		<p class="why">WHOEVER SHARED THIS RUN HAS TAKEN IT BACK, OR PART OF THE LINK IS MISSING. THE GAME IS STILL HERE.</p>
	</div>`;

/** The name sets its own size, so that it fits. */
const wordsFor = ({ name, letters, course, time, changed }: Race) => `
	<div class="race" style="--letters: ${letters}">
		<p>${changed ? 'THE RUN OF' : 'CAN YOU BEAT'}</p>
		<p class="name">${escaped(name)}</p>
		<p><b class="red">${time}</b> ON <b>${course}</b></p>
		${changed ? '<p class="why">IT HAS CHANGED SINCE. TRY IT AS IT IS NOW.</p>' : ''}
	</div>`;

export default async function Page({ params }: Props) {
	const race = await raceAt((await params).code);
	return (
		<>
			<Cover words={race ? wordsFor(race) : GONE} button={race && !race.changed ? 'RACE' : 'RUN'} />
			{/* All that the race needs: the game asks the server for nothing, as a player may have turned that off */}
			<script
				id="race"
				type="application/json"
				dangerouslySetInnerHTML={{ __html: JSON.stringify(race?.run ?? null).replaceAll('<', '\\u003c') }}
			/>
		</>
	);
}
