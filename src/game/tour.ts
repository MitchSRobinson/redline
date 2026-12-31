import { SERIES, firstOf } from '../levels/index.ts';
import { TIMES } from '../levels/times.ts';
import type { Split } from './actions.ts';
import { record, seriesBoard } from './records.ts';
import type { Rival } from './runs.ts';

/** How one level of it went. */
export interface Leg {
	ms: number;
	tape: Uint8Array;
	/** What was left of the flow at the exit, which the next level starts with. */
	flow: number;
	deaths: number;
	topSpeed: number;
}

const sum = (n: readonly number[]) => n.reduce((a, b) => a + b, 0);

/** A series run: five levels back to back on one clock, which is the sum of their official times. */
export class Tour {
	readonly series: number;
	/** Whom it is run against, level by level. Null for the echo of each. */
	readonly rivals: readonly Rival[] | null;
	readonly legs: Leg[] = [];
	/** Which of its levels is being run, from 0. */
	at = 0;
	/** What each level took in the best run before this one, if there is one. */
	private readonly old: readonly number[];

	constructor(series: number, rivals: readonly Rival[] | null) {
		this.series = series;
		this.rivals = rivals;
		this.old = record(seriesBoard(series))?.splits ?? [];
	}

	get levels() {
		return SERIES[this.series].levels;
	}
	/** The level being run, as LEVELS counts them. */
	get index(): number {
		return firstOf(this.series) + this.at;
	}
	get last(): boolean {
		return this.at === this.levels.length - 1;
	}
	/** Through the last exit. */
	get done(): boolean {
		return this.legs.length === this.levels.length;
	}
	/** Milliseconds of the levels that are done. */
	get ms(): number {
		return sum(this.legs.map(l => l.ms));
	}
	get flow(): number {
		return this.legs.at(-1)?.flow ?? 0;
	}
	get splits(): Split[] {
		return this.legs.map(({ ms }, i) => ({ ms, old: this.old[i] ?? 0 }));
	}

	/** Milliseconds the others had taken when they had `count` levels behind them. */
	theirs(count: number): number {
		return sum(this.levels.slice(0, count).map((l, i) => this.rivals?.[i].ms ?? TIMES[l.id]?.echo.ms ?? 0));
	}
}
