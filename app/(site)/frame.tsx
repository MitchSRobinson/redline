import type { ReactNode } from 'react';
import { preload } from 'react-dom';
import { medalShape } from '../../src/ui/medals.ts';
import { BOARDS_PAGE, PRIVACY_PAGE } from '../../src/game/pages.ts';
import { MEDALS, type Medal } from '../../src/levels/medals.ts';
import logo from '../../src/ui/frame.html' with { type: 'text' };
import './site.css';
import { You } from './you.tsx';

/** The logo of the game, and its medals, for every <use> on the page. */
const SHAPES =
	logo.slice(logo.indexOf('<symbol'), logo.indexOf('</symbol>') + 9) +
	[...MEDALS, null]
		.map(m => `<symbol id="${markOf(m)}" viewBox="-13 -16 26 32" overflow="visible">${medalShape(m)}</symbol>`)
		.join('');

function markOf(medal: Medal | null) {
	return medal ? medal.toLowerCase() : 'none';
}

export const Mark = ({ medal }: { medal: Medal | null }) => (
	<svg className={`medal ${markOf(medal)}`} role="img" aria-label={medal ?? 'NO MEDAL'}>
		<use href={`#${markOf(medal)}`} />
	</svg>
);

/**
 * The public pages look like the menus of the game and have none of it in them: a sheet of paper that ends at the red line,
 * and the city behind. They are plain HTML with plain links, so they do without any script.
 */
export function Frame({ children }: { children: ReactNode }) {
	for (const weight of ['Black', 'Bold'])
		preload(`/fonts/BarlowCondensed-${weight}.woff2`, { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
	return (
		<html lang="en">
			<body>
				<svg width="0" height="0" className="shapes" aria-hidden="true" dangerouslySetInnerHTML={{ __html: SHAPES }} />
				<a className="skip" href="#main">
					SKIP TO THE PAGE
				</a>
				<header>
					<a className="home" href="/" aria-label="REDLINE, THE GAME">
						<svg className="logo" viewBox="0 0 2897 700" aria-hidden="true">
							<use href="#logo" />
						</svg>
					</a>
					<nav aria-label="PAGES">
						<a href={BOARDS_PAGE}>BOARDS</a>
						<You />
						<a className="play" href="/">
							PLAY
						</a>
					</nav>
				</header>
				{children}
				<footer>
					<a href={PRIVACY_PAGE}>PRIVACY</a>
				</footer>
				<div className="city" aria-hidden="true">
					<img src="/poster.jpg" alt="" fetchPriority="low" />
				</div>
				<div className="line" aria-hidden="true" />
			</body>
		</html>
	);
}
