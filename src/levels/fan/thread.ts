import type { LevelBuilder } from '../../sim/builder.ts';

/** The three wires, left to right. One hop reaches a neighbour. */
const WIRES = [-4.5, 0, 4.5] as const;
const ROOF = 13;
/** Two hops in a row need this much wire from one jump to the next. */
const STRIDE = 11.5;

/**
 * Black across the wires, `gap` metres after the row before: '#' is a blocked wire, '.' an open one. `on` is the wire
 * the autopilot is on there, and `deep` is how long the black is along the wires.
 */
type Row = readonly [gap: number, black: `${Lane}${Lane}${Lane}`, on: 0 | 1 | 2, deep?: number];
type Lane = '#' | '.';

/**
 * Three wires off the edge of a roof, which is at f = 0. Leaves the frame at the near edge of the roof they lead to.
 * The autopilot jumps `lead` metres before a row. `cores` puts one in each opening: only for rows with a single one.
 */
function wires(b: LevelBuilder, length: number, drop: number, lead: number, rows: readonly Row[], cores = false) {
	for (const x of WIRES) b.zip(x, 3, -1.6, x, 3 - drop, length);
	const wire = (f: number) => 3 - (drop * (f + 1.6)) / (length + 1.6);
	b.jump(0, -2.8);
	let at = 1;
	let f = 0;
	for (const [gap, black, on, deep = 0.8] of rows) {
		f += gap;
		// from under a rider's feet to well over his head; neighbours in black are one slab, and long ones step down
		for (const { index, 0: run } of black.matchAll(/#+/g)) {
			const more = (run.length - 1) * 4.5;
			const steps = Math.ceil(deep / 6);
			for (let i = 0; i < steps; i++) {
				const near = f + (i * deep) / steps;
				b.hazard('still', WIRES[index] + more / 2, wire(near) - 3, near, 3 + more, 4, deep / steps);
			}
		}
		for (let hops = Math.abs(on - at); hops > 0; hops--) {
			const from = f - lead - (hops - 1) * STRIDE;
			b.jump(WIRES[at], from);
			at += Math.sign(on - at);
			b.go(WIRES[at], from + 8);
		}
		// big enough for whoever is still, or already, on the way across
		if (cores) b.core(WIRES[on], wire(f) - 1.5, f + deep / 2, 1.7);
	}
	// the roof starts well before the wires end, for whoever hops late
	b.go(WIRES[at], length - 1);
	b.rel(0, -drop - 0.1, length - 9);
}

/** THREAD: three wires at a time, and black on all of them. */
export default function build(b: LevelBuilder) {
	b.begin(0, 0, -17);

	b.plat(0, 0, -23, ROOF, 23);
	b.prop('shed', -3.4, 0, -20.6);
	b.prop('antenna', 4.6, 0, -20);
	b.say(0, 0, -15.5, ['HOP', 'THE', 'WIRES'], 'LOOK AT THE NEXT WIRE,  {jump}  TO HOP TO IT.   BLACK KILLS.');

	// 1: a zigzag, one slab at a time
	wires(b, 126, 9, 13, [
		[32, '.#.', 0],
		[24, '#..', 1],
		[24, '.#.', 2],
		[24, '..#', 1],
	]);

	// over, under, across
	b.plat(0, 0, 0, ROOF, 52);
	b.check(0, 0, 19, ROOF);
	b.go(0, 24);
	b.vbox(0, 0, 30, ROOF, 0.95, 0.8);
	b.go(0, 33);
	b.wall(0, 1.05, 42, ROOF, 2.4, 1.2, 1, true);
	b.slide(0, 39.4, 4.8);
	b.jump(0, 51.2);
	b.rel(0, -0.5, 80);
	b.plat(0, 0, -22, ROOF, 22);
	b.go(0, -18);
	b.check(0, 0, -16, ROOF);
	b.say(0, 0, -15, ['ONE', 'WAY', 'THROUGH']);

	// 2: gates. Only one wire is open, so that is where the cores are
	const gates: readonly Row[] = [
		[28, '##.', 2],
		[15, '#.#', 1],
		[15, '.##', 0],
		[14, '#.#', 1],
		[14, '##.', 2],
		[13, '#.#', 1],
	];
	wires(b, 124, 8.8, 9, gates, true);

	// round the corner, down the slope and off its end
	b.plat(0, 0, 0, ROOF, 42);
	b.check(0, 0, 19, ROOF);
	b.prop('tank', -4, 0, 38.5);
	b.text('>>>', 0.6, 0.03, 31, 6, true);
	b.go(0, 32);
	b.rel(6.5, 0, 34, 90);
	b.ramp(0, 0, -0.1, -6, 15, 12);
	b.crouch(0, 0.5);
	b.plat(0, -6, 14.9, 12, 6.5);
	b.jump(0, 20.7);
	b.rel(0, -6.6, 79);
	b.plat(0, 0, -50, ROOF, 50);
	b.go(0, -36);
	b.vbox(0, 0, -31, ROOF, 0.95, 0.8);
	b.go(0, -28);
	// the slide from before, but sooner after the vault, and black
	b.hazard('still', 0, 1.05, -21, ROOF, 2.4, 1.2);
	b.slide(0, -24, 5.2);
	b.check(0, 0, -14, ROOF);
	b.say(0, 0, -13, ['HOP', 'TWICE']);

	// 3: two hops in one gap, a passage past long walls, and two hops again, in less time
	const maze: readonly Row[] = [
		[26, '.##', 0],
		[0.8, '..#', 0, 13],
		[27.5, '##.', 2],
		[12, '#.#', 1, 12.7],
		[12.7, '#..', 1, 9.3],
		[9.3, '##.', 2, 12],
		[31.7, '.##', 0, 6],
	];
	wires(b, 152, 10.8, 9, maze);

	b.plat(0, 0, 0, ROOF, 48);
	b.check(0, 0, 19, ROOF);
	b.go(0, 28);
	b.goal(0, 0, 34);
	b.prop('tank', -4, 0, 44);
	b.go(0, 38);
}
