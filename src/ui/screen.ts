/** One row of a screen. */
export interface Row {
	/** Shown as it is: it may come from the server. */
	name: string;
	/** In front of the name. */
	number?: string;
	/** A medal in front of the name, as HTML. */
	mark?: string;
	/** Shown on the right, as HTML. */
	value?: () => string;
	/** What choosing it does. */
	run?: () => void;
	/** Or, for a setting: step it by d, +1 or -1. */
	change?: (d: number) => void;
	/** Where it is in its range, 0..1, for settings that have one, and how to put it there. */
	share?: () => number;
	put?: (k: number) => void;
	/** Or whether it is on, for a switch. */
	on?: () => boolean;
	/** Or a text to type, in place. */
	field?: Field;
	/** It cannot be chosen. */
	locked?: boolean;
	/** Selecting it already shows something: a finger taps once to see, and once more to choose. */
	shows?: boolean;
	/** It stands apart from the others, and stays where it is when they scroll. */
	foot?: boolean;
	cls?: string;
}

/** A text that is typed in a row. */
export interface Field {
	text: () => string;
	longest: number;
	/** What is typed, made into what may be typed. */
	tidy: (typed: string) => string;
	/** The player is done typing. False if it will not do, and they should go on. */
	put: (text: string) => boolean;
	/** They ended it with Enter, and it will do. */
	done?: () => void;
}

/** What one screen of the menu shows and does. Menu draws the rows and moves through them. */
export interface Screen {
	/** Its class in menu.css, which also says where the panels stand while it is up. */
	readonly name: 'title' | 'series' | 'board' | 'settings' | 'naming' | 'pause' | 'result';
	rows(): Row[];
	/** What stands around the rows, as HTML. Nothing that comes from the server goes in here. */
	head(): string;
	/** The page is new: fill in the rest. */
	built?(page: HTMLElement): void;
	/** Row `i` is selected. `heard` is off when it was not the player who moved. */
	moved?(i: number, heard: boolean): void;
	back(): void;
	/** Left or right, on a row that has nothing to change. */
	aside?(d: number): void;
	/** The key for the board. */
	toBoard?(): void;
	restart?(): void;
	/** The key for that, or whatever else the screen says it does there. */
	respawn?(): void;
	/** Something other than a row was clicked. True if that did something. */
	clicked?(target: Element): boolean;
	update?(dt: number): void;
	/** It is still arriving: nothing can be chosen, and any key or click cuts that short. */
	readonly deaf?: boolean;
	hush?(): void;
}

/** What a screen may ask of the menu around it. */
export interface Around {
	/** Show another screen, with this row selected. */
	go(screen: Screen, sel?: number): void;
	/** The rows of this screen have changed. It is drawn again if it is the one that is up. */
	redraw(screen: Screen, sel?: number): void;
	/** Only the values of the rows have changed. */
	refresh(): void;
	/** The row that is selected. */
	readonly sel: number;
	readonly busy: boolean;
}

/** A level's number, counted from 0, as 01. */
export const two = (i: number) => String(i + 1).padStart(2, '0');

const SNAP = { duration: 260, easing: 'cubic-bezier(.16, 1, .3, 1)' };

/** Let something slide in from the right, because the player has moved on to it. */
export function slideIn(...els: (Element | null)[]) {
	const from = { transform: 'translateX(9vw)', opacity: 0 };
	for (const el of els) el?.animate([from, { transform: 'none', opacity: 1 }], SNAP);
}
