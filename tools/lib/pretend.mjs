// A player who has been here for a while, and the boards they are on: all made up, for the pictures of tools/look. It is
// put into the page from outside, so nothing of it is in the game.
import { LEVELS, SERIES } from '../../src/levels/index.ts';
import { goalsOf, goalsOfSeries } from '../../src/levels/medals.ts';
import { revOf, revOfAll } from '../../src/sim/verify.ts';

const ME = '7f3ac41d99b0e2a8';
const NAMES =
	'NOVA,KESTREL,MR. ZERO,RUNNER 0B2E,LOW_GRAVITY,ICARUS,TWO LEFT SHOES,PIXIE-9,HALF STEP,RUNNER C41D,SLIDE SAINT,M,' +
	'OLLIE OXENFREE,VANTA,NIGHT BUS,KICKFLIPPED,RUNNER 88F0,ATLAS,NO BRAKES,WWWWWWWWWWWWWWWW';

/** How well they did in each level, against the echo. 0: not finished. */
const DID = [1.02, 1.21, 1.5, 0.99, 1.7, 1.05, 1.3];
/** Where they stand, for each board. */
const RANKS = [12, 3, 231, 1];

/** What the browser remembers of them, for each key. */
export function memory() {
	const records = {};
	LEVELS.forEach((l, i) => {
		const goals = goalsOf(l);
		if (!goals || !DID[i]) return;
		const ms = DID[i] === 0.99 ? goals.REDLINE - 137 : Math.round((goals.BRONZE / 1.6) * DID[i]) + 7 * i;
		records[l.id] = { ms, rev: revOf(l), sent: true };
	});
	SERIES.slice(0, 1).forEach(s => {
		const splits = s.levels.map(l => (goalsOf(l)?.BRONZE ?? 20000) / 1.45);
		records['series:' + s.id] = {
			ms: Math.round(splits.reduce((a, b) => a + b, 0)),
			rev: revOfAll(s.levels),
			splits: splits.map(Math.round),
			sent: true,
		};
	});
	return {
		redline: JSON.stringify({ finished: Object.keys(records).filter(b => !b.startsWith('series:')) }),
		'redline.records': JSON.stringify(records),
		'redline.runner': JSON.stringify({ token: ''.padEnd(64, '7'), id: ME }),
	};
}

/** What the server would say, by board. */
function boards() {
	const all = [
		...LEVELS.map(l => [l.id, goalsOf(l), 1]),
		...SERIES.map(s => ['series:' + s.id, goalsOfSeries(s), s.levels.length]),
	];
	const records = JSON.parse(memory()['redline.records']);
	return Object.fromEntries(
		all.map(([id, goals, parts], n) => {
			const mine = records[id]?.ms ?? 0;
			const rank = mine ? RANKS[n % RANKS.length] : 0;
			// nobody has been here yet
			const total = id === 'hunted' ? 0 : 340;
			const base = goals?.REDLINE ?? 20000;
			const rows = Array.from({ length: Math.min(total, 100) }, (_, i) => {
				const ms = Math.round(base * (0.955 + 0.0017 * i + 0.012 * Math.sqrt(i))) + ((i * 37) % 11);
				return {
					id: 'someone' + i,
					name: NAMES.split(',')[i] ?? `RUNNER ${(0x1a2b + i * 977).toString(16)}`.toUpperCase(),
					ms,
				};
			});
			if (rank && rank <= rows.length) rows[rank - 1] = { id: ME, name: 'RUNNER 7F3A', ms: mine };
			rows.sort((a, b) => a.ms - b.ms);
			rows.forEach((r, i) => {
				r.tape = i < 50;
				if (parts > 1)
					r.splits = Array.from({ length: parts }, (_, k) => Math.round((r.ms / parts) * (0.9 + 0.05 * k)));
			});
			return [id, { board: { total, rows }, rank: { rank, ms: mine, total } }];
		}),
	);
}

/** A script that runs before the page does. */
export const pretend = () => `{
	for (const [k, v] of Object.entries(${JSON.stringify(memory())})) localStorage.setItem(k, v);
	const boards = ${JSON.stringify(boards())};
	const { fetch } = window;
	window.fetch = async (url, options) => {
		const at = new URL(url, location.href);
		const [, what] = at.pathname.match(/\\/api\\/(\\w+)$/) ?? [];
		if (!what) return fetch(url, options);
		const b = boards[at.searchParams.get('b')];
		const sent = options?.body ? JSON.parse(options.body) : {};
		const says = { board: b?.board, rank: b?.rank, name: { id: '${ME}', name: sent.name }, forget: {} }[what];
		return Response.json(says ?? { error: 'off' }, { status: says ? 200 : 503 });
	};
}`;

/** Results to look at: a level that went well, and a series run. */
export function results() {
	const level = LEVELS.findIndex(l => l.id === 'under');
	const goals = goalsOf(LEVELS[level]);
	const judged = { id: ME, name: 'RUNNER 7F3A', ms: goals.GOLD - 412, best: goals.GOLD - 412, rank: 12, total: 340 };
	const series = SERIES[0];
	const splits = series.levels.map((l, i) => {
		const ms = Math.round((goalsOf(l)?.GOLD ?? 20000) * 1.05) + 77 * i;
		return { ms, old: ms + [812, -240, 1033, 0, 95][i % 5] };
	});
	const ms = splits.reduce((n, s) => n + s.ms, 0);
	return {
		level: {
			board: 'under',
			level,
			series: null,
			ms: judged.ms,
			old: judged.ms + 1284,
			newBest: true,
			deaths: 1,
			topSpeed: 13.4,
			medal: 'GOLD',
			standing: { state: 'judged', judged },
			rival: null,
			rev: '',
			tapes: [],
		},
		series: {
			board: 'series:' + series.id,
			level: series.levels.length - 1,
			series: { index: 0, splits },
			ms,
			old: ms + 1700,
			newBest: true,
			deaths: 3,
			topSpeed: 14.1,
			medal: 'SILVER',
			standing: { state: 'judged', judged: { ...judged, ms, best: ms, rank: 87, total: 112 } },
			rival: null,
			rev: '',
			tapes: [],
		},
		nothing: {
			board: 'under',
			level,
			series: null,
			ms: goals.BRONZE + 2371,
			old: 0,
			newBest: true,
			deaths: 9,
			topSpeed: 9.8,
			medal: null,
			standing: { state: 'waiting' },
			rival: null,
			rev: '',
			tapes: [],
		},
	};
}
