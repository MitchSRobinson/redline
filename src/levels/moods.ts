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

/** What most moods start from. */
export const day: Mood = {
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

/** Azimuth and elevation in degrees: see Mood. */
export const sun = (azimuth: number, elevation: number, color = day.sun.color, strength = day.sun.strength) => ({
	azimuth,
	elevation,
	color,
	strength,
});
