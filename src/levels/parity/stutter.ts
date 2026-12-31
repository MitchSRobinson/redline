import type { LevelBuilder } from '../../sim/builder.ts';

/** STUTTER: what lies ahead is there now, so your jump would take it away. One jump more puts it right. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	// a hop on the spot
	b.plat(0, 0, -6, 9, 29);
	b.prop('shed', 2.9, 0, -3.8);
	b.prop('ac', -3.8, 0, 8, 90);
	b.prop('vent', 3.9, 0, 17);
	b.say(0, 0, 2, ['HOP', 'FIRST'], 'YOUR JUMP WOULD TAKE THE NEXT ONE AWAY.   JUMP TWICE.');
	b.jump(0, 12.5);
	b.jump(0, 22.4);
	b.flip(0, 0, 0, 27, 5, 8);
	b.jump(0, 34.4);
	b.flip(1, 0, 0.3, 39.3, 5, 8);
	b.jump(0, 46.7);

	// or make a jump of what is in the way
	b.plat(0, 0.6, 51.5, 10, 29);
	b.prop('antenna', 4.3, 0.6, 53.5);
	b.prop('pipes', -4.2, 0.6, 61.5);
	b.go(0, 55);
	b.check(0, 0.6, 57.5, 10);
	b.vbox(0, 0.6, 69, 10, 0.95, 0.8);
	b.say(0, 0.6, 53, ['OVER', 'IT'], 'A VAULT DOES NOT COUNT.   A JUMP RIGHT OVER IT DOES.');
	b.jump(0, 65.7);
	b.jump(0, 79.9);
	b.flip(0, 0, 1.2, 85, 5, 8);
	b.jump(0, 92.4);
	b.flip(1, 0, 1.8, 97.4, 5, 8);
	b.jump(0, 104.8);

	// around the corner, or two hops across
	b.plat(0, 2.4, 109.5, 11, 34);
	b.prop('duct', 4.7, 2.4, 118);
	b.prop('tank', 3.4, 2.4, 141.3);
	b.go(0, 113.8);
	b.check(0, 2.4, 115, 11);
	b.text('<<<', -0.6, 2.43, 126, 6, true);

	b.rel(-5.5, 2.4, 124, -90);
	b.flip(0, 0, 0, 8.3, 7, 20.5);
	if (b.red) {
		b.jump(-9, -6);
		b.jump(1, -0.6);
		b.jump(0, 28.1);
	}
	b.rel(0, 0, 0, 90);
	b.rel(0, 0, 14, -90);

	// a wall is two jumps in one: onto it, and off it
	b.plat(0, 0, 0, 11, 7);
	b.flipwall(1, 3.1, -4, 9.5, 0.8, 10, 12);
	b.flip(0, 0, 0.4, 25, 5, 9.5);
	if (!b.red) {
		b.go(0, 0);
		b.jump(1.4, 6.3);
		b.go(2.7, 12);
		b.jump(2.7, 20.3);
		b.jump(0, 33.9);
	}
	b.rel(0, 0, 43.5, -90);
	b.plat(0, 0, -5.5, 11, 50);
	b.prop('skylight', 3.9, 0, 19, 90);
	b.prop('dish', 4.6, 0, 40, 200);
	if (b.red) b.go(0, 24);
	else b.go(0, 6);
	b.check(0, 0, 25, 11);

	// all three, one after the other
	b.vbox(0, 0, 35.5, 11, 0.95, 0.8);
	b.jump(0, 32);
	b.jump(0, 43.9);
	b.flip(1, 0, 0.6, 49, 5, 8);
	b.jump(0, 56.4);
	b.flipwall(0, -3.1, -4, 59.5, 0.8, 12, 12);
	b.go(-2.7, 62);
	b.jump(-2.7, 70.3);

	b.plat(0, 1.2, 75, 9, 28);
	b.prop('ac', 3.8, 1.2, 77.5, 90);
	b.prop('vent', -3.9, 1.2, 97);
	b.go(0, 79);
	b.check(0, 1.2, 81, 9);
	b.wall(-3.6, 1.2, 91, 1.8, 7.5, 3, 0, true);
	b.wall(3.6, 1.2, 91, 1.8, 7.5, 3, 0, true);
	b.flipwall(1, 0, 1.2, 92, 5.4, 7.5, 0.5);
	b.jump(0, 86);
	b.jump(0, 102.4);
	b.flip(1, 0, 0.6, 107.5, 5, 9.5);
	b.jump(0, 116.4);
	b.plat(0, -5, 123.5, 11, 22);
	b.prop('shed', -3.9, -5, 143, 180);
	b.prop('antenna', 4.8, -5, 126);
	b.goal(0, -5, 136);
	b.go(0, 140);
}
