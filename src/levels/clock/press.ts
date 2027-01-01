import type { LevelBuilder } from '../../sim/builder.ts';

/** PRESS: black blocks that fall in a beat. Keep your pace and you are always between two of them. */
export default function build(b: LevelBuilder) {
	/** A gate with a press as high as a house in it. */
	const press = (f: number, y: number, phase: number) => {
		b.wall(-4.5, y, f - 0.3, 0.8, 12, 3.6, 0, true);
		b.wall(4.5, y, f - 0.3, 0.8, 12, 3.6, 0, true);
		b.wall(0, y + 12, f - 0.3, 9.8, 0.8, 3.6, 0, true);
		b.hazard('slam', 0, y + 7, f, 8, 3.6, 3, [0, -7, 0], 2.4, phase);
	};

	/** Two side by side in turns: one of them is always open. */
	const pair = (f: number, phase: number) => {
		for (const s of [-1, 0, 1]) b.wall(s * 7.3, 0, f - 0.3, 0.8, 9, 3.6, 0, true);
		b.wall(0, 9, f - 0.3, 15.4, 0.8, 3.6, 0, true);
		b.hazard('slam', -3.65, 5.5, f, 6.3, 2.6, 3, [0, -5.5, 0], 2.4, phase);
		b.hazard('slam', 3.65, 5.5, f, 6.3, 2.6, 3, [0, -5.5, 0], 2.4, phase + 0.5);
	};

	b.begin(0, 0, 0);
	b.plat(0, 0, -6, 10, 52);
	b.prop('shed', -3.2, 0, -3.8);
	b.prop('vent', 4, 0, 4);
	b.say(0, 0, 3, ['READ', 'THE', 'BEAT']);
	press(15, 0, 0.883);
	press(25, 0, 0.454);
	press(35, 0, 0.033);
	['1', '2', '3'].forEach((n, k) => b.text(n, 0, 0.03, 11.6 + k * 10, 3));
	b.jump(0, 45.4);

	// the same beat, with a jump between every two
	b.plat(0, -0.6, 51, 10, 11);
	press(55.8, -0.6, 0.142);
	b.text('4', 0, -0.57, 53.3, 3);
	b.jump(0, 61.4);
	b.plat(0, -1.2, 67, 10, 11);
	press(71.8, -1.2, 0.55);
	b.text('5', 0, -1.17, 69.3, 3);
	b.jump(0, 77.4);

	b.plat(2, -1.8, 83, 14, 17);
	b.go(0, 85.5);
	b.check(0, -1.8, 86.5, 10);
	b.text('>>>', 1, -1.77, 92, 6, true);
	b.prop('ac', -3.6, -1.8, 97);
	b.go(1, 92);
	b.rel(9, -1.8, 92, 90);
	b.jump(0, -0.4);

	// a block in the way. Around it, or through the slot in it, where the presses hardly rise
	b.plat(4.5, 0, 5.2, 25, 42);
	b.text('>>>', 4.5, 0.03, 14, 5, true);
	b.wall(-5, 0, 23, 6, 5.5, 12, 0, true);
	b.wall(7.2, 0, 23, 10.4, 5.5, 12, 0, true);
	b.wall(0, 2.9, 23, 4, 2.6, 12, 0, true);
	b.hazard('slam', 0, 1.5, 25, 3.9, 1.3, 2.6, [0, -1.5, 0], 2.4, 0.938);
	b.hazard('slam', 0, 1.5, 30.4, 3.9, 1.3, 2.6, [0, -1.5, 0], 2.4, 0.775);
	if (b.red) {
		b.go(0, 12);
		b.slide(0, 22.5, 13);
	} else {
		b.go(1, 9);
		b.go(14.2, 22.5);
		b.go(14.2, 34.5);
	}
	b.prop('tank', -5, 0, 13);
	b.prop('skylight', -5, 5.5, 29);
	b.prop('ac', 9, 5.5, 26, 90);
	b.prop('antenna', 11, 5.5, 32);
	b.prop('vent', 15.8, 0, 8);
	b.go(-1, 41);
	b.text('<<<', -1, 0.03, 41, 6, true);

	b.rel(-8, 0, 41, -90);
	b.jump(0, -0.4);
	b.plat(0, 0, 5.2, 15.4, 30);
	b.check(0, 0, 7.8, 14);
	pair(15, 0.508);
	pair(25, 0.579);
	const side = b.red ? -3 : 3;
	b.go(side, 14);
	b.go(side, 18);
	b.go(-side, 24);
	b.go(-side, 28);

	b.prop('ac', 6.4, 0, 32.5, 90);
	b.prop('vent', -6.6, 0, 32);

	// down, and under the big one
	b.slide(0, 36, 19);
	b.ramp(0, 0, 35, -8, 53, 8);
	b.plat(0, -8, 52.9, 10, 17);
	b.wall(-5.6, -8, 57.7, 1.2, 15, 5.6, 0, true);
	b.wall(5.6, -8, 57.7, 1.2, 15, 5.6, 0, true);
	b.wall(0, 7, 57.7, 12.4, 1, 5.6, 0, true);
	b.hazard('slam', 0, 1, 58, 9.8, 5, 5, [0, -9, 0], 4, 0.05);
	b.jump(0, 69.3);
	b.plat(0, -9, 78, 12, 20);
	b.prop('tank', -3.8, -9, 95.5);
	b.goal(0, -9, 90);
	b.go(0, 94);
}
