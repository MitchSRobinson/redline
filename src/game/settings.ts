import { LEVELS } from '../levels/index.ts';

export const GHOSTS = ['auto', 'best', 'echo', 'red', 'record', 'off'] as const;
export type Ghost = (typeof GHOSTS)[number];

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
	/** Whom to race: auto is the nearest faster one. */
	ghost: 'auto' as Ghost,
	/** Send best runs to the boards. */
	online: true,
	/** On the boards. '' goes by the runner's id. */
	name: '',
	/** auto lowers the resolution when frames come late. */
	detail: 'auto' as 'auto' | 'high' | 'low',
	/** Every level is open, whatever has been finished. */
	allOpen: false,
	/** Ids of levels that were open in the first version, which opened them one by one. Their series stay open. */
	opened: [] as string[],
	/** Ids of the levels that have been finished. */
	finished: [] as string[],
};

/** Those that belong to the player and not to the device: an account takes them along. */
export const PERSONAL = ['sens', 'padSens', 'invert', 'fov', 'music', 'sound', 'bob', 'roll', 'ghost'] as const;
export type Personal = Partial<Pick<typeof settings, (typeof PERSONAL)[number]>>;

const KEY = 'redline';

/** Off while a script drives the game, to keep it out of the player's save. */
export const save = { enabled: true };

export function loadSettings() {
	// another tab has written
	addEventListener('storage', catchUp);
	// who asks the system for less motion gets a calmer camera, unless they choose otherwise here
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
		settings.bob = 0;
		settings.roll = false;
	}
	try {
		const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
		for (const k of Object.keys(settings)) {
			const mine = settings as Record<string, unknown>;
			if (typeof kept[k] === typeof mine[k] && Array.isArray(kept[k]) === Array.isArray(mine[k]) && kept[k] !== null)
				mine[k] = kept[k];
		}
		settings.finished = known([...settings.finished, ...fromBefore(kept)]);
		const unlocked = Number(kept.unlocked) || 0;
		if (unlocked >= FIRST_TEN.length) settings.allOpen = true;
		settings.opened = known([...settings.opened, ...FIRST_TEN.slice(0, unlocked)]);
		agreed = { online: settings.online, name: settings.name };
		// the first version only had the echo, and a switch for it
		if (kept.echo === false && !('ghost' in kept)) settings.ghost = 'off';
		if (!GHOSTS.includes(settings.ghost)) settings.ghost = 'auto';
	} catch {
		// a private window or a damaged save: start fresh
	}
}

/** Ids that are levels, each once. */
const known = (ids: readonly unknown[]) => LEVELS.map(l => l.id).filter(id => ids.includes(id));

/**
 * The first version had ten levels, known by number, and kept `best` seconds for each. Those times cannot be proven, and
 * the clock has changed since, so only what was finished carries over.
 */
const FIRST_TEN = ['run', 'under', 'walls', 'shatter', 'wire', 'parity', 'clock', 'ascent', 'hunted', 'redline'];
function fromBefore(kept: Record<string, unknown>): string[] {
	const { best } = kept;
	return typeof best === 'object' && best ? FIRST_TEN.filter((_, i) => i in best) : [];
}

/** What the save said when this tab last read or wrote it. Where the settings still say the same, another tab decides. */
let agreed = { online: settings.online, name: settings.name };

/** Another tab may have come further since this one read the save, or have turned the boards off. */
export function catchUp() {
	if (!save.enabled) return;
	try {
		const kept = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<typeof settings>;
		settings.finished = known([...settings.finished, ...(Array.isArray(kept.finished) ? kept.finished : [])]);
		const { online, name } = kept;
		if (typeof online === 'boolean' && settings.online === agreed.online) agreed.online = settings.online = online;
		if (typeof name === 'string' && settings.name === agreed.name) agreed.name = settings.name = name;
	} catch {
		// nothing there, or damaged
	}
}

export function storeSettings() {
	if (!save.enabled) return;
	catchUp();
	try {
		localStorage.setItem(KEY, JSON.stringify(settings));
		agreed = { online: settings.online, name: settings.name };
	} catch {
		// nowhere to keep it; the game still plays
	}
}

/** Milliseconds as 0:07.258. Cut off, never rounded up: a time is not better or worse than it says. */
export function clock(ms: number): string {
	const t = Math.floor(ms + 1e-6);
	const s = Math.floor(t / 1000);
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${String(t % 1000).padStart(3, '0')}`;
}

/** The difference between two times, in milliseconds, as +0.123 or -0.123. */
export const gap = (ms: number) => `${ms > 0 ? '+' : ms < 0 ? '-' : ''}${(Math.abs(ms) / 1000).toFixed(3)}`;
