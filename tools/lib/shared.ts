// Some shared runs for the pictures and the checks. site.ts has the servers import this before anything else, so that their
// boards in memory have these from the start: also some that nobody could share with them, such as one on an old level.
import fs from 'node:fs';
import path from 'node:path';
import { boardKey, withTail } from '../../server/handler.ts';
import { MemoryStore } from '../../server/memory.ts';
import { defaultName } from '../../server/names.ts';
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

/** What is shared: the code, the board, the time, and the token of whoever did. */
export const shared = Object.fromEntries(
	Object.entries(RUNS).map(([which, { board, name, tapes, ...more }], i) => {
		const levels = SERIES.find(s => `series:${s.id}` === board)?.levels ?? [level(board)];
		const played = tapes && playSeries(levels, tapes);
		// while levels are being changed
		if (!played) return [which, { code: '', board, name, ms: 0 }];
		const { ms, runs } = played;
		const code = withTail(which.padEnd(9, 'x'));
		const on = 'rev' in more ? `${board}:${more.rev}` : boardKey(board);
		const splits = levels.length > 1 ? runs.map(r => r.ms) : [];
		// the one of the series is RUNNER AAAA, the widest of those names
		const id = (i + 7).toString(16).repeat(16);
		const kept = { on, id, name, ms, run: which, splits };
		void boards.share({ ...kept, tapes: tapes.map(t => Buffer.from(t).toString('base64')) }, code);
		return [which, { code, board, name: name || defaultName(id), ms }];
	}),
) as Record<keyof typeof RUNS, { code: string; board: string; name: string; ms: number }>;
