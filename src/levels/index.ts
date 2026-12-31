import type { LevelBuilder } from '../sim/builder.ts';
import run from './01_run.ts';
import under from './02_under.ts';
import walls from './03_walls.ts';
import shatter from './04_shatter.ts';
import wire from './05_wire.ts';
import parity from './06_parity.ts';
import clock from './07_clock.ts';
import ascent from './08_ascent.ts';
import hunted from './09_hunted.ts';
import redline from './10_redline.ts';

export interface LevelInfo {
	name: string;
	tagline: string;
	build: (b: LevelBuilder) => void;
}

/** The levels, in order. To add one, add a file and a row at the end, then record its ghost and bake its light. */
export const LEVELS: readonly LevelInfo[] = [
	{ name: 'RUN', tagline: 'Momentum is everything.', build: run },
	{ name: 'UNDER', tagline: 'Low is fast.', build: under },
	{ name: 'WALLS', tagline: 'Up is a direction.', build: walls },
	{ name: 'SHATTER', tagline: 'Break them all. Then leave.', build: shatter },
	{ name: 'WIRE', tagline: 'Let go at the right time.', build: wire },
	{ name: 'PARITY', tagline: 'Every jump flips the world.', build: parity },
	{ name: 'CLOCK', tagline: 'Time moves when you move.', build: clock },
	{ name: 'ASCENT', tagline: 'Do not look down.', build: ascent },
	{ name: 'HUNTED', tagline: 'It moves like you.', build: hunted },
	{ name: 'REDLINE', tagline: 'Everything. Without stopping.', build: redline },
];

/** Level files are named by number: 01, 02, ... */
export const levelId = (i: number) => String(i + 1).padStart(2, '0');
