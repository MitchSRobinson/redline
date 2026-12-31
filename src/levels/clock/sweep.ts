import type { LevelBuilder } from '../../sim/builder.ts';

/** SWEEP: black bars that turn and slide. The low ones you jump, the high ones you slide under, the tall ones you follow. */
export default function build(b: LevelBuilder) {
	/** Bars that turn: this one is at knee height. */
	const low = (f: number, y: number, w: number, period: number, phase: number) => {
		b.hazard('spin', 0, y + 0.35, f - 0.2, w, 0.4, 0.4, [0, 0, 0], period, phase);
		b.wall(0, y, f - 0.5, 1, 3.2, 1, 0, true);
	};
	/** And this one at the height of the face. */
	const high = (f: number, y: number, w: number, period: number, phase: number) => {
		b.hazard('spin', 0, y + 1.15, f - 0.2, w, 0.6, 0.4, [0, 0, 0], period, phase);
		b.wall(0, y, f - 0.5, 1, 4.4, 1, 0, true);
	};

	b.begin(3, 0, 0);
	b.plat(0, 0, -6, 16, 38);
	b.say(3, 0, 4, ['OVER'], '{jump}  WHEN IT REACHES YOU.');
	b.prop('shed', -5.4, 0, -3.4);
	b.prop('ac', -6.6, 0, 3, 90);
	b.prop('antenna', 7, 0, -4);
	low(17, 0, 14.6, 5, 0.91);
	b.go(3.4, 10);
	b.jump(3.4, 14.4);
	b.go(3, 24);
	b.jump(3, 31.4);

	b.plat(0, 0, 37, 16, 31);
	b.say(3, 0, 40, ['UNDER'], 'HOLD  {slide}');
	high(49, 0, 12.6, 4, 0.04);
	b.slide(3, 43.6, 10.6);
	b.text('<<<', 1, 0.03, 61, 6, true);
	b.go(2, 61);

	// these come and go along the way
	b.prop('tank', 5.6, 0, 65.4);
	b.prop('ac', -6.4, 0, 39.6);
	b.rel(-8, -1, 61, -90);
	b.jump(0, -0.4);
	b.plat(0, 0, 5.2, 9, 39);
	b.check(0, 0, 7.8, 9);
	b.hazard('slide', 0, 0.35, 13, 8.6, 0.4, 0.4, [0, 0, 6], 3.6, 0.12);
	b.hazard('slide', 0, 1.15, 28, 8.6, 0.6, 0.4, [0, 0, 6], 3.6, 0.79);

	// a wall across the corner, for who would rather not turn it
	b.rel(12.4, 0, 32.8, 38);
	b.wall(0.4, -5, -8, 0.8, 12, 16, 0.5);
	b.rel(0, 0, 0, -38);
	b.rel(-12.4, 0, -32.8);

	b.jump(0, 13.5);
	if (b.red) {
		b.go(1.5, 22);
		b.jump(3.6, 25.6);
		b.go(12, 32.4);
		b.jump(16, 37.3);
		b.go(18.5, 49);
	} else {
		b.slide(0, 28.4, 9);
		b.jump(0, 43.8);
	}

	// a door that turns: run inside it, and leave to the right
	b.plat(0, 0, 49.4, 16, 16);
	b.hazard('spin', 0, 0.1, 57.2, 13, 3.4, 0.4, [0, 0, 0], 4.4, 0.925);
	b.wall(0, 0, 56.9, 1, 4.4, 1, 0, true);
	b.text('>>>', 0, 0.03, 51.4, 3, true);
	if (!b.red) {
		b.go(2.6, 53);
		b.go(4.6, 57);
	}
	b.rel(8, 0, 57.4, 90);
	if (!b.red) b.jump(0, -0.4);
	b.plat(2.5, 0, 5.2, 19, 25);
	b.go(2, 20);
	b.check(1, 0, 21.4, 16);
	b.prop('duct', -6, 0, 23);
	b.prop('vent', -5.6, 0, 9);
	b.jump(3, 29.6);

	// under one more, and then a bar as long as the street. It passes below while you are in the air
	b.rel(0, -3, 3);
	b.plat(1, 0, 35.6, 16, 21);
	high(44.5, 0, 9.4, 3.6, 0);
	b.slide(3, 40, 8.6);
	b.jump(3, 56);
	b.wall(-9, -20, 58.6, 1.4, 22.6, 1.4, 0, true);
	b.hazard('spin', -9, 0.35, 59.1, 36, 0.4, 0.4, [0, 0, 0], 7, 0);
	b.plat(1, 0, 62, 16, 24);
	b.prop('tank', -4.5, 0, 82);
	b.prop('ac', 7.6, 0, 66);
	b.goal(3, 0, 78);
	b.go(3, 82);
}
