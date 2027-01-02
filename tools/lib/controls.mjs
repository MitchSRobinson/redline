// Drives the real game with real key, mouse and touch events and a pretend gamepad: ten players, each in a browser
// of their own, two at a time, and one who has trouble getting the game at all. tools/check runs this. Mouse look is only
// checked for turning at all; how it feels needs a person.
// The machine may be busy, so wait for what should happen, not for a time.
import { openChrome, sleep } from './chrome.mjs';
import { shared, unseen } from './shared.ts';
import { openSite } from './site.ts';
import { PLACES, pathOf, titleOf } from '../../src/game/places.ts';
import { LEVELS } from '../../src/levels/index.ts';

const HUNTED = LEVELS.findIndex(l => l.id === 'hunted');

let passed = 0;
let failed = 0;
function ok(yes, what) {
	if (yes) passed++;
	else failed++;
	console.log((yes ? '  pass  ' : '  FAIL  ') + what);
}

/**
 * Stands in for a gamepad: window.pad.axes and window.pad.press(i, down). In front of it are pedals, which rest at -1.
 * Nobody knows what their axes mean, so they must not steer.
 */
const PRETEND_PAD = `{
	const make = (index, mapping, axes) => ({
		index, id: 'pretend', connected: true, mapping, axes, timestamp: 0,
		buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
	});
	const all = [make(0, '', [-1, -1, -1, -1]), make(1, 'standard', [0, 0, 0, 0])];
	navigator.getGamepads = () => (window.padOn ? all : []);
	window.plug = on => {
		window.padOn = on;
		dispatchEvent(Object.assign(new Event(on ? 'gamepadconnected' : 'gamepaddisconnected'), { gamepad: all[1] }));
	};
	const { axes, buttons } = all[1];
	window.pad = { axes, press: (i, down) => Object.assign(buttons[i], { pressed: down, value: down ? 1 : 0 }) };
}`;

/** A bad connection: the first level's run and its light arrive only when asked for a second time. */
const BAD_CONNECTION = `{
	const { fetch } = window;
	const asked = new Set();
	window.fetch = async (url, options) => {
		if (!/(ghosts|light)\\/run\\./.test(url) || asked.has(url)) return fetch(url, options);
		asked.add(url);
		return new Response('', { status: 503 });
	};
}`;

/** Safari and Firefox do not tell what is printed on the keys. */
const UNKNOWN_KEYS = 'delete Keyboard.prototype.getLayoutMap;';

/**
 * Opens the game as far as its loading page, and adds what looks inside it. `before` runs before the page does, and `path`
 * is the address inside the game, without its first stroke.
 */
async function openGame(site, { before = '', path = '', ...options }) {
	const page = await openChrome(options);
	const { run, until } = page;
	await page.send('Page.addScriptToEvaluateOnNewDocument', { source: PRETEND_PAD + before });
	const loaded = async () => {
		await until(`!!window.redline && !!document.querySelector('#cover.ready')`, 30000, 'the loading page');
		await run('redline.save.enabled = false');
	};
	await page.go(`${site.url}${path}?dev`);
	await loaded();
	const app = expression => run(`redline.app.${expression}`);
	// `player` and `level` in an expression to wait for are the ones being played
	const became = (expression, ms = 4000) =>
		until(`(({ level, level: { player } }) => ${expression})(redline.app.session)`, ms).then(
			() => true,
			() => false,
		);
	// keys follow the game from the next frame on
	const is = mode => `redline.app.mode === '${mode}' && document.documentElement.dataset.mode === '${mode}'`;
	return {
		...page,
		loaded,
		app,
		became,
		player: expression => app('session.level.player.' + expression),
		inMode: (mode, ms) => became(is(mode), ms),
		playing: number => became(`redline.app.levelIndex === ${number - 1} && ${is('play')}`, 8000),
		runsAgain: () => became(`${is('play')} && !level.over`),
		openLevels: () => run('redline.settings.allOpen = true'),
		started: mode => became(`!document.querySelector('#cover:not(.gone)') && ${is(mode)}`),
		selected: () => run(`document.querySelector('.row.on .name')?.textContent`),
		/** Through the exit, from wherever the runner is. */
		finish: () => run('(level => level.finish(level.exit.pos, 0))(redline.app.session.level)'),
		noErrors(who) {
			const errors = page.log.filter(l => l.startsWith('ERROR'));
			ok(!errors.length, `no script errors with ${who}` + errors.map(e => '\n    -> ' + e.slice(0, 300)).join(''));
		},
	};
}

/** Running, from the first visit on. */
async function keys(site) {
	const page = await openGame(site, { width: 960, height: 540, before: UNKNOWN_KEYS });
	const { run, tap, key, app, player, inMode, became, started } = page;
	for (const type of ['keyDown', 'keyUp'])
		await page.send('Input.dispatchKeyEvent', { type, code: 'KeyW', key: 'z', windowsVirtualKeyCode: 90 });
	const names = await run(`document.querySelector('#cover dt').textContent.replaceAll(' ', '')`);
	ok(names === 'ZQSD', `one key tells that this is a French keyboard (it says ${names})`);
	await tap('Enter');
	ok(await started('play'), 'whoever has never played starts running at once');
	ok(await became(`location.pathname === '/play/run' && history.state.depth === 2`), 'with the menus behind them');
	await sleep(300);
	ok((await app('session.level.time')) === 0, 'the clock waits for the first step');
	const now = () => run('[redline.app.session.level.clock.time, performance.now() / 1000]');
	const [w0, t0] = await now();
	await sleep(400);
	const [w1, t1] = await now();
	const pace = (w1 - w0) / (t1 - t0);
	ok(pace < 0.12, `the world is frozen while you stand still (it runs at ${(pace * 100).toFixed(0)} %)`);
	const moved = await run('redline.stillness()');
	ok(moved < 0.01, `and so is everything drawn of it (${(moved * 100).toFixed(2)} % of pixels)`);

	await key('KeyW', true);
	ok(await became('player.pos.z < -4 && player.speed > 8.3'), 'W runs');
	await key('Space', true);
	ok(await became('player.state === 1 && player.pos.y > 0.3'), 'space jumps');
	await key('Space', false);
	await became('player.state === 0');
	for (const [code, name] of [
		['ShiftLeft', 'shift'],
		['KeyC', 'C'],
	]) {
		await became('player.speed > 6');
		await key(code, true);
		ok(await became('player.state === 2'), `${name} slides`);
		await key(code, false);
		await tap('KeyR');
	}
	await became('player.speed > 6');
	await key('KeyW', false);
	await became('player.speed < 0.1');
	const yaw = await player('yaw');
	await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 400, y: 250 });
	await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 520, y: 250 });
	ok(await became(`Math.abs(player.yaw - ${yaw}) > 0.05`), 'the mouse turns the view');
	const before = await player('yaw');
	await run(
		`for (const movementX of [2, 180, 330, 260, 60]) dispatchEvent(new MouseEvent('mousemove', { movementX }))`,
	);
	const turned = (before - (await player('yaw'))) / (await run('redline.settings.sens'));
	ok(Math.abs(turned - 832) < 1, `a quick flick of the wrist turns all the way (${turned.toFixed(0)} of 832)`);
	for (const code of ['KeyQ', 'KeyE']) {
		await run('redline.app.line.clear()');
		await tap(code);
		ok(await app('line.object.visible'), `${code.at(-1)} shows the line`);
	}
	await tap('Escape');
	ok(await inMode('pause'), 'esc pauses');
	const p0 = await player('pos.toArray().join()');
	await sleep(200);
	ok((await player('pos.toArray().join()')) === p0, 'a paused world holds');
	await tap('KeyP');
	ok(await inMode('play'), 'P resumes');
	const d0 = await app('session.level.deaths');
	await Promise.all([tap('KeyF'), tap('Escape')]); // at once, or on a slow machine you are back before the second
	ok(await inMode('pause'), 'esc pauses right after a fall');
	await tap('KeyF');
	await inMode('play');
	const back = await became('player.state === 0 && player.pos.distanceTo(level.spawn.pos) < 1');
	await sleep(500);
	ok(back && (await app('session.level.deaths')) === d0 + 1, 'F returns to the checkpoint, and counts once');
	await run(
		`(level => level.player.pos.copy(level.things.find(t => t.kind === 'check').pos))(redline.app.session.level)`,
	);
	ok(await became(`/^[-+]\\d/.test(document.querySelector('.gap').textContent)`), 'a checkpoint shows the gap');
	for (const n of [2, 3]) {
		await tap('KeyF');
		await became(`level.deaths === ${d0 + n} && player.state === 0`);
		// whoever has only just stood up has nothing to give up yet
		await run('redline.frames(3)');
	}
	const hint = await run(`document.querySelector('.hint').textContent`);
	ok(hint.includes('SHOWS THE WAY'), 'after two falls it says what helps');
	await tap('KeyR');
	ok(await became('level.time === 0 && level.deaths === 0'), 'R starts over, clean');
	await run('redline.app.hitstop(0.06, 0.15)');
	await sleep(30);
	await tap('Escape');
	await sleep(250);
	await tap('Escape');
	await inMode('play');
	ok((await app('slow')) === 1, 'pausing during a hit-stop leaves no slow motion behind');
	await run('document.exitPointerLock()');
	ok(await inMode('pause'), 'losing the mouse pauses');
	page.noErrors('keys');
	await page.close();
}

/** A server with a board, one runner of which has thought of something, and names it does not like. */
const PRETEND_SERVER = `{
	const { fetch } = window;
	const rows = ['NOVA', '<img src=x onerror=hacked()>', 'SLOW'].map((name, i) => (
		{ id: 'r' + i, name, ms: 11000 + i * 700, tape: i < 2, splits: [5000, 6000] }));
	window.fetch = async (url, options) => {
		const [, what] = String(url).match(/api\\/(\\w+)/) ?? [];
		if (!what) return fetch(url, options);
		(window.asked ??= []).push(what);
		const { name } = options?.body ? JSON.parse(options.body) : {};
		const says = { board: { total: 40, rows }, rank: { rank: 0 }, name: name === 'BAD' ? { error: 'name' } : { name }, forget: {} };
		return Response.json(says[what] ?? { error: 'off' });
	};
	window.hacked = () => (window.wasHacked = true);
}`;

/** From menu to level, through the exit and back. */
async function menus(site) {
	const page = await openGame(site, { width: 960, height: 540, before: PRETEND_SERVER });
	const { run, tap, key, app, inMode, playing, became, started, selected, finish, runsAgain } = page;
	const at = name => became(`document.querySelector('.menu').dataset.at === '${name}'`);
	/** Go to a row of the menu and choose it. */
	const choose = async name => {
		for (let i = 0; i < 20 && (await selected()) !== name; i++) await tap('ArrowDown');
		await tap('Enter');
	};
	const nameOf = id => run(`redline.app.menu.rows[redline.levels.indexOf('${id}')]?.name`);
	await page.openLevels();
	await run(`{
		window.heard = [];
		const { audio } = redline.app;
		const { play } = audio;
		audio.play = function (name, ...how) {
			heard.push(name);
			return play.call(this, name, ...how);
		};
	}`);
	await tap('Enter');
	ok(await started('menu'), 'whoever has played before gets the menu');
	await tap('Tab');
	ok((await selected()) === 'WALLS', 'tab moves through the menu');
	await tap('ArrowUp');
	ok((await run('heard.join()')) === 'ui_move,ui_move', 'each move clicks once');
	await tap('Enter');
	ok(await run(`heard.includes('ui_ok')`), 'and so does choosing');
	const first = await nameOf('run');
	ok((await at('series')) && (await selected()) === first, 'which opens a series at its first level');
	await tap('Escape');
	ok((await at('title')) && (await selected()) === 'FOOTWORK', 'esc goes back to the series');
	await tap('Enter');
	await tap('ArrowDown');
	// long enough for its film to be on its way
	await sleep(200);
	await tap('Enter');
	await playing(2);
	await key('KeyW', true);
	ok(await became('player.pos.z < -2'), 'a level chosen while its film is loading can be played');
	await finish();
	ok(await inMode('win'), 'the exit wins');
	// in the page, because the slow motion lasts only a second
	const turned = await run(`(async ({ app, frames }) => {
		const { player } = app.session.level;
		const { yaw } = player;
		await frames(1);
		for (let i = 0; i < 3; i++) dispatchEvent(new MouseEvent('mousemove', { movementX: 40 }));
		return app.mode === 'win' && player.yaw !== yaw;
	})(redline)`);
	ok(turned, 'you can look around in the slow motion');
	await tap('KeyR');
	ok(await runsAgain(), 'R cuts it short and runs again');
	await finish();
	await inMode('result');
	await tap('KeyR');
	ok(await runsAgain(), 'also while it says RED LINE');
	await finish();
	await inMode('result');
	await tap('Enter');
	const shown = await run(`document.querySelector('.menu').dataset.at === 'result'`);
	ok(shown && (await app('mode')) === 'result', 'enter skips RED LINE, and chooses nothing');
	// not a multiple of the five rows, or it would come round to the same one
	for (let i = 0; i < 12; i++) await key('KeyW', true, true).then(() => sleep(33));
	ok(/^NEXT/.test(await selected()), 'nor does W, still held from the run');
	await key('KeyW', false);
	const rank = await run(`{
		const { menu } = redline.app;
		menu.result.r.standing = { state: 'judged', judged: { rank: 12, total: 340 } };
		menu.standingChanged();
		document.querySelector('.standing').textContent + document.querySelector('.row.on .name').textContent;
	}`);
	ok(/^#12OF 340.*NEXT \w+$/s.test(rank), 'the rank arrives while the result is up, and moves nothing');
	await tap('Tab');
	await at('board');
	await tap('Escape');
	ok((await at('result')) && (await app('mode')) === 'result', 'the board opens from the result, and leads back to it');
	await tap('Enter');
	ok(await playing(3), 'the next enter goes to the next level');
	await tap('Escape');
	await inMode('pause');
	await tap('KeyR');
	ok(await inMode('play'), 'R starts over from the pause menu');
	await tap('Escape');
	await inMode('pause');
	await choose('SETTINGS');
	ok(await inMode('settings'), 'settings open from the pause menu');
	const fov = await run('redline.settings.fov');
	while ((await selected()) !== 'FIELD OF VIEW') await tap('ArrowDown');
	await tap('ArrowRight');
	ok((await run('redline.settings.fov')) > fov, 'right raises the field of view');
	await names(page, choose, at);
	await tap('Escape');
	ok(await inMode('pause'), 'esc leaves settings');
	await run(`redline.app.play(0)`);
	await playing(1);
	await tap('Escape');
	await inMode('pause');
	await choose('MENU');
	ok(
		(await inMode('menu')) && (await at('series')) && (await selected()) === first,
		'and the pause menu leads back to the level that was played',
	);
	await boardPage(page, at);
	// chosen before its film was asked for
	await Promise.all([tap('ArrowDown'), tap('Enter')]);
	await playing(2);
	await tap('Escape');
	await inMode('pause');
	await sleep(300);
	ok(
		await became('redline.app.levelIndex === 1 && !redline.app.film'),
		'a level chosen in a hurry stays when you pause',
	);
	// this level is full of glass and cores
	await run(`redline.app.play(redline.levels.indexOf('shatter'))`);
	await inMode('play');
	await run('redline.app.toMenu()');
	await became('!!redline.app.film');
	await run('heard.length = 0; for (let i = 0; i < 400; i++) redline.app.shoot(1 / 20)');
	ok(!(await run('heard.length')), 'its film makes no sound');
	page.noErrors('menus');
	await page.close();
}

/** Typing a name in the settings, and being forgotten. */
async function names({ run, tap, became, selected }, choose, at) {
	const write = async keys => {
		await tap('Enter');
		for (const k of keys) await tap(k);
	};
	const note = text => became(`document.querySelector('.note').textContent.includes('${text}')`);
	while ((await selected()) !== 'NAME') await tap('ArrowDown');
	await write(['KeyW', 'KeyR', 'KeyP', 'Space', 'Digit7', 'Enter']);
	const same = (await at('settings')) && (await selected()) === 'NAME';
	ok(
		same && (await run('redline.settings.name')) === 'WRP 7',
		'a name is typed in place, and its keys do nothing else',
	);
	ok(await note('WRP 7 on every board'), 'the server is told');
	await write(['KeyA', 'KeyB', 'Enter']);
	ok(await note('3 to 16'), 'two letters are not enough');
	await tap('Escape');
	const kept = await run(`redline.settings.name + document.querySelector('.row input').value`);
	ok(kept === 'WRP 7WRP 7' && (await at('settings')), 'esc forgets what was typed, and only that');
	await write(['KeyB', 'KeyA', 'KeyD', 'Enter']);
	ok((await note('not allowed')) && (await run('redline.settings.name')) === 'WRP 7', 'the server may refuse a name');
	while ((await selected()) !== 'ONLINE') await tap('ArrowDown');
	ok(await note('Others can race your ghost'), 'ONLINE says what it does');
	// it was not there when the settings opened: nobody was known yet
	await run('redline.app.menu.redraw(redline.app.menu.settings)');
	await choose('FORGET ME');
	const waits = !(await run(`asked.includes('forget')`)) && (await note('Once more'));
	await tap('Enter');
	ok(waits && (await note('off every board')) && !(await run('redline.settings.online')), 'FORGET ME asks once more');
	await run('redline.settings.online = true');
}

/** The board of the selected level, in the corner and as a page. */
async function boardPage({ run, tap, became, selected }, at) {
	ok(
		await became(`document.querySelectorAll('.corner:not(.away) .line .name')[1].textContent[0] === '<'`),
		'the board comes by itself',
	);
	const level = await selected();
	await tap('Tab');
	await at('board');
	// three runners, BACK and ALL RUNNERS
	ok(await became(`document.querySelectorAll('.page .row').length === 5`), 'tab opens all of it');
	await run(`redline.app.race = (board, row) => (window.raced = board + row.id)`);
	await tap('ArrowDown');
	ok((await selected())[0] === '<' && !(await run('window.wasHacked')), 'a name is only ever text');
	await tap('Enter');
	ok((await run('raced')) === (await run('redline.levels[0]')) + 'r1', 'enter races that runner');
	await run('raced = 0');
	await tap('ArrowDown');
	await tap('Enter');
	ok((await run('raced')) === 0, 'but not one who left no ghost');
	await tap('Escape');
	ok((await at('series')) && (await selected()) === level, 'esc goes back to the level');
}

async function pad(site) {
	const page = await openGame(site, { width: 960, height: 540, before: BAD_CONNECTION });
	const { run, key, app, player, inMode, playing, became, started, selected } = page;
	const press = async i => {
		await run(`pad.press(${i}, true)`);
		await sleep(80);
		await run(`pad.press(${i}, false)`);
		await sleep(80);
	};
	const complete = await run('redline.app.echoRun.count > 0');
	ok(complete && !page.log.some(l => l.includes('no baked light')), 'what fails to arrive is asked for again');
	await page.openLevels();
	await run('plug(true)');
	await sleep(100);
	await press(0);
	ok(await started('menu'), 'A leaves the loading page');
	await run('redline.app.play(0)');
	await inMode('play');
	await sleep(200);
	ok((await player('speed')) === 0, 'pedals do not steer');
	await run('pad.axes[1] = -1');
	ok(await became('player.pos.z < -3'), 'the left stick runs');
	const yaw = await player('yaw');
	await run('pad.axes[2] = 1');
	ok(await became(`Math.abs(player.yaw - ${yaw}) > 0.1`), 'the right stick looks');
	await run('pad.axes[2] = 0');
	await run('pad.press(0, true)');
	ok(await became('player.state === 1'), 'A jumps');
	await run('pad.press(0, false)');
	await press(9);
	await sleep(500);
	ok(
		(await inMode('pause')) && (await selected()) === 'RESUME',
		'start pauses, and the stick still held chooses nothing',
	);
	await press(9);
	await inMode('play');
	await page.finish();
	await press(8);
	ok(await page.runsAgain(), 'back runs again in the slow motion after the exit');
	await run('pad.axes[1] = 0; plug(false)');

	// stop on HUNTED and it catches you
	await run(`redline.app.play(${HUNTED})`);
	await playing(HUNTED + 1);
	await key('KeyW', true);
	await became('level.time > 1');
	await key('KeyW', false);
	ok(await became('level.deaths > 0', 8000), 'the hunter catches a runner who stops');
	const back = await became('player.state === 0 && player.pos.distanceTo(level.spawn.pos) < 1');
	ok(back && (await app('mode')) === 'play', 'and you are back at the checkpoint');
	page.noErrors('a pad');

	await run(`window.old = true; redline.app.stage.renderer.onDeviceLost({ api: 'WebGPU', message: 'a test' })`);
	const again = await page.until('!window.old && !!window.redline', 15000).catch(() => false);
	ok(again, 'when the graphics card lets go of the page, it opens again');
	await page.close();
}

async function touch(site) {
	// as high as Safari leaves it on a phone
	const page = await openGame(site, { width: 844, height: 340, scale: 2, touch: true });
	const { run, app, player, inMode, became, started, fingers, middle, tapOn } = page;
	const cut = [];
	/**
	 * Can every row of this menu be reached, on this phone and on a smaller one? It is on the screen, or a finger that
	 * pushes the list up brings it there.
	 */
	const measure = async () => {
		for (const [width, height] of [
			[667, 331],
			[844, 340],
		]) {
			await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
			await run('redline.frames(2)');
			await run(`document.querySelector('.rows').scrollTop = 0`);
			/** Rows that are not all on the screen now, by number. */
			const hidden = () =>
				run(`[...document.querySelectorAll('.row')].flatMap((el, i) => {
					const { top, bottom, left, right } = el.getBoundingClientRect();
					const list = el.parentElement.getBoundingClientRect();
					const seen = el.parentElement.scrollHeight > el.parentElement.clientHeight + 1 ? list : { top: 0, bottom: ${height} };
					const inside = top >= seen.top - 1 && bottom <= Math.min(seen.bottom, ${height}) + 1;
					return inside && left < ${width} && right > 0 ? [] : [i];
				})`);
			let missing = await hidden();
			for (let i = 0; i < 4 && missing.length; i++) {
				const chosen = await app('menu.sel');
				await fingers('touchStart', [90, height - 40]);
				for (let y = height - 50; y > 70; y -= 12) await fingers('touchMove', [90, y]).then(() => sleep(12));
				await fingers('touchEnd');
				await sleep(350);
				const now = await hidden();
				missing = missing.filter(row => now.includes(row));
				if ((await app('menu.sel')) !== chosen) cut.push('scrolling chooses something');
			}
			if (missing.length) cut.push(`${await app('menu.screen.name')} at ${width}x${height}: rows ${missing}`);
		}
	};
	// RUN is all there is to press on the loading page: also in half a laptop's screen, and on an upright tablet
	for (const [width, height] of [
		[756, 860],
		[768, 954],
		[844, 340],
	]) {
		await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
		await run('redline.frames(2)');
		const bottom = await run(`document.querySelector('#run').getBoundingClientRect().bottom`);
		if (!(bottom <= height)) cut.push(`RUN at ${width}x${height}`);
	}
	await page.openLevels();
	await tapOn('#run');
	ok(await started('menu'), 'a tap leaves the loading page');
	// the title and a series do not scroll, and have to fit as they are
	const held = [];
	for (const screen of ['title', 'series']) {
		await run(`redline.app.menu.go(redline.app.menu.${screen}, 0)`);
		for (const [width, height] of UPRIGHT) {
			await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
			await run('redline.frames(2)');
			const last = await run(`[...document.querySelectorAll('.page .row')].at(-1).getBoundingClientRect().bottom`);
			if (!(last <= height)) held.push(`${screen} ${width}x${height}: ${Math.round(last)}`);
		}
	}
	ok(!held.length, `all of the title and of a series is to be seen on an upright phone or tablet ${held}`.trim());
	await page.send('Emulation.setDeviceMetricsOverride', {
		width: 844,
		height: 340,
		deviceScaleFactor: 2,
		mobile: true,
	});
	await run('redline.app.menu.go(redline.app.menu.title, 0)');
	await middle('.row.on');
	await tapOn('.row');
	await became(`document.querySelector('.menu').dataset.at === 'series'`);
	await middle('.row.on');
	await tapOn('.row:not(.on)');
	await sleep(200);
	ok((await app('mode')) === 'menu' && (await app('menu.sel')) > 0, 'a tap on a level shows it');
	await tapOn('.row.on');
	ok(await inMode('play'), 'and one more starts it');
	await run('redline.app.play(0)');
	await page.pushStick();
	ok(await became('player.pos.z < -3'), 'the left thumb runs');
	const jump = await middle('.button.jump');
	await fingers('touchStart', [150, 220], jump);
	ok(await became('player.state === 1'), 'JUMP jumps');
	const yaw = await player('yaw');
	for (let i = 1; i <= 5; i++)
		await fingers('touchMove', [150, 220], [jump[0] - i * 12, jump[1]]).then(() => sleep(20));
	ok(await became(`Math.abs(player.yaw - ${yaw}) > 0.05`), 'and the same thumb looks around');
	await fingers('touchEnd');
	await became('player.state === 0');
	await tapOn('.button.restart');
	ok(await became('level.time === 0 && player.pos.distanceTo(level.start.pos) < 1'), 'and the one beside it restarts');
	await tapOn('.button.pause');
	ok(await inMode('pause'), 'the pause button pauses');
	await measure();
	await app('openSettings()');
	await measure();
	await app('toMenu()');
	await measure();
	await app('menu.key("back")');
	await measure();
	await run('redline.app.play(0)');
	await page.finish();
	await inMode('result');
	await measure();
	ok(!cut.length, `every row of the menus can be reached on a small screen ${cut}`.trim());

	// the pages that say most, on phones both ways and in half a screen
	const tight = [];
	for (const path of [`play/${unseen.board}/vs/${unseen.id}`, `race/${shared.changed.code}`]) {
		await run('window.old = true');
		await page.go(`${site.url}${path}?dev`);
		await became('!window.old', 8000);
		await page.loaded();
		for (const [width, height] of [
			[390, 844],
			[360, 640],
			[756, 860],
			[667, 331],
			[844, 340],
		]) {
			await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
			await run('redline.frames(2)');
			const fits = await run(`{
				const at = what => document.querySelector('#cover ' + what).getBoundingClientRect();
				at('.thumbs').bottom <= at('#run').top && at('#run').bottom <= ${height} && at('.why').right <= ${width};
			}`);
			if (!fits) tight.push(`${path.split('/')[0]} ${width}x${height}`);
		}
	}
	ok(!tight.length, `the page of a race fits on phones ${tight}`.trim());
	await tapOn('#run');
	ok((await inMode('play')) && (await run('location.pathname.startsWith("/race/")')), 'and one tap starts it');
	page.noErrors('touch');
	await page.close();
}

const UPRIGHT = [
	[320, 568],
	[360, 640],
	[393, 660],
	[430, 932],
	[820, 1180],
];

/** What the first version of the game left behind in a browser: seconds by the number of the level, and no echo. */
const OLD_SAVE = `if (!localStorage.redline) {
	localStorage.redline = '{"sens":0.003,"echo":false,"unlocked":10,"best":{"0":14.2,"1":13.1,"8":27.5}}';
}`;

/** Ghosts, and five levels on one clock. */
async function races(site) {
	const page = await openGame(site, { width: 960, height: 540, before: OLD_SAVE });
	const { run, tap, key, app, became, started, inMode, finish } = page;
	const old = await run('JSON.stringify([redline.settings.finished, redline.settings.sens, redline.settings.ghost])');
	ok(old === '[["run","under","hunted"],0.003,"off"]', `what an old save knows is carried over (${old})`);
	await tap('Enter');
	ok(await started('menu'), 'and its player is not new here');

	await run(`redline.settings.ghost = 'auto'`);
	await run('redline.app.play(0)');
	await inMode('play');
	await key('KeyW', true);
	await became('level.time > 1.5');
	await tap('KeyF');
	await became('level.deaths === 1 && player.state === 0');
	await key('KeyW', false);
	await run('redline.frames(3)');
	const off = await run(`(({ echo, rival, session: { level } }) =>
		echo.visible ? echo.last.distanceTo(rival.run.posAt(level.time - 1 / 120)) : -1)(redline.app)`);
	ok(
		off >= 0 && off < 0.5,
		`the ghost does not wait for a runner who falls (it is ${off.toFixed(2)} m from its place)`,
	);

	// a level by its tape: the same time again, and then it is the one to race
	await run(`redline.settings.ghost = 'best'`);
	const one = await run(`redline.replay('run')`);
	ok((await app('result.ms')) === one, `a tape takes as long in the game as for the server (${one} ms)`);
	await run('redline.app.restart()');
	await inMode('play');
	const rival = await run('[redline.app.rival.name, redline.app.rival.ms].join()');
	ok(rival === `BEST,${one}`, `and then your best is there to race (${rival})`);

	const board = 'series:air';
	const all = await run(`redline.replay('${board}')`);
	const result = JSON.parse(await run('JSON.stringify(redline.app.result)'));
	const sum = result.series.splits.reduce((n, s) => n + s.ms, 0);
	ok(
		result.board === board && result.ms === all && sum === all,
		`and so does a whole series, with the flow taken along (${result.ms} of ${all} ms)`,
	);

	// by hand: the exit leads straight on, and only a second R gives it all up
	await run('redline.app.playSeries(0)');
	await inMode('play');
	const first = await app('levelIndex');
	await became('!!redline.app.ahead?.built', 8000);
	await key('KeyW', true);
	await became('level.time > 0.5');
	await finish();
	ok(
		await became(`redline.app.levelIndex === ${first + 1} && redline.app.mode === 'play' && level.time > 0.3`, 6000),
		'the exit leads straight into the next level, with W still held',
	);
	const list = await run(
		`[document.querySelector('.where .red').textContent, document.querySelectorAll('.leg').length]`,
	);
	ok(/^2 \/ \d$/.test(list[0]) && list[1] > 1, `and it says how far you are (${list[0]})`);
	// whoever runs on comes past a sign, which says something else
	await key('KeyW', false);
	await tap('KeyR');
	const asked = await became(`document.querySelector('.hint').textContent.includes('AGAIN')`, 1000);
	const now = await run(
		`[redline.app.levelIndex, redline.app.mode, document.querySelector('.hint').textContent, redline.app.session.level.time]`,
	);
	ok(asked && now[0] === first + 1, `R asks before it starts a series over (${now.join(', ')})`);
	await tap('KeyR');
	ok(
		await became(
			`redline.app.levelIndex === ${first} && redline.app.mode === 'play' && redline.app.tour.legs.length === 0`,
		),
		'and does when pressed again',
	);
	await tap('Escape');
	await inMode('pause');
	await run('redline.app.toMenu()');
	ok(
		(await inMode('menu')) && (await run('!redline.app.tour && !redline.app.ahead && !redline.app.home')),
		'the menu leaves nothing of it behind',
	);
	page.noErrors('ghosts and series');
	await page.close();
}

/** From the exit to the board and back as somebody's ghost. */
async function boards(site) {
	const page = await openGame(site, { width: 960, height: 540 });
	const { run, app, became, inMode } = page;
	await page.openLevels();
	await page.tap('Enter');
	await page.started('menu');
	await run('redline.save.enabled = true');
	for (const board of ['run', 'series:air']) {
		const ms = await run(`redline.replay('${board}')`);
		await became(`!['sending', 'waiting'].includes(redline.app.result.standing.state)`, 10000);
		const said = JSON.parse(await run('JSON.stringify(redline.app.result.standing)'));
		const { judged } = said;
		ok(judged?.ms === ms && judged.rank >= 1, `the server makes the same of ${board} (${JSON.stringify(said)})`);
		if (board === 'run') ok(said.first === true, 'and says who you are, the first time');
		const kept = await run(`JSON.parse(localStorage['redline.records'])['${board}'].sent`);
		ok(kept === true, 'it is not sent again');
		const row = await run(`fetch('/api/board?' + new URLSearchParams({
			b: '${board}', rev: JSON.parse(localStorage['redline.records'])['${board}'].rev,
		})).then(a => a.json()).then(b => b.rows.findLast(r => r.ms === ${ms}))`);
		ok(row?.tape, 'it is on the board, with its tape');
		if (!row) continue;
		await run(`redline.app.race('${board}', ${JSON.stringify(row)})`);
		await inMode('play');
		const name = await app('rival.name');
		ok(name === 'YOURSELF' && (await app('rival.run.count')) > 100, `and can be raced (${name})`);
	}
	// at the edge a board may be older than the run
	await run(`window.fetch = new Proxy(fetch, { apply: (f, w, a) => String(a[0]).startsWith('/api/board')
		? Promise.resolve(Response.json({ total: 2, rows: [
			{ id: 'aaaaaaaaaaaaaaaa', name: 'ZOE', ms: 13000, tape: false },
			{ id: 'bbbbbbbbbbbbbbbb', name: 'BOB', ms: 99000, tape: false }] }))
		: Reflect.apply(f, w, a) })`);
	await run(`redline.replay('under')`);
	await became(`redline.app.result.standing.state === 'judged' && redline.app.mode === 'result'`, 10000);
	await run('redline.frames(3)');
	await became(`!!document.querySelector('.page.counted')`, 8000);
	await page.tap('Tab');
	await became(`document.querySelectorAll('.row.mine').length === 1`);
	const names = await run(`[...document.querySelectorAll('.page .row .name')].slice(0, 3).map(e => e.textContent)`);
	ok(names[0] === 'ZOE' && names[2] === 'BOB', `your run is on the board at once, where it belongs (${names})`);

	// no room for the tape: then the save does not get a time that nothing proves
	await run(`Storage.prototype.setItem = new Proxy(Storage.prototype.setItem, {
		apply(set, store, [key, text]) {
			if (key.startsWith('redline.tape.')) throw new Error('full');
			return Reflect.apply(set, store, [key, text]);
		},
	})`);
	await run(`redline.replay('walls')`);
	await became(`redline.app.result.standing.state === 'judged'`, 10000);
	const half = await run(`'walls' in JSON.parse(localStorage['redline.records'])`);
	ok(!half && (await app('result.standing.state')) === 'judged', 'a full browser keeps no time without its tape');

	// what FORGET ME does in another tab
	await run(`localStorage.removeItem('redline.runner');
		localStorage['redline'] = JSON.stringify({ ...JSON.parse(localStorage['redline'] ?? '{}'), online: false });
		dispatchEvent(new StorageEvent('storage'));
		window.asked = [];
		window.fetch = new Proxy(fetch, { apply: (f, w, a) => (asked.push(String(a[0])), Reflect.apply(f, w, a)) })`);
	await run(`redline.settings.ghost = 'record'`);
	await run(`redline.replay('wire')`);
	await became(`redline.app.result.standing.state !== 'sending'`, 10000);
	const off = await app('result.standing.state');
	const { length } = JSON.parse(await run(`JSON.stringify(asked.filter(a => a.startsWith('/api/')))`));
	const back = await run(`localStorage['redline.runner'] ?? ''`);
	ok(
		off === 'off' && !length && !back,
		`who is forgotten in one tab stays forgotten in the others (${off}, ${length})`,
	);
	page.noErrors('the boards');
	await page.close();
}

/** Every screen has an address, and the browser's Back and Forward go the same way as the game's own. */
async function addresses(site) {
	const wrong = [];
	await Promise.all(
		PLACES.map(async place => {
			const path = pathOf(place);
			const html = await fetch(new URL(path, site.url)).then(a => (a.status === 200 ? a.text() : ''));
			const listed = !html.includes('<meta name="robots" content="noindex"/>');
			const good =
				html.includes(`<title>${titleOf(place)}</title>`) &&
				html.includes(`<link rel="canonical" href="https://redline-parkour.vercel.app${path === '/' ? '' : path}"/>`) &&
				html.includes('id="cover"') &&
				listed === (path === '/');
			if (!good) wrong.push(path);
		}),
	);
	ok(!wrong.length, `each of ${PLACES.length} addresses has its page, and only the first is to be listed ${wrong}`);
	const unknown = ['play', 'play/nowhere', 'series/air/nothing', 'play/wire/board/1', 'nowhere'];
	const said = await Promise.all(unknown.map(path => fetch(site.url + path).then(a => a.status)));
	ok(
		said.every(s => s === 404),
		`and any other is not found (${said})`,
	);

	// three levels of the first series, so the second is open and the third is not
	const before = `localStorage.redline ??= '{"finished":["run","hurdle","under"]}';` + PRETEND_SERVER;
	const page = await openGame(site, { width: 960, height: 540, path: 'play/canyon', before });
	const { run, tap, key, app, send, became, playing, inMode, finish, selected } = page;
	const asked = [];
	page.on('Network.requestWillBeSent', ({ request: { url } }) => asked.push(url.replace(site.url, '/')));
	await send('Network.enable');
	/** What the browser would list under its Back button, with the entry it is at in brackets. */
	const entries = async () => {
		const { entries, currentIndex } = await send('Page.getNavigationHistory');
		const paths = entries.map(({ url }, i) => {
			const { pathname, search } = new URL(url);
			const path = pathname + (search === '?dev' ? '' : ` with ${search}`);
			return i === currentIndex ? `[${path}]` : path;
		});
		// the first is empty
		return paths.slice(1).join(' ');
	};
	/** The buttons beside the address. */
	const press = async steps => {
		const { entries, currentIndex } = await send('Page.getNavigationHistory');
		await send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex + steps].id });
	};
	/** Is this screen up, with this row, and does the history agree? */
	const at = async (screen, row, wanted, what) => {
		// keys follow the game from the next frame on
		const follows = 'redline.app.mode === document.documentElement.dataset.mode';
		const up = await became(`document.querySelector('.menu').dataset.at === '${screen}' && ${follows}`);
		let list;
		for (let i = 0; i < 20 && (list = await entries()) !== wanted; i++) await sleep(50);
		const title = await run('document.title');
		const path = list.match(/\[(.*)\]/)[1];
		const named = title === titleOf(PLACES.find(p => pathOf(p) === path) ?? {});
		const on = row && (await selected());
		const good = up && list === wanted && named && (!row || on === row);
		ok(good, what + (good ? '' : `: ${await app('menu.el.dataset.at')}, ${on}, ${title}, ${list}`));
	};
	const reload = async () => {
		await run('window.old = true; location.reload()');
		await became('!window.old', 8000);
		await page.loaded();
	};

	await tap('Enter');
	await playing(7);
	await at(
		'none',
		'',
		'/ /series/walls [/play/canyon]',
		'a level by its address runs at once, with the title below it',
	);
	await press(-1);
	await at('series', 'CANYON', '/ [/series/walls] /play/canyon', 'Back leaves the run as the menu does');
	await inMode('menu');
	await tap('Escape');
	await at('title', 'WALLS', '[/] /series/walls /play/canyon', 'esc is the same step');
	await tap('Escape');
	await at('title', 'WALLS', '[/] /series/walls /play/canyon', 'but never leaves the game');
	await press(2);
	await playing(7);
	await at('none', '', '/ /series/walls [/play/canyon]', 'Forward goes back in, also two steps at once');
	// a level that takes a while
	await press(-1);
	await inMode('menu');
	await run(`{
		const real = fetch;
		const held = new Promise(done => (window.letGo = done));
		window.fetch = (url, how) => (String(url).includes('light/') ? held.then(() => real(url, how)) : real(url, how));
	}`);
	await tap('ArrowDown');
	await tap('Enter');
	await became('redline.app.busy');
	await press(-1);
	await at('title', 'WALLS', '[/] /series/walls /play/canyon', 'Back also leaves a level that is still on its way');
	await run('letGo()');
	await tap('Enter');
	await at('series', 'CORNER', '/ [/series/walls]', 'choosing adds one entry, and ends what was ahead');
	await inMode('menu');
	await tap('Tab');
	await at('board', '', '/ /series/walls [/play/corner/board]', 'a board has an address');
	await press(-1);
	await at('series', 'CORNER', '/ [/series/walls] /play/corner/board', 'and Back goes to its level');

	await tap('Enter');
	await playing(8);
	await finish();
	await inMode('win');
	await press(-1);
	const kept = await inMode('result');
	await press(-1);
	await at('result', '', '/ /series/walls [/play/corner]', 'Back right behind the exit still shows the result');
	ok(kept && (await app('result.level')) === 7, 'which is the one of this run');
	await tap('Tab');
	await at('board', '', '/ /series/walls /play/corner [/play/corner/board]', 'the board of a result is one step on');
	await press(-1);
	await at('result', '', '/ /series/walls [/play/corner] /play/corner/board', 'and the result is there after it');
	await press(1);
	await at('board', '', '/ /series/walls /play/corner [/play/corner/board]', 'as is the board after Forward');
	await tap('Escape');
	await at('result', 'NEXT LEVEL', '/ /series/walls [/play/corner] /play/corner/board', 'and esc leads back as well');
	await tap('Enter');
	await playing(9);
	await at('none', '', '/ /series/walls [/play/ledge] /play/corner/board', 'the next level takes its place');
	await tap('Escape');
	await inMode('pause');
	await run('redline.app.openSettings()');
	await at('settings', '', '/ /series/walls /play/ledge [/settings]', 'settings are one step on from the pause');
	await press(-1);
	await at('pause', 'SETTINGS', '/ /series/walls [/play/ledge] /settings', 'and Back leads there again');
	await press(1);
	await at('settings', '', '/ /series/walls /play/ledge [/settings]', 'and Forward to the settings');
	await tap('Escape');
	await inMode('pause');
	await run('redline.app.toMenu()');
	await at('series', 'LEDGE', '/ [/series/walls] /play/ledge /settings', 'the menu is where Back leads from a run');
	// Chrome itself looks at the icon now and then
	const odd = asked.filter(url => !/^\/(light|ghosts|audio|icon)\b/.test(url));
	ok(!odd.length, `all of this asks for no other page ${odd}`);
	// into another series
	await run(`redline.app.play(4)`);
	await playing(5);
	await press(-1);
	await at('series', 'FORK', '/ [/series/footwork] /play/fork', 'Back leads to the series of the level');

	await tap('ArrowDown');
	await became('history.state.row === 5');
	await reload();
	await tap('Enter');
	await at(
		'series',
		'SERIES RUN',
		'/ [/series/footwork] /play/fork',
		'a reload comes back to the series, and to its row',
	);
	await inMode('menu');
	await tap('Enter');
	await playing(1);
	await at('none', '', '/ /series/footwork [/series/footwork/run]', 'a series run has an address of its own');
	await reload();
	await tap('Enter');
	await playing(1);
	ok(await became('redline.app.tour !== null'), 'and a reload is back at its start');
	await reload();
	// the entries below were made by a page that is gone
	await press(-1);
	await became(`location.pathname === '/series/footwork'`);
	await tap('Enter');
	await at('series', 'SERIES RUN', '/ [/series/footwork] /series/footwork/run', 'Back counts on the loading page too');
	await press(-1);
	await at('title', 'FOOTWORK', '[/] /series/footwork /series/footwork/run', 'and after it');
	ok((await run(`document.querySelectorAll('#cover:not(.gone)').length`)) === 0, 'and brings no second loading page');

	const open = async (path, screen, row, wanted, what) => {
		await page.go(`${site.url}${path}?dev`);
		await became(`location.pathname === '/${path}'`, 8000);
		await page.loaded();
		await tap('Enter');
		await became(`document.querySelector('.menu').dataset.at === '${screen}'`);
		await at(screen, row, `/ /series/footwork /series/footwork/run ${wanted}`.replace(/.*~/, ''), what);
	};
	// what is ahead goes when somebody types an address at the title
	const from = '~/ ';
	await open('play/wire', 'title', 'AIR', from + '[/]', 'a level that is not open leads to the title, and its series');
	const how = await run(`document.querySelector('.chosen .tagline').textContent`);
	ok(how === 'Finish 3 more levels of WALLS.', `which says how to open it (${how})`);
	await open('series/clock/board', 'title', 'CLOCK', from + '/ [/]', 'and so does the board of such a series');
	await open('settings', 'settings', '', from + '/ / / [/settings]', 'the settings open by their address');
	await tap('Escape');
	await at('title', '', '/ / / [/] /settings', 'and lead to the title');

	// to another site and back. Chrome may have kept the page as it was
	await run(`redline.app.play(0)`);
	await playing(1);
	await key('KeyW', true);
	await key('KeyW', false);
	await page.go(site.url.replace('127.0.0.1', 'localhost') + 'icon.svg');
	await became(`location.hostname === 'localhost'`, 8000);
	await sleep(300);
	await press(-1);
	await page.until(`location.hostname === '127.0.0.1' && !!window.redline`, 30000, 'the game again');
	if (await run(`!!document.querySelector('#cover:not(.gone)')`)) {
		await page.loaded();
		await tap('Enter');
		await playing(1);
	} else ok(await inMode('pause'), 'a run waits while its player is at another site');
	await press(-1);
	await became(`document.querySelector('.menu').dataset.at === 'series'`);
	ok((await run('location.pathname')) === '/series/footwork', 'and Back goes on from there');
	// the other site has no icon
	const mine = page.log.filter(l => !l.includes('favicon'));
	page.log.splice(0, page.log.length, ...mine);
	page.noErrors('the history');
	await page.close();

	const fresh = await openGame(site, { width: 960, height: 540, path: 'play/hunted' });
	await fresh.tap('Enter');
	const shown = await fresh.became(`document.querySelector('.menu').dataset.at === 'title'`);
	ok(shown && (await fresh.selected()) === 'REDLINE', 'somebody new is told the same');
	await fresh.close();
}

/** What the tests of races have in common. */
async function openLink(site, path, save) {
	const before = `localStorage.redline ??= '${JSON.stringify(save)}';`;
	const page = await openGame(site, { width: 960, height: 540, path, before });
	const { run, tap, became, inMode, selected, loaded } = page;
	const wire = () =>
		run(`performance.getEntriesByType('resource').filter(r => r.name.includes('/api/')).map(r => r.name).join()`);
	const cover = () => run(`document.querySelector('#cover .race').innerText.replaceAll(/\\s+/g, ' ')`);
	/** Is the one who shared it in the race? */
	const against = async ({ name, ms }) =>
		(await inMode('play')) &&
		(await became(`redline.app.rival.name === ${JSON.stringify(name)}`)) &&
		(!ms || (await page.app('rival.ms')) === ms);
	/** Have the autopilot race to the end, and read what the result says of the race. */
	const race = async falls => {
		await run(`redline.again(${falls})`);
		await inMode('result');
		await run('redline.app.menu.result.hush()');
		await became(`document.querySelector('.page.counted')`);
		const [ms, old] = JSON.parse(await run('JSON.stringify([redline.app.result.ms, redline.app.result.rival?.ms])'));
		const says = await run(`document.querySelector('.news').innerText.replaceAll(/\\s+/g, ' ').trim()`);
		return { says, by: (Math.abs(ms - old) / 1000).toFixed(3) };
	};
	const choose = async name => {
		for (let i = 0; i < 20 && (await selected()) !== name; i++) await tap('ArrowDown');
		if ((await selected()) !== name) throw new Error(`there is no row ${name}`);
		await tap('Enter');
	};
	const answer = text => became(`document.querySelector('.share .value').textContent === ${JSON.stringify(text)}`);
	/** Load a page of this site, as somebody who has been here. */
	const go = async url => {
		await run('window.old = true');
		await page.go(`${url}?dev`);
		await became('!window.old', 8000);
		await loaded();
	};
	/** As `go`, without coming from elsewhere. */
	const reload = async () => {
		await run('window.old = true; location.reload()');
		await became('!window.old', 8000);
		await loaded();
	};
	const to = code => go(`${site.url}race/${code}`);
	return { ...page, wire, cover, against, race, choose, answer, go, to, reload };
}

/** Races against those on the boards, each of which has an address. */
async function rivals(site) {
	const { fast, slow, series } = shared;
	const on = ({ board, id }) => `/${board.startsWith('series:') ? board.replace(':', '/') : `play/${board}`}/vs/${id}`;
	const page = await openLink(site, on(fast).slice(1), { ghost: 'off', online: false });
	const { run, tap, app, became, inMode, playing, wire, cover, against, race, choose, go, reload } = page;
	const path = () => run('location.pathname');
	const at = place => go(site.url + on(place).slice(1));
	const told = await cover();
	ok(told === `CAN YOU BEAT ${fast.name} 0:13.925 ON 11 WIRE`, `a run on a board has a page too (${told})`);
	await run('redline.save.enabled = true');
	await tap('Enter');
	ok(await against(fast), 'and one press races it, on a level that is not open');
	ok((await run('document.title')) === `RACE ${fast.name} ON 11 WIRE / REDLINE`, 'which the tab says');
	const lost = await race(false);
	ok(lost.says === `YOU LOST TO ${fast.name} BY ${lost.by}`, `the result says who won (${lost.says})`);
	await choose('RUN IT AGAIN');
	ok(await against(fast), 'and once more it is against the same');
	await run('history.back()');
	ok(await became(`document.querySelector('.menu').dataset.at === 'title'`), 'Back leaves it, to the title');
	await run('history.forward()');
	ok((await against(fast)) && (await path()) === on(fast), 'Forward is the race again');
	await reload();
	const again = await cover();
	await tap('Enter');
	ok(again === told && (await against(fast)), 'and so is a reload');
	const closed = await run(`!redline.settings.finished.length && !redline.settings.opened.length`);
	ok(closed && (await wire()) === '', 'that opens no level, and with ONLINE off asks the server for nothing');

	await at(unseen);
	const without = await cover();
	const words = 'ONLY THE FIRST 50 ON A BOARD HAVE A GHOST. IT CAN BE RUN WITHOUT.';
	ok(without === `THE RUN OF ${unseen.name} 1:39.050 ON 02 HURDLE ${words}`, `a run without a ghost is (${without})`);
	await tap('Enter');
	await playing(2);
	ok(await against({ name: 'ECHO' }), 'and its level can be run');
	await at({ board: 'under', id: 'f'.repeat(16) });
	const gone = await cover();
	ok(
		gone === 'GONE WHOEVER THIS WAS IS NOT ON THE BOARD NOW. 03 UNDER IS STILL HERE',
		`so can that of somebody who is not there (${gone})`,
	);
	await tap('Enter');
	await playing(3);
	ok(await against({ name: 'ECHO' }), 'like any other');
	await at(series);
	await tap('Enter');
	await playing(11);
	ok((await against({ name: series.name })) && (await app('tour !== null')), 'a series run can be raced as well');

	// from the board
	await run(`redline.settings.online = true; redline.settings.finished = ['run', 'hurdle']; redline.app.toMenu()`);
	await inMode('menu');
	await run(`redline.app.menu.goTo({ at: 'board', series: 0, level: 1 })`);
	await became(`document.querySelectorAll('.page .row').length > 20`);
	await choose(slow.name);
	ok(
		(await against(slow)) && (await became(`location.pathname === '${on(slow)}'`)),
		'a race from a board has its address',
	);
	await run('history.back()');
	const back = await became(`document.querySelector('.menu').dataset.at === 'series'`);
	await run('history.forward()');
	ok(back && (await against(slow)), 'so Back and Forward lead out of it and into it');
	await reload();
	const same = await cover();
	await tap('Enter');
	ok(same.startsWith(`CAN YOU BEAT ${slow.name} `) && (await against(slow)), `and a reload, by its page (${same})`);
	page.noErrors('races against those on a board');
	await page.close();
}

/** Somebody who has never played, and wants nothing sent, follows links to shared runs. */
async function links(site) {
	// GHOST off says nothing of a race that was asked for
	const page = await openLink(site, `race/${shared.fast.code}`, { ghost: 'off', online: false });
	const { run, tap, key, app, became, inMode, wire, cover, against, race, answer, choose, to } = page;
	const path = `/race/${shared.fast.code}`;
	const told = await cover();
	ok(
		told === `CAN YOU BEAT ${shared.fast.name} 0:13.925 ON 11 WIRE` &&
			(await run(`document.querySelector('#run').innerText`)) === 'RACE',
		`the page of a shared run says whom you race (${told})`,
	);
	ok((await wire()) === '', 'and asks the server for nothing');
	// just before the red line there is nothing but paper, whatever the runner is called
	const over = [];
	for (const { code, name } of [shared.fast, shared.series, shared.slow, shared.tie]) {
		const ink =
			await run(`fetch('/race/${code}/picture.png').then(a => a.blob()).then(createImageBitmap).then(picture => {
			const canvas = new OffscreenCanvas(1200, 630).getContext('2d');
			canvas.drawImage(picture, 0, 0);
			return Array.from({ length: 480 }, (_, i) => i + 150).filter(y => {
				const [r, g, b] = canvas.getImageData(Math.round(689 - 0.1763 * (y - 315)), y, 1, 1).data;
				return Math.min(r, g, b) < 235;
			}).length;
		})`);
		if (ink) over.push(name);
	}
	ok(!over.length, `in the picture for chats every name fits ${over}`.trim());
	await run('redline.save.enabled = true');
	await tap('Enter');
	ok(await against(shared.fast), 'one press, and somebody new races them on a level that is not open');
	await key('KeyW', true);
	ok(await became('level.time > 0.5 && redline.app.echo.visible'), 'with their ghost ahead, whatever GHOST says');
	await key('KeyW', false);
	const lost = await race(false);
	ok(lost.says === `YOU LOST TO ${shared.fast.name} BY ${lost.by}`, `the result says who won (${lost.says})`);
	await choose('SHARE BACK');
	ok(await answer('ONLINE IS OFF. CHANGE IT?'), 'SHARE says why not when ONLINE is off');
	await tap('Enter');
	const there = await became(`document.querySelector('.menu').dataset.at === 'settings'`);
	ok(there && (await page.selected()) === 'ONLINE', 'and leads to that setting');
	ok((await run('location.pathname')) === '/settings', 'which has its own address');
	await run('history.back()');
	await inMode('result');
	ok(
		(await page.selected()) === 'SHARE BACK' &&
			(await run(`document.querySelector('.news').innerText.replaceAll(/\\s+/g, ' ').trim()`)) === lost.says,
		'from which Back leads to the same result',
	);
	await run('history.forward()');
	ok(await became(`document.querySelector('.menu').dataset.at === 'settings'`), 'and Forward to the setting');
	await tap('Escape');
	await inMode('result');
	ok((await wire()) === '', 'and nothing has been sent or asked for all this time');
	const closed = async () => {
		const open = await run(
			`[...document.querySelectorAll('.page.title .row')].map(r => +!r.classList.contains('locked')).join('')`,
		);
		const finished = await run('redline.settings.finished.length');
		// the first series, SETTINGS and BOARDS
		return open === '10000011' && finished === 0;
	};
	const names = await run(`[...document.querySelectorAll('.row .name')].map(e => e.textContent).join()`);
	ok(names === 'RUN IT AGAIN,SHARE BACK,BOARD,MENU', `no other level of it is offered (${names})`);
	await choose('RUN IT AGAIN');
	ok(await against(shared.fast), 'RUN IT AGAIN is against the same runner');
	await tap('Escape');
	await inMode('pause');
	await choose('MENU');
	const title = await became(`document.querySelector('.menu').dataset.at === 'title'`);
	ok(title && (await closed()), 'the menu after it is the title, and its series is as closed as before');
	ok((await run('location.pathname')) === '/', 'which has its own address');
	await run('history.forward()');
	ok((await against(shared.fast)) && (await run('location.pathname')) === path, 'Forward is the race again');
	await run('history.back()');
	await inMode('menu');
	await run('history.forward()');
	await inMode('play');
	await run('window.old = true; location.reload()');
	await became('!window.old', 8000);
	await page.loaded();
	const again = await cover();
	await tap('Enter');
	ok(again === told && (await against(shared.fast)), 'and a reload brings back the page, and the race');
	await run('window.old = true; location.reload()');
	await became('!window.old', 8000);
	await page.loaded();
	await run('history.back()');
	await became(`location.pathname === '/'`);
	await tap('Enter');
	ok(
		(await against(shared.fast)) && (await became(`location.pathname === '${path}' && history.state.depth === 1`)),
		'RACE on the loading page starts it also when Back has changed the address',
	);
	await run('redline.app.toMenu()');
	await inMode('menu');
	// from a page that knows nothing of the race
	await run('window.old = true; location.reload()');
	await became('!window.old', 8000);
	await page.loaded();
	await run('redline.settings.finished = ["run"]');
	await tap('Enter');
	await became(`document.querySelector('.menu').dataset.at === 'title'`);
	await run('window.old = true; history.forward()');
	const loaded = await became('!window.old', 8000);
	if (loaded) await page.loaded();
	ok(loaded && (await cover()) === told, 'Forward to a race fetches its page, if this one is about something else');
	await tap('Enter');
	await against(shared.fast);
	await run('redline.app.toMenu()');
	await inMode('menu');
	const kept = await run(`JSON.parse(localStorage['redline.records']).wire.visit`);
	ok((await closed()) && kept, 'after which the series is still closed, although the time was kept');
	// the series has been opened as usual since
	await run(`redline.settings.opened = ['shatter']; redline.app.menu.goTo({ at: 'series', series: 2, row: 0 })`);
	const wire11 = await run(`document.querySelector('.chosen .best').textContent`);
	ok(/FROM A LINK \/ RUN IT AGAIN TO FINISH IT$/.test(wire11), `and its level says what is missing (${wire11})`);
	await run(`redline.settings.opened = []; redline.app.toMenu()`);

	await to(shared.tie.code);
	await tap('Enter');
	await against(shared.tie);
	const tie = await race(false);
	ok(tie.says === `A TIE WITH ${shared.tie.name}`, `as fast to the millisecond is a tie (${tie.says})`);
	const fell = await race(true);
	ok(
		fell.says === `YOU LOST TO ${shared.tie.name} BY ${fell.by}` && (await app('result.deaths')) > 0,
		`and falls lose it (${fell.says})`,
	);

	await to(shared.rude.code);
	const rude = await cover();
	await run('window.hacked = () => (window.wasHacked = true)');
	await tap('Enter');
	const raced = await against(shared.rude);
	const { says } = await race(true);
	const safe = !(await run('window.wasHacked')) && !page.log.some(l => l.includes('hacked'));
	ok(
		raced && safe && rude.includes(shared.rude.name) && says.includes(shared.rude.name),
		'a name is only ever text, on the page and in the game',
	);

	await to(shared.changed.code);
	const changed = await cover();
	ok(/^THE RUN OF KESTREL 0:13.427 ON 03 UNDER IT HAS CHANGED SINCE/.test(changed), `a changed level is (${changed})`);
	await tap('Enter');
	ok((await against({ name: 'ECHO' })) && (await app('levelIndex')) === 2, 'and can be run as it is now');

	await to('nobodyknows1');
	const gone = await cover();
	await run('redline.settings.finished = ["run"]');
	await tap('Enter');
	const game = await became(`document.querySelector('.menu').dataset.at === 'title'`);
	ok(
		gone.startsWith('GONE') && game && (await run('location.pathname')) === '/',
		'a link to nothing leads to the game',
	);
	page.noErrors('links');
	await page.close();
}

/** Somebody who has played before wins a race, gives the link to their own run away, and follows it. */
async function sharing(site) {
	const page = await openLink(site, `race/${shared.slow.code}`, { finished: ['run', 'hurdle', 'under'] });
	const { run, tap, app, became, playing, inMode, against, race, answer, choose, go, to, cover } = page;
	await run('redline.save.enabled = true');
	// stands in for what the browser does with a link, and for the connection
	await run(`{
		window.given = [];
		window.how = 'refuse';
		const refused = () => Promise.reject(new DOMException('a test', 'NotAllowedError'));
		const give = what => (how === 'refuse' ? refused() : (given.push(what), how === 'close'
			? Promise.reject(new DOMException('a test', 'AbortError')) : Promise.resolve()));
		Object.defineProperties(navigator, {
			canShare: { configurable: true, get: () => (how === 'close' || how === 'sheet' ? () => true : undefined) },
			share: { value: give },
			clipboard: { value: { writeText: give } },
		});
		const real = fetch;
		window.line = 'slow';
		window.letGo = [];
		window.fetch = async (url, options) => {
			if (!String(url).endsWith('/api/share')) return real(url, options);
			if (line === 'cut') throw new TypeError('a test');
			if (line === 'slow') await new Promise(done => letGo.push(done));
			return real(url, options);
		};
	}`);
	await tap('Enter');
	await against(shared.slow);
	const won = await race(false);
	ok(won.says === `YOU BEAT ${shared.slow.name} BY ${won.by}`, `a race can be won (${won.says})`);
	await choose('SHARE BACK');
	ok(await answer('ONE MOMENT'), 'SHARE says when the server takes its time');
	await tap('Enter');
	await run(`letGo.forEach(go => go()); line = 'good'`);
	ok(await answer('READY. PRESS AGAIN'), 'a browser that wants a fresh press gets one');
	ok((await run('letGo.length')) === 1, 'and pressing twice asks once');
	await tap('Enter');
	await became(`document.querySelector('.share .value').textContent.includes('/race/')`);
	const link = await run(`document.querySelector('.share .value').textContent`);
	ok(
		/^http:\/\/[^/]+\/race\/[2-9a-z]{12}$/.test(link),
		`one that refuses for good leaves the link to be read (${link})`,
	);
	await run(`how = 'copy'`);
	await tap('Enter');
	ok((await answer('LINK COPIED')) && (await run('given.at(-1)')) === link, 'otherwise it is copied');
	await run(`how = 'sheet'`);
	await tap('Enter');
	ok(await answer(''), 'or goes to the share sheet, which speaks for itself');
	const sheet = JSON.parse(await run('JSON.stringify(given.at(-1))'));
	ok(
		sheet.url === link && /^0:\d\d\.\d{3} on 02 HURDLE\. Can you beat it\?$/.test(sheet.text),
		`with the time and the level (${sheet.text})`,
	);
	await run(`how = 'close'`);
	await tap('Enter');
	await sleep(200);
	ok(await answer(''), 'and closing it is no reason to complain');

	await run(`line = 'cut'; how = 'copy'`);
	await race(true);
	await choose('SHARE BACK');
	ok(await answer('NO CONNECTION. TRY AGAIN'), 'without a connection it says so');
	await run(`line = 'good'`);
	await tap('Enter');
	ok(
		(await answer('LINK COPIED')) && (await run('given.at(-1)')) !== link,
		'and the next press works, also for a run that was not a best',
	);

	await choose('NEXT LEVEL');
	await playing(3);
	ok(
		(await app('rival.name')) === 'ECHO' &&
			!(await app('racing')) &&
			(await run('location.pathname')) === '/play/under',
		'the next level is an ordinary one again',
	);
	await run('redline.app.playSeries(0)');
	await playing(1);
	ok((await app('rival.name')) === 'ECHO', 'and so is a series run');

	await go(link);
	const mine = await cover();
	await tap('Enter');
	ok(
		/^CAN YOU BEAT RUNNER \w{4} 0:/.test(mine) && (await against({ name: 'YOURSELF' })),
		`the link leads to your own run, and to racing yourself (${mine})`,
	);

	await to(shared.series.code);
	await tap('Enter');
	await playing(11);
	await run(`redline.again(false, ({ levelIndex, rival, mode }) => {
		(window.legs ??= {})[levelIndex] ??= rival.name;
		return false;
	})`);
	await inMode('result');
	const names = await run('Object.values(legs).join()');
	const { rival, ms } = JSON.parse(await run('JSON.stringify(redline.app.result)'));
	ok(
		names === Array(5).fill(shared.series.name).join() && rival.ms === shared.series.ms && ms === rival.ms,
		`a shared series run is raced on each of its levels (${names})`,
	);
	page.noErrors('a shared run');
	await page.close();
}

/** Scripts that arrive only when asked for again, or not at all. */
async function downloads(site) {
	const page = await openChrome({ width: 960, height: 540 });
	const { run, until, send } = page;
	const html = await (await fetch(site.url)).text();
	// of the page itself, or asked for by the game while it loads
	const own = url => html.includes(new URL(url).pathname);
	let fails;
	const asked = new Map();
	page.on('Fetch.requestPaused', ({ requestId, request: { url } }) => {
		const times = (asked.get(url) ?? 0) + 1;
		asked.set(url, times);
		const call = fails(url, times)
			? ['Fetch.failRequest', { errorReason: 'ConnectionReset' }]
			: ['Fetch.continueRequest'];
		send(call[0], { requestId, ...call[1] }).catch(e => {
			// the page has been left in the meantime, and nobody waits for the script any more
			if (!/InterceptionId/.test(e.message)) throw e;
		});
	});
	await send('Fetch.enable', { patterns: [{ urlPattern: '*/_next/static/chunks/*.js' }] });
	await send('Network.enable');
	await send('Network.setCacheDisabled', { cacheDisabled: true });
	// everything the page has ever called itself
	await send('Page.addScriptToEvaluateOnNewDocument', {
		source: `window.was = new Set();
			new MutationObserver(() => was.add(document.getElementById('cover')?.className))
				.observe(document, { subtree: true, childList: true, attributeFilter: ['class'] });`,
	});
	const open = async how => {
		asked.clear();
		fails = how;
		await page.go(site.url);
	};
	const says = () => run(`document.getElementById('state').textContent`);

	await open((url, times) => !own(url) && times === 1);
	await until(`document.querySelector('#cover.ready')`, 30000, 'the loading page');
	const again = [...asked].filter(([url, times]) => !own(url) && times === 2).length;
	const was = await run('[...was].join()');
	ok(
		again > 1 && !was.includes('failed'),
		`a script that arrives the second time is not missed (${again} did; ${was})`,
	);

	await open(url => !own(url));
	await until(`document.querySelector('#cover.failed')`, 15000, 'word of what is missing');
	ok(/RELOAD/.test(await says()), `one that never arrives is (${await says()})`);

	await open(own);
	await until(`document.querySelector('#cover.failed')`, 15000, 'word of what is missing');
	ok(/CONNECTION/.test(await says()), `and so is one of the page itself (${await says()})`);
	await page.close();
}

// each browser wants to hear of the end
process.setMaxListeners(20);
const site = await openSite();
const limit = setTimeout(() => {
	console.log('CONTROLS  FAIL: time limit');
	process.exit(1);
}, 150000);
// two browsers at a time: more of them only hold each other up, and everything else on the machine
const parts = [menus, addresses, links, keys, sharing, rivals, races, boards, pad, touch, downloads];
const player = async () => {
	for (let part; (part = parts.shift());) await part(site).catch(e => ok(false, `${part.name}: ${e.message}`));
};
await Promise.all([player(), player()]);
clearTimeout(limit);
console.log(`CONTROLS          ${failed ? `${failed} FAILED,` : 'ok'}  ${passed + failed} checks`);
site.close();
process.exit(failed ? 1 : 0);
