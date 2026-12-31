import type { LevelBuilder } from '../../sim/builder.ts';

/** SLIP: all the way down without a jump. Everything red is there from the start, and a jump would take it away. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	b.plat(0, 0, -6, 9, 17);
	b.prop('shed', -2.9, 0, -3.8);
	b.prop('antenna', 3.8, 0, 4);
	b.say(0, 0, 2, ['DO', 'NOT', 'JUMP'], 'A JUMP TAKES THE RED AWAY.   RUN, SLIDE AND FALL.');

	// off the edge, and off the next
	b.flip(0, 0, 0, 11, 6, 10);
	b.flip(0, 0, -2.5, 23, 6, 9);
	b.flip(0, 0, -5, 34.5, 6, 9);
	b.go(0, 40);
	b.plat(0, -7.5, 46, 10, 14);
	b.prop('vent', -4.3, -7.5, 49);
	b.prop('ac', 4.1, -7.5, 57.5, 90);
	b.go(0, 52);
	b.check(0, -7.5, 54, 10);

	// a slide goes further than a run: down the slope and out over the gap
	b.flip(0, 0, -7.5, 60, 6, 10);
	b.wall(0, -6.45, 66, 7, 1.6, 1, 1, true);
	b.plat(0, -7.5, 70, 8, 3);
	b.ramp(0, -7.5, 73, -17, 95, 7);
	b.plat(0, -17, 94.9, 7, 5);
	b.slide(0, 63.5, 57);
	b.flip(0, 0, -20, 105, 7, 12);

	b.plat(0, -22, 119.5, 11, 18);
	b.prop('antenna', 4.8, -22, 121);
	b.prop('dish', 4.6, -22, 135, 30);
	b.go(0, 124);
	b.check(0, -22, 125.5, 11);
	b.text('<<<', -0.6, -21.97, 127.5, 6, true);

	// the way bends left and right again. Two jumps cut across, over a piece that is there for one of them
	b.rel(-3.5, -22, 137.5, -52);
	b.flip(1, 0, -0.5, 8, 7, 15.5);
	if (b.red) {
		b.go(2, -9);
		b.jump(0, -0.8);
		b.jump(0, 22.8);
		b.go(0, 34);
	}
	b.rel(0, 0, 0, 52);
	b.rel(3.5, 0, -9.5, -90);
	if (!b.red) b.go(0, 5);
	b.flip(0, 0, 0, 5.5, 6, 11);
	b.plat(0, -2.5, 19.5, 11, 23);
	b.prop('ac', -4.4, -2.5, 41, 0);
	b.text('>>>', 0.6, -2.47, 25, 6, true);
	if (!b.red) b.go(0, 36);
	b.rel(5.5, -2.5, 36.5, 90);
	b.plat(0, 0, 0, 11, 36);
	b.prop('pipes', -4.7, 0, 13);
	b.prop('skylight', 3.6, 0, 9, 90);
	b.go(0, 30);
	b.check(0, 0, 31, 11);

	// into the wire without a jump. Ride it to the end, or let go over the roof below, which is where it leads
	b.zip(0, 2.7, 36.6, 0, -11, 80);
	b.plat(0, -14.5, 77, 11, 23);
	b.prop('tank', -3.4, -14.5, 98);
	b.text('>>>', 0.6, -14.47, 90, 6, true);
	if (b.red) b.drop(0, 65);
	else {
		b.go(0, 60);
		b.go(0, 79);
		b.go(0, 93.5);
	}
	b.rel(5.5, -14.5, 94, 90);
	b.plat(8, -2.5, 2, 30, 28);
	b.prop('shed', 19, -2.5, 25, 180);
	b.prop('skylight', 12, -2.5, 26.5);
	b.prop('ac', -5.6, -2.5, 20, 90);
	if (b.red) b.go(6, 12);
	b.go(0, 24);
	b.check(8, -2.5, 14, 30);

	// all of it once more, faster
	b.rel(0, -2.5, -94);
	b.flip(0, 0, 0, 124, 6, 9);
	b.wall(0, 1.05, 129, 7, 1.6, 1, 1, true);
	b.flip(0, 0, -2.5, 137, 6, 11);
	b.flip(0, 0, -5, 152, 6, 11);
	b.slide(0, 126.5, 32);
	b.go(0, 162);
	b.plat(0, -9, 168, 12, 24);
	b.prop('tank', -3.9, -9, 188);
	b.prop('vent', 5, -9, 171);
	b.goal(0, -9, 182);
	b.go(0, 186);
}
