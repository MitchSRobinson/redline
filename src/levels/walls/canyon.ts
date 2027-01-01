import type { LevelBuilder } from '../../sim/builder.ts';
import { v3 } from '../../sim/math.ts';

/** Half the width of the chasm: the walls are as far apart as a kick carries without losing height. */
const HALF = 3.4;

/**
 * CANYON: from side to side down a chasm between towers. First the rhythm, then fins that set it, then a bend where a
 * wall catches you, and last the walls close in and every kick goes up. Whoever fits through the crack skips the bend.
 */
export default function build(b: LevelBuilder) {
	/** A row of towers whose faces are one side of the chasm: each is [height of its roof, length]. */
	const cliff = (side: -1 | 1, f: number, face: number, ...row: [number, number][]) => {
		for (const [top, l] of row) {
			const deep = 10 + top / 3;
			b.solid(side * (face + deep / 2), top - 40, f + l / 2, v3(deep, 80, l), 0.3, true);
			f += l;
		}
	};

	b.begin(0, 0, -3);

	// 1: one side, the other, and again
	b.plat(0, 0, -8, 9, 22);
	b.prop('tank', -2.9, 0, -5);
	b.prop('ac', 3.5, 0, 2, 90);
	b.prop('vent', 3.8, 0, 6);
	b.say(0, 0, 3, ['SIDE', 'TO', 'SIDE'], '{jump}  ON THE WALL, AGAIN AND AGAIN.   KICKS ARE FASTER THAN FEET.');
	cliff(-1, 16, HALF, [9, 18], [14, 30]);
	cliff(1, 18, HALF, [6, 28], [10, 18]);
	b.go(-0.4, 6);
	b.jump(-1.2, 13.2);
	b.go(-3, 20);
	b.jump(-3, 24);
	b.go(3, 33);
	b.jump(3, 36);
	b.go(-3, 45);
	b.jump(-3, 48);

	b.plat(0, -1.6, 56, 6.8, 18, 0.7, 1);
	b.go(0, 64);
	b.check(0, -1.6, 65, 6.8);

	// 2: the fins say when
	b.rel(0, -1.6, 74);
	cliff(-1, -10, HALF, [11, 36], [17, 16]);
	cliff(-1, 42, HALF + 2, [8, 30]);
	cliff(1, -10, HALF, [16, 22], [8, 38]);
	const fin = (side: -1 | 1, f: number) => b.wall(side * 1.6, -14, f, 3.6, 21, 0.8, 0, true);
	fin(-1, 10);
	fin(1, 22);
	fin(-1, 33);
	b.jump(1.4, -0.8);
	b.go(3, 6);
	b.jump(3, 12.5);
	b.go(-3, 20);
	b.jump(-3, 24);
	b.go(3, 31);
	b.jump(3, 36);

	b.rel(0, -1.6, 50);
	b.plat(-1, 0, -7, 8.8, 21, 0.7, 1);
	b.text('>>>', 0.4, 0.03, 2.5, 5);
	b.go(0, 0);
	b.check(-1, 0, 0, 8.8);

	// 3: run at the wall and it turns you, kick and you are back. Or straight on, through the crack
	b.rel(0, 0, 6, 50);
	b.plat(0, -0.02, 0, 6, 17, 0.7, 1);
	b.rel(0, 0, 0, -50);
	b.rel(0, 0, -6);
	b.solid(-7.6, -30, 31, v3(12, 80, 18), 0.3, true);
	b.solid(7.1, -32, 31, v3(11, 80, 18), 0.3, true);
	// the crack is lined with bare walls, so that no balcony hangs into it
	b.solid(-1.45, -29.7, 31, v3(0.3, 80, 18), 0.6);
	b.solid(1.45, -31.7, 31, v3(0.3, 80, 18), 0.6);
	b.solid(24, -29, 31, v3(12, 80, 36), 0.3, true);
	if (b.red) {
		b.jump(0.4, 13.4);
		b.go(0.9, 24);
		b.jump(0.9, 28);
		b.go(-0.9, 32);
		b.go(-0.9, 42);
	} else {
		b.go(0, 5);
		b.go(9, 13.4);
		b.jump(12.3, 16.3);
		b.go(17.6, 25);
		b.jump(17.6, 31.5);
		b.go(6, 46);
	}
	b.plat(3, -3, 45, 14, 18, 0.7, 1);
	b.go(0, 52);
	b.check(0, -3, 53.5, 6.8);

	// 4: the walls close in, so every kick is a step up
	b.rel(0, -3, 63);
	cliff(-1, 1, 2.2, [13, 22], [18, 16]);
	cliff(1, 1, 2.2, [19, 18], [12, 17]);
	b.jump(0.6, -0.6);
	b.go(1.8, 6);
	b.jump(1.8, 9);
	b.go(-1.8, 14);
	b.jump(-1.8, 16);
	b.go(1.8, 21);
	b.jump(1.8, 23);
	b.go(-1.8, 28);
	b.jump(-1.8, 30);
	b.plat(0, 4.6, 40, 9, 22);
	b.goal(0, 4.6, 53);
	b.go(0, 57);
}
