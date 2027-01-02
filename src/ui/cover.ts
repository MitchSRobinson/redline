/**
 * The loading page. Its markup is in cover.html and its style in cover.css, which app/(game)/ puts into the page itself, so
 * that it is there before any of the game is.
 */
import { controls } from './controls.ts';

/** The timer that has moved the line until now, and 0 from here on: see app/(game)/early.ts. */
declare let creeping: number;

const cover = document.getElementById('cover')!;
const game = document.getElementById('ui')!;
const state = document.getElementById('state')!;
const start = document.getElementById('run') as HTMLButtonElement;
const startFull = document.getElementById('full') as HTMLButtonElement;
const reload = document.getElementById('reload') as HTMLButtonElement;

if (!document.fullscreenEnabled) startFull.hidden = true;
// Tab must not reach the menu behind this page
game.inert = true;

function names() {
	const { device } = controls;
	const [w, a, s, d] = controls.name('move');
	const move = device === 'keys' ? [w, a, s, d] : [controls.name('move')];
	const keys = [move, [controls.name('look')], [controls.name('jump')], [controls.name('slide')]];
	cover.querySelectorAll('.keys dt').forEach((dt, i) => {
		dt.innerHTML = keys[i].map(k => `<span class="key">${k}</span>`).join(' ');
	});
}
controls.onChange(names);

/** How much of the game is here, and how much the page shows, 0..1. */
let here = 0;
let shown = Number(cover.style.getPropertyValue('--k'));
clearInterval(creeping);
creeping = 0;
// a file of the page was missing, but this one is here, and it is the one that starts the game
cover.classList.remove('failed');
// the line never stands still, or a slow download looks like a broken page: it creeps a little ahead of what is here
const creep = setInterval(() => draw(shown + (Math.min(here + 0.1, 0.99) - shown) * 0.025), 100);

/** It draws the red line down the page. */
function draw(k: number) {
	// the page has already said that a file cannot be read
	if (cover.classList.contains('failed')) return;
	shown = Math.max(shown, k);
	cover.style.setProperty('--k', shown.toFixed(3));
	state.textContent = String(Math.floor(shown * 100));
}

export function progress(k: number) {
	here = k;
	draw(k);
}

/** They have been here a moment ago, and their game is as they left it. */
export const goOn = () => void (start.textContent = 'GO ON');

/**
 * Offer to start. Resolves with the click, tap or key that did it, while the browser still allows what needs one:
 * sound, the mouse and fullscreen. `offer` is handed the same start, for whoever hears of a gamepad's buttons.
 */
export function ready(offer?: (start: () => void) => void): Promise<void> {
	clearInterval(creep);
	progress(1);
	cover.classList.add('ready');
	start.focus({ preventScroll: true });
	return new Promise(resolve => {
		const run = (full: boolean) => {
			removeEventListener('keydown', key, true);
			if (full) fullscreen();
			cover.classList.add('gone');
			setTimeout(() => cover.remove(), 600);
			game.inert = false;
			resolve();
		};
		const key = (e: KeyboardEvent) => {
			if (!confirms(e)) return;
			run(document.activeElement === startFull);
		};
		addEventListener('keydown', key, true);
		// a phone has no room for the browser's own bars
		start.onclick = () => run(document.documentElement.dataset.device === 'touch');
		startFull.onclick = () => run(true);
		offer?.(() => run(false));
	});
}

/** Say why the game cannot start, or go on. An installed game has no reload button of its own, so here is one. */
export function fail(why: string) {
	clearInterval(creep);
	cover.classList.remove('gone', 'ready');
	cover.classList.add('failed');
	document.body.append(cover);
	game.inert = true;
	state.setAttribute('role', 'alert');
	state.textContent = why;
	reload.focus({ preventScroll: true });
	addEventListener('keydown', e => confirms(e) && location.reload(), true);
}

/** Enter or Space. It must not also press the button, or reach the menu underneath. */
function confirms(e: KeyboardEvent): boolean {
	if (e.repeat || (e.code !== 'Enter' && e.code !== 'NumpadEnter' && e.code !== 'Space')) return false;
	e.preventDefault();
	e.stopImmediatePropagation();
	return true;
}

function fullscreen() {
	if (!document.fullscreenEnabled) return;
	document.documentElement
		.requestFullscreen({ navigationUI: 'hide' })
		.then(() => (screen.orientation as { lock?(to: string): Promise<void> }).lock?.('landscape'))
		.catch(() => {});
}
