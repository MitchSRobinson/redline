import type { Medal } from '../levels/medals.ts';
import type { Row } from './api.ts';
import type { Standing } from './online.ts';

/** What menus and input may ask of the game. App implements it. */
export interface Actions {
	play(level: number): void;
	/** Run the five levels of a series back to back, on one clock. */
	playSeries(series: number): void;
	/** Run a level, or a series, against someone on its board. */
	race(board: string, row: Row): void;
	resume(): void;
	pause(): void;
	restart(): void;
	/** Back to the last checkpoint. */
	respawn(): void;
	/** Lay out the echo's path for a moment. */
	showLine(): void;
	toMenu(): void;
	/** Another screen is up, or another row is selected: the address follows. */
	moved(): void;
	/** Film this level behind the title menu. */
	preview(level: number): void;
	/** To a page of this site that the game is not on: see places.ts. */
	leave(page: string): void;
	/** With the row of one of these names selected, or the first. */
	openSettings(row?: string | readonly string[]): void;
	closeSettings(): void;
	/** To Google, and back to this screen. If that is not possible right now, this is what to say. */
	signIn(): Promise<string>;
	/** Somebody else plays next. What to say about it. */
	signOut(): Promise<string>;
	/** Call after changing settings: stores them and applies volume, field of view, detail. */
	settingsChanged(): void;
	toggleFullscreen(): void;
	isFullscreen(): boolean;
	/** Play a sound by name: gain in dB, rate, random variation of the rate. */
	sound(name: string, db?: number, rate?: number, jitter?: number): void;
}

export type Mode = 'loading' | 'menu' | 'settings' | 'play' | 'pause' | 'win' | 'result';

/** How a run went. */
export interface Result {
	/** Where it counts: a level's id, or `series:<id>`. */
	board: string;
	/** The level, or the last one of a series run. */
	level: number;
	/** Set for a series run: which series, and what each level took. */
	series: { index: number; splits: Split[] } | null;
	/** The official time, milliseconds. */
	ms: number;
	/** The best before this run, or 0. */
	old: number;
	newBest: boolean;
	deaths: number;
	topSpeed: number;
	medal: Medal | null;
	/** Whom they raced, if they chose someone. */
	rival: { name: string; ms: number } | null;
	/** What it takes to share it: the version of the level, and the tape of each. */
	rev: string;
	tapes: readonly Uint8Array[];
	/** What the server says. It arrives later: App changes it here and calls menu.standingChanged(). */
	standing: Standing;
}

/** One level of a series run. */
export interface Split {
	ms: number;
	/** What it took in the best series run so far, or 0. */
	old: number;
}
