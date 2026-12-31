import type { LevelBuilder } from '../../sim/builder.ts';
import { v3 } from '../../sim/math.ts';

/**
 * LEDGE: up the front of a house from ledge to ledge, with a wall run, kicks and one short climb. Then all of that
 * height back in a few seconds: by the ledges around the corner, or by the one step nobody wants to take.
 */
export default function build(b: LevelBuilder) {
	/** A house beside the run. Its front is 3 m from the middle. */
	const house = (side: -1 | 1, top: number, f: number, l: number) =>
		b.solid(side * 9, top - 40, f + l / 2, v3(12, 80, l), 0.3, true);
	const ledge = (x: number, y: number, f: number, w: number, l: number) => b.plat(x, y, f, w, l, 0.5, 1);

	b.begin(-0.6, 0, 0);

	// 1: along the wall to the first ledge
	b.plat(-0.5, 0, -5, 9, 18);
	b.prop('ac', -4, 0, 4, 90);
	b.prop('antenna', -4.2, 0, -3);
	house(1, 26, 15, 60);
	b.go(0.6, 6);
	b.jump(1.3, 12.6);
	b.go(2.6, 20);
	ledge(0.4, 1.2, 25, 5.2, 14);
	b.check(0.4, 1.2, 30, 5.2);
	b.go(1, 33);

	// 2: up between the house and a screen. The narrower the gap, the more height in a kick
	b.rel(0, 1.2, 39);
	b.wall(-1.8, -5, 3, 0.8, 19, 20);
	b.jump(1.6, -0.6);
	b.go(2.6, 5);
	b.jump(2.6, 7);
	b.go(-1, 12);
	b.jump(-1, 14);
	b.go(2.6, 18.5);
	b.jump(2.6, 21);
	ledge(0.4, 5.2, 26, 5.2, 17);

	// 3: straight up, without letting go of the speed
	b.rel(0, 5.2, 39);
	b.check(0.4, 0, -8.5, 5.2);
	b.wall(-1, 0, 0, 12, 3.6, 12, 1, true);
	b.go(0, -5);
	b.jump(0, -1.9);
	b.go(0, 3.6);
	b.text('<<<', 0.4, 3.63, 4.5, 4);

	// 4: and once more, to catch the edge of the roof
	b.rel(0, 3.6, 6, -90);
	house(1, 13, 8, 22);
	b.go(0, 2);
	b.jump(1.4, 6.6);
	b.go(2.6, 14);
	b.jump(2.6, 21);
	b.rel(-3, 4.6, 45);
	b.plat(1.5, 0, -18, 15, 18);
	b.check(0, 0, -13, 10);
	b.prop('tank', 6.5, 0, -15);
	b.prop('dish', -4.6, 0, -3, 200);
	b.go(0, -14);
	b.go(0, -9);

	// 5: down by the ledges. Or not by the ledges
	b.say(0, 0, -11, ['NOW', 'DOWN'], '{slide}  JUST BEFORE YOU LAND, AND YOU ROLL.');
	b.text('>>>', 1, 0.03, -8.5, 5, true);
	if (b.red) {
		b.go(0, -5);
		b.jump(0, -0.5);
	}
	b.rel(0, 0, -5, 90);
	ledge(0, -4, 11, 8, 13.5);
	if (!b.red) {
		b.go(2, 0);
		b.go(0, 9.5);
	}
	b.rel(0, -4, 20.5, -90);
	b.text('<<<', 0, 0.03, -2.5, 4);
	ledge(0, -4.5, 6, 8, 14);
	if (!b.red) {
		b.go(0, 0);
		b.go(0, 4.5);
	}
	b.rel(0, -4.5, 14, -60);
	b.text('<<<', -1, 0.03, 0, 3.5);
	b.text('>>>', 0, -4.47, 16, 4.5, true);
	if (!b.red) {
		b.go(0, 0);
		b.go(0, 6);
	}
	b.rel(0, 0, 0, 60);

	// 6: and the slope, and the walls once more, at the speed of the slope
	b.rel(-20.5, -4.5, 3);
	b.plat(3.5, 0, 0, 18, 19);
	b.check(0, 0, 11, 8);
	b.go(1, 12);
	b.rel(0, 0, 19);
	b.go(0, -1.5);
	b.crouch(0, 0.5);
	b.ramp(0, 0, -0.1, -9, 20, 7);
	b.plat(0, -9, 19.9, 7.6, 6);
	b.jump(0, 25.2);
	b.rel(0, -9, 26);
	house(1, 9, 4, 24);
	house(-1, 6, 20, 26);
	b.go(2.6, 9);
	b.jump(2.6, 17);
	b.go(-2.6, 26);
	b.jump(-2.6, 34);
	b.plat(0, -2, 43, 10, 25);
	b.prop('shed', 3.2, -2, 65);
	b.goal(0, -2, 57);
	b.go(0, 62);
}
