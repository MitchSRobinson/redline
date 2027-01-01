// Some shared runs for the pictures and the checks. site.ts has the servers import this before anything else, so that their
// boards in memory have these from the start: also some that nobody could share with them, such as one on an old level.
import fs from 'node:fs';
import path from 'node:path';
import { withTail } from '../../server/handler.ts';
import { MemoryStore } from '../../server/memory.ts';
import { defaultName } from '../../server/names.ts';
import { boardKey } from '../../server/versions.ts';
import { LEVELS, type LevelInfo, SERIES } from '../../src/levels/index.ts';
import { autoplay } from '../../src/sim/autoplay.ts';
import { silent } from '../../src/sim/host.ts';
import { Session } from '../../src/sim/session.ts';
import { playSeries } from '../../src/sim/verify.ts';

/** The autopilot's tapes of some levels, one after the other. Null if it falls. */
export function playThrough(levels: readonly LevelInfo[], carry = true): Uint8Array[] | null {
	const tapes: Uint8Array[] = [];
	let flow = 0;
	for (const info of levels) {
		const session = new Session(info, silent, { flow });
		const run = autoplay(info, false, session);
		if (!run.won) return null;
		tapes.push(run.tape);
		flow = carry ? session.flowLeft : 0;
	}
	return tapes;
}

const level = (id: string) => LEVELS.find(l => l.id === id)!;
const auto = (id: string) => playThrough([level(id)]);
/** The fastest run we know of. */
const red = (id: string) => [new Uint8Array(fs.readFileSync(path.resolve(import.meta.dirname, `../red/${id}.tape`)))];
const AIR = SERIES.find(s => s.id === 'air')!;

const RUNS = {
	/** As fast as the autopilot is in the game, to the millisecond. */
	tie: { board: 'run', name: 'NOVA', tapes: auto('run') },
	/** Slower, with a fall at each checkpoint. */
	slow: { board: 'hurdle', name: 'TWO LEFT SHOES', tapes: [autoplay(level('hurdle'), true).tape] },
	/** Faster, on a level that is not open to somebody new, with the widest name there is. */
	fast: { board: 'wire', name: 'W'.repeat(16), tapes: red('wire') },
	series: { board: 'series:air', name: '', tapes: playThrough(AIR.levels) },
	changed: { board: 'under', name: 'KESTREL', tapes: auto('under'), rev: 'older' },
	/** The server takes no such name from anyone. The page should not count on it. */
	rude: { board: 'drop', name: '</script><img src=x onerror=hacked()>', tapes: auto('drop') },
};

const boards = new MemoryStore({ patient: true });
Object.assign(globalThis, { boards });

/** These are on the board as well, where others are behind them. */
const PLACED = ['slow', 'fast', 'series'];

/** What is shared: the code, the board, the time, and who did. */
export const shared = Object.fromEntries(
	Object.entries(RUNS).map(([which, { board, name, tapes, ...more }], i) => {
		const levels = SERIES.find(s => `series:${s.id}` === board)?.levels ?? [level(board)];
		const played = tapes && playSeries(levels, tapes);
		// while levels are being changed
		if (!played) return [which, { code: '', id: '', board, name, ms: 0 }];
		const { ms, runs } = played;
		const code = withTail(which.padEnd(9, 'x'));
		const on = 'rev' in more ? `${board}:${more.rev}` : boardKey(board);
		const splits = levels.length > 1 ? runs.map(r => r.ms) : [];
		// the one of the series is RUNNER AAAA, the widest of those names
		const id = (i + 7).toString(16).repeat(16);
		const kept = { on, id, name, ms, run: which, splits, tapes: tapes.map(t => Buffer.from(t).toString('base64')) };
		void boards.share(kept, code);
		if (PLACED.includes(which)) void boards.judge(kept);
		return [which, { code, id, board, name: name || defaultName(id), ms }];
	}),
) as Record<keyof typeof RUNS, { code: string; id: string; board: string; name: string; ms: number }>;

/** Somebody on the board of a level who is too far down to have a ghost. */
export const unseen = { id: '', board: 'hurdle', name: 'FIFTY-FIRST', ms: 99_050 };
for (let n = 0; n < 50; n++) {
	unseen.id = (n + 1).toString(16).padStart(16, '0');
	const run = { on: boardKey('hurdle'), name: n < 49 ? '' : unseen.name, ms: 99_001 + n, run: `far ${n}` };
	void boards.judge({ ...run, id: unseen.id, splits: [], tapes: [''] });
}
