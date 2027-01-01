import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { kept } from '../../../server/boards.ts';
import type { Part } from '../../../server/kept.ts';
import { BOARDS_PAGE, boardPage, runnerPage } from '../../../src/game/pages.ts';
import { courseAt, pathOf, runOf } from '../../../src/game/places.ts';
import { clock, gap } from '../../../src/game/settings.ts';
import { LEVELS, SERIES } from '../../../src/levels/index.ts';
import { MEDALS, goalsOf, goalsOfSeries } from '../../../src/levels/medals.ts';
import { goalClock } from '../../../src/ui/medals.ts';
import { drawn, telling } from '../../common.ts';
import { Mark } from '../frame.tsx';
import { Rows } from '../rows.tsx';
import { about, lettersOf, racePage, runners, splitsIn } from '../words.ts';

/** What of a board somebody asks for. Anybody can make these up. */
export interface Asked {
	board: string;
	/** Part of a name. '' for everyone. */
	text: string;
	page: number;
}

const partOf = cache(async (board: string, text: string, page: number) =>
	text ? kept.search(board, text, page) : kept.page(board, page),
);

/** The first page of each board may be listed, and nothing else of it. */
export async function sayingOf({ board, text, page }: Asked): Promise<Metadata> {
	const part = await partOf(board, text, page);
	if (!part) return {};
	const course = courseAt(runOf(board)!);
	const more = text ? 'SEARCH THE ' : page > 1 ? `PAGE ${page} OF THE ` : '';
	const [first] = part.rows;
	const fastest = first && !more ? ` The fastest is ${first.name} in ${clock(first.ms)}.` : '';
	return telling({
		url: boardPage(board),
		title: `${more}${course} BOARD / REDLINE`,
		description: `Everyone who has run ${course} in REDLINE, a parkour game in your browser.${fastest}${part.total ? ' Race their ghosts.' : ' Nobody yet: be the first.'}`,
		picture: drawn(
			`${BOARDS_PAGE}/picture${boardPage(board).slice(BOARDS_PAGE.length)}`,
			`REDLINE. The board of ${course}.`,
		),
		listed: !more,
	});
}

/** The address of another page of the same. */
function pageAt({ board, text }: Asked, page: number): string {
	const query = new URLSearchParams({ ...(text && { q: text }), ...(page > 1 && { page: String(page) }) }).toString();
	return boardPage(board) + (query && `?${query}`);
}

/** The first page, the last, and those around this one. */
function Pages({ asked, pages }: { asked: Asked; pages: number }) {
	const { page } = asked;
	if (pages < 2) return null;
	const shown = [1, page - 1, page, page + 1, pages].filter((n, i, all) => n > 0 && n <= pages && all.indexOf(n) === i);
	const to = (n: number, words: string, rel?: string) => (
		<a href={pageAt(asked, n)} rel={[rel, n > 1 && 'nofollow'].filter(Boolean).join(' ') || undefined}>
			{words}
		</a>
	);
	return (
		<nav className="pages" aria-label="MORE OF THIS BOARD">
			{page > 1 && to(page - 1, 'BACK', 'prev')}
			<ol>
				{shown.map((n, i) => (
					<li key={n} className={n - (shown[i - 1] ?? 0) > 1 ? 'after' : undefined}>
						{n === page ? <b aria-current="page">{n}</b> : to(n, String(n))}
					</li>
				))}
			</ol>
			{page < pages && to(page + 1, 'NEXT', 'next')}
		</nav>
	);
}

/** One press, and somebody is against the first of these. Or is the first. */
function Side({ board, part }: { board: string; part: Part }) {
	const [first] = part.rows;
	const run = (
		<a className={first ? 'slab ink' : 'slab'} href={pathOf(runOf(board)!)}>
			{first ? 'RUN IT' : 'RUN'}
		</a>
	);
	if (!first)
		return (
			<aside>
				<p className="slabs">{run}</p>
			</aside>
		);
	const { rank, id, name, ms, ghost } = first;
	return (
		<aside>
			<p className="number">#{rank}</p>
			<p className="name" style={lettersOf(name)}>
				{name}
			</p>
			<p className="time">{clock(ms)}</p>
			<p className="slabs">
				{ghost && (
					<a className="slab" href={racePage(board, id)} rel="nofollow" aria-label={`RACE ${name}`}>
						RACE
					</a>
				)}
				{run}
			</p>
		</aside>
	);
}

/** A page of a board. */
export async function Board({ asked }: { asked: Asked }) {
	const { board, text, page } = asked;
	const part = (await partOf(board, text, page)) ?? notFound();
	const { name, tagline, number, parts, series, level } = about(board);
	const goals = level === undefined ? goalsOfSeries(SERIES[series]) : goalsOf(LEVELS[level]);
	const { total, best, found, pages, rows } = part;
	return (
		<main id="main">
			<h1 style={lettersOf(name)}>{name}</h1>
			<p className="creed">
				<b className="red">{parts.length ? `SERIES ${series + 1} RUN` : number}</b> {total ? runners(total) : tagline}
			</p>
			{goals && (
				<ul className="goals" aria-label="WHAT EACH MEDAL TAKES">
					{MEDALS.map(m => (
						<li key={m}>
							<Mark medal={m} /> {goalClock(goals[m])}
						</li>
					))}
				</ul>
			)}
			{total > 0 && (
				<form action={boardPage(board)} role="search">
					<input
						name="q"
						defaultValue={text}
						maxLength={16}
						aria-label="A NAME"
						placeholder="FIND A RUNNER"
						autoComplete="off"
						spellCheck={false}
					/>
					<button>FIND</button>
					{text && <a href={boardPage(board)}>EVERYONE</a>}
				</form>
			)}
			{text && found > 0 && <p className="note">{found} FOUND.</p>}
			{!rows.length && <p className="says">{total ? 'NO ONE HERE IS CALLED THAT.' : 'NO ONE YET. BE FIRST.'}</p>}
			<Side board={board} part={part} />
			{parts.length > 0 && rows.length > 0 && <p className="parts">{parts.map(l => l.name).join(' / ')}</p>}
			{rows.length > 0 && (
				<Rows
					label={`THE BOARD OF ${name}`}
					heads={{
						number: 'RANK',
						medal: 'MEDAL',
						name: 'NAME',
						more: 'BEHIND',
						value: 'TIME',
						race: 'RACE',
						small: 'EACH LEVEL',
					}}
					rows={rows.map(r => ({
						id: r.id,
						number: String(r.rank),
						medal: r.medal,
						name: r.name,
						href: runnerPage(r.id),
						quiet: true,
						small: splitsIn(r.splits),
						more: r.ms > best ? gap(r.ms - best) : '',
						value: clock(r.ms),
						race: r.ghost ? racePage(board, r.id) : undefined,
					}))}
				/>
			)}
			<Pages asked={asked} pages={pages} />
		</main>
	);
}
