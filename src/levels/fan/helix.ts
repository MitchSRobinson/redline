import type { LevelBuilder } from '../../sim/builder.ts';
import { cos, sin } from '../../sim/math.ts';

/** Inner radius of a tube. */
const R = 8;
/** Flat sides. With 16 or fewer the corners are so sharp that they end a wall run. */
const FACETS = 24;
const WIDTH = (2 * R * sin(Math.PI / FACETS)) / cos(Math.PI / FACETS) + 0.3;
/** From the rim to the floor. A fall of 24 m is final. */
const DEPTH = 18;
/**
 * For each tube, which side the wall is on, -1 left or 1 right, and how high above the way in a wall run peaks: higher
 * at full speed.
 */
const TUBES = [
	[-1, 1.2],
	[1, 1.9],
	[-1, 1.9],
] as const;

/** HELIX: down three tubes along their walls, through a spiral of crystals. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, -24);
	b.plat(0, 0, -28, 9, 14);
	b.rel(0, 0, -22);

	for (const [side, peak] of TUBES) {
		// from the frame of the way in to the axis of the tube, with the rim to the side of it
		b.plat(0, 0, 8, 5.5, 10.5, 0.6, 1);
		b.rel(-side * 5, 0, 22);
		b.go(side * 5, -8);
		b.jump(side * 5, -4.2);

		/** Facets are counted round from straight ahead, toward the wall first. */
		for (let i = 0; i < FACETS; i++) {
			b.rel(0, 0, 0, (side * i * 360) / FACETS);
			const top = i >= 8 && i <= 11 ? -0.7 : 6;
			const door = i <= 1 || i === FACETS - 1 ? 4.5 : 0;
			b.wall(0, door - DEPTH, R, WIDTH, DEPTH + top - door, 0.8, 0.3);
			b.rel(0, 0, 0, (-side * i * 360) / FACETS);
		}

		/** Degrees round from the wall beside the axis, in the direction of the run. */
		for (let by = 20; by <= 640; by += 20) {
			b.rel(0, 0, 0, -side * by);
			// a little outside the wall, to stay pressed to it
			b.go(side * (R + 0.5), 0);
			// at the chest of a runner who has come down this far
			if (by % 80 === 60) b.core(side * (R - 1), peak + 0.95 - (by - 30) * 0.0275, 0, 1.6);
			b.rel(0, 0, 0, side * by);
		}

		b.rel(0, -DEPTH, 0);
		b.plat(0, 0, -8.8, 17.6, 17.6, 0.6);
		b.go(0, 2);
		b.check(0, 0, 9.5, 7);
		b.go(0, 11);
	}
	b.plat(0, 0, 8, 9, 16);
	b.goal(0, 0, 17);
	b.go(0, 21);
}
