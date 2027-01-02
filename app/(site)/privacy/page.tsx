import type { Metadata } from 'next';
import { google } from '../../../server/boards.ts';
import { PRIVACY_PAGE } from '../../../src/game/pages.ts';
import { telling } from '../../common.ts';
import { lettersOf } from '../words.ts';

const CREED = "DON'T LOOK DOWN.";

export const metadata: Metadata = telling({
	url: PRIVACY_PAGE,
	title: 'PRIVACY / REDLINE',
	description: 'What REDLINE, a parkour game in your browser, stores about you, why, for how long, and who sees it.',
	listed: true,
});

/**
 * What is stored of whom. Every sentence here has to be true of the code: whoever changes what is kept, in src/game/ or in
 * server/, changes it here as well. Where nobody can sign in, it does not speak of accounts.
 */
export default function Page() {
	const accounts = google !== null;
	return (
		<main id="main" className="prose">
			<h1>PRIVACY</h1>
			<p className="creed">WHAT IS STORED, WHY, AND WHO SEES IT.</p>
			<aside>
				<p className="name" style={lettersOf(CREED)}>
					{CREED}
				</p>
				<p className="slabs">
					<a className="slab" href="/">
						RUN
					</a>
				</p>
			</aside>
			<section>
				<h2>IN SHORT</h2>
				<ul>
					<li>You can play without an account, and without being on any board.</li>
					<li>No email address, real name or picture is stored, or asked for.</li>
					<li>There are no ads, and nothing that follows you around.</li>
					<li>In the game, SETTINGS has a row that deletes what the server has of you.</li>
				</ul>
			</section>
			<section>
				<h2>IN YOUR BROWSER</h2>
				<p>
					The game keeps your settings, the levels you have finished, your best times and their ghosts in your browser.
					With them is a secret key, made at random, that tells the server which runs are yours. They stay until you
					clear the data of this site in your browser.
				</p>
				{accounts && (
					<p>
						A cookie keeps you signed in, until 90 days after you were last here. Two others are only there while you
						sign in, for 30 minutes at most. Signing out puts what belongs to your account aside in that browser, under
						a code that is the same whenever you sign in, and there it waits for you. On a computer that is not yours,
						clear the data of this site afterwards.
					</p>
				)}
			</section>
			<section>
				<h2>ON THE BOARDS</h2>
				<p>
					While ONLINE is on, your best runs are sent to the server: what you pressed and where you looked, moment by
					moment. The server runs them again to work out your time. It stores the time, the name that you go by in the
					game, when you last sent something, a code that is made from your key, and one that is made from the run, so
					that nobody else can send the same. Of the first 50 on a board it also stores the run, so that others can race
					it.
				</p>
				<p>
					Everyone can see the times, the names, the runs and the code made from your key: on the boards, on a page with
					all that is yours, which has that code in its address, and as your ghost. A board is deleted once nobody has
					run on it for 90 days.
				</p>
				<p>
					A run that you SHARE is stored too, with when you last shared it. Everyone who has the link can race it, and
					it is on the page with your runs. It stays until you have yourself deleted, or have shared 100 others after
					it.
				</p>
				<p>
					With ONLINE off the game sends nothing, unless you ask to be {accounts ? 'signed out or deleted' : 'deleted'}.
					The boards are not shown either.
				</p>
			</section>
			{accounts && (
				<section>
					<h2>WITH AN ACCOUNT</h2>
					<p>
						An account is there so that you have the same times everywhere, and a name that nobody else has. You sign in
						with Google. All we ask Google for is the number it has for you. We store a code made from that number, and
						not the number.
					</p>
					<p>
						Beside that we store the name you choose, when you made the account, which levels you have finished or
						opened, settings such as look speed and volume and when you last changed them, and a code for each browser
						that you have signed in with, and since when. Of these, others only see the name, and the code of the
						browser in which you made the account. They stay until you delete the account. While a browser is signed in,
						we also store when that was last used, to within a day. That goes when you sign out, or after 90 days.
					</p>
				</section>
			)}
			<section>
				<h2>AGAINST FLOODS</h2>
				<p>
					The server counts how often an internet address asks for something, so that nobody can block it for the
					others. For that it stores a code made from the address, never the address.{' '}
					{accounts && 'In the same way it counts how often an account changes its name. '}There is a new code for each
					day at the latest, and the old ones are deleted.
				</p>
			</section>
			<section>
				<h2>WHO ELSE IS INVOLVED</h2>
				<ul>
					<li>
						<b>Vercel</b> runs the server. Everything you ask this site for goes through it, so it sees your internet
						address and what browser you have, and may keep a record of that for a while. It also keeps copies of what
						everyone can see, so that the database need not be asked each time. Those of the boards are made anew when
						something on them changes or is deleted, and after about a week at the latest. Those of a run that others
						can race stay until its runner is deleted.
					</li>
					<li>
						<b>Neon</b> runs the database, in London, where everything is that the server stores. What is deleted there
						can be brought back for a short time, in case something breaks.
					</li>
					{accounts && (
						<li>
							<b>Google</b> learns that you sign in here, and when. If you never do, it learns nothing: no part of this
							site comes from there.
						</li>
					)}
				</ul>
				<p>Nobody else gets anything, and nothing is sold.</p>
			</section>
			<section>
				<h2>TO BE DELETED</h2>
				<p>
					In the game, go to SETTINGS and choose{' '}
					{accounts ? 'FORGET ME, or DELETE ACCOUNT if you have one' : 'FORGET ME'}. It takes your runs, your shared
					links and your name off the server
					{accounts && ', and the account with all that is stored for it'}, at once. Copies of a board may be seen for
					some minutes more, and those of a ghost for an hour. Should something break at that moment, it can take the
					week that a copy lasts.
				</p>
				<p>
					What is in your browser stays there until you clear the data of this site
					{accounts && ', but for the times of your account that were run in others'}. Do that last: without the key in
					it
					{accounts ? ', or an account,' : ''} nobody can tell which runs were yours.
				</p>
			</section>
		</main>
	);
}
