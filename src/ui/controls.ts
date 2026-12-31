/** What the player holds, and what its buttons are called. Input keeps `device` up to date; the text on screen follows. */

export type Device = 'keys' | 'pad' | 'touch';
export type Control =
	'run' | 'move' | 'look' | 'jump' | 'slide' | 'line' | 'respawn' | 'restart' | 'pause' | 'ok' | 'board';

const NAMES: Record<Device, Record<Control, string>> = {
	keys: {
		run: 'W',
		move: 'WASD',
		look: 'MOUSE',
		jump: 'SPACE',
		slide: 'SHIFT',
		line: 'Q',
		respawn: 'F',
		restart: 'R',
		pause: 'ESC',
		ok: 'ENTER',
		board: 'TAB',
	},
	pad: {
		run: 'LEFT STICK',
		move: 'LEFT STICK',
		look: 'RIGHT STICK',
		jump: 'A',
		slide: 'B',
		line: 'Y',
		respawn: 'X',
		restart: 'VIEW',
		pause: 'MENU',
		ok: 'A',
		board: 'Y',
	},
	touch: {
		run: 'LEFT THUMB',
		move: 'LEFT THUMB',
		look: 'RIGHT THUMB',
		jump: 'JUMP',
		slide: 'SLIDE',
		line: 'LINE',
		respawn: 'RETRY',
		restart: 'RESTART',
		pause: 'PAUSE',
		ok: 'RUN',
		board: '',
	},
};
const XBOX = { ...NAMES.pad };
/** A PlayStation pad has its own names for the same buttons. */
const PLAYSTATION: typeof XBOX = {
	...XBOX,
	jump: 'CROSS',
	slide: 'CIRCLE',
	line: 'TRIANGLE',
	respawn: 'SQUARE',
	restart: 'CREATE',
	pause: 'OPTIONS',
	ok: 'CROSS',
	board: 'TRIANGLE',
};

const page = document.documentElement.dataset;
const listeners: (() => void)[] = [];
const changed = () => listeners.forEach(tell => tell());

export const controls = {
	device: (page.device ?? 'keys') as Device,
	/** Which of the browser's gamepads is the one in use. */
	pad: -1,

	/** Switch to another device. */
	use(device: Device) {
		if (device === this.device) return;
		this.device = device;
		page.device = device;
		changed();
	},
	/** Be told when the device or one of its names is another. */
	onChange(tell: () => void) {
		listeners.push(tell);
	},
	name(what: Control): string {
		return NAMES[this.device][what];
	},
	/** Fill {jump} {slide} {run} and the rest with what to press, in brackets, which the hint bar draws as key caps. */
	label(text: string): string {
		return text.replace(/\{(\w+)\}/g, (all, what: Control) => {
			const name = NAMES[this.device][what];
			return name ? `[${name}]` : all;
		});
	},
};

/** Use the names on this gamepad's buttons. */
export function namePad(id: string) {
	NAMES.pad = /054c|dualsense|dualshock|playstation/i.test(id) ? PLAYSTATION : XBOX;
	changed();
}

// --- keys are read by where they are, not what they say: on a French keyboard W is labelled Z -----------------------

/** What is printed on the keys that have a name on screen (and Z), by their place on an American keyboard. */
const printed: Record<string, string> = { W: 'W', A: 'A', S: 'S', D: 'D', Q: 'Q', F: 'F', R: 'R', Z: 'Z' };

function rename(letters: Record<string, string>) {
	Object.assign(printed, letters);
	const { W, A, S, D, Q, F, R } = printed;
	Object.assign(NAMES.keys, { run: W, move: W + A + S + D, line: Q, respawn: F, restart: R });
	changed();
}

interface Layout {
	getLayoutMap?(): Promise<Map<string, string>>;
}
const { keyboard } = navigator as { keyboard?: Layout };
keyboard
	?.getLayoutMap?.()
	.then(map => {
		const letters = Object.keys(printed).map(k => [k, map.get('Key' + k)?.toUpperCase() ?? k]);
		rename(Object.fromEntries(letters));
	})
	.catch(() => {});

/** Safari and Firefox do not tell what is printed on the keys, but every key press does. */
export function learnKey(code: string, key: string) {
	if (keyboard?.getLayoutMap || !code.startsWith('Key') || !/^[a-z]$/i.test(key)) return;
	const at = code[3];
	const letter = key.toUpperCase();
	if (!printed[at] || printed[at] === letter) return;
	// one swapped key is enough to know a French keyboard
	if (['WZ', 'ZW', 'AQ', 'QA'].includes(at + letter)) rename({ W: 'Z', Z: 'W', A: 'Q', Q: 'A' });
	else rename({ [at]: letter });
}

/** Text with its [NAMES] as key caps. */
export function caps(text: string): string {
	return text.replace(/\[([^\]]+)\]/g, '<span class="key">$1</span>');
}
