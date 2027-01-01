import type { App, Pilot } from './game/app.ts';
import { LEVELS, SERIES } from './levels/index.ts';
import { runOf } from './game/places.ts';
import { save, settings } from './game/settings.ts';
import { isRushed, isWorking } from './game/work.ts';
import { autoplay } from './sim/autoplay.ts';
import { silent } from './sim/host.ts';
import { Vector3 } from './sim/math.ts';
import { Session } from './sim/session.ts';
import { TapeReader } from './sim/tape.ts';
import { playSeries } from './sim/verify.ts';

/** The autopilot's tapes of some levels, each starting with the flow left from the one before, maybe with falls. */
function record(levels: readonly (typeof LEVELS)[number][], falls = false) {
	let flow = 0;
	return levels.map(info => {
		const session = new Session(info, silent, { flow });
		const { won, tape } = autoplay(info, falls, session);
		if (!won) throw new Error(`the autopilot does not get through ${info.id} with flow ${flow}`);
		flow = session.flowLeft;
		return tape;
	});
}

/** Does what is on a tape, in place of the player. */
function follow(session: Session, tape: Uint8Array): Pilot {
	const reader = new TapeReader(tape);
	return {
		tick() {
			const { level } = session;
			if (level.over || level.down > 0) return;
			if (reader.givesUp()) session.giveUp();
			else reader.play(level.player);
		},
	};
}

/**
 * Handles for tools/look and tools/check, on pages opened with ?dev: window.redline. Nothing here is part of the game.
 */
export function expose(app: App, heard: Promise<void>) {
	const { stage } = app;
	const frames = (n: number) =>
		new Promise<void>(done => {
			const next = () => (n-- > 0 ? requestAnimationFrame(next) : done());
			next();
		});
	/** Have the autopilot's tapes of these levels played, as fast as the machine can. `start` chooses them in the game. */
	const through = async (
		levels: readonly (typeof LEVELS)[number][],
		start: () => Promise<void>,
		falls = false,
		stop: (game: App) => boolean = () => false,
	): Promise<number> => {
		const tapes = record(levels, falls);
		stage.renderer.setAnimationLoop(null);
		app.autopilot = false;
		app.hire = session => follow(session, tapes[app.tour?.at ?? 0]);
		await start();
		while (app.mode !== 'result') {
			app.advance(1 / 60);
			// the next level of a series is built meanwhile
			if (app.mode === 'win') await frames(1);
			if (stop(app)) break;
		}
		app.hire = null;
		if (app.mode === 'result') tools.roll();
		else tools.draw();
		return playSeries(levels, tapes)!.ms;
	};
	const tools = {
		app,
		settings,
		heard,
		levels: LEVELS.map(l => l.id),
		save,
		isWorking,
		isRushed,
		/** Let the autopilot run a level, by id or by number from 1, to a moment, and hold the picture there. */
		async fly(which: number | string, seconds: number, from?: [number, number, number], to?: [number, number, number]) {
			save.enabled = false;
			const level = typeof which === 'number' ? which : LEVELS.findIndex(l => l.id === which) + 1;
			stage.renderer.setAnimationLoop(null);
			if (app.levelIndex !== level - 1 || !app.autopilot || app.session.level.time > seconds || app.mode !== 'play') {
				app.autopilot = true;
				await app.play(level - 1);
			}
			while (app.session.level.time < seconds && app.mode === 'play') app.advance(1 / 60);
			tools.draw(from, to);
			await frames(2);
			return app.session.level.time;
		},
		/**
		 * Run a level, by id, or 'series:<id>' through the game itself, as a player would: what the autopilot did is played
		 * from its tapes, as fast as the machine can, and the run counts. Unlike fly(), it is kept and sent if
		 * save.enabled. `stop` holds the picture at a moment on the way. Returns the official time that the tapes should give.
		 */
		async replay(board: string, stop?: (game: App) => boolean): Promise<number> {
			const { series, level } = runOf(board)!;
			const levels = level === undefined ? SERIES[series!].levels : [LEVELS[level]];
			return through(levels, () => (level === undefined ? app.playSeries(series!) : app.play(level)), false, stop);
		},
		/** The same for what is being run now, from its start, against the same runner. `falls`: one at each checkpoint. */
		async again(falls = false, stop?: (game: App) => boolean): Promise<number> {
			const { tour, levelIndex } = app;
			const start = async () => {
				app.restart();
				do await frames(2);
				while (app.mode !== 'play');
			};
			return through(tour?.levels ?? [LEVELS[levelIndex]], start, falls, stop);
		},
		/** Draw one frame, from the runner's eyes or from a place given relative to the runner. */
		draw(from?: [number, number, number], to: [number, number, number] = [0, 1, 0]) {
			const { runner } = app.frame;
			if (from) {
				stage.camera.position.copy(runner).add(new Vector3(...from));
				stage.camera.lookAt(new Vector3(...to).add(runner));
			}
			stage.render(runner);
		},
		/** Milliseconds a frame costs, with the autopilot running: on the processor, and until the graphics card is done. */
		async bench(count = 120) {
			const { device } = stage.renderer.backend as unknown as { device?: GPUDevice };
			const finished = async () => {
				if (device) await device.queue.onSubmittedWorkDone();
				else {
					// finish() does not wait in Chrome, but reading a pixel does
					const gl = (stage.renderer.domElement as HTMLCanvasElement).getContext('webgl2')!;
					gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
				}
			};
			stage.renderer.setAnimationLoop(null);
			await finished();
			const began = performance.now();
			let busy = 0;
			let drawCalls = 0;
			let triangles = 0;
			for (let i = 0; i < count; i++) {
				const t = performance.now();
				app.advance(1 / 120);
				stage.renderer.info.reset(); // so that it holds one frame
				stage.render(app.frame.runner);
				busy += performance.now() - t;
				({ drawCalls, triangles } = stage.renderer.info.render);
				if (i % 4 === 3) await finished();
			}
			await finished();
			return { cpu: busy / count, all: (performance.now() - began) / count, drawCalls, triangles };
		},
		/** Share of the picture that changes within half a second, 0..1, leaving out the runner's own body and breath. */
		async stillness() {
			const canvas = document.createElement('canvas');
			canvas.width = 320;
			canvas.height = 180;
			const context = canvas.getContext('2d', { willReadFrequently: true })!;
			const at = stage.camera.position.clone();
			const facing = stage.camera.quaternion.clone();
			const grab = async () => {
				await frames(1);
				app.view.object.visible = false;
				stage.camera.position.copy(at);
				stage.camera.quaternion.copy(facing);
				stage.render(app.frame.runner);
				context.drawImage(stage.renderer.domElement as HTMLCanvasElement, 0, 0, 320, 180);
				app.view.object.visible = true;
				return context.getImageData(0, 0, 320, 180).data;
			};
			const before = await grab();
			await new Promise(done => setTimeout(done, 500));
			const after = await grab();
			let changed = 0;
			for (let i = 0; i < after.length; i += 4) if (Math.abs(after[i + 1] - before[i + 1]) > 10) changed++;
			return changed / (320 * 180);
		},
		hideCover() {
			document.getElementById('cover')?.remove();
			document.getElementById('ui')!.inert = false;
		},
		/** Go on in real time. */
		roll() {
			stage.renderer.setAnimationLoop(now => app.tick(now));
		},
		frames,
	};
	Object.assign(window, { redline: tools });
}
