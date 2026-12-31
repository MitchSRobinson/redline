import type { LevelBuilder } from '../sim/builder.ts';

/** Level 6, PARITY: every jump swaps which red platforms are solid. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	b.plat(0, 0, -6, 9, 16);
	b.prop('ac', -3.4, 0, -1, 90);
	b.prop('vent', 3.6, 0, 4);
	b.say(
		0,
		0,
		2.5,
		['TRUST', 'THE', 'JUMP'],
		'EVERY JUMP SWAPS SOLID AND OUTLINE.   WALL KICKS COUNT.   VAULTS DO NOT.',
	);

	b.flip(1, 0, 0, 14.6, 5, 5.5);
	b.jump(0, 9.6);
	b.flip(0, 0, 0, 24.6, 5, 5.5);
	b.jump(0, 19.6);
	b.flip(1, 0, 0.4, 34.6, 5, 5.5);
	b.jump(0, 29.6);
	b.jump(0, 39.6);

	b.plat(0, 0.4, 44.4, 9, 9);
	b.check(0, 0.4, 47, 9);

	// the bridge is only there if you do not jump
	b.flip(0, 0, 0.4, 53.4, 4, 14);
	b.say(0, 0.4, 49, ["DON'T", 'JUMP']);
	b.go(0, 60);
	b.plat(0, 0.4, 67.4, 9, 8);

	// walls that trade places
	b.flipwall(1, 3.1, -4, 78, 0.8, 10, 11);
	b.jump(1.4, 74.9);
	b.go(2.7, 80);
	b.jump(2.7, 88.0);

	b.flipwall(0, -3.1, -4, 90, 0.8, 11, 12.5);
	b.go(-2.7, 94);
	b.jump(-2.7, 101.2);

	b.flip(1, 0, 0.4, 105, 6, 10.5);
	b.go(0, 107);
	b.jump(0, 114.9);
	b.rel(0, 0, 3.6);

	b.plat(0, 0.4, 116.6, 9, 38);
	b.go(0, 118.5);
	b.rel(0, 0, 5);
	b.check(0, 0.4, 119, 9);

	b.wall(-3.6, 0.4, 122.5, 1.8, 7.5, 20, 0, true);
	b.wall(3.6, 0.4, 122.5, 1.8, 7.5, 20, 0, true);

	b.flipwall(0, 0, 0.4, 126, 5.4, 7.5, 0.5);
	b.flipwall(1, 0, 0.4, 139, 5.4, 7.5, 0.5);
	b.say(0, 0.4, 120.6, ['OPEN', 'IT'], 'A SOLID DOOR IS ONE JUMP AWAY FROM NOT BEING THERE.');
	b.jump(0, 121.8);
	b.jump(0, 135);

	// a few low steps, then one you must not jump
	b.rel(0, 0, 9);

	b.jump(0, 139.9);
	b.flip(1, 0, 0.8, 145, 5, 6);
	b.jump(0, 148.7);
	b.flip(0, 0, 1.2, 154, 5, 6);
	b.jump(0, 157.7);
	b.flip(1, 0, 1.6, 163, 5, 6);

	b.say(0, 1.6, 165, ["DON'T"]);
	b.flip(1, 0, -0.4, 173.4, 6, 8);
	b.go(0, 176);
	b.jump(0, 180.9);

	b.plat(0, -0.6, 186.2, 10, 17);
	b.goal(0, -0.6, 196);
	b.go(0, 200);
}
