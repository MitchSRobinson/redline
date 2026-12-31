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
	hurdle: { rev: '1u746rshifv', echo: { ms: 20320, checks: [4375, 9391, 14141] }, red: { ms: 18415, checks: [4375, 9350, 12508] } },
	under: { rev: '28tnv4hijty', echo: { ms: 13427, checks: [8066] }, red: { ms: 10915, checks: [7058] } },
	drop: { rev: '06sg7ilzc8e', echo: { ms: 18197, checks: [7450, 12416] }, red: { ms: 16341, checks: [7458, 10466] } },
	fork: { rev: '1l6e7hua6vv', echo: { ms: 17612, checks: [5425, 11041] }, red: { ms: 15025, checks: [5408, 9433] } },
	walls: { rev: '05pkexvkygd', echo: { ms: 13052, checks: [7750] }, red: { ms: 10001, checks: [5783] } },
	canyon: { rev: '2ebkt3k3e3k', echo: { ms: 21395, checks: [6925, 11658, 16666] }, red: { ms: 19913, checks: [6925, 11658, 15450] } },
	corner: { rev: '1navkcq49nv', echo: { ms: 20480, checks: [3783, 6991, 11450, 14800] }, red: { ms: 18228, checks: [3783, 6991, 11450, -1] } },
	ledge: { rev: '145jxrchevu', echo: { ms: 22060, checks: [3341, 6891, 10941, 16325] }, red: { ms: 19450, checks: [3341, 6891, 10941, 13758] } },
	ascent: { rev: '1v86rvjk1t2', echo: { ms: 30288, checks: [5841, 10225, 14258, 18175] }, red: { ms: 24682, checks: [4933, 7991, 11608, 14600] } },
	wire: { rev: '2djk0dcsi4t', echo: { ms: 15314, checks: [5991, 9883] }, red: { ms: 13925, checks: [-1, 8725] } },
	swing: { rev: '1fqq7lr66az', echo: { ms: 21473, checks: [8100, 13183] }, red: { ms: 18417, checks: [7633, 12733] } },
	launch: { rev: '13av6zqpeeu', echo: { ms: 21119, checks: [6675, 11425, 14633] }, red: { ms: 19220, checks: [6675, 10575, 13783] } },
	shatter: { rev: '1er6m0orj0v', echo: { ms: 11702, checks: [] }, red: { ms: 8542, checks: [] } },
	freefall: { rev: '1xo9soetlgx', echo: { ms: 27202, checks: [4166, 9841, 16500, 22083] }, red: { ms: 23982, checks: [4166, 9841, 12108, 18875] } },
	parity: { rev: '28jjiyvvxlf', echo: { ms: 17841, checks: [4983, 11741] }, red: { ms: 14047, checks: [3758, 8933] } },
	odd: { rev: '18oly00e9iz', echo: { ms: 25325, checks: [4141, 8308, 14708, 18158] }, red: { ms: 23832, checks: [4141, 8308, 13250, 16658] } },
	slip: { rev: '1w8wpnv439m', echo: { ms: 26705, checks: [5666, 10475, 16016, 21341] }, red: { ms: 24688, checks: [5666, 10475, 15191, 19350] } },
	stutter: { rev: '1glrnsaevb9', echo: { ms: 26015, checks: [5983, 10908, 17816, 22083] }, red: { ms: 24019, checks: [5983, 10908, 15808, 20083] } },
	chord: { rev: '0a1hwf2mx6f', echo: { ms: 27524, checks: [7133, 13325, 19041] }, red: { ms: 25927, checks: [7133, 13325, 18191] } },
	clock: { rev: '2e7a0plkzwl', echo: { ms: 15311, checks: [8041] }, red: { ms: 11211, checks: [6608] } },
	press: { rev: '1oai8daxa9i', echo: { ms: 21444, checks: [8616, 15491] }, red: { ms: 20230, checks: [8616, 14300] } },
	sweep: { rev: '0wdsn09nfft', echo: { ms: 18383, checks: [7983, 13933] }, red: { ms: 17126, checks: [7983, 12666] } },
	ferry: { rev: '2ghp0gy6g8w', echo: { ms: 18226, checks: [6258, 12891] }, red: { ms: 16599, checks: [6258, 12900] } },
	crumble: { rev: '07xti1n1sxc', echo: { ms: 26231, checks: [5991, 13891, 19708] }, red: { ms: 23802, checks: [5991, 11550, 17250] } },
	hunted: { rev: '14i5nwzt7ej', echo: { ms: 25963, checks: [6250, 13275, 20425] }, red: { ms: 21418, checks: [5100, 10575, 16766] } },
	vertigo: { rev: '0cdk68fdb4u', echo: { ms: 35021, checks: [6175, 10400, 19833, 28375] }, red: { ms: 29721, checks: [6175, 10400, 14625, 23075] } },
	blackout: { rev: '29uo4evyg69', echo: { ms: 26663, checks: [6333, 12208, 20350] }, red: { ms: 24055, checks: [6333, 9733, 17741] } },
	gauntlet: { rev: '2ggegixzk7b', echo: { ms: 32003, checks: [4258, 9583, 18383, 24091] }, red: { ms: 29989, checks: [4258, 8458, 16866, 22091] } },
	redline: { rev: '0w9wbnzxglf', echo: { ms: 26271, checks: [7741, -1, 16108, 19666, 22925] }, red: { ms: 22999, checks: [6133, -1, 13758, 16958, 20033] } },
};
