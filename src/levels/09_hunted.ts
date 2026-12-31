import type { LevelBuilder } from '../sim/builder.ts';

/** Level 9, HUNTED: a hunter repeats your run a couple of seconds behind. */
export default function build(b: LevelBuilder) {
	b.hasHunter = true;
	b.begin(0, 0, 0);

	b.plat(0, 0, -6, 9, 34);
	b.say(0, 0, 5, ['IT', 'IS', 'BEHIND', 'YOU'], 'IT REPEATS EVERY MOVE YOU MADE.   IT DOES NOT WAIT.');
	b.prop('tank', -2.9, 0, -3);
	b.vbox(0, 0, 14, 9.2, 0.95, 0.8);
	b.go(0, 16);
	b.wall(0, 1.05, 21, 9.2, 2.4, 1.2, 1.0, true);
	b.slide(0, 18.8, 4.6);

	b.jump(0, 27.6);
	b.crumble(0, 0, 32.6, 5, 5, 0.45);
	b.jump(0, 37.1);
	b.crumble(0, 0.3, 42.2, 5, 5, 0.45);
	b.jump(0, 46.7);
	b.crumble(0, 0.6, 51.8, 5, 5, 0.45);
	b.jump(0, 56.3);

	b.plat(0, 0.4, 61.4, 10, 14);
	b.go(0, 63.5);
	b.check(0, 0.4, 64, 10);
	b.go(0, 69);

	b.text('>>>', 0.6, 0.43, 70, 6, true);
	b.rel(5, 0.4, 69.5, 90);
	b.go(-1, -2);

	b.wall(-3.6, -5, 3.5, 0.8, 10, 12);
	b.jump(-1.4, -0.4);
	b.go(-3.1, 5);
	b.jump(-3.1, 14.2);
	b.wall(3.6, -5, 17, 0.8, 13, 12);
	b.go(3.1, 20.5);
	b.jump(3.1, 27.6);

	b.plat(0, 0, 31.6, 9, 24);
	b.go(0, 34);
	b.glass(0, 0, 38, 9, 3.6);
	b.vbox(0, 0, 43, 9, 0.95, 0.8);
	b.go(0, 45);
	b.glass(0, 0, 49, 9, 3.6);
	b.go(0, 50);
	b.wall(-4.7, 0, 38, 0.4, 3.6, 0.3, 0, true);
	b.wall(4.7, 0, 38, 0.4, 3.6, 0.3, 0, true);

	b.jump(0, 55.1);
	b.crumble(0, -0.5, 60.4, 4.4, 12, 0.5);
	b.jump(0, 71.9);
	b.plat(0, -1, 77.2, 9, 13);
	b.go(0, 79.5);
	b.check(0, -1, 80, 9);

	b.zip(0, 2.0, 88.6, 0, -9, 138);
	b.jump(0, 87.0);
	b.go(0, 110);
	b.go(0, 136);

	b.plat(0, -12.1, 135, 9, 18);
	b.go(0, 145);
	b.text('<<<', -0.4, -12.07, 146, 6, true);
	b.rel(-4.5, -12.1, 146.5, -90);
	b.go(0, -1.5);

	b.jump(0, -0.4);
	b.ramp(0, 0, 4.6, -8, 24, 6);
	b.plat(0, 0, 4.0, 6, 0.9, 0.6);
	b.crouch(0, 6);
	b.plat(0, -8, 23.9, 6.6, 6);

	b.jump(0, 29.4);
	b.plat(0, -9, 39.2, 9, 12);
	b.go(0, 42);
	b.check(0, -9, 42.6, 9);
	b.jump(0, 50.4);

	for (let k = 0; k < 5; k++) {
		b.crumble([-1.0, 1.0, -1.0, 1.0, 0][k], -9 + k * 0.2, 56.2 + k * 10.4, 4.8, 6.6, 0.5);
		b.jump([-1.0, 1.0, -1.0, 1.0, 0][k], 62.1 + k * 10.4);
	}
	b.plat(0, -8, 108.2, 10, 24);
	b.goal(0, -8, 123);
	b.go(0, 127);
}
