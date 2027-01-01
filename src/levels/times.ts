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
// prettier-ignore
export const TIMES: Readonly<Record<string, { rev: string; echo: Recorded; red: Recorded }>> = {
	run: { rev: '17okscd24dl', echo: { ms: 14848, checks: [9658] }, red: { ms: 9826, checks: [-1] } },
	hurdle: { rev: '1xxkjkfmusp', echo: { ms: 20320, checks: [4375, 9391, 14141] }, red: { ms: 14588, checks: [3325, 7091, 9750] } },
	under: { rev: '1e2rggcqb08', echo: { ms: 13427, checks: [8066] }, red: { ms: 10915, checks: [7058] } },
	drop: { rev: '2b70ofm6qoc', echo: { ms: 18197, checks: [7450, 12416] }, red: { ms: 12729, checks: [6116, -1] } },
	fork: { rev: '1j77ox8jqae', echo: { ms: 17612, checks: [5425, 11041] }, red: { ms: 11154, checks: [4575, 7383] } },
	walls: { rev: '253csxb1e9y', echo: { ms: 13052, checks: [7750] }, red: { ms: 10001, checks: [5783] } },
	canyon: { rev: '1qe49c7ldz9', echo: { ms: 21395, checks: [6925, 11658, 16666] }, red: { ms: 15527, checks: [5375, 9133, -1] } },
	corner: { rev: '0k9nxvk1x3w', echo: { ms: 20439, checks: [3783, 6991, 11450, 14800] }, red: { ms: 14132, checks: [3091, -1, 8950, -1] } },
	ledge: { rev: '1wxidzgddhx', echo: { ms: 22060, checks: [3341, 6891, 10941, 16325] }, red: { ms: 16137, checks: [2633, 5300, 8750, 11025] } },
	ascent: { rev: '1o76exu39m5', echo: { ms: 30288, checks: [5841, 10225, 14258, 18175] }, red: { ms: 24682, checks: [4933, 7991, 11608, 14600] } },
	wire: { rev: '1xb77ijwfqa', echo: { ms: 15314, checks: [5991, 9883] }, red: { ms: 13925, checks: [-1, 8725] } },
	swing: { rev: '0mlxr82847r', echo: { ms: 21473, checks: [8100, 13183] }, red: { ms: 15012, checks: [5950, 10483] } },
	launch: { rev: '0440f1u0tb1', echo: { ms: 21119, checks: [6675, 11425, 14633] }, red: { ms: 15839, checks: [5591, 8725, 11433] } },
	shatter: { rev: '1dmvoyyixft', echo: { ms: 11702, checks: [] }, red: { ms: 8542, checks: [] } },
	freefall: { rev: '04bvlhyui48', echo: { ms: 27202, checks: [4166, 9841, 16500, 22083] }, red: { ms: 19891, checks: [3350, 7991, -1, 15175] } },
	parity: { rev: '10imwfm64jk', echo: { ms: 17841, checks: [4983, 11741] }, red: { ms: 14047, checks: [3758, 8933] } },
	odd: { rev: '1tr1x7xi8yc', echo: { ms: 25325, checks: [4141, 8308, 14708, 18158] }, red: { ms: 20198, checks: [3525, 7083, 11083, 14083] } },
	slip: { rev: '1mx431qzehu', echo: { ms: 26705, checks: [5666, 10475, 16016, 21341] }, red: { ms: 22429, checks: [5675, 10441, 13750, 17066] } },
	stutter: { rev: '2bjxbrg3qfe', echo: { ms: 26015, checks: [5983, 10908, 17816, 22083] }, red: { ms: 18738, checks: [4366, 8291, 11833, 15483] } },
	chord: { rev: '13grmod9gl2', echo: { ms: 27524, checks: [7133, 13325, 19041] }, red: { ms: 22171, checks: [-1, 11275, 15500] } },
	clock: { rev: '2eaw062c0l5', echo: { ms: 15311, checks: [8041] }, red: { ms: 11211, checks: [6608] } },
	press: { rev: '2bgh5qcf4x5', echo: { ms: 21444, checks: [8616, 15491] }, red: { ms: 19583, checks: [8616, 14033] } },
	sweep: { rev: '0fj40xfgjzb', echo: { ms: 18383, checks: [7983, 13933] }, red: { ms: 12072, checks: [5050, -1] } },
	ferry: { rev: '0mfntrgaj77', echo: { ms: 18226, checks: [6258, 12891] }, red: { ms: 14419, checks: [6808, -1] } },
	crumble: { rev: '2g746oq3sut', echo: { ms: 26301, checks: [5991, 13825, 19750] }, red: { ms: 19717, checks: [4416, 9608, 14283] } },
	hunted: { rev: '1pfc83xshrt', echo: { ms: 25963, checks: [6250, 13275, 20425] }, red: { ms: 21418, checks: [5100, 10575, 16766] } },
	vertigo: { rev: '0mplsr2xmcz', echo: { ms: 35021, checks: [6175, 10400, 19833, 28375] }, red: { ms: 24955, checks: [4675, 7566, 11058, -1] } },
	blackout: { rev: '1hej0f09zcl', echo: { ms: 26663, checks: [6333, 12208, 20350] }, red: { ms: 22045, checks: [6200, 9558, 16975] } },
	gauntlet: { rev: '24aj5q2oms1', echo: { ms: 32003, checks: [4258, 9583, 18383, 24091] }, red: { ms: 29534, checks: [4258, 8441, 16483, 21633] } },
	redline: { rev: '12b7ihr8cli', echo: { ms: 26271, checks: [7741, -1, 16108, 19666, 22925] }, red: { ms: 22999, checks: [6133, -1, 13758, 16958, 20033] } },
	helix: { rev: '1mhpommcmjx', echo: { ms: 33955, checks: [11783, 22583, 33375] }, red: { ms: 28533, checks: [10950, 19741, 28066] } },
	adrift: { rev: '1jdui9636kp', echo: { ms: 38001, checks: [5941, 9066, 12675, 16416, 18225, 24216, 28425] }, red: { ms: 36828, checks: [5125, 8225, 11825, 15508, 17308, 23266, 27433] } },
	thread: { rev: '06fmwmxh5c1', echo: { ms: 42856, checks: [10875, 13900, 24283, 29691, 41883] }, red: { ms: 38675, checks: [10275, 13308, 22583, 26975, 37775] } },
};
