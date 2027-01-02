// Boards that many have been on, for the pictures and the checks of the public pages: see serveCrowd() in site.ts. On top of
// what shared.ts has, as some of its boards have to stay as empty as they are.
import { withTail } from '../../server/handler.ts';
import type { MemoryStore } from '../../server/memory.ts';
import { boardKey } from '../../server/versions.ts';
import { LEVELS, SERIES } from '../../src/levels/index.ts';
import { goalsOf, goalsOfSeries } from '../../src/levels/medals.ts';
import './shared.ts';

const { boards } = globalThis as unknown as { boards: MemoryStore };
const NAMES =
	'NOVA,KESTREL,MR. ZERO,,LOW_GRAVITY,ICARUS,TWO RIGHT SHOES,PIXIE-9,WWWWWWWWWWWWWWWW,,SLIDE SAINT,MMM,OLLIE OXENFREE';

const run = (board: string, n: number, ms: number, parts = 0) => {
	// the last ones get a little more, so that the splits are as long as the run
	const splits = Array.from({ length: parts }, (_, i) => Math.floor((ms * (0.8 + 0.1 * i)) / parts));
	const name = NAMES.split(',')[n] ?? (n % 9 ? '' : `SPRINTER ${n}`);
	const id = (((n + 1) * 0x9e3779b1) % 2 ** 32).toString(16).padStart(8, '0').repeat(2);
	void boards.judge({ on: boardKey(board), id, name, ms, run: `crowd ${n}`, splits, tapes: ['none'] });
	return { id, name };
};

/** The one with the most on it. */
export const FULL = { board: 'run', total: 340 };
/** Nobody has been here. */
export const EMPTY = 'hunted';
/** On every board but that. */
export const everywhere = run('run', 0, goalsOf(LEVELS[0])!.REDLINE - 480);
/** With one run, far down. */
export const once = run('run', 300, 99_000);

for (let n = 1; n < FULL.total; n++)
	if (n !== 300) run('run', n, goalsOf(LEVELS[0])!.REDLINE - 400 + Math.round(200 * Math.sqrt(n) + n));
LEVELS.forEach((l, i) => {
	// hurdle is for somebody who is too far down to have a ghost, and under for one who is not there
	if (!i || ['hurdle', 'under', EMPTY].includes(l.id)) return;
	const { BRONZE, REDLINE } = goalsOf(l)!;
	for (let n = 0; n < 4; n++) run(l.id, n, Math.round(REDLINE + ((BRONZE - REDLINE) * ((i * 7 + n * 5) % 11)) / 9));
});
SERIES.forEach((s, i) => {
	const { SILVER, GOLD } = goalsOfSeries(s)!;
	if (s.id !== 'air')
		for (let n = 0; n < 9; n++) run(`series:${s.id}`, n, GOLD + Math.round((SILVER - GOLD) * 0.2 * (n + i)), 5);
});
/** What they share. */
const share = (board: string, ms: number, code: string) => {
	const { id, name } = everywhere;
	void boards.share({ on: boardKey(board), id, name, ms, run: code, splits: [], tapes: ['none'] }, withTail(code));
};
share('wire', 21_480, 'manyxxxxx');
share('run', 12_007, 'morexxxxx');
