import type { LevelBuilder } from '../sim/builder.ts';

/** Level 10, REDLINE: everything, without stopping. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	b.plat(0, 0, -6, 9, 41);
	b.say(0, 0, 2, ['NO', 'BRAKES']);
	b.prop('shed', -2.9, 0, -3.8);
	b.prop('antenna', 3.6, 0, 1);

	b.vbox(0, 0, 11, 9.2, 0.95, 0.8);
	b.go(0, 13);
	b.wall(0, 1.05, 18.5, 9.2, 2.4, 1.2, 1.0, true);
	b.slide(0, 16.2, 4.6);
	b.glass(0, 0, 26, 9, 3.6);
	b.wall(-4.7, 0, 26, 0.4, 3.6, 0.3, 0, true);
	b.wall(4.7, 0, 26, 0.4, 3.6, 0.3, 0, true);
	b.go(0, 27);

	b.jump(0, 34.4);
	b.crumble(0, 0, 39.6, 5, 5.4, 0.5);
	b.jump(1.0, 44.2);

	b.wall(3.0, -5, 48, 0.8, 10.5, 13);
	b.go(2.6, 51);
	b.jump(2.6, 60);
	b.core(0, 2.4, 63.2);
	b.wall(-3.0, -5, 62.8, 0.8, 13.5, 13);
	b.go(-2.6, 66.5);
	b.jump(-2.6, 74.6);

	b.plat(0, 0.4, 79, 10, 14);
	b.go(0, 81.5);
	b.check(0, 0.4, 81.8, 10);
	// up to the wire without breaking stride
	b.ramp(0, 0.4, 87, 4.5, 95, 10);
	b.rel(0, 0, 7);
	b.plat(0, 4.5, 87.9, 10, 5.3, 0.7);
	b.go(0, 89.4);

	b.zip(0, 7.5, 91.6, 0, -6.2, 150);
	b.jump(0, 90.5);
	b.core(0, -0.2, 120);
	b.go(0, 120);
	b.go(0, 149);

	b.plat(0, -9.3, 147, 10, 14.5);
	b.go(0, 154);
	b.text('>>>', 0.6, -9.27, 155.5, 6, true);
	b.rel(5, -9.3, 155.5, 90);
	b.check(0, 0, -7, 10);

	// parity
	b.jump(0, -0.4);
	b.flip(0, 0, 0, 5, 5, 7.8);
	b.rel(0, 0, 2.6);
	b.jump(0, 8.9);
	b.flip(1, 0, 0.4, 14.6, 5, 7.2);
	b.jump(0, 21.1);
	b.flip(0, 0, 0.8, 26.2, 5, 7.2);
	b.jump(0, 32.7);
	b.rel(0, 0, 5.2);

	b.plat(0, 1.2, 32.8, 9, 30);
	b.go(0, 35);
	b.check(0, 1.2, 35.4, 9);

	// clock
	for (let k = 0; k < 2; k++) {
		const f = 42.0 + k * 8.0;

		b.wall(-4.1, 1.2, f - 0.4, 0.8, 6.6, 3.4, 0, true);
		b.wall(4.1, 1.2, f - 0.4, 0.8, 6.6, 3.4, 0, true);
		b.wall(0, 7.8, f - 0.4, 9, 0.7, 3.4, 0, true);
		b.hazard('slam', 0, 5.5, f, 7.2, 2.2, 2.6, [0, -4.3, 0], 2.2, [0.42, 0.05][k]);
	}
	b.core(0, 2.3, 47.2);
	b.go(0, 56);

	// swing
	b.jump(0, 62.4);
	b.bar(0, 4.2, 66.5, 3.2);
	b.bar(0, 5.3, 73.0, 3.2);
	b.core(0, 4.3, 69.8);
	b.go(0, 74);
	b.plat(0, 4.1, 78, 10, 12);
	b.go(0, 81);
	b.check(0, 4.1, 81, 10);
	b.go(-1, 84.5);

	// the drop
	b.text('<<<', -0.6, 4.13, 84.8, 6, true);
	b.rel(-5, 4.1, 84.5, -90);
	b.plat(0, 0, 0, 6, 3.4, 0.6);
	b.ramp(0, 0, 3.2, -9.5, 23, 6);
	b.go(0, 0.5);
	b.crouch(0, 3.4);
	b.plat(0, -9.5, 22.9, 6.6, 6);
	b.jump(0, 28.4);
	b.core(0, -7.4, 34);

	b.plat(0, -10.4, 38, 10, 16.5);
	b.go(0, 41);
	b.check(0, -10.4, 41.4, 10);
	b.spring(0, -10.4, 51, 16.5, 11);
	b.go(0, 50.8);

	// through everything
	b.plat(0, -4.8, 60.6, 9, 42);
	b.go(0, 66);

	for (let k = 0; k < 4; k++) {
		b.glass(0, -4.8, 71 + k * 5.0, 9, 3.8);
		b.wall(-4.7, -4.8, 71 + k * 5.0, 0.4, 3.8, 0.3, 0, true);
		b.wall(4.7, -4.8, 71 + k * 5.0, 0.4, 3.8, 0.3, 0, true);
	}
	b.goal(0, -4.8, 93);
	b.go(0, 97);
}
