import type { LevelBuilder } from '../sim/builder.ts';

/** Level 4, SHATTER: a loop of four cores around a locked exit. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 1);

	b.plat(0, 0, -3, 24, 27);
	b.goal(1, 0, 13, 90);
	b.prop('tank', -9, 0, 1);
	b.prop('ac', -4, 0, 20, 0);
	b.prop('skylight', 4, 0, 20);
	b.prop('antenna', 3.2, 0, 23);

	b.say(0, 0, 3.4, ['BREAK', 'ALL', 'FOUR'], 'RUN THROUGH THE FOUR RED CORES TO OPEN THE EXIT.   ANY ORDER.');
	// A: climb the block
	b.wall(9.4, 0, 8, 5, 4.0, 8, 1.0, true);
	b.go(9.4, 3.2);
	b.jump(9.4, 6.2);
	b.go(9.4, 9.5);
	b.core(9.4, 5.1, 12);

	// B: along the red wall to the far roof
	b.wall(12.9, -4, 18, 0.8, 13, 14);
	b.jump(10.8, 15.7);
	b.go(12.2, 20.5);
	b.jump(12.2, 30.6);

	b.plat(6, 4.2, 34.5, 11, 10);
	b.core(6.5, 5.3, 39.5);
	b.go(7.0, 39.5);
	b.prop('vent', 10.4, 4.2, 43);
	b.text('<<<', 5.4, 4.23, 42.4, 4.5, true);

	// C: glass corridor, only opens to momentum
	b.rel(0.5, 4.2, 39.5, -90);
	b.jump(0, -0.3);
	b.plat(0, -0.3, 4.8, 7, 25);

	b.wall(-3.1, -0.3, 9, 0.6, 3.6, 14, 0, true);
	b.wall(3.1, -0.3, 9, 0.6, 3.6, 14, 0, true);
	b.glass(0, -0.3, 10, 5.6, 3.6);
	b.go(0, 10.5);

	b.wall(0, 0.75, 14.6, 5.6, 2.55, 1.0, 1.0, true);
	b.slide(0, 12.4, 4.4);
	b.core(0, 0.7, 17.6);
	b.glass(0, -0.3, 21, 5.6, 3.6);
	b.go(0, 25.6);

	// D: spring over the edge, catch it at the top of the arc, roll out
	b.rel(0, -0.3, 26, -90);
	b.spring(0, 0, 1.4, 14.5, 10.5);
	b.go(0, 1.2);
	b.core(0, 5.6, 9.3);
	b.go(0, 12);

	b.plat(-3, -3.9, 12, 12, 23);
	b.go(0, 20.5);
	b.text('<<<', -1.5, -3.87, 24, 6, true);
	b.prop('duct', 0, -3.9, 32.5, 90);
	b.prop('ac', 3, -3.9, 14, 0);

	b.at(0, 0, 0);
	b.jump(-17.4, 13);
	b.go(-8, 13);
	b.go(4, 13);
}
