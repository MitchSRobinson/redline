import type { LevelBuilder } from '../../sim/builder.ts';

/** CHORD: floors and walls that trade places under you, played as one. The exam of the series. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	// floors on the even count, walls on the odd one
	b.plat(0, 0, -6, 9, 16);
	b.prop('antenna', 3.8, 0, -4);
	b.prop('vent', -3.8, 0, -1);
	b.say(0, 0, 2, ['FLOOR', 'WALL', 'FLOOR', 'WALL'], 'THE FLOORS ARE THERE BETWEEN JUMPS, THE WALLS DURING THEM.');
	b.flip(0, 0, 0, 10, 6, 9);
	b.flipwall(1, 3.1, -4, 22.5, 0.8, 10, 12);
	b.flip(0, 0, 0, 38.5, 6, 11);
	b.flipwall(1, -3.1, -4, 52.5, 0.8, 10, 12);
	b.jump(1.4, 18.4);
	b.go(2.7, 25);
	b.jump(2.7, 33.4);
	b.jump(-1.4, 48.9);
	b.go(-2.7, 55);
	b.jump(-2.7, 63.3);

	b.plat(0, 0, 68, 11, 18);
	b.prop('ac', 4.4, 0, 73, 90);
	b.go(-1, 73);
	b.check(0, 0, 75, 11);

	// two lanes, and never both
	b.flip(0, -2.5, 0, 86, 5, 40);
	b.flip(1, 2.5, 0, 86, 5, 40);
	b.flipwall(0, -2.5, 0, 101, 5, 6, 0.5);
	b.flipwall(1, 2.5, 0, 115, 5, 6, 0.5);
	b.go(-2.4, 87);
	b.jump(-1.2, 94);
	b.go(2.6, 101);
	b.go(2.4, 104);
	b.jump(1.2, 108);
	b.go(-2.6, 115);
	b.jump(-3.8, 125.4);
	b.flipwall(1, -6.1, -4, 129.5, 0.8, 10, 12);
	b.go(-5.7, 132);
	b.jump(-5.7, 140.4);

	b.plat(-2, 0, 145, 11, 22.5);
	b.prop('tank', -5.3, 0, 165);
	b.prop('dish', 2.7, 0, 148, 60);
	b.go(-2, 149);
	b.check(-2, 0, 152, 11);
	b.text('>>>', -1.4, 0.03, 155, 6, true);

	// down and around, or straight down: a floor is no floor for whoever jumps
	b.rel(3.5, 0, 161.5, 90);
	b.go(0, 1);
	b.flip(0, 0, 0, 0, 7, 24);
	b.plat(0, 0, 24, 11, 10, 0.7);
	b.text('>>>', 0.6, 0.03, 28.5, 5, true);
	b.wall(0, -0.7, 34, 11, 8, 0.8, 0, true);
	b.plat(11.5, 0, 23, 12, 11);
	b.prop('ac', 16.4, 0, 27, 90);
	b.flip(0, 11.5, -4.5, 38, 7, 10);
	b.plat(0, -4.8, 6, 11, 24);
	b.prop('duct', -4.6, -4.8, 11);
	b.ramp(0, -4.8, 30, -7.4, 44, 8);
	b.plat(5.5, -7.4, 43.9, 22, 33);
	b.prop('tank', 14.3, -7.4, 74);
	b.prop('skylight', 5, -7.4, 75.2);
	b.text('<<<', 2, -7.37, 63, 6, true);
	if (b.red) {
		b.jump(0, 7);
		b.go(0, 24);
		b.slide(0, 29, 17);
	} else {
		b.go(2, 26);
		b.go(11, 33);
		b.jump(11.5, 47.4);
	}
	b.check(5.5, -7.4, 57, 22);
	b.go(b.red ? 0 : 9, 61);
	b.rel(-5.5, -7.4, 68, -90);

	// everything at once
	b.flipwall(0, -3.1, -4, 3.5, 0.8, 10, 12);
	b.flip(1, 0, 0.4, 19.5, 6, 11);
	b.flipwall(0, 3.1, -4, 33.5, 0.8, 11, 11);
	b.flipwall(1, -3.1, -4, 46.5, 0.8, 13, 11);
	b.flip(0, 0, 3, 61.5, 6, 14);
	b.jump(-1.4, -0.6);
	b.go(-2.7, 6);
	b.jump(-2.7, 14.4);
	b.jump(1.4, 29.9);
	b.go(2.7, 36);
	b.jump(2.7, 43.4);
	b.go(-2.7, 49);
	b.jump(-2.7, 56.4);
	b.jump(0, 71);
	b.plat(0, -5, 62, 12, 46);
	b.prop('shed', -4.2, -5, 102, 180);
	b.prop('vent', 5.1, -5, 78);
	b.prop('antenna', 5, -5, 103);
	b.goal(0, -5, 96);
	b.go(0, 100);
}
