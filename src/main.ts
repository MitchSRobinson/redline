import { get } from './game/get.ts';
import * as cover from './ui/cover.ts';

const asked = new URLSearchParams(location.search);

/** How many parts of the game are here. Each moves the loading line on, up to this far. */
let here = 0;
const PARTS = 6;
const FETCHED = 0.6;

function landed<T>(part: Promise<T>): Promise<T> {
	return part.then(it => {
		cover.progress((++here / PARTS) * FETCHED);
		return it;
	});
}

/** Fetch the game behind the loading page, and get its first level ready to be seen. */
async function start() {
	// asked for before anything else, so that it is here when the code is
	const models = landed(get('models/kit.glb'));
	models.catch(() => {});
	const [{ App }, { Audio }, { Kit }, { Stage }, { loadSettings, settings }] = await Promise.all([
		landed(import('./game/app.ts')),
		landed(import('./audio/audio.ts')),
		landed(import('./view/kit.ts')),
		landed(import('./view/stage.ts')),
		landed(import('./game/settings.ts')),
	]);
	loadSettings();
	const canvas = document.querySelector<HTMLCanvasElement>('#canvas')!;
	const audio = new Audio();
	const lost = () => {
		audio.suspend();
		again();
	};
	// ?webgl shows the fallback for browsers without WebGPU
	const stage = await Stage.open(canvas, asked.has('webgl'), lost);
	const kit = await Kit.read(await models);
	audio.setVolumes(settings.music, settings.sound);
	// the game does not wait for its music
	const heard = audio.load('audio/').catch(() => {});
	const app = new App(stage, kit, audio, document.querySelector<HTMLElement>('#ui')!);
	await app.open(k => cover.progress(FETCHED + k * (1 - FETCHED)));
	stage.renderer.setAnimationLoop(now => app.tick(now));
	if (asked.has('dev')) (await import('./dev.ts')).expose(app, heard);
	await cover.ready(begin => (app.input.onStart = begin));
	void audio.unlock();
	// whoever has never played starts running at once
	if (!settings.finished.length && !settings.allOpen) void app.play(0);
	else app.toMenu();
}

/** The graphics card has let go of the page. A new page gets it back: open one, but not over and over. */
function again() {
	const KEY = 'redline.lost';
	let before = Infinity;
	try {
		before = Number(sessionStorage.getItem(KEY));
		sessionStorage.setItem(KEY, String(Date.now()));
	} catch {
		// nowhere to remember that it was tried, so leave it to the player
	}
	if (Date.now() - before < 60_000) {
		document.exitPointerLock?.();
		cover.fail('THE GRAPHICS CARD STOPPED WORKING. RELOAD TO TRY AGAIN.');
	} else if (document.hidden) {
		document.addEventListener('visibilitychange', () => location.reload(), { once: true });
	} else {
		location.reload();
	}
}

start().catch(error => {
	console.error(error);
	// code that this browser is too old to read, or no graphics card it may use
	const hopeless = error instanceof SyntaxError || !document.createElement('canvas').getContext('webgl2');
	cover.fail(
		hopeless
			? 'THIS BROWSER CANNOT DRAW IN 3D. UPDATE IT, OR TURN ON HARDWARE ACCELERATION.'
			: 'SOMETHING BROKE. RELOAD TO TRY AGAIN.',
	);
});
