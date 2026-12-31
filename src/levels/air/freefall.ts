import type { LevelBuilder } from '../../sim/builder.ts';

/** FREEFALL: ninety metres down, through floors of glass and off two wires, and all of that height ends in one slide. */
export default function build(b: LevelBuilder) {
	/** A block open at the top, with glass floors in it at these heights, to fall through. `y` is the solid one. */
	const well = (y: number, f: number, l: number, top: number, floors: number[]) => {
		for (const x of [-5.3, 5.3]) b.wall(x, y - 6, f, 0.6, top - y + 6, l, 0, true);
		for (const at of floors) b.floorGlass(0, at, f, 10, l);
	};
	/** The far end of a wire, and what it stands on: the front of a well. */
	const mast = (y: number, f: number) => b.wall(0, y - 18, f - 0.5, 11.2, 18 - 3.15, 1.6, 0, true);

	b.begin(0, 0, 0);

	// 1: off the roof
	b.plat(0, 0, -6, 11, 22);
	b.prop('shed', -3.8, 0, -3.8);
	b.prop('ac', 4.3, 0, 2, 90);
	b.prop('ac', 4.3, 0, 5, 90);
	b.prop('antenna', -4.4, 0, 11);
	b.say(0, 0, 4, ['LOOK', 'DOWN'], 'FALLING BREAKS GLASS.   {slide}  JUST BEFORE YOU LAND.');
	b.jump(0, 15.4);
	well(-20, 16, 25, -4.4, [-5, -10, -15]);
	b.plat(0, -20, 16, 11, 40);
	b.prop('tank', -3.4, -20, 53.5);
	b.prop('vent', -4.6, -20, 43);
	b.go(0, 36);
	b.check(0, -20, 38, 11);
	b.text('>>>', 0.6, -19.97, 45, 6, true);
	b.go(0, 48);

	// 2: down a wire and through the next one
	b.rel(5.5, -20, 50, 90);
	b.zip(0, 3.2, -1.5, 0, -14, 48);
	b.jump(0, -2);
	b.go(0, 20);
	b.go(0, 47);
	mast(-14, 48);
	well(-22, 49, 24, -16.8, [-17.5, -19.8]);
	b.plat(0, -22, 48, 11, 32);
	b.go(0, 66);
	b.check(0, -22, 68, 11);
	b.prop('vent', 4.6, -22, 76);
	b.prop('duct', -4.6, -22, 76);

	// 3: around the corner, down, and back under it. The floor is made of glass too, and a jump is enough
	b.rel(0, -22, 80);
	b.floorGlass(0, -0.05, 0, 9, 17);
	b.wall(-5, 0, 0, 0.5, 2.6, 30.6, 0, true);
	b.wall(5, 0, 0, 0.5, 2.6, 19, 0, true);
	b.plat(0, 0, 17, 10.5, 14, 0.7);
	b.wall(0, 0, 30.6, 10.5, 2.6, 0.4, 0, true);
	b.text('>>>', 0.6, 0.03, 19, 4, true);
	if (b.red) {
		b.jump(0, -1);
		b.go(0, 20);
	} else {
		b.go(0, 15);
		b.go(1.5, 22);
	}
	// the way round: a slope out, a wide turn, a slope back in
	b.rel(5.2, 0, 24.5, 90);
	b.ramp(0, 0, 0, -7, 17, 8);
	b.plat(5, -7, 17, 21, 15);
	b.text('>>>', 3, -6.97, 22, 5, true);
	b.prop('tank', -2.8, -7, 29.5);
	b.prop('skylight', 5, -7, 30.4);
	if (!b.red) {
		b.go(0, -1);
		b.slide(0, 0.5, 16);
		b.go(3, 25);
		b.go(10, 24);
	}
	b.rel(10.5, -7, 17, 180);
	b.ramp(0, 0, 0, -7, 17, 8);
	if (!b.red) b.slide(0, 1, 15);
	b.rel(3, -7, 17);
	b.plat(1, 0, 0, 20, 14);
	b.prop('antenna', -7.6, 0, 11.5);
	b.prop('ac', 9.6, 0, 11, 90);
	b.go(0, 8);
	b.check(1, 0, 6, 18);

	// 4: a bar, a wire, the last of the glass
	b.rel(0, 0, 14);
	b.jump(0, -0.5);
	b.bar(0, 2.8, 4.2, 5);
	b.go(0, 4);
	b.plat(0, 0.85, 7.1, 3, 2.4);
	b.zip(0, 4, 8.6, 0, -14, 58);
	b.go(0, 30);
	b.go(0, 57);
	mast(-14, 58);
	well(-22, 59, 24, -16.8, [-17.5, -19.8]);
	b.plat(0, -22, 58, 11, 32);
	b.go(0, 76);
	b.check(0, -22, 78, 11);
	b.prop('vent', -4.6, -22, 85);
	b.prop('vent', -4.6, -22, 87);
	b.prop('ac', 4.5, -22, 85, 90);

	// all that height, spent
	b.rel(0, -22, 90);
	b.ramp(0, 0, -0.2, -14, 32, 9);
	b.crouch(0, 0);
	b.plat(0, -14, 31.9, 9, 6);
	b.jump(0, 37.4);
	b.plat(0, -15.5, 50, 12, 30);
	b.glass(0, -15.5, 62, 11, 4);
	for (const x of [-5.7, 5.7]) b.wall(x, -15.5, 61.9, 0.4, 4, 0.3, 0, true);
	b.prop('tank', 4.2, -15.5, 77);
	b.prop('dish', -4.6, -15.5, 75, 200);
	b.goal(0, -15.5, 72);
	b.go(0, 76);
}
