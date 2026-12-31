import type { LevelBuilder } from '../../sim/builder.ts';
import { v3 } from '../../sim/math.ts';

/**
 * BLACKOUT: a street at night. Where the light is out the floor is black, and black kills: over it, along the lit walls,
 * or around it.
 */
export default function build(b: LevelBuilder) {
	/** A house on the street, from f to f + l, its lit front at x. `side` is where it stands: 1 right, -1 left. */
	const house = (side: 1 | -1, x: number, f: number, l: number, top: number) =>
		b.solid(x + side * 6, top - 35, f + l / 2, v3(12, 70, l), 0, true);
	/** Black that stands still. */
	const block = (x: number, y: number, f: number, w: number, h: number, l: number) =>
		b.hazard('slide', x, y, f, w, h, l);
	/** A stretch of floor without light. */
	const dark = (x: number, y: number, f: number, w: number, l: number) => block(x, y - 0.2, f, w, 0.3, l);
	/** Black traffic across the street. */
	const traffic = (f: number, period: number, phase: number) =>
		b.hazard('slide', -8.5, 0, f, 6, 3, 1.8, [17, 0, 0], period, phase);

	b.begin(0, 0, 0);

	// 1: the street
	b.plat(0, 0, -7, 10, 79);
	house(-1, -5, -8, 29, 13);
	house(1, 5, -8, 21, 19);
	house(1, 5, 17, 23, 11);
	house(-1, -5, 25, 26, 17);
	b.say(0, 0, 3, ['STAY', 'IN', 'THE', 'LIGHT']);
	b.prop('ac', -4.1, 0, -3, 90);
	b.prop('duct', -4.3, 0, 36);
	b.prop('vent', 4.3, 0, 5);
	traffic(12, 3.6, 0.57);
	traffic(19, 3.6, 0.875);
	b.go(0, 20);
	b.jump(0, 24.3);
	dark(0, 0, 25.2, 10, 4.5);
	b.go(1, 33);
	b.jump(3.2, 39);
	dark(0, 0, 40, 10, 15);
	b.wall(4.8, 0, 40, 0.5, 8, 15);
	b.go(4.2, 45);
	b.jump(4.2, 54);

	// 2: the court. Around it, or along the one pale wall that hangs in it
	b.go(0, 60);
	b.check(0, 0, 60, 10);
	b.text('<<<', -0.5, 0.03, 62.5, 5, true);
	b.plat(-13.5, 0, 58, 17, 14);
	b.plat(-18, 0, 72, 8, 26);
	dark(-18, 0, 75, 8, 4.5);
	dark(-18, 0, 87.5, 8, 4.5);
	b.wall(3, -5, 80.5, 0.5, 11, 12, 0);
	b.plat(-8.5, 0, 98, 27, 14);
	b.text('>>>', -17.5, 0.03, 101, 5, true);
	b.text('>>>', 0.5, 0.03, 103.5, 4, true);
	b.prop('tank', -20.2, 0, 110.2);
	b.prop('shed', -11, 0, 110.7, 180);
	house(1, 5, 57, 17, 24);
	house(1, 5, 74, 24, 15);
	house(-1, -22, 58, 24, 22);
	house(-1, -22, 82, 27, 13);
	if (b.red) {
		b.crouch(1, 69);
		b.jump(1.1, 71.2);
		b.go(2.3, 85);
		b.jump(2.3, 90.5);
		b.go(1.8, 101);
	} else {
		b.go(-12, 64.5);
		b.jump(-17.6, 73.8);
		b.jump(-17.6, 86.3);
		b.go(-17, 99);
	}

	// 3: the arcade
	b.rel(5, 0, 105.5, 90);
	b.go(-1, -1);
	b.check(0, 0, 0.5, 11);
	b.plat(0, 0, 0, 8, 50);
	b.wall(-4.3, 0, 6, 0.6, 6.6, 44, 0, true);
	b.wall(4.3, 0, 6, 0.6, 6.6, 44, 0, true);
	b.wall(0, 6.6, 6, 9.2, 0.6, 44, 0, true);
	b.hazard('slam', 0, 4.3, 12, 7.9, 2.2, 2.4, [0, -4.3, 0], 2.8, 0.04);
	b.go(0, 13);
	block(-1.9, 0, 20, 4.2, 6.6, 1.2);
	b.go(2, 20);
	block(0, 1.2, 28.5, 7.9, 5.4, 1.2);
	b.slide(0.4, 26.5, 5);
	block(1.9, 0, 37.5, 4.2, 6.6, 1.2);
	b.go(-2, 37.5);
	b.glass(0, 0, 49.8, 8, 6.6);
	b.go(0, 46);

	// 4: out into the rain, down the wire
	b.jump(0, 49.3);
	b.zip(0, 3, 53, 0, -10, 112);
	b.go(0, 110);
	b.plat(0, -14, 110, 10, 18);
	b.check(0, -14, 118.5, 10);
	b.text('<<<', -0.5, -13.97, 122, 5, true);
	b.go(0, 122);

	// 5: the street again, faster
	b.rel(0, -14, 123, -90);
	b.plat(0, 0, 5, 10, 90);
	traffic(14, 5.2, 0.952);
	block(0, 1.2, 22, 10, 9, 1.2);
	house(-1, -5, 6, 21, 12);
	house(-1, -5, 27, 24, 21);
	house(-1, -5, 51, 26, 10);
	house(1, 5, 6, 27, 18);
	house(1, 5, 33, 20, 9);
	house(1, 5, 53, 24, 16);
	b.slide(0, 19.8, 4.5);
	b.jump(-2.8, 30.6);
	dark(0, 0, 32, 10, 25);
	b.wall(-4.6, 0, 32, 1.2, 8, 14);
	b.wall(4.6, 0, 44, 1.2, 10, 13);
	b.go(-3.6, 38);
	b.jump(-3.6, 43.2);
	b.go(3.6, 51);
	b.jump(3.6, 56);
	b.go(0, 72);
	b.goal(0, 0, 82);
	b.go(0, 86);
}
