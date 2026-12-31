import type { LevelBuilder } from '../../sim/builder.ts';

/** CRUMBLE: a road that falls away behind you, and everything black and moving on top of it. */
export default function build(b: LevelBuilder) {
	/** `n` pieces end to end, which go one after another. */
	const road = (x: number, y: number, f: number, w: number, l: number, n: number, delay = 0.6) => {
		for (let k = 0; k < n; k++) b.crumble(x, y, f + k * l, w, l - 0.04, delay);
	};

	b.begin(0, 0, 0);
	b.plat(0, 0, -6, 9, 19);
	b.prop('shed', -2.9, 0, -3.6);
	b.say(0, 0, 4, ['DO', 'NOT', 'STOP'], 'IT ONLY HOLDS FOR A MOMENT.');
	road(0, 0, 13, 5, 4.6, 5);
	b.jump(0, 35.3);
	b.crumble(0, 0.3, 41, 5, 7);
	b.jump(0, 47.3);

	// the road goes round. The gap ahead is what a slide jump is for
	b.plat(0, 0, 53, 10, 15);
	b.go(0, 55.5);
	b.check(0, 0, 56.5, 10);
	b.text('>>>', 0.5, 0.03, 63, 5, true);
	road(12.5, 0, 67.6, 5, 5, 2, 0.7);
	b.crumble(7.5, 0, 62.6, 4.96, 5, 0.7);
	b.crumble(12.5, 0, 62.6, 4.96, 5, 0.7);
	b.crumble(12.5, 0, 77.6, 4.96, 5, 0.7);
	b.crumble(7.5, 0, 77.6, 4.96, 5, 0.7);
	b.crumble(0, 0, 77.6, 9.96, 8, 0.8);
	if (b.red) {
		b.crouch(0, 64.6);
		b.jump(0, 67.4);
	} else {
		b.go(3, 63);
		b.go(12, 65.2);
		b.go(12, 79.6);
		b.go(2, 80);
	}
	b.jump(0, 84.9);

	// no waiting here: of every two one is open
	const pair = (f: number, phase: number) => {
		for (const s of [-1, 0, 1]) b.wall(s * 7.3, -30, f - 0.3, 0.8, 40.5, 3.6, 0, true);
		b.wall(0, 10.5, f - 0.3, 15.4, 0.8, 3.6, 0, true);
		b.hazard('slam', -3.65, 7, f, 6.3, 2.6, 3, [0, -7, 0], 2.4, phase);
		b.hazard('slam', 3.65, 7, f, 6.3, 2.6, 3, [0, -7, 0], 2.4, phase + 0.5);
	};
	road(0, 0, 91, 13.6, 5, 5, 0.7);
	pair(97, 0.41);
	pair(107, 0.51);
	b.go(3, 97);
	b.go(3, 101);
	b.go(-3, 107);
	b.go(-3, 111);
	b.jump(-1, 115.3);
	b.plat(0, 0, 121, 14, 18);
	b.go(0, 124);
	b.check(0, 0, 124.6, 14);
	b.text('<<<', -1, 0.03, 131, 6, true);
	b.go(-1, 131);

	// thrown onto it, and under the bar
	b.rel(-7, 0, 131, -90);
	b.jump(0, -0.5);
	b.mover(0, 0, 0.05, 7, 10, 0, 0, 5, 2.4, 0.55);
	b.jump(0, 10.7);
	road(0, -1, 17.4, 6, 6.36, 3);
	road(0, -1, 36.5, 14, 6, 3, 0.7);
	b.wall(0, -31, 45, 1, 34, 1, 0, true);
	b.hazard('spin', 0, 0.15, 45.3, 12.6, 0.6, 0.4, [0, 0, 0], 4, 0.27);
	b.go(2, 34);
	b.slide(3, 39.5, 11.5);
	b.jump(2, 53.8);
	b.plat(0, -1.5, 60, 12, 12);
	b.go(0, 63);
	b.check(0, -1.5, 64, 12);
	b.jump(0, 71.4);

	// all the way down
	for (let k = 0; k < 4; k++) {
		const x = [1.2, -1.2, 1.2, 0][k];
		b.crumble(x, -3 - k * 1.8, 78 + k * 14.4, 5.4, 7.4, 0.55);
		b.jump(x, 84.7 + k * 14.4);
	}
	b.plat(0, -10.4, 136, 12, 26);
	b.prop('tank', -3.6, -10.4, 158);
	b.goal(0, -10.4, 152);
	b.go(0, 156);
}
