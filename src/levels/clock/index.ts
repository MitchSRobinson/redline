import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
import clock from './clock.ts';

/** Hard noon with the colour burnt out of it. Black things that move, and ground that does not stay. */
const series: Series = {
	id: 'clock',
	name: 'CLOCK',
	tagline: 'Time moves when you move.',
	levels: [
		{
			id: 'clock',
			name: 'CLOCK',
			tagline: 'Time moves when you move.',
			build: clock,
			// hard noon with all colour burnt out of it, so black reads blackest
			mood: {
				...day,
				sun: sun(-128, 50, '#fff8f2', 1.75),
				zenith: '#7f94a8',
				horizon: '#e4e6e8',
				below: '#bfc3c9',
				haze: '#dcdfe3',
				fill: 0.55,
				density: 0.003,
			},
		},
	],
};
export default series;
