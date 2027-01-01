// Does the picture keep moving while you go through the menus? Rests on each series and on the levels of one of them, so
// that their films start, and measures the longest time between two pictures and how soon each film is there:
// node tools/lib/menus.mjs. tools/check runs this. A busy machine adds to single measurements, so only what is slow every
// time counts. Every time is a visit of its own, because much is only made on the first rest of a visit.
//   --phases    what takes the time instead: for each rest, the longest stretch and the sum of each part of the work
//   --webgl     with the fallback renderer, for --phases
import { LEVELS, SERIES, firstOf } from '../../src/levels/index.ts';
import { openChrome, sleep } from './chrome.mjs';
import { openSite } from './site.mjs';

/** Milliseconds between two pictures, which are 17 apart: one may be missing, and not two. */
const LATE = 34;
/** Milliseconds from the moment a film is asked for. It takes 130 to 350, and three times that on a busy machine. */
const SLOW = 1500;
const TRIES = 4;

/** In the page: note the time between pictures, and when films are asked for and start. */
const WATCH = `{
	const { app } = redline;
	const seen = (window.seen = { asked: 0, filmed: 0, gaps: [] });
	for (const [name, what] of [['preview', 'asked'], ['startFilm', 'filmed']]) {
		const act = app[name];
		app[name] = function (...a) {
			seen[what] = performance.now();
			act.apply(this, a);
		};
	}
	let last = performance.now();
	const next = () => {
		const now = performance.now();
		seen.gaps.push(now - last);
		last = now;
		requestAnimationFrame(next);
	};
	next();
}`;

/** The menus, with every series open. */
async function open(site, query) {
	const page = await openChrome();
	const { run, until, tap } = page;
	await page.go(site.url + query);
	await until(`!!window.redline && !!document.querySelector('#cover.ready')`, 30000, 'the loading page');
	await run('redline.save.enabled = false; redline.settings.allOpen = true');
	await tap('Enter');
	await until(`redline.app.menu.el.dataset.at === 'title'`, 8000, 'the title');
	await run('redline.heard');
	await sleep(500);
	await run(WATCH);
	/** Wait for the film of a level. */
	const filmed = level => until(`redline.app.levelIndex === ${level} && !redline.isWorking?.()`, 8000, 'a film');
	return { ...page, filmed };
}

/** Rest on every series but the first, then on each level of the last one. Ends where it began. */
async function wander({ run, tap, filmed }, rest) {
	// starting to watch takes a moment of its own
	await run('redline.frames(20)');
	for (let i = 1; i < SERIES.length; i++) await rest(SERIES[i].name, 'ArrowDown', firstOf(i));
	await tap('Enter');
	const last = firstOf(SERIES.length - 1);
	for (let k = last + 1; k < LEVELS.length; k++) await rest(LEVELS[k].name, 'ArrowDown', k);
	await run('redline.app.menu.here.rows.fill(0)');
	await tap('Escape');
	await run('redline.app.menu.go(redline.app.menu.title, 0)');
	await filmed(0);
}

/** What the levels keep on the graphics card. */
const MEMORY = `(({ geometries, attributes, uniformBuffers }) =>
	[geometries, attributes, uniformBuffers].join())(redline.app.stage.renderer.info.memory)`;

async function check(site, name, query) {
	const problems = [];
	/** The least that any visit took, by what was rested on. */
	const best = new Map();
	const bad = ({ gap, film }) => gap > LATE || film > SLOW;
	let page;
	let tries = 0;
	let late = 0;
	let pictures = 0;
	try {
		for (; !tries || (tries < TRIES && [...best.values()].some(bad)); tries++) {
			await page?.close();
			page = await open(site, query);
			const { run, tap, filmed } = page;
			await wander(page, async (what, key, level) => {
				await run('seen.gaps.length = 0');
				await tap(key);
				await filmed(level);
				await sleep(100);
				const { gaps, film } = await run('({ gaps: seen.gaps, film: seen.filmed - seen.asked })');
				const gap = Math.max(...gaps);
				console.log(
					`  ${name} ${what}: ${gap.toFixed(0)} ms between two pictures, the film after ${film.toFixed(0)} ms`,
				);
				const was = best.get(what) ?? { gap, film };
				best.set(what, { gap: Math.min(gap, was.gap), film: Math.min(film, was.film) });
				late += gaps.filter(g => g > LATE).length;
				pictures += gaps.length;
			});
		}
		for (const [what, { gap, film }] of best) {
			if (gap > LATE) problems.push(`${what} holds up the picture for ${gap.toFixed(0)} ms, every time: see --phases`);
			if (film > SLOW)
				problems.push(`the film of ${what} takes ${film.toFixed(0)} ms to come, every time: see --phases`);
		}
		await moveOn(page, problems);
		await leaveSeries(page, problems);
	} catch (e) {
		problems.push(e.message.split('\n')[0]);
	}
	for (const e of new Set(page?.log.filter(l => l.startsWith('ERROR')))) problems.push(e.slice(0, 300));
	const most = key => Math.max(...[...best.values()].map(b => b[key])).toFixed(0);
	console.log(
		`MENUS ${name}      ${problems.length ? 'FAIL' : 'ok  '}  ${most('gap')} ms between two pictures at most and ${most('film')} ms to a film, in the best of ${tries}; ${late} of ${pictures} pictures came late`,
	);
	for (const p of problems) console.log('    -> ' + p);
	await page?.close();
	return !problems.length;
}

/** Whoever moves on before the film is there leaves nothing behind. */
async function moveOn({ run, tap, filmed }, problems) {
	const before = await run(MEMORY);
	for (let i = 1; i < SERIES.length; i++) {
		await tap('ArrowDown');
		await sleep(60 + i * 45);
	}
	await run('redline.app.menu.go(redline.app.menu.title, 0)');
	await sleep(300);
	await tap('ArrowDown');
	await filmed(firstOf(1));
	await run('redline.app.menu.go(redline.app.menu.title, 0)');
	await filmed(0);
	await run('redline.frames(3)');
	const after = await run(MEMORY);
	if (after !== before) problems.push(`moving on quickly leaves something in memory: ${after}, and it was ${before}`);
}

/** Whoever leaves a series while its next level is on its way is not waiting for it any more. */
async function leaveSeries({ run }, problems) {
	await run(`{
		const real = fetch;
		window.fetch = (url, how) => (String(url).includes('light/') ? new Promise(() => {}) : real(url, how));
	}`);
	await run('redline.app.playSeries(1)');
	await run('redline.app.hop(redline.app.tour)');
	if (!(await run('redline.isRushed()'))) problems.push('nobody hurries to build the next level of a series');
	await run('redline.app.toMenu()');
	if (await run('redline.isRushed()')) problems.push('the menus stutter after leaving a series: it still rushes');
}

// --- what takes the time -----------------------------------------------------------------------------------------

/** The parts of the work, by the functions they happen in. */
const PHASES = {
	light: /^(unpack|halved)$/,
	session: /^(Session|RunnerView)$/,
	pieces: /^(Things|furnish|Panes|Pane|Air|buildBlocks)$/,
	props: /^Props$/,
	city: /^buildCity$/,
	upload: /^(updateTexture|updateAttribute|createAttribute)$/,
	shaders: /^(warm|compileAsync|warmShadow)$/,
	swap: /^(show|dispose)$/,
	film: /^startFilm$/,
	picture: /^tick$/,
};
const phaseOf = name => Object.keys(PHASES).find(p => PHASES[p].test(name.replace(/\$\d+$/, '')));

/** What the main thread did between two marks, from a trace. */
function read(trace) {
	const marks = trace.filter(e => e.name.startsWith('rest ') && /^[RI]$/.test(e.ph)).sort((a, b) => a.ts - b.ts);
	const { pid, tid } = marks[0];
	const phases = new Map();
	const samples = [];
	let at = 0;
	for (const { name, args } of trace.filter(e => e.pid === pid).sort((a, b) => a.ts - b.ts)) {
		if (name === 'Profile') at = args.data.startTime;
		if (name !== 'ProfileChunk') continue;
		const { cpuProfile, timeDeltas } = args.data;
		// the innermost function that belongs to a part decides
		for (const { id, parent, callFrame } of cpuProfile?.nodes ?? [])
			phases.set(id, phaseOf(callFrame.functionName) ?? phases.get(parent));
		cpuProfile?.samples?.forEach((id, i) => samples.push({ at: (at += timeDeltas[i]), phase: phases.get(id) }));
	}
	const tasks = trace.filter(e => e.name === 'RunTask' && e.pid === pid && e.tid === tid && e.dur > 500);
	return marks.slice(0, -1).map((mark, n) => {
		const mine = tasks.filter(t => t.ts >= mark.ts && t.ts < marks[n + 1].ts);
		const parts = Object.fromEntries(Object.keys(PHASES).map(p => [p, { most: 0, sum: 0 }]));
		for (const { ts, dur } of mine) {
			const spent = {};
			samples.forEach((s, i) => {
				if (s.phase && s.at >= ts && s.at < ts + dur)
					spent[s.phase] = (spent[s.phase] ?? 0) + ((samples[i + 1]?.at ?? s.at) - s.at) / 1000;
			});
			for (const p in spent) {
				parts[p].most = Math.max(parts[p].most, spent[p]);
				parts[p].sum += spent[p];
			}
		}
		return { name: mark.name.slice(5), task: Math.max(0, ...mine.map(t => t.dur)) / 1000, parts };
	});
}

async function profile(site, query) {
	const page = await open(site, query);
	const { run, tap } = page;
	const gaps = [];
	const until = await page.trace([
		'blink.user_timing',
		'disabled-by-default-devtools.timeline',
		'disabled-by-default-v8.cpu_profiler',
	]);
	await wander(page, async (what, key, level) => {
		await run(`performance.mark('rest ${what}'); seen.gaps.length = 0`);
		await tap(key);
		await page.filmed(level);
		await sleep(300);
		gaps.push(Math.max(...(await run('seen.gaps'))));
	});
	await run(`performance.mark('rest over')`);
	const cell = text => String(text).padStart(10);
	console.log('longest stretch / sum, ms'.padEnd(26) + ['task', 'gap', ...Object.keys(PHASES)].map(cell).join(''));
	read(await until()).forEach(({ name, task, parts }, i) => {
		const each = Object.values(parts).map(({ most, sum }) => `${most.toFixed(1)}/${sum.toFixed(0)}`);
		console.log(name.padEnd(26) + [task.toFixed(1), gaps[i].toFixed(0), ...each].map(cell).join(''));
	});
	await page.close();
}

const flags = process.argv.slice(2);
const phases = flags.includes('--phases');
const site = await openSite({ readable: phases });
const limit = setTimeout(() => {
	console.log('MENUS  FAIL: time limit');
	process.exit(1);
}, 100000);
let good = true;
if (phases) await profile(site, flags.includes('--webgl') ? '?dev&webgl' : '?dev');
else good = (await Promise.all([check(site, 'WebGPU', '?dev'), check(site, 'WebGL ', '?dev&webgl')])).every(ok => ok);
clearTimeout(limit);
site.close();
process.exit(good ? 0 : 1);
