import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
import walls from './walls.ts';
import ascent from './ascent.ts';

/** Warm light that rakes along the walls. Wall runs, kicks and climbs. */
const series: Series = {
	id: 'walls',
	name: 'WALLS',
	tagline: 'Up is a direction.',
	levels: [
		{
			id: 'walls',
			name: 'WALLS',
			tagline: 'Up is a direction.',
			build: walls,
			// warm light rakes along the walls, under a sky of cream and blue
			mood: {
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
		},
		{
			id: 'ascent',
			name: 'ASCENT',
			tagline: 'Do not look down.',
			build: ascent,
			// thin air, almost space above
			mood: {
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
		},
	],
};
export default series;
