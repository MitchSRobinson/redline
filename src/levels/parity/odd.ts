import type { LevelBuilder } from '../../sim/builder.ts';

/** ODD: walls to run on that are only there on the right count. A kick swaps them, running off the end does not. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	b.plat(0, 0, -6, 9, 20);
	b.prop('shed', -2.9, 0, -3.8);
	b.prop('vent', -3.7, 0, 6);
	b.say(0, 0, 2.5, ['NOT', 'THERE', 'YET'], 'AN OUTLINE BECOMES A WALL WHEN YOU JUMP.   A KICK COUNTS AS A JUMP.');

	// one wall, which your jump makes
	b.flipwall(1, 3.1, -4, 16.5, 0.8, 10, 13);
	b.jump(1.4, 13.4);
	b.go(2.7, 19);
	b.jump(2.7, 28.3);

	b.plat(0, 0.4, 32.5, 9, 22);
	b.prop('antenna', -3.9, 0.4, 36);
	b.prop('ac', 3.8, 0.4, 47, 90);
	b.go(0, 37);
	b.check(0, 0.4, 39, 9);

	// two on the same count: a kick would take the second away
	// the second stands a little further out, so that the runner does not clip its near corner
	b.say(0, 0.4, 44, ["DON'T", 'KICK'], 'RUN OFF THE END, AND THE NEXT WALL IS STILL THERE.');
	b.flipwall(1, -3.1, -4, 57, 0.8, 10, 10);
	b.flipwall(1, -3.3, -4, 71.5, 0.8, 10, 11.5);
	b.jump(-1.4, 53.8);
	b.go(-2.7, 60);
	b.go(-2.7, 74);
	b.jump(-2.7, 81.8);

	// the corner: around it, or along the walls across it, which are there for whoever jumps
	b.plat(0, 0, 86, 10, 52);
	b.go(0, 90);
	b.check(0, 0, 90.5, 10);
	b.vbox(0, 0, 112, 10, 0.95, 0.8);
	if (!b.red) b.go(-1, 113);
	b.text('>>>', 0.6, 0.03, 103, 6, true);
	b.prop('tank', -3, 0, 134.5);
	b.prop('skylight', 2.5, 0, 136.4);
	b.prop('pipes', -4.3, 0, 96);
	b.rel(4.5, 0, 101, 45);
	b.flipwall(1, 3.1, -5, 3.5, 0.8, 11, 15);
	b.flipwall(1, 3.3, -6, 22, 0.8, 11, 14);
	if (b.red) {
		b.go(-1, -8);
		b.jump(0.4, -0.5);
		b.go(2.7, 7);
		b.go(2.7, 25);
		b.jump(2.7, 34.8);
	}
	b.rel(0, 0, 0, -45);
	b.rel(-4.5, 0, 31.5, 90);
	if (!b.red) {
		b.go(0, 0.5);
	}

	b.plat(0, -1.5, 5, 10, 47);
	b.wall(0, -0.45, 20, 10, 1.4, 1, 1, true);
	b.prop('duct', 4.4, -1.5, 46);
	b.prop('vent', -4.4, -1.5, 27);
	b.prop('dish', 4.2, -1.5, 9, 120);
	if (b.red) b.go(0, 37);
	else {
		b.slide(0, 17.5, 5);
		b.go(0, 37);
	}
	b.check(0, -1.5, 41, 10);
	b.rel(0, 0, -2);

	// this one is there as long as you do not jump
	b.say(0, -1.5, 45, ['JUST', 'RUN'], 'JUMP, AND IT IS GONE.');
	b.flipwall(0, -3.1, -6, 54.3, 0.8, 11, 12);
	b.go(-1.2, 51);
	b.go(-2.7, 58);
	b.jump(-2.7, 65);
	b.flipwall(1, 3.1, -5, 68, 0.8, 12, 11);
	b.go(2.7, 71);
	b.jump(2.7, 77.8);

	b.plat(0, 0, 82, 9, 20);
	b.prop('ac', -3.8, 0, 95, 90);
	b.prop('antenna', 3.9, 0, 84.5);
	b.go(0, 86);
	b.check(0, 0, 87, 9);

	// up between walls that take turns, then off the top
	b.flipwall(1, 3.1, -4, 105, 0.8, 11, 9);
	b.flipwall(1, 3.3, -3, 117.5, 0.8, 11, 9);
	b.flipwall(0, -3.1, -2, 129, 0.8, 12, 9);
	b.flipwall(1, 3.1, -1, 141, 0.8, 13, 9);
	b.jump(1.4, 101.4);
	b.go(2.7, 107);
	b.go(2.7, 120);
	b.jump(2.7, 125.5);
	b.go(-2.7, 131);
	b.jump(-2.7, 137);
	b.go(2.7, 143);
	b.jump(2.7, 149);
	b.flip(0, 0, 3, 153, 6, 12);
	b.go(0, 158);
	b.jump(0, 164.3);
	b.plat(0, -4, 171, 11, 22);
	b.prop('shed', -4, -4, 175);
	b.prop('tank', 3.7, -4, 191);
	b.goal(0, -4, 185);
	b.go(0, 190);
}
