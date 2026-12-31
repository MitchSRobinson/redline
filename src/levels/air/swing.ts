import type { LevelBuilder } from '../../sim/builder.ts';

/** SWING: a bar that is turned a little turns the runner with it, so a row of them goes round a corner in the air. */
export default function build(b: LevelBuilder) {
	/** The next bar, `ahead` metres on and `up` higher. From there the way goes `turn` degrees to the right. */
	const swing = (ahead: number, up: number, turn = 0, w = 4.6, route = true) => {
		b.rel(0, up, ahead);
		if (route) b.go(0, -0.8);
		b.rel(0, 0, 0, turn);
		b.bar(0, 0, 0, w);
	};

	b.begin(0, 0, 0);

	// 1: two bars, straight ahead
	b.plat(0, 0, -6, 9, 21);
	b.prop('shed', -2.8, 0, -3.6);
	b.prop('vent', 3.7, 0, 6);
	b.prop('ac', 3.4, 0, 1, 90);
	b.say(0, 0, 4, ['CATCH', 'THE', 'BAR'], 'JUMP AT IT.   YOU WILL HOLD ON.');
	b.jump(0, 14.4);
	b.rel(0, 3.2, 11);
	swing(8, 0);
	swing(8.5, 0.4);

	// 2: three more, around the corner. The wall inside it is the shorter way
	b.rel(0, -2.4, 6.5);
	b.plat(0, 0, 0, 10, 18);
	b.prop('dish', -4, 0, 12, 60);
	b.prop('vent', -4.2, 0, 15);
	b.say(0, 0, 4, ['TURN'], 'LOOK WHERE THE BAR SENDS YOU.   {jump}  LETS GO EARLY.');
	b.text('>>>', 1, 0.03, 9.5, 5, true);
	if (b.red) {
		b.go(-1, 10);
		b.jump(1.6, 17);
		b.go(7, 22);
		b.go(10.5, 25.4);
	} else {
		b.go(0, 8);
		b.jump(0, 17.4);
	}
	b.rel(6.2, 0, 19.4, 45);
	b.wall(-0.6, -5, -2, 0.8, 10, 13, 0.5);
	b.rel(0, 0, 0, -45);
	b.rel(-6.2, 3.1, -5.4);
	swing(8, 0, 30, 4.6, !b.red);
	swing(8.5, 0.3, 30, 4.6, !b.red);
	swing(8.5, 0.3, 30, 4.6, !b.red);

	b.rel(0, -2.6, 6.5);
	b.plat(0, 0, 0, 10, 22);
	b.prop('tank', 3.2, 0, 17.5);
	b.prop('duct', 4.3, 0, 9);
	b.go(0, 5);
	b.check(0, 0, 5, 10);

	// 3: off a wall, up and around the next corner
	b.go(-0.6, 14);
	b.wall(-3.6, -5, 24, 0.8, 11, 13);
	b.jump(-1.8, 21.4);
	b.go(-3.1, 28);
	b.jump(-3.1, 34.5);
	b.rel(0.8, 5.2, 40.5);
	swing(0, 0, 35, 5);
	swing(7.5, 0.7, 30);
	swing(7.5, 0.7, 25);
	b.rel(0, -1.8, 5.5);
	b.plat(0, 0, 0, 10, 20);
	b.prop('ac', 4, 0, 10, 90);
	b.prop('ac', 4, 0, 13, 90);
	b.prop('antenna', 4, 0, 17.5);
	b.go(0, 4);
	b.check(0, 0, 5, 10);

	// 4: down and around, and back along the roof it began on. Or straight across, by way of the pillar in the middle
	b.text('<<<', -1, 0.03, 13, 5, true);
	b.plat(-16.5, -4, 17.4, 7.5, 3.6, 0, 0.6);
	if (b.red) {
		b.go(-0.5, 12);
		b.jump(-4.6, 16.4);
		b.go(-13, 19.2);
		b.jump(-19.6, 19.2);
	} else b.jump(0, 19.4);
	b.rel(0, 2.4, 16);
	for (let k = 0; k < 4; k++) swing(k ? 11 : 8.5, k ? -1.4 : 0, -45, 5, !b.red);
	b.rel(0, -4.5, 8);
	b.plat(0, 0, 0, 10, 22);
	// nobody gets here from the roof before without the bars
	b.wall(-5.3, -20, 0, 0.6, 28, 23, 0, true);
	b.prop('skylight', 3, 0, 14, 90);
	b.prop('vent', -4.2, 0, 8);
	b.prop('vent', -4.2, 0, 10);
	b.go(0, 11);

	// and one more, into the exit
	b.jump(0, 21.4);
	b.rel(0, 3.1, 18);
	swing(8, 0);
	b.rel(0, -3.4, 6);
	b.plat(0, 0, 0, 10, 14);
	b.prop('tank', 3.2, 0, 11.5);
	b.go(0, 5);
	b.goal(0, 0, 7);
	b.go(0, 12);
}
