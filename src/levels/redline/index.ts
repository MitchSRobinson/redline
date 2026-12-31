import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
import hunted from './hunted.ts';
import redline from './redline.ts';

/** Storm, dusk and night. All of it at once, and faster. */
const series: Series = {
	id: 'redline',
	name: 'REDLINE',
	tagline: 'Everything. Without stopping.',
	levels: [
		{
			id: 'hunted',
			name: 'HUNTED',
			tagline: 'It moves like you.',
			build: hunted,
			// a storm, and no comfort
			mood: {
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
		},
		{
			id: 'redline',
			name: 'REDLINE',
			tagline: 'Everything. Without stopping.',
			build: redline,
			// the last light of the day
			mood: {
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
		},
	],
};
export default series;
