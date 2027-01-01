import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
import drop from './drop.ts';
import fork from './fork.ts';
import hurdle from './hurdle.ts';
import run from './run.ts';
import under from './under.ts';

/** A clear morning. Sprint, vault, slide, roll: speed made on the ground. */
const series: Series = {
	id: 'footwork',
	name: 'FOOTWORK',
	tagline: 'Feet first.',
	levels: [
		{
			id: 'run',
			name: 'RUN',
			tagline: 'Momentum is everything.',
			build: run,
			// a clear blue morning
			mood: {
				...day,
				sun: sun(58, 38, '#fff0d8', 1.6),
				zenith: '#3f78c2',
				horizon: '#c2d5ea',
				below: '#a9b9d0',
				haze: '#bcd0e6',
				fill: 0.56,
				density: 0.0024,
			},
		},
		{
			id: 'hurdle',
			name: 'HURDLE',
			tagline: 'Find the rhythm.',
			build: hurdle,
			// first light, low over the water
			mood: {
				...day,
				sun: sun(-58, 22, '#ffe4c0', 1.65),
				zenith: '#5a86c4',
				horizon: '#f0dccb',
				below: '#b3b9ca',
				haze: '#d3d3dc',
				glow: '#ffd2a0',
				glowStrength: 0.6,
				fill: 0.6,
				density: 0.0028,
			},
		},
		{
			id: 'under',
			name: 'UNDER',
			tagline: 'Low is fast.',
			build: under,
			// high noon by the sea, a breath of green in the air
			mood: {
				...day,
				sun: sun(142, 52, '#fff4ea', 1.6),
				zenith: '#3d8fb8',
				horizon: '#cfe0e6',
				below: '#a9bfc9',
				haze: '#c4d8e0',
				fill: 0.57,
				density: 0.0026,
			},
		},
		{
			id: 'drop',
			name: 'DROP',
			tagline: 'The way is down.',
			build: drop,
			// a high, clean blue, washed by the night
			mood: {
				...day,
				sun: sun(-38, 46, '#fff3e0', 1.65),
				zenith: '#2f6dba',
				horizon: '#bcd6ec',
				below: '#9fb8d4',
				haze: '#b4cee8',
				fill: 0.55,
				density: 0.002,
				cloudDepth: 16,
			},
		},
		{
			id: 'fork',
			name: 'FORK',
			tagline: 'There is always a faster way.',
			build: fork,
			// sea mist, with the sun coming through
			mood: {
				...day,
				sun: sun(48, 30, '#fff0d4', 1.5),
				zenith: '#4f8fbd',
				horizon: '#cbdde2',
				below: '#a6bcc6',
				haze: '#b9cfd7',
				glow: '#ffe2b4',
				glowStrength: 0.5,
				fill: 0.56,
				density: 0.0036,
			},
		},
	],
};
export default series;
