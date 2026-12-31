// Do the moves still flow? node tools/lib/moves.ts. tools/check runs this.
// The autopilot aims every jump. This runner only holds W and looks where people look.
import { Clock } from '../../src/sim/clock.ts';
import { Quaternion, v3 } from '../../src/sim/math.ts';
import { Body, Space } from '../../src/sim/physics.ts';
import { Player, State, TICK } from '../../src/sim/player.ts';

type Range = readonly [number, number];
let failed = 0;
let passed = 0;

function ok(good: boolean, what: string) {
	if (good) passed++;
	else failed++;
	console.log(`  ${good ? 'pass' : 'FAIL'}  ${what}`);
}

/** A world of boxes, each from x to x, y to y and f to f, and a runner in it holding W. */
function runner(x: number, f: number, ...boxes: (readonly [Range, Range, Range])[]): Player {
	const space = new Space();
	for (const [[x0, x1], [y0, y1], [f0, f1]] of boxes) {
		const middle = v3((x0 + x1) / 2, (y0 + y1) / 2, -(f0 + f1) / 2);
		space.add(new Body(middle, new Quaternion(), v3(x1 - x0, y1 - y0, f1 - f0)));
	}
	const p = new Player(space, new Clock());
	p.place(v3(x, 0, -f));
	p.inMove = { x: 0, y: 1 };
	return p;
}

/** Run until `until` holds. False if that takes more than `limit` seconds. */
function run(p: Player, until: () => boolean, limit = 6): boolean {
	for (let t = 0; t < limit; t += TICK) {
		if (until()) return true;
		p.tick(TICK);
	}
	return until();
}

const jump = (p: Player) => (p.inJump = p.inJumpHeld = true);
/** Degrees to the right. */
const look = (p: Player, degrees: number) => (p.yaw = (-degrees * Math.PI) / 180);

/** Seconds of sliding before the jump, or none for a plain one. How far does it go, and how fast? */
function leap(slide = 0) {
	const p = runner(0, 0, [
		[-5, 5],
		[-1, 0],
		[-5, 200],
	]);
	run(p, () => false, 2);
	p.inCrouch = slide > 0;
	run(p, () => false, slide);
	const from = p.pos.z;
	jump(p);
	p.tick(TICK);
	p.inCrouch = false;
	const { speed } = p;
	run(p, () => p.state === State.GROUND);
	return { speed, distance: from - p.pos.z };
}

const plain = leap();
const slid = leap(0.2);
const late = leap(1);
const shown = (l: typeof plain) => `${l.distance.toFixed(1)} m at ${l.speed.toFixed(1)} m/s`;
ok(slid.distance > plain.distance + 2, `a slide jump beats a plain one: ${shown(slid)} over ${shown(plain)}`);
ok(slid.speed > late.speed + 3, `and an early one beats a late one: ${shown(late)}`);

for (const gap of [5, 6, 7]) {
	const missed: number[] = [];
	const slower: number[] = [];
	for (const gaze of [-15, 0, 15, 30, 45, 60]) {
		// a roof that ends, a wall on the right behind it, and one across the gap
		const p = runner(
			-1.3,
			-14,
			[
				[-5, 0.8],
				[-1, 0],
				[-16, 0],
			],
			[
				[0, 0.8],
				[-4, 8],
				[1.5, 40],
			],
			[
				[-gap - 0.8, -gap],
				[-4, 10],
				[1.5, 60],
			],
		);
		run(p, () => p.pos.z < 1.5);
		look(p, 25);
		run(p, () => p.pos.z < 0.3);
		jump(p);
		run(p, () => p.state === State.WALL);
		look(p, 0);
		run(p, () => false, 0.5);
		const { speed } = p;
		look(p, -gaze);
		jump(p);
		p.tick(TICK);
		if (!run(p, () => p.state === State.WALL && p.wallN.x > 0.5, 1.5)) missed.push(gaze);
		else if (p.speed < speed) slower.push(gaze);
	}
	const where = (list: number[]) => (list.length ? `, but not when looking ${list.join(', ')} degrees out` : '');
	ok(!missed.length, `a wall kick carries across ${gap} m${where(missed)}`);
	ok(!slower.length, `and keeps its speed${where(slower)}`);
}
console.log(`MOVES             ${failed ? `${failed} FAILED,` : 'ok '} ${passed + failed} checks`);
process.exit(failed ? 1 : 0);
