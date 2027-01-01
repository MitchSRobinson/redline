import type { ReactNode } from 'react';
import type { Medal } from '../../src/levels/medals.ts';
import { Mark } from './frame.tsx';

/** A row of a list. All of it leads to where its name does, except for RACE. */
export interface Row {
	/** Its place in the address of the page: /boards/wire#<id>. */
	id?: string;
	number: string;
	medal?: Medal | null;
	name: string;
	href: string;
	/** The page behind it is about a person, or one of very many: search engines need not go there. */
	quiet?: boolean;
	/** Under all of it. */
	small?: string;
	more?: ReactNode;
	value?: string;
	race?: string;
}

/** The columns, in this order, which is that of the cells. */
const COLUMNS = ['number', 'medal', 'name', 'more', 'value', 'race', 'small'] as const;
/** What each is called. Those without a name are not there. */
type Heads = Partial<Record<(typeof COLUMNS)[number], string>>;

/** A table, as on the boards of the game. `heads` names its columns to those who cannot see what they are. */
export function Rows(table: { label: string; heads: Heads; rows: readonly Row[]; cls?: string }) {
	const { label, heads, rows, cls = '' } = table;
	const columns = COLUMNS.filter(c => heads[c] && ((c !== 'race' && c !== 'small') || rows.some(r => r[c])));
	const has = (column: keyof Heads) => columns.includes(column);
	return (
		<div className={`rows ${cls}`} role="table" aria-label={label}>
			<div className="unseen" role="row">
				{columns.map(c => (
					<span role="columnheader" key={c}>
						{heads[c]}
					</span>
				))}
			</div>
			{rows.map(({ id, number, medal, name, href, quiet, small, more, value, race }, i) => (
				<div className="row" role="row" id={id} key={i}>
					<span className="number" role="cell">
						{number}
					</span>
					{has('medal') && medal !== undefined && (
						<span role="cell">
							<Mark medal={medal} />
						</span>
					)}
					<span className="name" role="cell">
						<a href={href} rel={quiet ? 'nofollow' : undefined}>
							{name}
						</a>
					</span>
					{has('more') && (
						<span className="more" role="cell">
							{more}
						</span>
					)}
					<span className="time" role="cell">
						{value}
					</span>
					{has('race') && (
						<span className="go" role="cell">
							{race && (
								<a href={race} rel="nofollow" aria-label={`RACE ${name}`}>
									RACE
								</a>
							)}
						</span>
					)}
					{has('small') && <small role="cell">{small}</small>}
				</div>
			))}
		</div>
	);
}
