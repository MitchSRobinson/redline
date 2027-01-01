import { isOpen, seriesBoard } from '../game/records.ts';
import { LEVELS, SERIES, type LevelInfo, placeOf } from '../levels/index.ts';
import { type Goals, goalsOf, goalsOfSeries } from '../levels/medals.ts';
import { two } from './screen.ts';

/** Something with a time of its own: a level, or the five levels of a series run as one. */
export interface Course {
	/** Its board, and the name of its record. */
	board: string;
	/** The series, and the level unless it is all of them. */
	series: number;
	level?: number;
	name: string;
	number: string;
	tagline: string;
	goals: Goals | null;
	open: boolean;
	/** The levels of a series run. */
	parts: readonly LevelInfo[] | null;
}

export function levelCourse(level: number): Course {
	const { id, name, tagline } = LEVELS[level];
	const { series } = placeOf(level);
	return {
		board: id,
		series,
		level,
		name,
		number: two(level),
		tagline,
		goals: goalsOf(LEVELS[level]),
		open: isOpen(series),
		parts: null,
	};
}

export function seriesCourse(series: number): Course {
	const { name, levels } = SERIES[series];
	return {
		board: seriesBoard(series),
		series,
		name,
		number: 'SERIES RUN',
		tagline: `${levels.length} levels. One clock.`,
		goals: goalsOfSeries(SERIES[series]),
		open: isOpen(series),
		parts: levels,
	};
}
