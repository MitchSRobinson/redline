import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ROWS } from '../../../../server/kept.ts';
import { boardPage, runnerPage } from '../../../../src/game/pages.ts';
import { courseAt, pathOf, runOf } from '../../../../src/game/places.ts';
import { clock } from '../../../../src/game/settings.ts';
import { MEDALS } from '../../../../src/levels/medals.ts';
import { drawn, telling } from '../../../common.ts';
import { Mark } from '../../frame.tsx';
import { Rows } from '../../rows.tsx';
import { about, boards, lettersOf, racePage, splitsIn } from '../../words.ts';
import { bestOf, runnerAt } from '../runner.ts';

/**
 * /runners/<id>: made for every visit, from what is kept, as anybody can make up ids without end. Whoever is on no board is
 * not found, which costs no question.
 */
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

/** The page of a board that somebody is on, at their row. */
const at = (board: string, rank: number, id: string) => {
	const page = Math.ceil(rank / ROWS);
	return `${boardPage(board)}${page > 1 ? `?page=${page}` : ''}#${id}`;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const runner = await runnerAt((await params).id);
	if (!runner) return {};
	const { id, name, places } = runner;
	const { board, rank } = bestOf(runner);
	const url = runnerPage(id);
	return telling({
		url,
		title: `${name} / REDLINE`,
		description: `On ${boards(places.length).toLowerCase()} of REDLINE, a parkour game in your browser. Best: #${rank} on ${courseAt(runOf(board)!)}.${places.some(p => p.ghost) ? ' Race their ghost.' : ''}`,
		picture: drawn(`${url}/picture.png`, `REDLINE. ${name}, #${rank} on ${courseAt(runOf(board)!)}.`),
	});
}

export default async function Page({ params }: Props) {
	const runner = (await runnerAt((await params).id)) ?? notFound();
	const { id, name, places, medals, shared } = runner;
	const best = bestOf(runner);
	const ghosts = places.filter(p => p.ghost);
	return (
		<main id="main">
			<h1 style={lettersOf(name)}>{name}</h1>
			<p className="creed">
				<b className="red">ON {boards(places.length)}</b>
			</p>
			<ul className="goals" aria-label="MEDALS">
				{MEDALS.map(m => (
					<li key={m} className={medals[m] ? undefined : 'no'}>
						<Mark medal={m} /> {medals[m]}
					</li>
				))}
			</ul>
			<aside>
				<p className="number">#{best.rank}</p>
				<p className="name" style={lettersOf(about(best.board).name)}>
					{about(best.board).name}
				</p>
				<p className="time">{clock(best.ms)}</p>
				{best.ghost && (
					<p className="slabs">
						<a className="slab" href={racePage(best.board, id)} rel="nofollow">
							RACE
						</a>
					</p>
				)}
			</aside>
			<h2>BEST RUNS</h2>
			{!ghosts.length && <p className="note">ONLY THE FIRST 50 ON A BOARD LEAVE A GHOST.</p>}
			<Rows
				label="BEST RUNS"
				cls="ranks"
				heads={{
					number: 'NUMBER',
					medal: 'MEDAL',
					name: 'LEVEL',
					more: 'RANK',
					value: 'TIME',
					race: 'RACE',
					small: 'EACH LEVEL',
				}}
				rows={places.map(p => ({
					number: about(p.board).number,
					medal: p.medal,
					name: about(p.board).name,
					href: at(p.board, p.rank, id),
					quiet: p.rank > ROWS,
					small: splitsIn(p.splits),
					more: (
						<>
							<b>#{p.rank}</b> OF {p.total}
						</>
					),
					value: clock(p.ms),
					race: p.ghost ? racePage(p.board, id) : undefined,
				}))}
			/>
			{shared.length > 0 && (
				<>
					<h2>SHARED RUNS</h2>
					<Rows
						label="SHARED RUNS"
						heads={{ number: 'NUMBER', name: 'LEVEL', value: 'TIME', race: 'RACE', small: 'CHANGED' }}
						rows={shared.map(({ code, board, ms, changed }) => ({
							number: about(board).number,
							name: about(board).name,
							href: pathOf({ at: 'race', code }),
							quiet: true,
							small: changed ? 'THE LEVEL HAS CHANGED SINCE' : '',
							value: clock(ms),
							race: changed ? undefined : pathOf({ at: 'race', code }),
						}))}
					/>
				</>
			)}
		</main>
	);
}
