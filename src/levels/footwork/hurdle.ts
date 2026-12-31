import type { LevelBuilder } from '../../sim/builder.ts';

/**
 * HURDLE: vaults in an even rhythm, and the jump that a hurdle on the edge of a roof gives you: the hands have lifted
 * you a metre before it begins. Everything hard in here is that one trick, and so is the shortcut.
 */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, 0);

	// three, evenly spaced: the last one stands on the edge
	b.plat(0, 0, -7, 11, 36);
	b.prop('shed', -3.6, 0, -4.4);
	b.prop('antenna', 4.4, 0, -3);
	b.say(0, 0, 3, ['HURDLE'], '{jump}  RIGHT BEFORE EACH ONE MAKES YOU FASTER.');
	for (let k = 0; k < 2; k++) {
		b.vbox(0, 0, 11 + k * 9, 11, 0.95, 0.8);
		b.jump(0, 9.5 + k * 9);
	}
	b.vbox(0, 0, 28, 11, 0.95, 0.8);
	b.say(0, 0, 21.5, ['VAULT', 'JUMP'], '{jump}  AGAIN ON THE WAY OVER.   OFF A HURDLE YOU FLY FURTHER.');
	b.go(0, 27);
	b.jump(0, 28.9);

	// low enough to reach without that jump
	b.at(0, -1.8, 33.6);
	b.plat(0, 0, 0, 11, 28);
	b.check(0, 0, 7.9, 11);
	b.prop('ac', 4.3, 0, 1.9, 90);
	b.prop('vent', -4.6, 0, 17.9);
	b.vbox(0, 0, 14.9, 11, 0.95, 0.8);
	b.jump(0, 13);
	// too wide without it
	b.vbox(0, 0, 26.9, 11, 0.95, 0.8);
	b.go(0, 25.4);
	b.jump(0, 27.8);

	// big ones, run up like stairs
	b.at(0, -1.8, 68);
	b.plat(0, 0, 0, 11, 14);
	for (let k = 0; k < 3; k++) {
		b.wall(0, 0, 13 + k * 7, 11, 1.15 * (k + 1), 7.2, 1, true);
		b.jump(0, 11.5 + k * 7);
	}

	b.text('>>', 0.4, 3.48, 30.5, 4.5); // black, because the step is red

	b.at(0, 1.65, 102);
	b.plat(3, 0, 0, 17, 14);
	b.check(0, 0, 1, 11);
	b.prop('skylight', -3.6, 0, 11.4);
	b.text('>>>', 2.5, 0.03, 7.5, 5, true);
	// the short way: a hurdle at the end of a pier. It is pale, because the gap behind it takes all the speed you have
	b.rel(2.6, 0.02, 12, 20);
	b.plat(0, 0, 0, 5, 10.5, 1.2);
	b.wall(0, 0, 9.4, 5, 0.95, 0.8, 0.3, true);
	if (b.red) {
		b.go(0, 2);
		b.jump(0, 7.6);
		b.jump(0, 10.2);
	}

	// the long way: right, left, and back across
	b.at(11.5, 1.65, 109, 90);
	b.plat(0, 0, 0, 10, 17);
	b.vbox(0, 0, 4, 10, 0.95, 0.8);
	b.prop('ac', 3.9, 0, 9.5);
	b.text('<<<', 0.4, 0.03, 8.8, 5, true);
	if (!b.red) {
		b.go(-0.5, -5);
		b.jump(0, 2.3);
		b.go(0, 10.5);
	}
	b.at(23, 1.65, 114);
	b.plat(0, 0, 0, 11, 6);
	b.vbox(0, 0, 4.8, 11, 0.95, 0.8);
	if (!b.red) {
		b.go(-0.5, 3.4);
		b.jump(-0.5, 5.7);
	}
	b.plat(0.5, -2, 12.8, 12, 19);
	b.prop('tank', 4, -2, 29);
	b.text('<<', -2, -1.97, 21, 5, true);
	if (!b.red) b.go(-1.5, 19.5);

	b.at(11, -0.35, 133.4);
	b.plat(0, 0, 0, 12.98, 20);
	b.check(0, 0, 9.5, 13);
	b.prop('vent', -5.4, 0, 14);
	b.go(1, 14);

	// hurdle, jump, land, hurdle, jump, land
	b.vbox(0, 0, 18.8, 12.98, 0.95, 0.8);
	b.go(0.5, 17.4);
	b.jump(0.5, 19.7);
	for (let k = 0; k < 2; k++) {
		const f = 27 + k * 20.5;
		b.plat(0, -1 - k, f, 9, 13.5);
		b.vbox(0, -1 - k, f + 12.3, 9, 0.95, 0.8);
		b.go(0, f + 11);
		b.jump(0, f + 13.2);
	}
	b.say(0, -2, 52, ["DON'T", 'STOP']);

	b.plat(0, -7, 70, 12, 28);
	b.text('ROLL', 0, -6.97, 75, 2.6);
	b.prop('duct', -4.8, -7, 85);
	b.goal(0, -7, 90);
	b.go(0, 94);
}
