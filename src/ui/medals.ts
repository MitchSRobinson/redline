import { clock } from '../game/settings.ts';
import { MEDALS, type Goals, type Medal } from '../levels/medals.ts';

/**
 * The medals: the diamond of a core, filled further for each one, so that they are told apart without their colours.
 * REDLINE is the only one that is cut in two, like the logo. Colours are in menu.css.
 */
const WHOLE = 'M0-13.5 10 0 0 13.5-10 0Z';
/** What is filled, and which part of that is in the shade. */
const FILLED: Record<Exclude<Medal, 'REDLINE'>, [string, string]> = {
	BRONZE: ['M8.2 2.5 0 13.5-5.6 5.9Z', 'M0 4.5 8.2 2.5 0 13.5Z'],
	SILVER: ['M6.9-4.2 10 0 0 13.5-10 0Z', 'M0-2.5 6.9-4.2 10 0 0 13.5Z'],
	GOLD: [WHOLE, 'M0-13.5 10 0 0 13.5Z'],
};
/** A little larger than the others, because the cut takes away from it. */
const CUT = `<g transform="scale(1.2) translate(1.7 -.4)"><path d="M-9.1 1.2-10 0 0-13.5 7.8-3Z"/><path class="shade" d="M0-13.5 7.8-3 0-1.1Z"/></g>
	<g transform="scale(1.2) translate(-1.7 .4)"><path d="M9.1-1.2 10 0 0 13.5-7.8 3Z"/><path class="shade" d="M0 1.1 9.1-1.2 10 0 0 13.5Z"/></g>`;

/** What is inside the SVG of a medal, which is 26 by 32 around its middle. */
export function medalShape(medal: Medal | null): string {
	if (!medal) return `<path class="edge" d="${WHOLE}"/>`;
	if (medal === 'REDLINE') return CUT;
	const [filled, shade] = FILLED[medal];
	return `<path class="edge" d="${WHOLE}"/><path d="${filled}"/><path class="shade" d="${shade}"/>`;
}

/** A medal as SVG, or the empty place of one. `named` tells it to those who cannot see it. */
export function medalMark(medal: Medal | null, named = true): string {
	const label = named ? `role="img" aria-label="${medal ?? 'NO MEDAL YET'}"` : 'aria-hidden="true"';
	const kind = medal ? medal.toLowerCase() : 'none';
	return `<svg class="medal ${kind}" viewBox="-13 -16 26 32" ${label}>${medalShape(medal)}</svg>`;
}

/** Most medal times are multiples of 50 ms: then their last digit says nothing. */
export const goalClock = (ms: number) => (ms % 10 ? clock(ms) : clock(ms).slice(0, -1));

/** The times of the four medals. Each stands under a bar, red once it is won. */
export function goalMarks(goals: Goals | null, ms: number): string {
	if (!goals) return '';
	return MEDALS.map(m => {
		const won = ms > 0 && ms <= goals[m];
		return `<span class="goal ${won ? 'won' : ''}">${medalMark(m)}<b>${goalClock(goals[m])}</b>${won ? '<span class="unseen">WON</span>' : ''}</span>`;
	}).join('');
}
