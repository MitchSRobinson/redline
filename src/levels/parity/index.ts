import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
import parity from './parity.ts';

/** Soft and even, pale violet. Every jump swaps which pieces are solid. */
const series: Series = {
	id: 'parity',
	name: 'PARITY',
	tagline: 'Every jump counts.',
	levels: [
		{
			id: 'parity',
			name: 'PARITY',
			tagline: 'Every jump flips the world.',
			build: parity,
			// soft and even, pale violet
			mood: {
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
		},
	],
};
export default series;
