import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
import walls from './walls.ts';
import canyon from './canyon.ts';
import corner from './corner.ts';
import ledge from './ledge.ts';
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
			id: 'canyon',
			name: 'CANYON',
			tagline: 'There is no bottom.',
			build: canyon,
			// late: gold on one wall, blue shade on the other
			mood: {
				...day,
				sun: sun(-24, 27, '#ffdfb4', 1.75),
				zenith: '#4a72b8',
				horizon: '#ecdccb',
				below: '#a3a6bd',
				haze: '#c4c5d4',
				glow: '#ffc98a',
				glowStrength: 0.7,
				fill: 0.56,
				density: 0.003,
			},
		},
		{
			id: 'corner',
			name: 'CORNER',
			tagline: 'Hold on to the wall.',
			build: corner,
			// the sun almost down: every edge has a bright side and a long shadow
			mood: {
				...day,
				sun: sun(-128, 19, '#ffd6a8', 1.8),
				zenith: '#5674b4',
				horizon: '#e9d3c4',
				below: '#a09fb9',
				haze: '#bfbacb',
				glow: '#ffba7c',
				glowStrength: 0.7,
				fill: 0.6,
				density: 0.0028,
			},
		},
		{
			id: 'ledge',
			name: 'LEDGE',
			tagline: 'What goes up.',
			build: ledge,
			// an early morning high above the haze: thin air, and gold only where the sun gets to
			mood: {
				...day,
				sun: sun(-52, 24, '#ffe6c2', 1.8),
				zenith: '#2c5598',
				horizon: '#d6d5df',
				below: '#98a6c6',
				haze: '#b3c4de',
				glow: '#ffd29a',
				glowStrength: 0.55,
				fill: 0.54,
				density: 0.0021,
				cloudDepth: 18,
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
