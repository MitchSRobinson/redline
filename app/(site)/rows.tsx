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

/** A table, as on the boards of the game. `heads` names its columns to those who cannot see what they are. */
export function Rows(table: { label: string; heads: readonly string[]; rows: readonly Row[]; cls?: string }) {
	const { label, heads, rows, cls = '' } = table;
	const races = rows.some(r => r.race);
	return (
		<div className={`rows ${cls}`} role="table" aria-label={label}>
			<div className="unseen" role="row">
				{heads.map(h => (
					<span role="columnheader" key={h}>
						{h}
					</span>
				))}
			</div>
			{rows.map(({ id, number, medal, name, href, quiet, small, more, value, race }, i) => (
				<div className="row" role="row" id={id} key={i}>
					<span className="number" role="cell">
						{number}
					</span>
					{medal !== undefined && (
						<span role="cell">
							<Mark medal={medal} />
						</span>
					)}
					<span className="name" role="cell">
						<a href={href} rel={quiet ? 'nofollow' : undefined}>
							{name}
						</a>
					</span>
					<span className="more" role="cell">
						{more}
					</span>
					<span className="time" role="cell">
						{value}
					</span>
					{races && (
						<span className="go" role="cell">
							{race && (
								<a href={race} rel="nofollow" aria-label={`RACE ${name}`}>
									RACE
								</a>
							)}
						</span>
					)}
					{small && <small role="cell">{small}</small>}
				</div>
			))}
		</div>
	);
}
