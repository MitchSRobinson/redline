import type { LevelBuilder } from '../sim/builder.ts';
import type { Mood } from './moods.ts';

export interface LevelInfo {
	/** Names its files in public/ghosts and public/light, its board and its records: never change it. */
	id: string;
	name: string;
	tagline: string;
	build: (b: LevelBuilder) => void;
	mood: Mood;
}

/** Levels that share an idea and a light, five in each but the fan levels. They can also be run back to back, on one clock. */
export interface Series {
	/** Names its board and its records: never change it. */
	id: string;
	name: string;
	tagline: string;
	levels: readonly LevelInfo[];
}
