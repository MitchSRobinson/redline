import type { LevelBuilder } from '../../sim/builder.ts';
import { v3 } from '../../sim/math.ts';

/** From the line of the run to a wall beside it. */
const BESIDE = 2.6;
/**
 * Twelve facets make a round tower: how wide each is, for a radius of 1. A hair less than they need to meet, because an
 * edge that sticks out stops the runner, and a hand that finds the crack between two of them holds on to nothing.
 */
const FACET = 0.5358983;

/**
 * CORNER: a wall run does not end where the wall turns. Left, then right, then both in one flight, then all the way
 * around, and at last in and out between round towers.
 */
export default function build(b: LevelBuilder) {
	/**
	 * A tower beside the run with a round corner at f, to run along and around. It turns the frame with it: afterwards
	 * f counts from the end of the bend. `before` and `after` are how much straight wall there is on either side of it.
	 */
	const round = (side: -1 | 1, f: number, radius: number, before: number, after: number, top: number, turn = 90) => {
		const facet = FACET * radius;
		const steps = turn / 30;
		b.rel(side * (BESIDE + radius), 0, f);
		for (let i = 0; i <= steps; i++) {
			if (i) b.rel(0, 0, 0, side * 30);
			const from = i ? -facet / 2 : -before;
			const to = i < steps ? facet / 2 : after;
			b.solid(0, top - 40 - i * 0.02, (from + to) / 2, v3(radius * 2, 80, to - from), 0.5, true);
		}
		b.rel(-side * (BESIDE + radius), 0, 0);
	};

	/** A round tower at (x, f). */
	const pillar = (x: number, f: number, top: number) => {
		b.rel(x, 0, f);
		for (let i = 0; i < 6; i++) {
			b.solid(0, top - 40 - i * 0.02, 0, v3(14, 80, FACET * 7), 0.5, true);
			b.rel(0, 0, 0, 30);
		}
		b.rel(0, 0, 0, 180);
		b.rel(-x, 0, -f);
	};

	b.begin(0.6, 0, -13);

	// 1: around to the left
	b.plat(0.6, 0, -18, 8, 20);
	b.prop('shed', 2.9, 0, -15.5);
	b.prop('vent', 3.9, 0, -6);
	b.text('<<<', 0.2, 0.03, -5.5, 5, true);
	b.say(0, 0, -9, ['HOLD', 'ON'], 'KEEP HOLDING  {run}  AND THE WALL TAKES YOU ROUND.');
	b.jump(-0.4, 1.2);
	round(-1, 8, 5, 4, 5, 9);
	b.go(-2.2, 1);
	b.plat(0.8, -2, 0.5, 7, 21, 0.7);
	b.prop('ac', 3.6, -2, 6);
	b.check(0.8, -2, 5, 7);
	b.go(0, 14);

	// 2: and to the right
	b.text('>>>', 0.6, -1.97, 14, 5, true);
	b.jump(0, 20.6);
	round(1, 28, 5, 4, 5, 6);
	b.go(2.2, 1);
	b.plat(-0.8, -4, 0.5, 7, 21, 0.7);
	b.prop('vent', -3.6, -4, 7);
	b.check(-0.8, -4, 5, 7);
	b.go(0, 14);

	// 3: both, without a floor between them
	b.text('<<<', -0.8, -3.97, 14, 5, true);
	b.jump(0, 20.6);
	round(-1, 28, 5, 4, 3, 7);
	b.go(-2.2, 0);
	b.jump(-2.2, 1);
	round(1, 12, 5, 7.5, 5, 9);
	b.go(2.2, -1);
	b.go(2.2, 1);

	// 4: all the way around the end of a long house. Or through the alley, if you can turn that fast
	b.rel(0, -6.6, 0);
	b.plat(-0.8, 0, 0.5, 7, 20.5, 0.7);
	b.check(-0.8, 0, 4, 7);
	b.solid(-6.6, -24, 6.75, v3(8, 80, 10.5), 0.3, true);
	// bare walls on both sides of the alley, so that no balcony hangs into it
	for (const f of [12.25, 16.25]) b.solid(-6.6, -23.7, f, v3(8, 80, 0.5), 0.5);
	if (b.red) {
		b.go(0, 10.6);
		b.jump(-3, 13.6);
		b.go(-12, 14.4);
	} else {
		b.go(0, 14);
		b.jump(0, 20.6);
	}
	b.text('<<<', -0.8, 0.03, 15.5, 5, true);
	round(-1, 28, 4, 11.5, 11.5, 16, 180);
	if (!b.red) {
		b.go(-2.2, 1);
		b.go(0, 14);
	}
	b.rel(0, -2, 0);
	b.plat(0.8, 0, -8, 7, 34.5, 0.7);
	b.check(0.8, 0, 6, 7);
	b.text('>>>', 0.8, 0.03, 15.5, 5, true);
	b.go(0, 20);

	// 5: in and out between round towers
	b.rel(4.3, 0, 22, 90);
	pillar(9, 9, 8);
	pillar(-9, 21, 11);
	pillar(9, 33, 7);
	b.jump(0, -0.4);
	b.go(1.8, 8);
	b.jump(1.8, 10);
	b.go(-1.8, 20);
	b.jump(-1.8, 22);
	b.go(1.8, 32);
	b.jump(1.8, 34);
	b.plat(0, -3, 41, 9, 24);
	b.prop('tank', -2.8, -3, 62);
	b.goal(0, -3, 55);
	b.go(0, 60);
}
