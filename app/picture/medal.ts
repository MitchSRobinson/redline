import { medalShape } from '../../src/ui/medals.ts';
import type { Medal } from '../../src/levels/medals.ts';
import { asPicture } from './draw.tsx';

const METAL: Record<Medal, string> = { BRONZE: '#a5623a', SILVER: '#838c96', GOLD: '#c8930c', REDLINE: '#ff0d08' };

/** A medal for a picture, with its colours in it: these come from menu.css everywhere else. */
export function medalPicture(medal: Medal): string {
	const inside = medalShape(medal)
		.replaceAll('class="edge"', `fill="none" stroke="${METAL[medal]}" stroke-width="2.6"`)
		.replaceAll('class="shade"', 'fill="#000" opacity="0.17"');
	return asPicture(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-13 -16 26 32" width="130" height="160" fill="${METAL[medal]}">${inside}</svg>`,
	);
}
