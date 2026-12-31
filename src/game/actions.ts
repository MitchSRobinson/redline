import type { Medal } from '../levels/medals.ts';

/** What menus and input may ask of the game. App implements it. */
export interface Actions {
	play(level: number): void;
	resume(): void;
	pause(): void;
	restart(): void;
	/** Back to the last checkpoint. */
	respawn(): void;
	/** Lay out the echo's path for a moment. */
	showLine(): void;
	toMenu(): void;
	/** Film this level behind the title menu. */
	preview(level: number): void;
	openSettings(): void;
	closeSettings(): void;
	/** Call after changing settings: stores them and applies volume, field of view, detail. */
	settingsChanged(): void;
	toggleFullscreen(): void;
	isFullscreen(): boolean;
	/** Play a sound by name: gain in dB, rate, random variation of the rate. */
	sound(name: string, db?: number, rate?: number, jitter?: number): void;
}

export type Mode = 'loading' | 'menu' | 'settings' | 'play' | 'pause' | 'win' | 'result';

export interface Result {
	level: number;
	/** The official time, milliseconds. */
	ms: number;
	/** The best before this run, or 0. */
	old: number;
	newBest: boolean;
	deaths: number;
	topSpeed: number;
	medal: Medal | null;
}
