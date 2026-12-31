import type { LevelBuilder } from '../../sim/builder.ts';
import { v3 } from '../../sim/math.ts';

/** The tower is square. Each side is run with it on the right, at x > 0. */
const SIDE = 10;
/** The middle of the path around it. */
const OUT = -2.6;
/** How far each side climbs. */
const RISE = 3;

/**
 * VERTIGO: beams, once around a tower, and off the end of a board. The board hangs right above the place where the
 * climb began, so whoever is fast enough can leave from down there and spare themselves the tower.
 */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	b.plat(0, 0, -6, 9, 19);
	b.prop('tank', -2.7, 0, -3);
	b.prop('antenna', 3.4, 0, 9);
	b.say(0, 0, 3, ['NARROW', 'IS', 'ENOUGH']);

	// 1: beams
	b.plat(0, 0, 12.9, 2.2, 19, 0.5, 1);
	b.jump(0, 31.3);
	b.plat(0, 0, 36.4, 2.2, 14, 0.5, 1);
	b.jump(0, 49.8);
	b.plat(0, 0, 55, 9, 11);
	b.prop('ac', -3.6, 0, 64, 90);
	b.go(0, 59);
	b.check(0, 0, 58.5, 9);
	b.text('>>>', -0.5, 0.03, 60.5, 4, true);

	b.rel(0, 0, 61, 45);
	b.plat(0, 0, 4, 2.2, 14, 0.5, 1);
	b.jump(0, 17.4);
	b.plat(0, 0.3, 23, 2.2, 12, 0.5, 1);
	b.jump(0, 34.4);
	b.plat(-1, 0.3, 40, 11, 12);
	b.prop('dish', 3.6, 0.3, 50, 200);
	b.go(-0.5, 44);
	b.text('<<<', 0.5, 0.33, 45.5, 4, true);

	// 2: the tower
	b.rel(-1, 0.3, 46.5, -45);
	b.check(0, 0, -0.5, 9);
	b.go(0, 1);
	b.rel(-OUT, 0, 13);
	b.solid(SIDE / 2, 24 - 41, SIDE / 2, v3(SIDE, 82, SIDE), 0.3, true);
	b.jump(OUT, -6.5);
	b.plat(OUT, 0, -1.5, 3.4, SIDE + 1.5, 0.5, 1);
	b.plat(OUT, 0, SIDE, 6.5, 6.5, 0.5, 1);
	b.text('>>>', OUT, 0.03, SIDE - 1, 3); // black, because the path is red
	if (b.red) {
		b.crouch(OUT, SIDE + 4);
		b.jump(OUT, SIDE + 6);
	}
	for (let k = 0; k < 3; k++) {
		if (!b.red) b.go(OUT, SIDE + 1.6);
		b.rel(0, 0, SIDE, 90);
		b.ramp(OUT, 0, 0.2, RISE, SIDE, 3.4);
		b.rel(0, RISE, 0);
		b.plat(OUT, 0, SIDE, 6.5, 6.5, 0.5, 1);
		b.text('>>>', OUT, 0.03, SIDE + 0.6, 3);
	}
	if (!b.red) b.go(OUT, SIDE + 1.6);
	b.rel(0, 0, SIDE, 90);
	b.plat(OUT, 0, 0, 2.2, SIDE + 6.5, 0.5, 1);
	// the roof is out of sight until the leap
	b.say(OUT, 0, 1, ['LEAP']);
	b.text('JUMP', OUT, 0.03, SIDE + 3, 1.1);
	if (!b.red) {
		b.go(OUT, 3);
		b.jump(OUT, SIDE + 6);
	}

	// 3: what is left of the height
	b.rel(OUT, -3 * RISE - 11, SIDE + 6.5);
	b.plat(0, -14, 2, 14, 20);
	b.plat(0, 0, 14.5, 11, 19);
	b.prop('vent', -4.8, 0, 32);
	b.prop('ac', 4.7, 0, 31.4, 90);
	b.go(0, 27);
	b.check(0, 0, 27.5, 10);
	b.ramp(0, 0, 33.4, -7, 51, 4);
	b.crouch(0, 33.5);
	b.plat(0, -7, 50.9, 4, 6, 0.6, 1);
	b.jump(0, 56.2);
	b.zip(0, -4.2, 59, 0, -14, 112);
	b.jump(0, 109);
	b.zip(0, -12.6, 116, 0, -22, 165);
	b.go(0, 163);
	b.plat(0, -26, 163, 9, 17);
	b.check(0, -26, 171, 9);
	b.go(0, 173);
	b.text('<<<', 0.5, -25.97, 174.5, 4, true);

	// 4: beams again, and now at full speed
	b.rel(0, -26, 174, -45);
	b.plat(0, 0, 4.5, 2, 14, 0.5, 1);
	b.jump(0.4, 17.9);
	b.wall(3.2, -4, 23, 0.8, 10, 13);
	b.go(2.4, 27);
	b.go(2.4, 38);
	b.plat(2.2, -1, 38, 2.4, 12, 0.5, 1);
	b.jump(2.2, 49.4);
	b.crumble(2.2, -1, 54.6, 2.2, 8, 0.5);
	b.jump(2.2, 62);
	b.crumble(2.2, -1, 67.2, 2.2, 8, 0.5);
	b.jump(2.2, 74.6);
	b.plat(2.2, -4, 80, 10, 22);
	b.prop('antenna', 6.4, -4, 100);
	b.goal(2.2, -4, 95);
	b.go(2.2, 98);
}
