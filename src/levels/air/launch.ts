import type { LevelBuilder } from '../../sim/builder.ts';

/** Every launch pad throws the runner forward at least this fast, m/s. */
const PACE = 12;
/** Metres flown at that pace, after a launch at `up` m/s, to a roof `rise` metres higher. */
const reach = (up: number, rise: number) => Math.round(PACE * (up / 21 + Math.sqrt(((up * up) / 42 - rise) / 12.5)));

/** LAUNCH: spring to spring. A launch pad keeps the speed it is given, so whoever comes in faster lands further on. */
export default function build(b: LevelBuilder) {
	/** Launch pads side by side, after `ahead` metres. From there the way goes `turn` degrees to the right. */
	const pads = (ahead: number, turn: number, up: number, across = 2, route = true) => {
		if (route) b.go(0, ahead - 2.8);
		b.rel(0, 0, ahead, turn);
		for (let i = 0; i < across; i++) b.spring((i - (across - 1) / 2) * 2.4, 0, 0, up, PACE);
	};
	/** A roof where a launch at `up` comes down, `rise` higher. The frame goes to its near edge. */
	const roof = (up: number, rise: number, w: number, l: number) => {
		b.rel(0, rise, reach(up, rise) - 3);
		b.plat(0, 0, 0, w, l);
	};
	/** A roof covered in launch pads, to come down on from high up. They throw at `up` and turn the run. */
	const carpet = (up: number, turn: number, route = true) => {
		b.rel(0, -7, reach(13, -7));
		b.plat(0, 0, -6, 10, 13.5);
		if (route) b.go(0, -2);
		for (let row = 0; row < 3; row++)
			for (let i = -1; i < 2; i++) {
				b.rel(i * 2.7, 0, row * 2.7, turn);
				b.spring(0, 0, 0, up, PACE);
				b.rel(0, 0, 0, -turn);
				b.rel(-i * 2.7, 0, -row * 2.7);
			}
		b.rel(0, 0, 2.7, turn);
	};

	b.begin(0, 0, 0);

	// 1: one of them, and then two more without time to stop
	b.plat(0, 0, -6, 9, 22);
	b.prop('shed', -2.8, 0, -3.6);
	b.prop('ac', 3.4, 0, 2, 90);
	b.prop('vent', -3.8, 0, 9);
	b.say(0, 0, 4, ['LAUNCH'], 'RUN OVER THE RED PAD.');
	pads(14.4, 0, 14.5, 1);
	roof(14.5, 3, 9, 13);
	b.text('>>', 1.5, 0.03, 5.5, 3, true);
	b.prop('vent', -3.8, 0, 8);
	pads(10.5, 40, 15);
	roof(15, 2.5, 8, 11.5);
	pads(9, 0, 15);
	roof(15, 2.5, 11, 24);
	b.prop('duct', 5, 0, 9);
	b.prop('vent', -4.8, 0, 4);
	b.check(0, 0, 7, 11);
	b.go(0, 7);

	// 2: the pads on the right go to the near tower. The one on the left goes to the far one, if you are fast enough
	b.rel(0, 0, 22);
	b.say(0, 0, -14.5, ['FASTER', 'IS', 'FURTHER'], '{slide}  INTO A PAD AND IT THROWS YOU FURTHER.');
	b.text('>>', 2.4, 0.03, -5.5, 2.4, true);
	b.text('FAR', -3.6, 0.03, -5.5, 1.1);
	b.spring(-3.6, 0, 0, 20, PACE);
	b.plat(1.5, 3, 20.8, 14, 20);
	b.prop('tank', 6.6, 3, 38.8);
	b.prop('skylight', -3.6, 3, 36);
	if (b.red) {
		b.go(-3.6, -8);
		b.slide(-3.6, -3.5, 6.5);
		b.go(-3.6, 24);
	} else b.go(1.6, -5);
	b.rel(2, 0, 0);
	pads(0, 45, 15, 2, !b.red);
	roof(15, 1.5, 9, 12);
	b.text('<<', -1.5, 0.03, 5, 3, true);
	b.prop('vent', 3.8, 0, 5);
	pads(10, -95, 18, 2, !b.red);
	b.rel(0, 1.5, 19, 50);
	b.go(-1, 5);
	b.check(-1, 0, 6, 14);
	b.go(-1, 8);

	// 3: up to a wall that hangs in the air, and off it to the highest roof
	b.rel(-1, 0, 0);
	pads(14, 0, 16);
	b.rel(3.9, 0, 8, -12); // aslant, so that whoever flies straight on meets it
	b.wall(0, 2, 0, 0.8, 11, 17);
	b.rel(0, 0, 0, 12);
	b.rel(-3.9, 0, -8);
	b.go(0.6, 5);
	b.go(2.6, 15);
	b.jump(1.6, 22);
	b.rel(0, 5, 26.5);
	b.plat(-1.6, 0, 0, 12, 22);
	b.prop('antenna', 3.4, 0, 9);
	b.prop('ac', 3.2, 0, 13, 90);
	b.go(0, 5);
	b.check(-1.6, 0, 6, 12);

	// 4: all the way down. The far pad again, for those who can do without the first roof
	b.rel(0, 0, 20);
	b.say(0, 0, -11, ["DON'T", 'LOOK', 'DOWN']);
	b.text('FAR', -4.6, 0.03, -5.5, 1.1);
	b.rel(-4.6, 0, 0);
	if (b.red) {
		b.go(0, -9);
		b.slide(0, -3.5, 3);
	}
	b.rel(0, 0, 0, -38);
	b.spring(0, 0, 0, 12.5, PACE);
	b.rel(0, 0, 0, 38);
	b.rel(4.6, 0, 0);
	pads(0, 0, 13, 2, !b.red);
	carpet(13, -90, !b.red);
	carpet(13, 60);
	b.say(0, 3, 2, ['ROLL'], '{slide}  JUST BEFORE YOU LAND.');
	b.rel(0, -6, 16);
	b.plat(0, 0, 0, 11, 22);
	b.prop('tank', 3.6, 0, 19);
	b.prop('vent', -4.6, 0, 8);
	b.go(0, 6);
	b.goal(0, 0, 14);
	b.go(0, 18);
}
