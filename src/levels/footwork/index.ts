import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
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
	],
};
export default series;
