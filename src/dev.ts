import type { App } from './game/app.ts';
import { LEVELS } from './levels/index.ts';
import { save, settings } from './game/settings.ts';
import { Vector3 } from './sim/math.ts';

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
	const tools = {
		app,
		settings,
		heard,
		levels: LEVELS.map(l => l.id),
		save,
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
