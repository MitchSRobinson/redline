import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
import wire from './wire.ts';
import shatter from './shatter.ts';

/** Frost and low gold. Wires, bars, launches and glass: speed made without touching the ground. */
const series: Series = {
	id: 'air',
	name: 'AIR',
	tagline: 'Let go at the right time.',
	levels: [
		{
			id: 'wire',
			name: 'WIRE',
			tagline: 'Let go at the right time.',
			build: wire,
			// low gold, riding into it, and lilac where it does not reach
			mood: {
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
		},
		{
			id: 'shatter',
			name: 'SHATTER',
			tagline: 'Break them all. Then leave.',
			build: shatter,
			// frost, so the glass glitters
			mood: {
				...day,
				sun: sun(32, 44, '#fbf6f2', 1.65),
				zenith: '#1f4f9c',
				horizon: '#cfe3f4',
				below: '#93afcf',
				haze: '#bcd6ee',
				fill: 0.54,
				density: 0.0019,
			},
		},
	],
};
export default series;
