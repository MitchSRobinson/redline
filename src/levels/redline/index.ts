import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
import blackout from './blackout.ts';
import gauntlet from './gauntlet.ts';
import hunted from './hunted.ts';
import redline from './redline.ts';
import vertigo from './vertigo.ts';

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
			id: 'vertigo',
			name: 'VERTIGO',
			tagline: 'Narrow is enough.',
			build: vertigo,
			// blue hour above the weather: the storm lies below, and the first lamps are lit
			mood: {
				...day,
				sun: sun(-38, 14, '#cfdcff', 1.25),
				fill: 0.74,
				zenith: '#14244e',
				horizon: '#7488b6',
				below: '#475884',
				haze: '#6c80ac',
				glow: '#ffd2b0',
				glowStrength: 0.55,
				density: 0.0021,
				cloudDepth: 34,
				lights: 0.3,
			},
		},
		{
			id: 'blackout',
			name: 'BLACKOUT',
			tagline: 'Stay in the light.',
			build: blackout,
			// midnight in the rain. The moon is all there is, and what the windows give
			mood: {
				...day,
				sun: sun(-24, 38, '#c9d6ff', 1.3),
				fill: 0.7,
				zenith: '#0d1430',
				horizon: '#3a4870',
				below: '#2b3659',
				haze: '#34416a',
				glow: '#aebcf0',
				glowStrength: 0.35,
				density: 0.0052,
				cloudDepth: 24,
				lights: 0.5,
				rain: true,
				exposure: 1.1,
			},
		},
		{
			id: 'gauntlet',
			name: 'GAUNTLET',
			tagline: 'Down is the only way out.',
			build: gauntlet,
			// the storm again, at dusk, and a strip of clear sky below it to run at
			mood: {
				...day,
				sun: sun(9, 7, '#ffd0a0', 1.5),
				fill: 0.8,
				zenith: '#222a3e',
				horizon: '#8d8795',
				below: '#4a5068',
				haze: '#6f7088',
				glow: '#ffc27a',
				glowStrength: 0.6,
				density: 0.0042,
				cloudDepth: 24,
				lights: 0.24,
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
