import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
import chord from './chord.ts';
import odd from './odd.ts';
import parity from './parity.ts';
import slip from './slip.ts';
import stutter from './stutter.ts';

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
		{
			id: 'odd',
			name: 'ODD',
			tagline: 'It is there if you jumped.',
			build: odd,
			// dawn: the sun is just up, and warms one side of everything
			mood: {
				...day,
				sun: sun(-48, 24, '#ffdccb', 1.45),
				zenith: '#6f78b8',
				horizon: '#e6d3e0',
				below: '#a5a4c6',
				haze: '#d2cbe0',
				glow: '#ffc9b4',
				glowStrength: 0.6,
				fill: 0.66,
				density: 0.003,
			},
		},
		{
			id: 'slip',
			name: 'SLIP',
			tagline: 'Not one jump.',
			build: slip,
			// late morning, high haze: the whole way down lies in the open
			mood: {
				...day,
				sun: sun(38, 46, '#fff2ea', 1.4),
				zenith: '#7480c0',
				horizon: '#dcd8ec',
				below: '#aab0d0',
				haze: '#cfcfe6',
				glow: '#ffe0da',
				glowStrength: 0.45,
				fill: 0.68,
				density: 0.0028,
			},
		},
		{
			id: 'stutter',
			name: 'STUTTER',
			tagline: 'Once is not enough.',
			build: stutter,
			// late afternoon under a thin lilac sheet, with rose where the sun is
			mood: {
				...day,
				sun: sun(-118, 28, '#ffe2dc', 1.3),
				zenith: '#625f9e',
				horizon: '#d8c9de',
				below: '#9790b6',
				haze: '#c4bbd6',
				glow: '#ffc8c4',
				glowStrength: 0.5,
				fill: 0.72,
				density: 0.0038,
			},
		},
		{
			id: 'chord',
			name: 'CHORD',
			tagline: 'Floor and wall, played together.',
			build: chord,
			// mist, so that only what matters is near
			mood: {
				...day,
				sun: sun(72, 38, '#f3e6f4', 1.05),
				zenith: '#8583b2',
				horizon: '#cbc8dc',
				below: '#a9a6c2',
				haze: '#c3bfd6',
				glow: '#ead2e6',
				glowStrength: 0.35,
				fill: 0.84,
				density: 0.0068,
			},
		},
	],
};
export default series;
