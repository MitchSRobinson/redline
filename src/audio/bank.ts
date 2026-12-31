// Written by tools/make_audio.py, together with public/audio.

/** Where each sound lies in sounds.m4a: seconds after the click at its start, and how long it is. */
export const BANK = {
	step_0: [0.18, 0.16807],
	step_1: [0.40807, 0.17],
	step_2: [0.63807, 0.17],
	step_3: [0.86807, 0.17],
	step_4: [1.09807, 0.16884],
	step_5: [1.32692, 0.17],
	step_6: [1.55692, 0.17],
	step_7: [1.78692, 0.16957],
	wall_0: [2.01649, 0.1322],
	wall_1: [2.20868, 0.12912],
	wall_2: [2.3978, 0.13501],
	wall_3: [2.59281, 0.13528],
	wall_4: [2.7881, 0.12975],
	wall_5: [2.97785, 0.13104],
	jump: [3.16889, 0.36753],
	walljump: [3.59642, 0.23612],
	land: [3.89254, 0.3],
	land_hard: [4.25254, 0.79971],
	roll: [5.11224, 0.55626],
	vault: [5.7285, 0.33073],
	mantle: [6.11923, 0.409],
	slide_loop: [6.64823, 2],
	wind_loop: [8.82823, 6],
	zip_loop: [15.00823, 2],
	breath_0: [17.12823, 0.43624],
	breath_1: [17.62447, 0.43683],
	room: [18.12129, 0.82032],
	shatter_0: [19.00161, 2.7],
	shatter_1: [21.76161, 1.23857],
	core: [23.06018, 2.6778],
	win: [25.79798, 5.6],
	death: [31.45798, 2.3],
	hit: [33.81798, 2.5],
	spring: [36.37798, 1.59998],
	flip_0: [38.03796, 0.61977],
	flip_1: [38.71773, 0.65109],
	gate: [39.42882, 2.41946],
	slam: [41.90828, 1.8],
	crumble: [43.76828, 0.5],
	ui_move: [44.32828, 0.06993],
	ui_ok: [44.45821, 0.67497],
	checkpoint: [45.19317, 1.44925],
	void_loop: [46.76243, 3],
} as const;

/** Length of each music stem, seconds. All fit into the longest a whole number of times. */
export const STEMS = { pad: 32, bass: 32, drums: 8, arp: 32 } as const;

/** Every stem file starts this many seconds before its loop does. */
export const RUN_ON = 0.15;
