import type { LevelBuilder } from '../../sim/builder.ts';

/**
 * FORK: the way splits three times into a high and a low one, and both always get you there. First the low one is
 * faster, which is what the echo shows. Then the high one. The third time neither: it is quickest straight on, between.
 */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	b.plat(0, 0, -7, 14, 22);
	b.prop('shed', 4.6, 0, -4.4);
	b.prop('antenna', -5.6, 0, -4);
	b.say(0, 0, 2.5, ['HIGH', 'OR', 'LOW'], 'BOTH GET YOU THERE.   ONE OF THEM IS FASTER.');
	signs(b, 9);

	// 1, high: over the roofs, and down at the end
	b.plat(-3.7, 0, 15, 6.6, 16);
	b.vbox(-3.7, 0, 22, 6.6, 0.95, 0.8);
	b.plat(-3.7, 0, 37, 6.6, 15);
	b.vbox(-3.7, 0, 45.5, 6.6, 0.95, 0.8);
	// low: down the slope at once, and the speed is yours for all the rest
	b.ramp(3.5, 0, 14.9, -5, 28, 7);
	b.plat(3.5, -5, 27.8, 7, 22.2);
	b.wall(7.3, -45, 15, 0.5, 45.6, 13, 0, true);
	b.wall(3.5, -3.95, 42, 7, 1.5, 1, 1, true);
	b.wall(7.3, -5, 42, 0.5, 2.55, 1, 0);
	b.go(3, 10);
	b.slide(3.5, 15.2, 13.5);
	b.crouch(3.5, 40.2);
	b.jump(3.2, 49.4);

	b.at(0, -5, 57);
	b.plat(0, 0, 0, 14, 38);
	b.check(0, 0, 11, 14);
	b.prop('ac', -5.6, 0, 3, 90);
	signs(b, 14, -1);
	// 2, high: up two steps, and along the beam across the corner
	b.wall(3.6, 0, 21, 6.8, 1.15, 6, 1, true);
	b.wall(3.6, 0, 27, 6.8, 2.3, 7, 1, true);
	b.at(3.6, -2.68, 87, 45);
	b.plat(0, 0, 0, 1.8, 18, 0.6, 1);
	if (b.red) {
		b.at(3.6, 0, 57);
		b.go(-1, 12);
		b.jump(-1, 19.3);
		b.go(-0.6, 28.5);
		b.at(3.6, -2.7, 87, 45);
		b.go(0, 4);
		b.jump(0, 17.4);
	}
	// low: around it
	b.at(-3.4, -5, 57);
	b.vbox(0, 0, 36.6, 7.2, 0.95, 0.8);
	b.prop('vent', -2.9, 0, 25);
	if (!b.red) {
		b.go(0, 24);
		b.go(0, 35);
		b.jump(0, 37.5);
	}
	b.text('>>', 0.4, 0.03, 27, 4, true);
	b.text('>>>', 0.8, -0.47, 53, 5.5, true);

	b.at(-8, -5.5, 111, 90);
	b.plat(0, 0, 0, 15, 52);
	if (!b.red) b.go(1, 6);
	b.go(0, 32);
	b.check(0, 0, 34, 15);
	b.prop('skylight', -5.6, 0, 18);
	signs(b, 40);
	b.text('>>', 4.8, 0.03, 46, 3, true); // the low one is out of sight until you are at the edge

	// 3, straight on: two hurdles on two edges, pale because this way only carries those who bring the speed
	b.at(44, -5.5, 111, 90);
	b.wall(0, 0, -1.4, 4.4, 0.95, 0.8, 0.3, true);
	b.plat(0, -1.5, 11.5, 5, 9);
	b.wall(0, -1.5, 19.2, 5, 0.95, 0.8, 0.3, true);
	if (b.red) {
		b.go(0, -2.6);
		b.jump(0, -0.4);
		b.go(0, 18);
		b.jump(0, 20.2);
	}
	// high: up, a hurdle, and a long fall
	b.rel(-4.2, 0, -2, -45);
	b.plat(0, -0.02, 0, 6, 4);
	b.plat(0, 1.15, 4, 6, 6, 0, 1);
	b.plat(0, 2.3, 10, 6, 16, 0, 1);
	b.text('>>', 0, 2.33, 17, 4);
	if (!b.red) {
		b.go(0, 1);
		b.jump(0, 2.4);
		b.jump(0, 8.4);
		b.go(0, 21);
	}
	b.rel(3, 0, 23, 90);
	b.plat(0, 2.3, 0, 6, 12, 0, 1);
	b.vbox(0, 2.3, 5, 6, 0.95, 0.8);
	if (!b.red) {
		b.jump(0, 3.4);
		b.jump(0, 11.4);
	}
	// low: a fall, and under
	b.at(44, -5.5, 111, 90);
	b.rel(4.2, 0, -2, 45);
	b.plat(0, -0.02, 0, 6, 4, 0, 1);
	b.plat(0, -6, 8, 6, 18, 0, 1);
	b.text('<<', 0, -5.97, 17, 4);
	b.rel(-3, 0, 23, -90);
	b.plat(0, -6, 0, 6, 12);
	b.wall(0, -4.95, 5, 6, 1.5, 1, 1, true);

	b.at(44, -5.5, 111, 90);
	b.plat(0, -6, 30, 26, 36);
	b.text('ROLL', 0, -5.97, 36, 2.6);
	b.prop('tank', -9, -6, 58);
	b.prop('duct', 9, -6, 52);
	b.goal(0, -6, 55);
	b.go(0, 48);
	b.go(0, 59);
}

/** Which way is which: high on the left, unless `side` is -1. */
function signs(b: LevelBuilder, f: number, side = 1) {
	b.text('HIGH', -3.6 * side, 0.03, f, 2.1, true);
	b.text('LOW', 3.6 * side, 0.03, f, 2.1, true);
}
