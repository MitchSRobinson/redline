import { LEVELS } from '../levels/index.ts';

/** The player's settings and progress, kept in the browser. */
export const settings = {
	/** Radians of turn per pixel of mouse movement. */
	sens: 0.0022,
	/** How fast the pad's stick turns the view, against normal. */
	padSens: 1,
	/** Pushing the pad's stick or the mouse up looks down. */
	invert: false,
	/** Vertical field of view, degrees. */
	fov: 72,
	music: 0.8,
	sound: 1,
	/** 0 none .. 1.5 */
	bob: 1,
	roll: true,
	echo: true,
	/** auto lowers the resolution when frames come late. */
	detail: 'auto' as 'auto' | 'high' | 'low',
	/** How many levels are open. */
	unlocked: 1,
	/** Best time per level, seconds, by index. */
	best: {} as Record<number, number>,
};

const KEY = 'redline';

/** Off while a script drives the game, to keep it out of the player's save. */
export const save = { enabled: true };

export function loadSettings() {
	// who asks the system for less motion gets a calmer camera, unless they choose otherwise here
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
		settings.bob = 0;
		settings.roll = false;
	}
	try {
		const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
		for (const k of Object.keys(settings)) {
			const mine = settings as Record<string, unknown>;
			if (typeof kept[k] === typeof mine[k] && kept[k] !== null) mine[k] = kept[k];
		}
	} catch {
		// a private window or a damaged save: start fresh
	}
	settings.unlocked = Math.min(LEVELS.length, Math.max(1, Math.floor(settings.unlocked)));
}

/** Another tab may have come further since this one read the save. */
function catchUp() {
	try {
		const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<typeof settings>;
		settings.unlocked = Math.max(settings.unlocked, Math.min(LEVELS.length, Number(kept.unlocked) || 1));
		for (const [i, time] of Object.entries(kept.best ?? {}))
			if (time < (settings.best[+i] ?? Infinity)) settings.best[+i] = time;
	} catch {
		// nothing there, or damaged
	}
}

export function storeSettings() {
	if (!save.enabled) return;
	catchUp();
	try {
		localStorage.setItem(KEY, JSON.stringify(settings));
	} catch {
		// nowhere to keep it; the game still plays
	}
}

/** Seconds as 0:07.25 */
export const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
