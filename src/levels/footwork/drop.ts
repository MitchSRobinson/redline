import type { LevelBuilder } from '../../sim/builder.ts';

/** DROP: down a hillside of roofs, 60 m in all. Fall, roll, slide the slopes, and never lose what they give you. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	b.plat(0, 0, -7, 10, 21);
	b.prop('shed', -3.2, 0, -4.4);
	b.prop('dish', 3.8, 0, 2, 40);
	b.say(0, 0, 3, ['FALL', 'AND', 'ROLL'], '{slide}  JUST BEFORE YOU LAND.   A ROLL KEEPS ALL YOUR SPEED.');
	b.jump(0, 13.4);

	b.plat(0, -6, 19, 11, 22);
	b.text('ROLL', 0, -5.97, 22, 2.6);
	b.prop('ac', -4.2, -6, 28, 90);
	b.prop('pipes', 4.4, -6, 33);
	b.go(0, 36);
	slope(b, -6, 40.9, 22, 10);
	b.say(0, -6, 36, ['SLIDE', 'THEN', 'FLY'], 'HOLD  {slide}  ALL THE WAY DOWN, THEN  {jump}.');
	b.crouch(0, 41.5);
	b.plat(0, -16, 62.8, 7.6, 6);
	b.jump(0, 68);

	b.at(0, -23, 78);
	b.plat(0, 0, 0, 12, 31);
	b.check(0, 0, 12, 12);
	b.prop('vent', 5, 0, 5);
	b.prop('tank', 19.2, 0, 21);
	// the long way down: right, left and left again
	b.plat(14, 0, 18, 16, 13);
	b.text('>>>', 1, 0.03, 19, 5, true);
	if (!b.red) {
		b.go(0, 17);
		b.go(10, 24);
	}
	b.at(17, -23, 109);
	// no wall on the left, so that you see where the short way comes down
	slope(b, 0, 0, 17, 7, false);
	b.text('<<', 0, -6.97, 20.4, 5, true);
	b.plat(0, -7, 16.8, 13, 14);
	if (!b.red) {
		b.go(0, -3);
		b.slide(0, 0.6, 16);
		b.go(-1, 21);
	}
	b.at(10.5, -30, 132, -90);
	if (!b.red) b.jump(0, -0.6);

	// the short way: off the edge of the roof above. The road comes by down here, eleven metres below
	if (b.red) {
		b.at(0, 0, 0);
		b.go(-0.5, 90);
		b.jump(-1, 108.4);
		b.go(-5, 128.5);
	}
	b.at(4, -34, 131, -90);
	b.plat(0, 0, 0, 14, 29);
	b.text('ROLL', 0, 0.03, 6, 2.6);
	b.check(0, 0, 14, 14);
	b.prop('duct', 5.8, 0, 22);
	b.go(0, 21);

	// everything you have
	b.say(0, 0, 16, ['ALL', 'THE', 'WAY', 'DOWN']);
	slope(b, 0, 28.9, 24, 11);
	b.crouch(0, 29.6);
	b.plat(0, -11, 52.8, 7.6, 6);
	b.jump(0, 58);

	b.plat(0, -25, 71, 14, 46);
	b.text('ROLL', 0, -24.97, 80, 3.4);
	b.prop('skylight', -4.6, -25, 76);
	b.prop('ac', 5.4, -25, 92, 90);
	b.goal(0, -25, 107);
	b.go(0, 111);
}

/** Straight down from (y, f), between two walls that hold it up. An open one has a low wall on the left. */
function slope(b: LevelBuilder, y: number, f: number, l: number, drop: number, closed = true) {
	b.ramp(0, y, f, y - drop, f + l, 7);
	b.wall(3.8, y - 40, f + 0.1, 0.5, 40.6, l, 0, true);
	b.wall(-3.8, y - 40, f + 0.1, 0.5, closed ? 40.6 : 39.6 - drop, l, 0, true);
}
