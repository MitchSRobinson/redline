import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
import wire from './wire.ts';
import shatter from './shatter.ts';
import freefall from './freefall.ts';
import launch from './launch.ts';
import swing from './swing.ts';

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
			id: 'swing',
			name: 'SWING',
			tagline: 'The bar knows the way.',
			build: swing,
			// the sun has come up behind the left shoulder, thin and golden, and the frost is still there
			mood: {
				...day,
				sun: sun(-38, 24, '#ffe6c0', 1.65),
				zenith: '#4a78bf',
				horizon: '#e0d8d0',
				below: '#9fa9c4',
				haze: '#c0c4d6',
				glow: '#ffcf8c',
				glowStrength: 0.65,
				fill: 0.57,
				density: 0.0027,
			},
		},
		{
			id: 'launch',
			name: 'LAUNCH',
			tagline: 'Faster is further.',
			build: launch,
			// a cold clear afternoon, the light going yellow from the side
			mood: {
				...day,
				sun: sun(68, 28, '#ffeacb', 1.7),
				zenith: '#2f66b4',
				horizon: '#d6dfe8',
				below: '#99aecb',
				haze: '#bccde2',
				glow: '#ffdca6',
				glowStrength: 0.55,
				fill: 0.55,
				density: 0.0022,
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
		{
			id: 'freefall',
			name: 'FREEFALL',
			tagline: 'Down is the way.',
			build: freefall,
			// the last hour of gold, from high above the clouds, and frost in the shade
			mood: {
				...day,
				sun: sun(38, 16, '#ffd8a0', 1.7),
				zenith: '#33559f',
				horizon: '#e2c8b4',
				below: '#948fb0',
				haze: '#b3abc4',
				glow: '#ffb35e',
				glowStrength: 0.8,
				fill: 0.6,
				density: 0.0028,
			},
		},
	],
};
export default series;
