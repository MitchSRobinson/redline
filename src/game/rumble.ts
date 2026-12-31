import { clamp } from '../sim/math.ts';
import { controls } from '../ui/controls.ts';

/** What a hit feels like: the heavy motor and the light one, 0..1, how many milliseconds, and how many on a phone. */
type Feel = [heavy: number, light: number, pad: number, phone: number];

/** Moves you feel in the hands. A phone has one weak motor that can only be on or off, so it gets the shortest taps. */
const FEELS: Partial<Record<string, Feel>> = {
	jump: [0, 0.12, 30, 8],
	land_hard: [1, 0.6, 220, 30],
	roll: [0.4, 0.5, 130, 12],
	slidejump: [0.15, 0.5, 80, 10],
	walljump: [0.3, 0.6, 70, 10],
	wallrun: [0.05, 0.35, 60, 0],
	vault: [0.1, 0.3, 50, 0],
	mantle: [0.2, 0.2, 80, 0],
	zip: [0.1, 0.5, 90, 10],
	swing: [0.1, 0.4, 80, 10],
	spring: [0.8, 0.3, 130, 12],
	glass: [0.6, 0.9, 120, 15],
	core: [0.3, 0.8, 90, 12],
	death: [1, 0.8, 280, 40],
};

/** Shake what the player holds. `amount` is how hard the runner lands, in metres per second. */
export function rumble(what: string, amount: number) {
	let feel = FEELS[what];
	if (what === 'land') {
		const k = clamp((amount - 3) / 11, 0, 1);
		feel = [0.7 * k, 0.15 + 0.25 * k, 45 + 75 * k, 0];
	}
	if (!feel) return;
	const [strongMagnitude, weakMagnitude, duration, phone] = feel;
	if (controls.device === 'pad') {
		const motors = navigator.getGamepads()[controls.pad]?.vibrationActuator;
		motors?.playEffect('dual-rumble', { duration, strongMagnitude, weakMagnitude }).catch(() => {});
	} else if (controls.device === 'touch' && phone) {
		// not on an iPhone
		navigator.vibrate?.(phone);
	}
}
