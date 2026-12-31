import type { LevelBuilder } from '../sim/builder.ts';

/** Level 3, WALLS: wall runs and wall kicks. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	b.plat(0, 0, -6, 9, 22);
	b.prop('ac', -3.4, 0, 1, 90);
	b.prop('vent', 3.6, 0, 5);

	b.wall(4.0, -4, 17, 0.8, 9, 15);
	b.say(0, 0, 5, ['WALL', 'RUN'], 'JUMP AT THE WALL AT AN ANGLE.   KEEP HOLDING  {run}.');
	b.go(1.4, 8);
	b.jump(2.4, 15.6);
	b.go(3.7, 20);
	b.go(3.7, 29);
	b.jump(3.7, 30.2);

	b.plat(0, 0, 33.6, 9, 13);
	b.prop('tank', 2.8, 0, 44.9);
	b.go(0, 36);

	// left wall then kick across to a right wall
	b.wall(-4.0, -4, 48, 0.8, 9, 11);
	b.jump(-2.3, 46.2);
	b.go(-3.7, 50);
	b.jump(-3.7, 57.2);

	b.wall(3.7, -4, 60, 0.8, 12.5, 13);
	b.say(-1, 0, 42, ['KICK', 'OFF'], '{jump}  ON THE WALL.   LOOK WHERE YOU WANT TO GO.');
	b.go(3.3, 63.5);
	b.jump(3.3, 71.4);

	b.plat(0, 0.4, 75.6, 10, 16);
	b.go(0, 78.5);
	b.check(0, 0.4, 80, 10);

	// climb to a high roof
	b.wall(0, 0.4, 86.5, 10, 4.1, 5.1, 1.0, true);
	b.say(0, 0.4, 80.5, ['UP'], 'RUN STRAIGHT UP IT:  {jump},  KEEP HOLDING  {run}.');
	b.jump(0, 84.6);
	b.go(0, 88.5);

	b.prop('dish', 3.6, 4.5, 90, 200);

	b.text('<<<', -0.6, 4.53, 89.2, 5); // black, because this roof is red
	b.rel(-5, 4.5, 89, -90);
	b.go(-0.2, -2.2);

	// three alternating walls over nothing
	b.wall(2.9, -5, 3, 0.8, 10, 10);
	b.wall(-2.9, -5, 13.5, 0.8, 12.5, 10);
	b.wall(2.9, -5, 24.5, 0.8, 14.5, 12.9);

	b.jump(0.4, -0.4);
	b.go(2.5, 4.0);
	b.jump(2.5, 11.6);
	b.go(-2.5, 16.0);
	b.jump(-2.5, 22.0);
	b.go(2.5, 27);
	b.jump(2.5, 34.2);

	b.plat(0, 0, 38.2, 9, 20);
	b.prop('skylight', -2.4, 0, 54);
	b.goal(0, 0, 50);
	b.go(0, 40.5);
	b.go(0, 54);
}
