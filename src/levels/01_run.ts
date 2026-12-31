import type { LevelBuilder } from '../sim/builder.ts';

/** Level 1, RUN: sprint, jump, vault, climb, roll. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	b.plat(0, 0, -7, 11, 30);

	b.prop('shed', -3.6, 0, -4, 0);
	b.prop('ac', 4.0, 0, 3, 90);
	b.prop('ac', 4.0, 0, 6.2, 90);
	b.prop('antenna', -4.4, 0, 14);
	b.prop('vent', 4.4, 0, 12);

	b.say(0, 0, 1.5, ['RUN'], 'HOLD  {run}  TO RUN.   {look}  TO LOOK.');
	b.text('RUN', 0, 0.03, 8.5, 3.4, true);

	b.jump(0, 22.2);

	b.plat(0, -0.4, 27.0, 11, 24);
	b.say(0, 0, 14, ['JUMP'], '{jump}  AT THE EDGE.   HOLD IT TO JUMP FURTHER.');
	b.prop('tank', -3.4, -0.4, 47);
	b.prop('duct', 4.4, -0.4, 33);

	b.vbox(0, -0.4, 37, 11, 0.95, 0.8);
	b.say(0, 0, 31.5, ['VAULT'], 'JUST RUN AT IT.   TAP  {jump}  RIGHT BEFORE FOR A PERFECT VAULT.');
	b.go(0, 38);

	b.jump(0, 50.2);

	b.plat(0, -0.8, 55.4, 11, 24);
	b.vbox(0, -0.8, 60.5, 11, 0.95, 0.8);
	b.go(0, 62);

	b.wall(0, -0.8, 71.5, 11, 2.7, 7.9, 1.0, true);
	b.say(0, 0, 65, ['CLIMB'], '{jump}  AT THE WALL, KEEP HOLDING  {run}.');
	b.jump(0, 69.8);
	b.go(0, 73);

	b.prop('dish', -4, 1.9, 77, 30);
	b.prop('rail', 4.6, 1.9, 75, 90);

	// turn right, big drop
	b.jump(0.6, 78.9);
	b.plat(5, 1.9, 83.4, 21, 11);
	b.text('>>>', 3, 1.93, 88.5, 6, true);
	b.prop('skylight', -2, 1.9, 91.4);
	b.prop('vent', -4.4, 1.9, 86);
	b.go(3, 88.5);

	b.rel(15.5, 1.9, 88.9, 90);
	b.check(0, 0, -4.5, 10);

	b.say(0, 0, -6.5, ['ROLL'], 'BIG DROP.   PRESS  {slide}  JUST BEFORE YOU LAND.');
	b.jump(0, -0.4);

	b.plat(0, -5.4, 5.2, 10, 41);
	b.text('ROLL', 0, -5.37, 10.5, 2.6);

	b.prop('ac', -3.8, -5.4, 12, 90);
	b.prop('pipes', 4.2, -5.4, 20);

	b.vbox(0, -5.4, 22, 10, 0.95, 0.7);
	b.go(0, 23);
	b.vbox(0, -5.4, 31, 10, 1.1, 1.2);
	b.go(0, 32);

	b.jump(0, 45.8);
	b.plat(0, -5.9, 51.6, 10, 17);
	b.say(0, -5.4, 40, ["DON'T", 'STOP']);

	b.goal(0, -5.9, 62);
	b.go(0, 66);
}
