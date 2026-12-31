/** What a recorded run took, and when it reached each checkpoint. Milliseconds. */
export interface Recorded {
	ms: number;
	checks: readonly number[];
}

/**
 * Written by tools/check --record and tools/pace, and what medals go by: once a level is out, leave its times alone.
 * rev: the version of the level, see revOf(). echo: the clean run, public/ghosts/<id>.run.
 * red: the fastest we know of, public/ghosts/<id>.red.run.
 */
export const TIMES: Readonly<Record<string, { rev: string; echo: Recorded; red: Recorded }>> = {
	run: { rev: '0wrj81wctrd', echo: { ms: 14848, checks: [9658] }, red: { ms: 9826, checks: [-1] } },
	under: { rev: '28tnv4hijty', echo: { ms: 13427, checks: [8066] }, red: { ms: 10915, checks: [7058] } },
	walls: { rev: '05pkexvkygd', echo: { ms: 13052, checks: [7750] }, red: { ms: 10001, checks: [5783] } },
	ascent: {
		rev: '1v86rvjk1t2',
		echo: { ms: 30288, checks: [5841, 10225, 14258, 18175] },
		red: { ms: 24682, checks: [4933, 7991, 11608, 14600] },
	},
	wire: { rev: '2djk0dcsi4t', echo: { ms: 15314, checks: [5991, 9883] }, red: { ms: 13925, checks: [-1, 8725] } },
	shatter: { rev: '1er6m0orj0v', echo: { ms: 11702, checks: [] }, red: { ms: 8542, checks: [] } },
	parity: { rev: '28jjiyvvxlf', echo: { ms: 17841, checks: [4983, 11741] }, red: { ms: 14047, checks: [3758, 8933] } },
	clock: { rev: '2e7a0plkzwl', echo: { ms: 15311, checks: [8041] }, red: { ms: 11211, checks: [6608] } },
	hunted: {
		rev: '14i5nwzt7ej',
		echo: { ms: 25963, checks: [6250, 13275, 20425] },
		red: { ms: 21418, checks: [5100, 10575, 16766] },
	},
	redline: {
		rev: '0w9wbnzxglf',
		echo: { ms: 26271, checks: [7741, -1, 16108, 19666, 22925] },
		red: { ms: 22999, checks: [6133, -1, 13758, 16958, 20033] },
	},
};
