import type { LevelBuilder } from '../sim/builder.ts';
import { v3 } from '../sim/math.ts';

/** The tower is square. Each side is run with it on the left, at x < 0. */
const SIDE = 44;
/** Height of its roof above the start. */
const ROOF = 11.2;

/**
 * Level 8, ASCENT: once around a tower, flat out, then off the top. The climb is made of wall runs, bars and one launch,
 * never of stopping, and the way down is longer than the way up.
 */
export default function build(b: LevelBuilder) {
	b.begin(2.4, 0, -15);

	// the tower is a wall to run on, so it turns red around the runner, but not all of it
	b.solid(-SIDE / 2, ROOF - 41, SIDE / 2, v3(SIDE, 82, SIDE), 0.3, true);
	b.plat(3, 0, -19, 8, 24);
	b.prop('vent', 6, 0, -9);
	b.prop('ac', 5.9, 0, 1, 90);
	b.say(2.4, 0, -10, ['UP']);

	// 1: the tower's face, kick out, kick back
	b.jump(1.8, 4.4);
	b.go(0.3, 9);
	b.jump(0.3, 17.5);
	b.wall(6.6, -4, 21, 0.8, 12, 16);
	b.go(6, 26);
	b.jump(5.9, 34.5);
	b.plat(3.5, 1.4, 38, 7, 13, 0.7, 1.0);
	b.go(2.4, 45.5);

	b.text('<<', 2.4, 1.43, 45, 5); // black, because these corners are red
	b.rel(0, 1.4, SIDE, -90);
	b.check(1, 0, -1.2, 12);

	// 2: slide jump, then do not stand still
	b.plat(3, 0, 0, 6, 13.5, 0.7);
	b.wall(3, 1.05, 8.5, 6, 1.4, 1, 1.0, true);
	b.crouch(2.4, 7.2);
	b.jump(2.4, 12.9);
	b.crumble(2.4, 0.3, 20.5, 4.6, 7);
	b.jump(2.4, 26.8);
	b.core(2.4, 2.4, 30);
	b.crumble(2.4, 0.7, 32.2, 4.6, 7);
	b.jump(2.4, 38.5);
	b.plat(3.5, 1.0, 43, 7, 8, 0.7, 1.0);
	b.go(2.4, 46);

	b.text('<<', 2.4, 1.03, 46, 5);
	b.rel(0, 1.0, SIDE, -90);
	b.check(1, 0, -1.2, 12);

	// 3: swing. A run-up first, and bars well clear of the tower, or its wall catches you instead
	b.plat(2.8, 0, 0, 5.6, 9, 0.7);
	b.go(2.8, 4);
	b.jump(2.8, 8.5);
	b.say(2.8, 0, 2, ['SWING'], 'JUMP AT THE BAR.   {jump}  AT THE TOP OF THE SWING TO FLY.');
	b.bar(2.8, 3.0, 12.4, 3.2);
	b.bar(2.8, 4.1, 18.9, 3.2);
	b.go(2.8, 20);
	b.plat(2.8, 2.9, 23.6, 5.6, 13.6, 0.7);
	b.vbox(2.8, 2.9, 32, 5.6, 0.9, 0.7);
	b.go(2.8, 33.4);
	b.jump(2.6, 36.8);
	b.plat(3.5, 2.9, 41.5, 7, 9.5, 0.7, 1.0);
	b.go(2.4, 46);

	b.text('<<', 2.4, 2.93, 46, 5);
	b.rel(0, 2.9, SIDE, -90);
	b.check(1, 0, -1.2, 12);

	// 4: long wall, late kick, then launch to the roof
	b.plat(2.4, 0, 0, 4.8, 3.4, 0.7);
	b.jump(1.6, 3.0);
	b.go(0.3, 6.5);
	b.core(0.9, 2.3, 13);
	b.jump(0.3, 19);
	b.plat(4, 0.5, 24.5, 8, 12.5, 0.7);
	b.go(3, 30);
	b.spring(3, 0.5, 35, 16.2, 9.5);
	b.go(3, 34.8);
	b.plat(3.5, 5.9, 41.5, 7, 12, 0.7, 1.0);
	b.go(2.4, 46.5);

	b.text('<<', 2.4, 5.93, 47, 5);
	b.rel(0, 5.9, SIDE, -90);
	b.check(1, 0, -1.2, 12);

	// across the roof, out along the beam, and down through the skylight
	b.plat(3.5, 0, 0, 7, 12, 0.7, 1.0); // room to swing wide
	b.go(-3, 4);
	b.go(-8, 14);
	b.vbox(-8, 0, 20, 12, 0.95, 0.8);
	b.go(-8, 22);
	b.glass(-8, 0, 32, 9, 3.6);
	b.wall(-12.7, 0, 32, 0.4, 3.6, 0.3, 0, true);
	b.wall(-3.3, 0, 32, 0.4, 3.6, 0.3, 0, true);
	b.go(-8, 34);
	b.prop('tank', -18, 0, 12);
	b.prop('antenna', -2, 0, 38);
	b.prop('ac', -16, 0, 26, 90);

	b.rel(-8, 0, SIDE);
	b.plat(0, 0, 0, 2.2, 24, 0.5, 1.0);
	b.say(0, 0, 2, ["DON'T", 'LOOK', 'DOWN']);
	b.core(0, 1.1, 13);
	b.text('JUMP', 0, 0.03, 18, 0.9);
	b.jump(0, 23.5);

	b.plat(0, -16, 30, 12, 32);
	b.wall(-5.7, -16, 30, 0.6, 5, 26, 0, true);
	b.wall(5.7, -16, 30, 0.6, 5, 26, 0, true);
	b.wall(0, -16, 30, 11, 5, 0.6, 0, true);
	b.floorGlass(0, -11.1, 30.6, 10.8, 19.4);
	b.wall(0, -11.3, 50, 11, 0.5, 6, 0, true);

	// all that height, spent
	b.go(0, 58);
	b.crouch(0, 62.5);
	b.ramp(0, -16, 61.9, -25, 82, 8);
	b.plat(0, -25, 81.9, 9, 6);
	b.jump(0, 87.3);
	b.plat(0, -26, 96, 12, 28);
	b.goal(0, -26, 113);
	b.go(0, 117);
}
