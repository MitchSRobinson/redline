import type { LevelBuilder } from '../sim/builder.ts';

/** Level 7, CLOCK: hazards on the world clock, which only runs while you do. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	b.plat(0, 0, -6, 9, 52);
	b.say(
		0,
		0,
		2,
		['TIME', 'MOVES', 'WHEN', 'YOU', 'MOVE'],
		'STAND STILL AND THE BLACK STANDS STILL.   DO NOT TOUCH IT.',
	);
	b.prop('shed', -2.9, 0, -3.8);
	b.prop('ac', 3.4, 0, -2, 90);

	for (let k = 0; k < 4; k++) {
		const f = 14.0 + k * 8.0;

		b.wall(-4.1, 0, f - 0.4, 0.8, 6.6, 3.4, 0, true);
		b.wall(4.1, 0, f - 0.4, 0.8, 6.6, 3.4, 0, true);
		b.wall(0, 6.6, f - 0.4, 9, 0.7, 3.4, 0, true);

		b.hazard('slam', 0, 4.3, f, 7.2, 2.2, 2.6, [0, -4.3, 0], 2.2, [0.066, 0.683, 0.305, 0.933][k]);
	}
	b.go(0, 42);
	b.jump(0, 45.6);

	// drifting platforms
	b.mover(-4, 0, 50.6, 5, 6, 8, 0, 0, 5.0, 0.123);
	b.go(0, 53);
	b.jump(0, 56.1);
	b.mover(4, 0.4, 61.2, 5, 6, -8, 0, 0, 5.0, 0.848);
	b.go(0, 63.5);
	b.jump(0, 66.7);

	b.plat(0, 0.4, 72, 16, 18);
	b.go(0, 74);
	// out of reach of the bar that turns ahead
	b.check(0, 0.4, 73, 16);
	b.say(0, 0.4, 72.8, ['OVER', 'IT']);

	// the sweepers: low bar to jump, high bar to slide
	b.hazard('spin', 0, 0.75, 80.7, 14.5, 0.4, 0.4, [0, 0, 0], 5.0, 0.417);
	b.wall(0, 0.4, 80.4, 1.0, 3.2, 1.0, 0, true);
	b.go(3.4, 77);
	b.jump(3.6, 79);
	b.go(3.4, 84);
	b.go(0, 88);

	b.jump(0, 89.6);
	// black traffic
	b.plat(0, 0.4, 95, 8, 34);
	b.go(0, 97);

	for (let k = 0; k < 4; k++) {
		b.hazard('slide', -7.5, 0.4, 101.0 + k * 6.5, 5, 3.2, 1.6, [15, 0, 0], 3.4, [0.677, 0.003, 0.331, 0.662][k]);
	}
	b.go(0, 126);
	b.jump(0, 128.6);

	b.mover(0, 0.4, 134, 6, 7, 0, 1.6, 0, 4.4, 0.847);
	b.go(0, 136.5);
	b.jump(0, 140.4);
	b.plat(0, 1.2, 145, 10, 18);
	b.goal(0, 1.2, 156);
	b.go(0, 160);
}
