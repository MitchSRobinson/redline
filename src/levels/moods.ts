/** The light of a level. Red is the only strong colour in the game, so everything here stays pale. */
export interface Mood {
	/**
	 * azimuth: degrees clockwise from the first direction of the run (0 = sun ahead). elevation: degrees up.
	 * Both are baked into the level's light: after changing them, run tools/bake.
	 */
	sun: { azimuth: number; elevation: number; color: string; strength: number };
	/** Light from straight above, from the horizon, and from the clouds below. */
	zenith: string;
	horizon: string;
	below: string;
	/** How strongly those three light things up: lower makes shadows harder. */
	fill: number;
	/** Colour of distance, and what it warms to toward the sun. */
	haze: string;
	glow: string;
	glowStrength: number;
	/** Haze per metre. */
	density: number;
	/** How far below the lowest roof the clouds lie, metres. Baked into the light as well. */
	cloudDepth: number;
	/** Share of the city's windows with a light on, 0..1. */
	lights: number;
	/** Rain hangs in the air when time stands still. */
	rain?: boolean;
	exposure: number;
}

const day: Mood = {
	sun: { azimuth: 60, elevation: 40, color: '#fff1dc', strength: 1.42 },
	zenith: '#7ea3cf',
	horizon: '#d3dfec',
	below: '#c3ccd8',
	fill: 0.66,
	haze: '#d5e0ec',
	glow: '#ffe6c4',
	glowStrength: 0.45,
	density: 0.0033,
	cloudDepth: 26,
	lights: 0,
	exposure: 1,
};

const sun = (azimuth: number, elevation: number, color = day.sun.color, strength = day.sun.strength) => ({
	azimuth,
	elevation,
	color,
	strength,
});

/** One per level, in the order of LEVELS. */
export const MOODS: readonly Mood[] = [
	// RUN: a clear blue morning
	{
		...day,
		sun: sun(58, 38, '#fff0d8', 1.6),
		zenith: '#3f78c2',
		horizon: '#c2d5ea',
		below: '#a9b9d0',
		haze: '#bcd0e6',
		fill: 0.56,
		density: 0.0024,
	},
	// UNDER: high noon by the sea, a breath of green in the air
	{
		...day,
		sun: sun(142, 52, '#fff4ea', 1.6),
		zenith: '#3d8fb8',
		horizon: '#cfe0e6',
		below: '#a9bfc9',
		haze: '#c4d8e0',
		fill: 0.57,
		density: 0.0026,
	},
	// WALLS: warm light rakes along the walls, under a sky of cream and blue
	{
		...day,
		sun: sun(-62, 34, '#ffead2', 1.7),
		zenith: '#4f7cc0',
		horizon: '#efe3d8',
		below: '#a9b0c4',
		haze: '#c9d1df',
		glow: '#ffd9a0',
		glowStrength: 0.6,
		fill: 0.55,
		density: 0.0026,
	},
	// SHATTER: frost, so the glass glitters
	{
		...day,
		sun: sun(32, 44, '#fbf6f2', 1.65),
		zenith: '#1f4f9c',
		horizon: '#cfe3f4',
		below: '#93afcf',
		haze: '#bcd6ee',
		fill: 0.54,
		density: 0.0019,
	},
	// WIRE: low gold, riding into it, and lilac where it does not reach
	{
		...day,
		sun: sun(14, 21, '#ffe0b2', 1.65),
		zenith: '#5b80c0',
		horizon: '#dccfbf',
		below: '#a19fb4',
		haze: '#bcb8c6',
		glow: '#ffbe6e',
		glowStrength: 0.75,
		fill: 0.6,
		density: 0.0032,
	},
	// PARITY: soft and even, pale violet
	{
		...day,
		sun: sun(105, 62, '#fff0ea', 1.25),
		zenith: '#6a78b4',
		horizon: '#cdd2e4',
		below: '#9ea4c0',
		haze: '#c9cfe0',
		glow: '#ffd9d0',
		glowStrength: 0.4,
		fill: 0.7,
		density: 0.0032,
	},
	// CLOCK: hard noon with all colour burnt out of it, so black reads blackest
	{
		...day,
		sun: sun(-128, 50, '#fff8f2', 1.75),
		zenith: '#7f94a8',
		horizon: '#e4e6e8',
		below: '#bfc3c9',
		haze: '#dcdfe3',
		fill: 0.55,
		density: 0.003,
	},
	// ASCENT: thin air, almost space above
	{
		...day,
		sun: sun(-34, 30, '#fff6e8', 1.75),
		zenith: '#173a7a',
		horizon: '#a9c6e6',
		below: '#8fa8cc',
		haze: '#a4c0e0',
		fill: 0.52,
		density: 0.0017,
		cloudDepth: 14,
	},
	// HUNTED: a storm, and no comfort
	{
		...day,
		sun: sun(165, 48, '#e6ebf0', 0.7),
		fill: 0.95,
		zenith: '#4a525c',
		horizon: '#7f8893',
		below: '#5d6671',
		haze: '#7f8893',
		glow: '#c8d2da',
		glowStrength: 0.3,
		density: 0.011,
		cloudDepth: 30,
		lights: 0.12,
		rain: true,
	},
	// REDLINE: the last light of the day
	{
		...day,
		sun: sun(16, 11, '#ffd9aa', 1.7),
		fill: 0.62,
		zenith: '#232c5e',
		horizon: '#82708f',
		below: '#4d5284',
		haze: '#77739b',
		glow: '#ffce66',
		glowStrength: 0.75,
		density: 0.0032,
		lights: 0.18,
	},
];
