import type { LevelBuilder } from '../../sim/builder.ts';

/**
 * GAUNTLET: a dive of 450 metres through every kind of piece, with no corner in it and the hunter behind. The way
 * splits twice. One side is broad and red. The other is narrow, pale and downhill all the way.
 */
export default function build(b: LevelBuilder) {
	b.hasHunter = true;
	b.begin(0, 0, 0);

	// 1: down
	b.plat(0, 0, -7, 9, 19.2);
	b.say(0, 0, 3, ['DO', 'NOT', 'LOOK', 'BACK']);
	b.prop('tank', -2.8, 0, -4);
	b.prop('antenna', 3.6, 0, 6);
	b.ramp(0, 0, 12, -7, 30, 7);
	b.crouch(0, 12.2);
	b.plat(0, -7, 29.9, 8, 7.1);
	b.jump(0, 36.4);

	// 2: the first fork
	b.rel(0, -8.5, 47);
	b.plat(2, 0, 0, 16, 15);
	b.prop('vent', -5.2, 0, 1.5);
	b.prop('ac', 9, 0, 2, 90);
	b.go(0, 4);
	b.check(1, 0, 5, 12);
	b.bar(-3, 3.1, 19, 4);
	b.bar(-3, 4.2, 25.5, 4);
	b.plat(-3, -1.5, 35, 6, 13, 0.7, 1);
	b.ramp(7, 0, 14.9, -5, 32, 2.8, 0);
	b.plat(7, -5, 31.9, 2.8, 3.6, 0.6);
	b.plat(7, -6, 43, 2.8, 10, 0.6);
	b.plat(0, -11.5, 60, 16, 17);
	if (b.red) {
		b.go(6.6, 13);
		b.crouch(7, 15.5);
		b.jump(7, 34.8);
		b.jump(7, 52.2);
		b.go(4, 67);
	} else {
		b.jump(-2.8, 14.3);
		b.go(-3, 30);
		b.jump(-3, 47.4);
	}

	// 3: through it
	b.rel(0, -11.5, 60);
	b.go(0, 14);
	b.check(0, 0, 13, 15);
	const pane = (f: number) => {
		b.glass(0, 0, f, 9, 3.6);
		b.wall(-4.7, 0, f, 0.4, 3.6, 0.3, 0, true);
		b.wall(4.7, 0, f, 0.4, 3.6, 0.3, 0, true);
	};
	b.prop('shed', -6.4, 0, 2.5, 90);
	b.prop('ac', -6.6, 0, 13, 90);
	// no wider than what stands on it, so there is no way around
	b.plat(0, 0, 16.9, 9.6, 29.1);
	pane(20);
	b.vbox(0, 0, 25, 9.2, 0.95, 0.8);
	b.go(0, 27);
	b.wall(0, 1.05, 33, 9.2, 2.4, 1.2, 1, true);
	b.slide(0, 31, 4.6);
	pane(40);
	b.jump(0, 45.4);

	// 4: odd and even, and up to the wire
	b.flip(0, 0, -0.6, 50.5, 5, 9);
	b.jump(0, 58.9);
	b.flip(1, 0, -1.2, 64.5, 5, 9);
	b.jump(0, 72.8);
	b.zip(0, 1.4, 75, 0, -18, 134);
	b.go(0, 132);
	b.plat(0, -21.5, 132, 14, 28);

	// 5: the second fork
	b.rel(0, -21.5, 132);
	b.prop('pipes', -6.2, 0, 14);
	b.prop('dish', 6.2, 0, 5, 40);
	b.go(0, 11);
	b.check(0, 0, 11, 14);

	b.wall(-6.4, -7, 31, 0.8, 13, 13);
	b.wall(0.4, -7, 43, 0.8, 14, 13);
	b.crumble(-3, -2, 62.5, 5, 12, 0.6);
	b.zip(5, 2.2, 38, 5, -10.6, 86);
	b.plat(0, -13, 80, 14, 19);
	if (b.red) {
		b.go(4, 18);
		b.crouch(5, 25);
		b.jump(5, 27.2);
		b.go(5, 60);
		b.drop(5, 77);
		b.go(2, 87);
	} else {
		b.jump(-4.2, 27.3);
		b.go(-5.6, 34);
		b.jump(-5.6, 43);
		b.go(-0.4, 49);
		b.jump(-0.4, 55);
		b.jump(-3, 73.9);
		b.go(-1.5, 87);
	}

	// 6: up once, and then down
	b.rel(0, -13, 82);
	b.check(0, 0, 13, 14);
	b.prop('tank', -5.2, 0, 0.6);
	b.prop('ac', 6, 0, 14, 90);
	b.plat(0, 0, 16.9, 9, 15.1);
	b.go(0, 16);
	b.wall(-4.1, 0, 21.6, 0.8, 6.6, 3.4, 0, true);
	b.wall(4.1, 0, 21.6, 0.8, 6.6, 3.4, 0, true);
	b.wall(0, 6.6, 21.6, 9, 0.7, 3.4, 0, true);
	b.hazard('slam', 0, 4.3, 22, 7.2, 2.2, 2.6, [0, -4.3, 0], 2.2, 0.55);
	b.spring(0, 0, 30.6, 13, 15);
	b.go(0, 30.5);
	b.rel(0, -2, 46);
	b.plat(0, 0, -1, 8, 13);
	b.go(0, 11);
	b.ramp(0, 0, 11.9, -11, 37, 7);
	b.crouch(0, 12);
	b.plat(0, -11, 36.9, 8, 7);
	b.jump(0, 43.3);
	b.mover(-1.5, -12, 54, 8, 10, 3, 0, 0, 4);
	b.jump(0, 63.4);
	b.plat(0, -13, 71, 10, 34);
	b.rel(0, -13, 71);
	b.go(0, 5);
	pane(9);
	pane(14);
	b.goal(0, 0, 21);
	b.go(0, 25);
}
