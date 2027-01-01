import { cache } from 'react';
import { kept } from '../../../server/boards.ts';
import type { Runner, Standing } from '../../../server/kept.ts';

/** Somebody who is on a board, or null. */
export const runnerAt = cache((id: string) => kept.runner(id));

/** Where they do best: the highest rank, and with more runners behind them. */
export const bestOf = ({ places }: Runner): Standing =>
	places.reduce((a, b) => (b.rank < a.rank || (b.rank === a.rank && b.total > a.total) ? b : a));
