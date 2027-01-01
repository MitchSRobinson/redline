import { day, sun } from '../moods.ts';
import type { Series } from '../series.ts';
import adrift from './adrift.ts';
import helix from './helix.ts';
import thread from './thread.ts';

/** Levels by people who play the game. Each has an idea and a light of its own. */
const series: Series = {
	id: 'fan',
	name: 'FAN LEVELS',
	tagline: 'Made by players.',
	levels: [
		{
			id: 'helix',
			name: 'HELIX',
			tagline: 'Down the drain.',
			build: helix,
			// a high sun, to reach down the tubes
			mood: {
				...day,
				sun: sun(38, 66, '#fff3e2', 1.7),
				zenith: '#3a6fb4',
				horizon: '#cfdcea',
				below: '#b4c0d2',
				haze: '#c6d4e6',
				fill: 0.66,
				density: 0.0022,
			},
		},
		{
			id: 'adrift',
			name: 'ADRIFT',
			tagline: 'There is no floor.',
			build: adrift,
			// nothing but sky, rose at the edges
			mood: {
				...day,
				sun: sun(-48, 32, '#ffe9dc', 1.6),
				zenith: '#4a72bc',
				horizon: '#ecd9dc',
				below: '#b3b4cc',
				haze: '#d0cfde',
				glow: '#ffd0b8',
				glowStrength: 0.6,
				fill: 0.6,
				density: 0.0026,
				cloudDepth: 18,
			},
		},
		{
			id: 'thread',
			name: 'THREAD',
			tagline: 'Never the same wire twice.',
			build: thread,
			// pale and overcast, so the black on the wires stands out from far away
			mood: {
				...day,
				sun: sun(72, 44, '#fff6ec', 1.45),
				zenith: '#7d9fb8',
				horizon: '#dde4e8',
				below: '#b9c3cc',
				haze: '#d3dce3',
				fill: 0.64,
				density: 0.0022,
			},
		},
	],
};
export default series;
