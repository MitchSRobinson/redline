import type { LevelBuilder } from '../../sim/builder.ts';

const LEFT = -1;
const RIGHT = 1;

/** ADRIFT: wall runs and single launch pads, and no ground after the start. */
export default function build(b: LevelBuilder) {
	/**
	 * One launch pad, and the frame moves onto it, facing `turn` degrees further right: the way it throws. They all throw
	 * at 16 m/s, which walls and kicks neither add to nor take from, so every flight after one is nearly the same. Each
	 * pad lies where that flight, left alone, comes down on it or just beyond its middle: too far can be put right in
	 * the air, too short cannot. Moving a pad by 0.3 m is felt.
	 */
	const pad = (x: number, y: number, f: number, up: number, turn = 0) => {
		b.go(x, f - 1.8);
		b.rel(x, y, f, turn);
		b.spring(0, 0, 0, up, 16);
	};
	/**
	 * A wall, 3 m to the side of the way: run to its end, or left by a kick `kick` metres along it.
	 * Where a kick leads to a pad the wall ends soon after the right moment, which shows when to kick.
	 */
	const wall = (side: number, y: number, f: number, l: number, kick = 0) => {
		// too high to climb onto
		b.wall(side * 3.4, y, f, 0.8, 20, l);
		b.go(side * 3, f + 4);
		if (kick) b.jump(side * 3, f + kick);
		else b.go(side * 3, f + l - 1);
	};
	/**
	 * A checkpoint on the last pad, a little above it, so that a respawn is caught at once. It counts on the way in,
	 * before the pad throws: a pad rests for half a second after that, and would let a respawn fall through.
	 */
	const check = (f = -0.5) => b.check(0, 0.2, f);

	b.begin(0, 0, 0);
	b.plat(0, 0, -6, 9, 22);

	// 1: off a wall, twice
	b.say(0, 0, 4, ['NO', 'FLOOR'], 'RUN THE WALL TO ITS END.   HOLD BACK IN THE AIR TO FALL SHORTER.');
	b.go(0.6, 8);
	b.jump(1.4, 14.5);
	wall(RIGHT, -6, 17, 11);
	pad(0.6, -2, 33.8, 14);
	wall(LEFT, 0, 8, 16);
	pad(0, 0, 34.3, 14);
	check();

	// 2: a wall, and from pad to pad
	wall(RIGHT, 0, 9, 16);
	pad(0, 1, 34.15, 11);
	pad(0, 1, 14.8, 14);
	check();

	// 3: two kicks, and a turn to the right
	wall(RIGHT, 0, 8, 14, 10);
	wall(LEFT, 2, 24, 11, 9);
	pad(1.8, 6.2, 42.1, 11);
	b.say(0, 4, 2, ['RIGHT']);
	pad(0, 0, 15.9, 18, 90);
	// people come onto this one from the side
	check(0.4);

	// 4: up to a high wall, a dive from its end, and on
	wall(LEFT, 5, 11, 16);
	pad(0, -0.5, 42, 11);
	pad(-1, 1.5, 13.7, 11);
	check();

	// 5: pad to pad, from side to side
	pad(2, 1, 14.2, 11);
	pad(-2, 1, 14.25, 13);
	check();

	// 6: a turn to the left, three kicks, and two pads
	b.say(0, 4, 2, ['LEFT']);
	pad(0, 2, 16.4, 14, -90);
	wall(LEFT, 0, 8, 14, 10);
	wall(RIGHT, 2, 24, 14, 9);
	wall(LEFT, 4, 40, 10, 9);
	pad(1.9, 7.3, 58, 12);
	pad(0, -1, 18.3, 15);
	check();

	// 7: a kick, a wall, and a pad to the side
	wall(RIGHT, 0, 8, 14, 10);
	wall(LEFT, 2, 24, 16);
	pad(0, 2.5, 48.65, 11);
	pad(3, 0, 16.1, 17);
	check();

	// 8: five walls and three pads without a rest, and out
	wall(LEFT, 3, 10, 16);
	pad(0, 2, 36.5, 14);
	wall(LEFT, 0, 8, 14, 10);
	wall(RIGHT, 2, 24, 14, 9);
	wall(LEFT, 4, 40, 14, 9);
	wall(RIGHT, 4, 56, 16);
	pad(0, 3, 80.5, 11);
	pad(-3, 1, 14.8, 13);
	b.goal(0, 1, 15);
	b.go(0, 21);
}
