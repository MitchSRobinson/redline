import type { LevelBuilder } from '../sim/builder.ts';

/** Level 2, UNDER: slides, slopes, and glass that only breaks at speed. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	b.plat(0, 0, -6, 9, 36);
	b.prop('tank', 2.9, 0, -3);
	b.prop('vent', -3.6, 0, 3);
	b.prop('antenna', 3.8, 0, 8);

	b.wall(0, 1.05, 14, 9.4, 1.5, 1.0, 1.0, true);
	b.wall(-4.9, 0, 14, 0.5, 2.55, 1.0, 0);
	b.wall(4.9, 0, 14, 0.5, 2.55, 1.0, 0);

	b.say(0, 0, 6, ['SLIDE'], 'HOLD  {slide}');
	b.slide(0, 11.5, 5.0);

	b.wall(0, 1.05, 23, 9.4, 1.5, 2.6, 1.0, true);
	b.say(0, 0, 18, ['SLIDE', 'JUMP'], '{jump}  WHILE YOU SLIDE IS A BURST OF SPEED.   THE SOONER THE BETTER.');
	b.crouch(0, 22);

	b.jump(0, 29.3);
	b.plat(0, 0.2, 34.6, 9, 14);
	b.vbox(0, 0.2, 42.5, 9, 0.95, 0.8);
	b.go(0, 44);

	b.jump(0, 47.9);
	// the slope: slide it to build the speed the gap needs
	b.plat(0, 0.2, 53.2, 9, 5);
	b.ramp(0, 0.2, 58, -9.5, 80, 7);
	b.wall(-3.8, -30, 58, 0.5, 30.8, 22, 0, true);
	b.wall(3.8, -30, 58, 0.5, 30.8, 22, 0, true);

	b.say(0, 0, 50.5, ['SLIDE', 'THE', 'SLOPE'], 'HOLD  {slide}  ALL THE WAY DOWN, THEN JUMP.');
	b.go(0, 55);
	b.crouch(0, 58);
	b.plat(0, -9.5, 79.9, 7.6, 6);

	b.jump(0, 85.4);
	b.plat(0, -10.6, 95.4, 11, 20);
	b.go(0, 98);
	b.check(0, -10.6, 101, 11);

	b.prop('ac', -4.2, -10.6, 99, 90);
	b.prop('duct', 4.4, -10.6, 104);

	// right turn into the glass corridor
	b.text('>>>', 0.6, -10.57, 109.5, 6, true);
	b.go(0, 110);
	b.rel(5.5, -10.6, 110, 90);

	b.plat(0, 0, 4.6, 7, 40);
	b.jump(0, -0.3);

	b.wall(-3.2, 0, 14, 0.6, 3.4, 22, 0, true);
	b.wall(3.2, 0, 14, 0.6, 3.4, 22, 0, true);
	b.wall(0, 3.4, 14, 7, 0.5, 22, 0, true);

	b.say(0, 0, 7, ['FASTER'], 'GLASS ONLY BREAKS AT SPEED.');
	b.glass(0, 0, 15, 5.8, 3.4);
	b.go(0, 16);

	b.wall(0, 1.05, 21, 5.8, 2.35, 1.2, 1.0, true);
	b.slide(0, 18.6, 4.6);

	b.glass(0, 0, 28, 5.8, 3.4);
	b.wall(0, 1.05, 32.5, 5.8, 2.35, 1.2, 1.0, true);
	b.slide(0, 29.8, 5.0);

	b.jump(0, 44.0);
	b.plat(0, -1.5, 50.6, 10, 16);
	b.goal(0, -1.5, 60);
	b.go(0, 64);
}
