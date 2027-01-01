import { lettersOf } from './words.ts';

const WHAT = 'NOTHING HERE.';

/** In place of a page that is not there. */
export const Gone = () => (
	<main id="main">
		<h1 style={lettersOf(WHAT)}>{WHAT}</h1>
		<p className="creed">
			<b className="red">404</b> YOU LOOKED DOWN.
		</p>
		<p className="says">THIS ADDRESS LEADS NOWHERE, OR WHOEVER IT WAS ABOUT HAS LEFT THE BOARDS.</p>
		<aside>
			<p className="slabs">
				<a className="slab" href="/">
					RUN
				</a>
				<a className="slab ink" href="/boards">
					BOARDS
				</a>
			</p>
		</aside>
	</main>
);
