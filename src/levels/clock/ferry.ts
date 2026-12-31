import type { LevelBuilder } from '../../sim/builder.ts';

/** FERRY: platforms that come to the edge, take you along, and throw you: whoever jumps off one keeps its speed. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);
	b.plat(0, 0, -6, 9, 20);
	b.prop('shed', -2.9, 0, -3.6);
	b.prop('vent', 3.8, 0, 2);
	b.say(0, 0, 3, ['GET', 'ON'], 'IT CARRIES YOU.   {jump}  AT THE FRONT WHILE IT IS FAST.');
	b.mover(0, 0, 14.05, 6, 8, 0, 0, 7, 3.4, 0.55);
	b.jump(0, 25);

	b.plat(0, 0, 31, 9, 17);
	b.jump(0, 47.2);

	// a lift. Jump while it rises, and it throws you higher
	b.say(0, 0, 40, ['UP'], '{jump}  WHILE IT RISES.');
	b.mover(0, -1, 51, 7, 11, 0, 6, 0, 4.4, 0.1);
	b.jump(0, 61);
	b.rel(0, 3.5, 66);
	b.plat(0, 0, 0, 10, 21);
	b.go(0, 9);
	b.check(0, 0, 13.5, 10);
	b.prop('ac', 4, 0, 18, 90);

	b.jump(0, 20.3);
	b.mover(0, 0, 21.05, 6, 10, 0, 0, 7, 3.4, 0.95);
	b.jump(0, 32);
	b.plat(0, 0, 39.5, 14, 23);
	b.text('<<<', 1, 0.03, 53, 6, true);
	b.prop('tank', 4.6, 0, 60);
	b.go(0, 53);

	// from one to the next, and down
	b.rel(-7, 0, 54, -90);
	b.jump(0, -0.5);
	b.mover(0, 0, 0.05, 7, 11, 0, 0, 8, 4.4, 0.86);
	b.jump(0, 12.2);
	b.mover(0, -1.5, 21, 8, 12, 0, 0, 6, 4.4, 0.66);
	b.jump(0, 34);
	b.plat(0, -7, 43.5, 11, 47);
	b.go(0, 63);
	b.check(0, -7, 67, 11);
	b.text('>>>', 0, -6.97, 84, 5, true);

	// the last one leaves to the right. Whoever is fast enough does not need it
	b.mover(0, -7, 90.55, 8, 9, 7, -2.5, 0, 5, 0.18);
	if (b.red) {
		b.go(1, 66);
		b.jump(5, 71);
	} else {
		b.go(0.3, 91);
	}
	b.rel(12.6, -9.5, 94.5, 90);
	b.plat(4.5, 0, 0, 25, 20);
	b.prop('ac', -6, 0, 16);
	b.prop('antenna', 15.6, 0, 18);
	if (b.red) b.go(9, 6);
	else b.jump(-2, -8.2);
	b.jump(6, 19.3);
	b.plat(6, -4, 28, 15, 24);
	b.prop('tank', 1.6, -4, 48);
	b.goal(6, -4, 44);
	b.go(6, 48);
}
