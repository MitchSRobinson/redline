// Draws levels from start to finish, on WebGPU and on WebGL 2: node tools/lib/drawing.mjs [3 8 ...]. tools/check runs
// this. Fails on script errors, on shaders made during play, which stutter, on frames that hand too much to the graphics
// card, and if levels stay in memory. The counts do not depend on how busy the machine is. How it looks is for tools/look.
import { openChrome } from './chrome.mjs';
import { openSite } from './site.mjs';

/** The most a level may take: KB sent and draw calls, per frame. About twice what the dearest level needs. */
const MOST = { kb: 40, calls: 110 };

/** Counts what a page hands to the graphics card, in window.sent. */
const COUNT = `{
	const sent = (window.sent = { bytes: 0, calls: 0, shaders: 0 });
	const watch = (type, names, count) => {
		for (const name of names) {
			const call = type?.prototype[name];
			if (!call) continue;
			type.prototype[name] = function (...a) {
				count(...a);
				return call.apply(this, a);
			};
		}
	};
	const size = (data, count) => (count === undefined ? (data.byteLength ?? data) : count * (data.BYTES_PER_ELEMENT ?? 1));
	const draw = () => sent.calls++;
	const shader = () => sent.shaders++;
	watch(window.GPUQueue, ['writeBuffer'], (to, at, data, from, count) => (sent.bytes += size(data, count)));
	watch(window.GPUDevice, ['createRenderPipeline', 'createRenderPipelineAsync'], shader);
	watch(window.GPURenderPassEncoder, ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect'], draw);
	watch(WebGL2RenderingContext, ['bufferData'], (kind, data, use, from, count) => (sent.bytes += size(data, count)));
	watch(WebGL2RenderingContext, ['bufferSubData'], (kind, at, data, from, count) => (sent.bytes += size(data, count)));
	watch(WebGL2RenderingContext, ['linkProgram'], shader);
	watch(WebGL2RenderingContext, ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'], draw);
}`;

/** In the page: the autopilot plays a level, and it is drawn 10 times a second until the result is shown. */
async function play(level) {
	const { redline, sent } = window;
	const { app } = redline;
	await redline.fly(level, 0.1);
	const { bytes, shaders } = sent;
	let frames = 0;
	let calls = 0;
	for (; app.mode !== 'result' && frames < 600; frames++) {
		const before = sent.calls;
		app.advance(1 / 20);
		app.advance(1 / 20);
		app.stage.render(app.frame.runner);
		calls = Math.max(calls, sent.calls - before);
		if (frames % 10 === 0) await redline.frames(1);
	}
	const kb = Math.round((sent.bytes - bytes) / frames / 1024);
	return { ended: app.mode === 'result', kb, calls, shaders: sent.shaders - shaders };
}

/** In the page: what a level keeps in memory once it is shown. */
async function memory(level) {
	const { redline } = window;
	await redline.fly(level, 0.1);
	// the level before it is thrown away when there is time
	while (redline.isWorking()) await redline.frames(1);
	const { geometries, attributes, uniformBuffers } = redline.app.stage.renderer.info.memory;
	return `${geometries} meshes, ${attributes} attributes, ${uniformBuffers} uniforms`;
}

let failed = false;

/** Draw levels with one renderer. */
async function draw(site, name, query) {
	const problems = [];
	const most = { kb: 0, calls: 0 };
	const page = await openChrome({ width: 640, height: 360 });
	try {
		await page.send('Page.addScriptToEvaluateOnNewDocument', { source: COUNT });
		await page.go(site.url + query);
		await page.until('!!window.redline', 30000, 'the loading page');
		const all = await page.run('redline.levels');
		const asked = process.argv.slice(2);
		const some = all.filter((id, i) => asked.includes(id) || asked.includes(String(i + 1)));
		const levels = some.length ? some : all;
		let before;
		for (const level of levels) {
			before ??= await page.run(`(${memory})('${level}')`);
			const got = await page.run(`(${play})('${level}')`).catch(e => {
				problems.push(`level ${level}: ${brief(e.message)}`);
			});
			if (!got) continue;
			const { ended, kb, calls, shaders } = got;
			console.log(
				`  ${name} level ${level}: ${kb} KB and ${calls} draw calls a frame, ${shaders} shaders made during play`,
			);
			if (!ended) problems.push(`level ${level} never got to its result`);
			if (shaders)
				problems.push(`level ${level} makes shaders during play: have everything in the scene from the start`);
			if (kb > MOST.kb) problems.push(`level ${level} sends ${kb} KB a frame, more than ${MOST.kb}`);
			if (calls > MOST.calls) problems.push(`level ${level} takes ${calls} draw calls, more than ${MOST.calls}`);
			most.kb = Math.max(most.kb, kb);
			most.calls = Math.max(most.calls, calls);
		}
		if (levels.length > 1) {
			const after = await page.run(`(${memory})('${levels[0]}')`);
			if (after !== before)
				problems.push(`levels stay in memory: level ${levels[0]} has ${after}, and had ${before} at first`);
		}
	} catch (e) {
		problems.push(brief(e.message));
	}
	for (const e of new Set(page.log.filter(l => l.startsWith('ERROR')).map(brief))) problems.push(e);
	const result = problems.length ? 'FAIL' : 'ok  ';
	console.log(`DRAWING ${name}    ${result}  at most ${most.kb} KB and ${most.calls} draw calls a frame`);
	for (const p of problems) console.log('    -> ' + p);
	failed ||= problems.length > 0;
	await page.close();
}

/** An error without its stack, or the lines of a shader that say what is wrong with it. */
const brief = e => [e.split('\n')[0], ...(e.match(/^ERROR: \d.*$/gm) ?? [])].join('  ').slice(0, 300);

const site = await openSite();
const limit = setTimeout(() => {
	console.log('DRAWING  FAIL: time limit');
	process.exit(1);
}, 55000);
await Promise.all([draw(site, 'WebGPU', '?dev'), draw(site, 'WebGL ', '?dev&webgl')]);
clearTimeout(limit);
site.close();
process.exit(failed ? 1 : 0);
