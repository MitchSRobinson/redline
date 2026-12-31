import type { LevelBuilder } from '../sim/builder.ts';

/** Level 5, WIRE: zip lines, springs, and when to let go. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	b.plat(0, 0, -6, 9, 18);
	b.prop('shed', -2.8, 0, -3.5);
	b.prop('dish', 3.4, 0, 6, 60);
	b.say(0, 0, 3, ['GRAB', 'THE', 'WIRE'], 'JUMP INTO IT.   YOU WILL HOLD ON.');

	b.zip(0, 3.0, 10.4, 0, -9.0, 62);
	b.jump(0, 8.9);
	b.go(0, 40);
	b.go(0, 61);

	b.plat(0, -12, 59, 10, 15);
	b.spring(0, -12, 71.4, 15.2, 10);
	b.go(0, 71.2);
	b.prop('ac', -3.8, -12, 66, 90);

	b.plat(0, -7.5, 80.2, 11, 13);
	b.go(0, 84);
	b.check(0, -7.5, 85, 11);
	b.prop('vent', 4.4, -7.5, 90);

	b.go(-1, 87);
	// let go half way
	b.text('<<<', -0.6, -7.47, 88.2, 6, true);
	b.rel(-5.5, -7.5, 87, -90);
	b.zip(0, 3.0, -1.6, 0, -6, 52);
	b.jump(0, -3.2);
	b.say(0, 0, 6, ['LET', 'GO'], '{slide}  DROPS.   {jump}  JUMPS OFF.');
	b.drop(0, 17.0);

	b.plat(0, -6.2, 22.5, 9, 12);
	b.core(0, -5.1, 28.5);
	b.go(0, 28.5);

	b.text('>>>', 0.4, -6.17, 31.4, 5, true);
	b.rel(0, -6.2, 29.5, 90);
	b.jump(0, 4.1);
	b.wall(-3.6, -5, 7.6, 0.8, 10.5, 12.5);
	b.go(-3.1, 10);
	b.jump(-3.1, 18.4);

	b.plat(2, 0, 22.4, 12, 10.5);
	b.check(2, 0, 24.4, 12);
	b.go(2.4, 25);
	b.spring(4.4, 0, 29.8, 17.0, 10.5);
	b.go(4.4, 29.6);

	b.plat(6.3, 9.3, 17.4, 3.4, 4.2);
	b.core(4.7, 7.5, 37.6);
	b.zip(6, 12.4, 21, 0, -2, 98);
	b.go(3, 60);
	b.core(2.3, 1.4, 70);

	b.plat(0, -5.1, 95.5, 12, 26);
	b.go(0, 97);
	b.goal(0, -5.1, 113);
	b.go(0, 117);
	b.prop('tank', 4, -5.1, 104);
}
