import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
import clock from './clock.ts';
import crumble from './crumble.ts';
import ferry from './ferry.ts';
import press from './press.ts';
import sweep from './sweep.ts';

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
		{
			id: 'press',
			name: 'PRESS',
			tagline: 'Keep the beat.',
			build: press,
			// the sun at its highest, and the hardest shadows of the five: a press throws one before it lands
			mood: {
				...day,
				sun: sun(-62, 60, '#fffaf4', 1.85),
				zenith: '#6f879e',
				horizon: '#dfe3e7',
				below: '#b6bcc4',
				haze: '#d6dbe0',
				fill: 0.5,
				density: 0.0026,
			},
		},
		{
			id: 'sweep',
			name: 'SWEEP',
			tagline: 'Over, under, around.',
			build: sweep,
			// early afternoon, dust in the air
			mood: {
				...day,
				sun: sun(136, 44, '#fff2e0', 1.75),
				zenith: '#8f9ba6',
				horizon: '#ebe6df',
				below: '#c6c3c0',
				haze: '#e0dcd5',
				glow: '#ffe9cc',
				glowStrength: 0.5,
				fill: 0.56,
				density: 0.0038,
			},
		},
		{
			id: 'ferry',
			name: 'FERRY',
			tagline: 'Step on. Step off faster.',
			build: ferry,
			// the haze has come up to the roofs, and they are islands in it
			mood: {
				...day,
				sun: sun(-40, 46, '#fffaf2', 1.6),
				zenith: '#94a6b6',
				horizon: '#e9ecee',
				below: '#ccd0d5',
				haze: '#e0e4e8',
				fill: 0.62,
				density: 0.0042,
				cloudDepth: 17,
			},
		},
		{
			id: 'crumble',
			name: 'CRUMBLE',
			tagline: 'The floor does not wait.',
			build: crumble,
			// a white afternoon: nothing but glare, and the red of the way
			mood: {
				...day,
				sun: sun(-24, 34, '#fffdf8', 1.6),
				zenith: '#adb8c2',
				horizon: '#efefee',
				below: '#cfd1d4',
				haze: '#e7e8e9',
				glow: '#fff4e4',
				glowStrength: 0.65,
				fill: 0.64,
				density: 0.0066,
			},
		},
	],
};
export default series;
