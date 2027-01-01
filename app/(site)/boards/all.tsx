import type { Metadata } from 'next';
import { kept } from '../../../server/boards.ts';
import { BOARDS_PAGE, boardPage } from '../../../src/game/pages.ts';
import { clock } from '../../../src/game/settings.ts';
import { LEVELS, SERIES } from '../../../src/levels/index.ts';
import { telling } from '../../common.ts';
import { type Row, Rows } from '../rows.tsx';
import { about, runners } from '../words.ts';

export const sayingOfAll = (): Metadata =>
	telling({
		url: BOARDS_PAGE,
		title: 'BOARDS / REDLINE',
		description: `Who is the fastest? ${LEVELS.length} levels and ${SERIES.length} series of REDLINE, a parkour game in your browser. Every time is worked out by the server, and every ghost of the first 50 can be raced.`,
		listed: true,
	});

const HEADS = { number: 'NUMBER', medal: 'MEDAL', name: 'LEVEL', value: 'BEST', small: 'FIRST / RUNNERS' };

/** Every board, and who is the first on it. */
export async function AllBoards() {
	const all = await kept.overview();
	const rowsOf = (series: number): Row[] =>
		all
			.filter(({ board }) => about(board).series === series)
			.map(({ board, total, first }) => {
				const { level, name, number } = about(board);
				return {
					number: level === undefined ? '' : number,
					medal: first?.medal ?? null,
					name: level === undefined ? 'SERIES RUN' : name,
					href: boardPage(board),
					small: first ? `${first.name} / ${runners(total)}` : 'NO ONE YET',
					value: first ? clock(first.ms) : '',
				};
			});
	return (
		<main id="main">
			<h1>BOARDS</h1>
			<p className="creed">EVERY LEVEL. EVERY RUNNER.</p>
			<aside>
				<p className="name">BE FIRST.</p>
				<p className="slabs">
					<a className="slab" href="/">
						RUN
					</a>
				</p>
			</aside>
			{SERIES.map(({ id, name, tagline }, i) => (
				<section key={id}>
					<h2>
						<b className="red">{i + 1}</b> {name}
					</h2>
					<p className="creed">{tagline}</p>
					<Rows label={name} heads={HEADS} rows={rowsOf(i)} />
				</section>
			))}
		</main>
	);
}
