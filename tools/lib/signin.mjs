// Drives signing in, in the real game with a pretend Google (google.ts): from a guest to an account and back, a second
// browser, another person at the same one, two tabs, and everything that can get in the way. tools/check runs this.
// What the server does by itself is tried by accounts.ts.
import { openChrome, sleep } from './chrome.mjs';
import { standIn } from './google.ts';
import { openSite, openSiteWithAccounts } from './site.ts';

let passed = 0;
let failed = 0;
function ok(yes, what) {
	if (yes) passed++;
	else failed++;
	console.log((yes ? '  pass  ' : '  FAIL  ') + what);
}
const same = (got, wanted, what) => {
	const [a, b] = [got, wanted].map(x => JSON.stringify(x));
	ok(a === b, a === b ? what : `${what}\n    -> ${a}\n       ${b}`);
};

const SIGN_IN = 'SIGN IN WITH GOOGLE';
/** A gamepad that only has buttons: window.press(i) pushes one for a moment. */
const PRETEND_PAD = `{
	const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
	const pad = { index: 0, id: 'pretend', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
	navigator.getGamepads = () => (window.press.ready ? [pad] : []);
	window.press = async i => {
		if (!window.press.ready) {
			window.press.ready = true;
			dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }));
		}
		for (const down of [true, false]) {
			Object.assign(buttons[i], { pressed: down, value: down ? 1 : 0 });
			await redline.frames(3);
		}
	};
}`;
/** What the game does a minute after a change, it does after a second. */
const HURRY = `{
	const { setTimeout } = window;
	window.setTimeout = (what, ms, ...more) => setTimeout(what, ms === 60000 ? 1000 : ms, ...more);
}`;
/** Whoever comes back from Google finds that the server does not say who they are. */
const UNHEARD = `if (location.hash.startsWith('#signin')) {
	const { fetch } = window;
	window.fetch = (what, how) => (String(what).endsWith('/api/me') ? Promise.reject(new TypeError()) : fetch(what, how));
}`;
/** The same, but the server has done what it was asked. */
const LOST = UNHEARD.replace(
	'Promise.reject(new TypeError())',
	'fetch(what, how).then(() => Promise.reject(new TypeError()))',
);
/** A clock that is two hours ahead. */
const AHEAD = `{ const { now } = Date; Date.now = () => now() + 7200000; }`;
let visitors = 0;

/** A browser of its own, at an address of its own, as the server counts how much comes from each. */
async function openGame(site, options = {}) {
	const page = await openChrome({ width: 960, height: 540, ...options });
	const { send, run, until, tap, tapOn } = page;
	await send('Network.enable');
	await send('Network.setExtraHTTPHeaders', { headers: { 'x-real-ip': `10.0.0.${++visitors}` } });
	await send('Page.addScriptToEvaluateOnNewDocument', { source: HURRY + PRETEND_PAD });
	/** Who they are at Google: see visit() in google.ts. Null while they have not decided yet. */
	const google = { who: null };
	await standIn(page, () => google.who);
	/** What the server was asked. */
	const asked = [];
	page.on('Network.requestWillBeSent', ({ request: { url } }) => {
		const { pathname } = new URL(url);
		if (pathname.startsWith('/api/')) asked.push(pathname.slice(5));
	});
	const wait = (expression, what = expression, ms = 10000) => until(expression, ms, what);
	const loaded = () =>
		wait(`!window.old && !!window.redline && !!document.querySelector('#cover.ready')`, 'the game', 30000);
	const begin = async () => {
		const says = await run(`document.getElementById('run').textContent`);
		await (options.touch ? tapOn('#run') : tap('Enter'));
		await wait(`redline.app.mode !== 'menu' || document.querySelector('.menu').dataset.at !== 'none'`);
		await run('redline.frames(3)');
		return says;
	};
	const leaving = () => run('window.old = true');
	const open = async (path = '') => {
		await leaving().catch(() => {});
		await page.go(`${site.url}${path}?dev`);
		await loaded();
	};
	const at = screen => wait(`document.querySelector('.menu').dataset.at === '${screen}'`, `the screen: ${screen}`);
	/** Choose a row. */
	const choose = async name => {
		await run(`redline.app.menu.pick('${name}')`);
		const on = await run(`document.querySelector('.row.on .name')?.textContent`);
		if (on !== name) throw new Error(`there is no ${name}, but ${on}`);
		await (options.touch ? tapOn('.row.on') : tap('Enter'));
	};
	const note = words => wait(`document.querySelector('.note')?.textContent.includes(${JSON.stringify(words)})`, words);
	return {
		...page,
		google,
		asked,
		wait,
		loaded,
		begin,
		leaving,
		open,
		at,
		choose,
		note,
		rows: () => run(`[...document.querySelectorAll('.row .name')].map(e => e.textContent)`),
		kept: key => run(`JSON.parse(localStorage['${key}'] ?? 'null')`),
		who: () => run(`JSON.parse(localStorage['redline.runner'] ?? 'null')`),
		/** Run a level as the autopilot does, or with falls, and see it judged. */
		async play(level, falls = false) {
			if (falls) {
				await run(`redline.app.play(redline.levels.indexOf('${level}'))`);
				await wait(`redline.app.mode === 'play'`);
			}
			const ms = await run(falls ? 'redline.again(true)' : `redline.replay('${level}')`);
			await wait(`!['sending', 'waiting'].includes(redline.app.result.standing.state)`, 'what the server says');
			await run('redline.frames(2)');
			await run('redline.app.menu.up()');
			await wait(`!!document.querySelector('.page.result.counted')`, 'the result');
			return ms;
		},
		/** Settings, over what is there. */
		async settings() {
			await run('redline.app.openSettings()');
			await at('settings');
			// the keys are those of the menu from the next picture on
			await run('redline.frames(2)');
		},
		/** To Google and back, as this person, from the row in the settings. */
		async signIn(sub) {
			google.who = { sub };
			await leaving();
			await choose(SIGN_IN);
			await loaded();
			return begin();
		},
		async type(text) {
			await run('redline.app.menu.stopTyping(true)');
			await choose('NAME');
			await send('Input.insertText', { text });
			await (options.touch
				? run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))`)
				: tap('Enter'));
		},
		offline: on =>
			send('Network.emulateNetworkConditions', {
				offline: on,
				latency: 0,
				downloadThroughput: -1,
				uploadThroughput: -1,
			}),
		noErrors(who) {
			const errors = page.log.filter(l => l.startsWith('ERROR') && !l.includes('/api/') && !l.includes('ERR_INTERNET'));
			ok(!errors.length, `no script errors: ${who}` + errors.map(e => '\n    -> ' + e.slice(0, 400)).join(''));
		},
	};
}

/** Who is on a board, as the server has it now. */
const onBoard = (page, board) =>
	page.run(`fetch('/api/board?' + new URLSearchParams({
		b: '${board}', rev: JSON.parse(localStorage['redline.records'])['${board}'].rev,
	}), { cache: 'no-store' }).then(a => a.json()).then(b => b.rows.map(r => [r.id, r.name, r.ms]))`);

/** To Google and back, and giving up at each point. Nothing is lost on the way. */
async function trips(site) {
	const page = await openGame(site);
	const { run, tap, wait, at, choose, note, google } = page;
	await page.open();
	same(await page.begin(), 'RUN', 'a guest starts as ever');
	const best = await page.play('run');
	const offer = await run(`document.querySelector('.standing').textContent`);
	ok(/RUNNER [0-9A-F]{4}.*SIGN IN TO CHOOSE A NAME/s.test(offer), 'a guest is told their name, and how to choose one');
	const guest = await page.who();
	same([guest.account, page.asked.includes('me')], [undefined, false], 'and nothing was asked about accounts');

	await tap('KeyF');
	await wait(`document.title === 'GOOGLE'`, 'Google');
	await run('history.back()');
	await wait(`!!window.redline`);
	if (await run(`!!document.querySelector('#cover')`)) await page.loaded().then(page.begin);
	await wait(`redline.app.mode === 'result' && !redline.app.menu.busy`);
	same(await run('redline.app.result.ms'), best, 'Back from Google leads to the result again');

	// a run that is no best, with the settings over it
	const slow = await page.play('run', true);
	ok(slow > best, `a run that is no best (${slow} against ${best})`);
	await page.settings();
	google.who = { deny: true };
	await page.leaving();
	await choose(SIGN_IN);
	await page.loaded();
	same(
		[await page.begin(), await run('location.pathname')],
		['GO ON', '/settings'],
		'whoever says no at Google is back',
	);
	await tap('Escape');
	await at('result');
	same(await run('redline.app.result.ms'), slow, 'and so is the run, which was no best');
	ok(await run(`!!redline.app.film`), 'with its film');
	await run(`Object.defineProperties(navigator, { canShare: { value: undefined },
		clipboard: { value: { writeText: async text => (window.copied = text) } } })`);
	await choose('SHARE');
	await wait('window.copied', 'a link');
	const shared = await run(`fetch('/api/shared?c=' + copied.split('/').at(-1)).then(a => a.json())`);
	same(shared.ms, slow, 'and it can still be shared');
	same(
		await run(`[redline.app.way.map(p => p.at).join(), history.state.depth]`),
		['title,series,play', 2],
		'the history fits',
	);

	// as far as the name, and no further
	await page.settings();
	await page.signIn('trips');
	await at('naming');
	same(
		await run(`[location.pathname, location.hash, document.querySelector('.row input').value]`),
		['/name', '', ''],
		'somebody new is asked for a name, which is empty',
	);
	await page.leaving();
	await run('location.reload()');
	await page.loaded();
	await page.begin();
	await at('naming');
	ok(true, 'also after a reload');
	await run('history.back()');
	await at('title');
	await wait(
		`fetch('/api/me', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
		.then(a => a.json()).then(a => a.state === 'guest')`,
		'a guest again',
	);
	same(await page.who(), { ...guest, met: true }, 'Back gives up, and the guest is who they were');
	await page.settings();
	await page.signIn('trips');
	await at('naming');
	await run('redline.app.menu.stopTyping(true)');
	await choose('NOT NOW');
	await at('settings');
	same(
		[(await page.rows()).includes(SIGN_IN), await page.who()],
		[true, { ...guest, met: true }],
		'and so does NOT NOW',
	);
	google.who = { sub: 'trips', fault: 'down' };
	await page.leaving();
	await choose(SIGN_IN);
	await page.loaded();
	await page.begin();
	await note('did not work');
	ok(true, 'it says so if Google does not answer');

	// and then all the way
	await page.signIn('trips');
	await at('naming');
	await page.type('ab');
	await note('3 to 16');
	await page.type('the owner');
	await note('not allowed');
	await page.type('trips one');
	await note('You are TRIPS ONE');
	const now = await page.who();
	same(
		[now.id, now.account, now.token],
		[guest.id, 'in', guest.token],
		'a name makes the account, of the runner they were',
	);
	same(
		(await onBoard(page, 'run')).filter(r => r[0] === guest.id),
		[[guest.id, 'TRIPS ONE', best]],
		'and the board says it',
	);
	await page.type('trips two');
	await note('You are TRIPS TWO');
	ok(true, 'the name can be another one');
	page.noErrors('there and back');
	await page.close();
}

/** One account in two browsers, which both have been played in. */
async function browsers(site) {
	const a = await openGame(site);
	const b = await openGame(site);
	const everywhere = p =>
		p.run(`JSON.stringify(Object.entries(JSON.parse(localStorage['redline.records']))
		.map(([b, r]) => [b, r.ms, !!r.sent]).sort())`);
	// as somebody who chose a name before there were accounts
	await a.open();
	await a.run(`redline.settings.name = 'OLD HAND'; redline.app.settingsChanged()`);
	await a.begin();
	const run = await a.play('run');
	const under = await a.play('under');
	await a.run(`redline.settings.music = 0.3; redline.app.settingsChanged(); redline.app.toMenu()`);
	await a.settings();
	await a.signIn('browsers');
	await a.at('naming');
	same(
		await a.run(`document.querySelector('.row input').value`),
		'OLD HAND',
		'the name that a guest had is there already',
	);
	await a.tap('Enter');
	await a.note('You are OLD HAND');
	const { id } = await a.who();
	a.asked.length = 0;
	await sleep(1500);
	same(a.asked, [], 'and who has just signed in is not asked about again');

	await b.open();
	await b.begin();
	const hurdle = await b.play('hurdle');
	// of a series that is not open, as if through somebody's link
	const walls = await b.play('walls');
	const slower = await b.play('run', true);
	ok(slower > run, 'another browser has a slower run on one level, and some on others');
	await b.run(`redline.settings.music = 0.9; redline.app.settingsChanged(); redline.app.toMenu()`);
	await b.settings();
	same(await b.signIn('browsers'), 'GO ON', 'it signs in to the same account');
	await b.note('You are OLD HAND');
	const all = JSON.stringify(Object.entries({ hurdle, run, under, walls }).map(([level, ms]) => [level, ms, true]));
	same([(await b.who()).id, await everywhere(b)], [id, all], 'and has all of its times');
	same(
		await b.run('[redline.settings.music, redline.settings.finished.slice().sort().join()]'),
		[0.3, 'hurdle,run,under'],
		'its settings, and what was finished in either',
	);
	await b.run(`redline.settings.ghost = 'best'; redline.app.settingsChanged()`);
	const race = async () => {
		await b.run(`redline.app.toMenu(); redline.app.play(redline.levels.indexOf('under'))`);
		await b.wait(`redline.app.mode === 'play'`);
	};
	await b.run(`window.real = fetch;
		window.fetch = (what, how) => what.includes('/api/tape')
			? Promise.resolve(Response.json({ error: 'busy' }, { status: 429 })) : real(what, how)`);
	await race();
	await b.run('window.fetch = real');
	await race();
	same(
		await b.run('[redline.app.rival.name, redline.app.rival.ms]'),
		['BEST', under],
		'a best run from elsewhere can be raced, also if there was no answer the first time',
	);
	ok(await b.run(`!!localStorage['redline.tape.under']`), 'and is kept');

	// the change gets to the other one when the game opens there
	await b.run('redline.app.toMenu()');
	await b.run(`Object.defineProperty(document, 'hidden', { value: true, configurable: true });
		document.dispatchEvent(new Event('visibilitychange')); delete document.hidden`);
	await sleep(500);
	await a.open();
	await a.begin();
	await a.wait(`redline.settings.ghost === 'best'`, 'the newest settings');
	same(await everywhere(a), all, 'the first browser learns of the run and the settings of the second');
	const { visit } = (await a.kept('redline.records')).walls;
	same([visit, await a.run('redline.settings.finished.length')], [true, 3], 'a level that was only visited stays one');
	const before = a.asked.length;
	await sleep(1500);
	same(a.asked.slice(before), [], 'and then asks for nothing more');

	// signed out: the next one is somebody new, and then the first is back
	await b.settings();
	await b.choose('SIGN OUT');
	await b.note('signed out');
	const left = await b.run(`[Object.keys(localStorage).filter(k => !k.startsWith('redline.away.')).sort().join(),
		redline.settings.finished.length, redline.settings.music, redline.app.menu.title.rows()[0].value().includes('silver')]`);
	same(left, ['redline,redline.runner', 0, 0.8, false], 'signing out leaves nothing to whoever plays next');
	const next = await b.who();
	ok(next.id !== id && !next.account, 'who is a new guest');
	await b.play('run', true);
	await b.run('redline.app.toMenu()');
	await b.settings();
	await b.signIn('another');
	await b.at('naming');
	await b.type('old hand');
	await b.note('OLD HAND is taken');
	await b.type('another');
	await b.note('You are ANOTHER');
	same(
		[(await b.who()).id, (await everywhere(b)).includes(`"run",${slower}`)],
		[next.id, true],
		'and can have an account as well',
	);
	await b.choose('SIGN OUT');
	await b.note('signed out');
	b.asked.length = 0;
	await b.signIn('browsers');
	await b.note('You are OLD HAND');
	same([(await b.who()).id, await everywhere(b)], [id, all], 'the first one has everything back');
	const tapes = await b.run(`Object.keys(localStorage).filter(k => k.startsWith('redline.tape.')).sort().join()`);
	same(
		[['hurdle', 'run', 'under', 'walls'].every(l => tapes.includes(l)), b.asked.includes('tape')],
		[true, false],
		'with the ghosts, which were still in the browser',
	);

	// it ends somewhere else, which does not matter for what is run
	await b.send('Network.clearBrowserCookies');
	await b.open();
	await b.begin();
	await b.wait(`JSON.parse(localStorage['redline.runner']).account === 'out'`, 'that the session is over');
	const wire = await b.play('wire');
	same(
		(await onBoard(b, 'wire')).filter(r => r[0] === id),
		[[id, 'OLD HAND', wire]],
		'after the session has ended, a run still counts for the account',
	);
	await b.run('redline.app.toMenu()');
	await b.settings();
	same(
		(await b.rows()).filter(r => /SIGN|ACCOUNT|FORGET|NAME/.test(r)),
		[SIGN_IN, 'DELETE ACCOUNT'],
		'and the settings offer to sign in again',
	);
	await b.signIn('browsers');
	await b.note('You are OLD HAND');

	// deleted in one, and so in both
	await a.settings();
	await a.choose('DELETE ACCOUNT');
	await a.note('Once more');
	same(
		(await onBoard(a, 'run')).some(r => r[0] === id),
		true,
		'DELETE ACCOUNT asks first',
	);
	await a.tap('Enter');
	await a.note('off every board');
	same(
		[await a.who(), await a.run('redline.settings.online'), (await a.rows()).includes(SIGN_IN)],
		[null, false, true],
		'and then there is no account',
	);
	await b.open();
	await b.begin();
	await b.wait(`!localStorage['redline.runner']`, 'that the account is gone');
	same(
		await b.run(`{
			const { run, hurdle } = JSON.parse(localStorage['redline.records']);
			[redline.settings.online, hurdle.ms, !!run, redline.settings.finished.includes('run')];
		}`),
		[false, hurdle, false, true],
		'the other browser learns of it, sends nothing any more, and keeps the times that were run there',
	);
	for (const p of [a, b]) p.noErrors('two browsers');
	await Promise.all([a.close(), b.close()]);
}

/** What one browser has not heard of what has been done in another. */
async function apart(site) {
	const a = await openGame(site);
	const b = await openGame(site);
	const signIn = async (page, name) => {
		await page.run('redline.app.toMenu(); redline.settings.online = true; redline.app.settingsChanged()');
		await page.settings();
		await page.signIn('apart');
		if (name) {
			await page.at('naming');
			await page.type(name);
		}
		await page.note('You are APART');
		return (await page.who()).id;
	};
	const leave = async page => {
		await page.choose('DELETE ACCOUNT');
		await page.tap('Enter');
		await page.note('off every board');
	};
	const sent = (page, level) => page.run(`JSON.parse(localStorage['redline.records']).${level}?.sent ?? false`);
	/** Who is on a board beside those who are there from the start: see shared.ts. */
	const ours = async (page, board) =>
		(await onBoard(page, board)).map(r => r[0]).filter(id => !/^(.)\1{15}$|^0{13}/.test(id));
	for (const page of [a, b]) {
		await page.open();
		await page.begin();
	}
	await a.play('run');
	const id = await signIn(a, 'apart');
	same(await signIn(b), id, 'one account in two browsers');

	// the game has forgotten who is here, and the browser still has the cookie
	await a.run('window.old = true; localStorage.clear(); location.reload()');
	await a.loaded();
	await a.begin();
	await a.play('under');
	const guest = await a.who();
	same(
		[guest.id !== id, await ours(a, 'under')],
		[true, [guest.id]],
		'whoever the game takes for a guest is one, whatever the cookie says',
	);
	await a.run('redline.app.toMenu()');
	await a.settings();
	await a.choose('FORGET ME');
	await a.tap('Enter');
	await a.note('off every board');
	await b.play('hurdle');
	same(
		[await ours(a, 'under'), await ours(b, 'hurdle'), (await b.who()).account],
		[[], [id], 'in'],
		'and FORGET ME does not end an account that they have not heard of',
	);
	same(await signIn(a), id, 'which they can sign in to');

	// deleted in one, while the other has a run open
	await leave(a);
	await b.run(`Object.defineProperties(navigator, { canShare: { value: undefined },
		clipboard: { value: { writeText: async text => (window.copied = text) } } })`);
	await b.choose('SHARE');
	await b.wait(`document.querySelector('.standing').textContent.includes('YOUR ACCOUNT HAS BEEN DELETED')`);
	same(
		[await b.who(), await b.run('[redline.settings.online, !!window.copied]'), await ours(b, 'hurdle')],
		[null, [false, false], []],
		'an account that has been deleted elsewhere shares nothing, and the browser says what has happened',
	);
	same([await sent(b, 'run'), await sent(b, 'hurdle')], [false, false], 'its times are still there, and on no board');
	const second = await signIn(b, 'apart');
	await b.wait(`JSON.parse(localStorage['redline.records']).hurdle.sent`, 'that the times are sent again');
	same([second !== id, await ours(b, 'hurdle')], [true, [second]], 'another account has them on the boards again');

	// the same, with what is theirs put away
	await b.choose('SIGN OUT');
	await b.note('signed out');
	await signIn(a);
	await leave(a);
	const third = await signIn(b, 'apart');
	await b.wait(`JSON.parse(localStorage['redline.records']).hurdle?.sent`, 'what was put away');
	same(
		[await ours(b, 'hurdle'), await b.run(`!!localStorage['redline.tape.hurdle']`)],
		[[third], true],
		'and so has one that was made while they were signed out',
	);

	// and with the next run
	await signIn(a);
	await leave(a);
	await b.play('wire');
	await b.wait(`document.querySelector('.standing').textContent.includes('YOUR ACCOUNT HAS BEEN DELETED')`);
	same([await b.who(), await ours(b, 'wire')], [null, []], 'a run is not put on a board for nobody either');

	// and on the way out, if there is something to tell the server
	await signIn(b, 'apart');
	await signIn(a);
	await leave(a);
	await b.run('redline.settings.music = 0.1; redline.app.settingsChanged()');
	await b.choose('SIGN OUT');
	await b.note('Your account has been deleted');
	same([await b.who(), (await b.rows()).includes(SIGN_IN)], [null, true], 'nor does SIGN OUT need an account');
	for (const p of [a, b]) p.noErrors('one browser without the other');
	await Promise.all([a.close(), b.close()]);
}

/** Different people at one browser, which has not heard of everything, and settings from elsewhere. */
async function strangers(site) {
	const a = await openGame(site);
	const b = await openGame(site);
	const signIn = async (page, sub, name) => {
		await page.run('redline.app.toMenu()');
		await page.settings();
		await page.signIn(sub);
		if (!name) return;
		await page.at('naming');
		await page.type(name);
	};
	/** While the game opens, this runs before it. */
	const during = async (page, source, what) => {
		const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', { source });
		await what();
		await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
	};
	const over = async page => {
		await page.send('Network.clearBrowserCookies');
		await page.open();
		await page.begin();
		await page.wait(`JSON.parse(localStorage['redline.runner']).account === 'out'`, 'that the session is over');
	};
	const has = page => page.run('[redline.settings.finished.join(), redline.settings.music]');
	const ours = async (page, board, id) => (await onBoard(page, board)).filter(r => r[0] === id).length;

	// settings from before anybody wrote down when they were changed
	await a.open();
	await a.begin();
	await signIn(a, 'xaver', 'xaver');
	await a.note('You are XAVER');
	await b.open();
	await b.run(`window.old = true; localStorage.redline = '{"music":0.3}'; location.reload()`);
	await b.loaded();
	await b.begin();
	await signIn(b, 'xaver');
	await b.note('You are XAVER');
	same(
		[(await has(b))[1], (await b.kept('redline')).at],
		[0.3, 1],
		'settings that nobody has chosen do not replace those of another browser',
	);

	await during(b, AHEAD, async () => {
		await b.open();
		await b.begin();
		await b.run(`redline.settings.music = 0.4; redline.app.settingsChanged()`);
		await sleep(1500);
		const before = b.asked.length;
		await b.run('redline.app.settingsChanged()');
		await sleep(1500);
		same(b.asked.slice(before), [], 'a clock that is ahead tells the server of a change once');
	});

	// somebody else signs in where a run is waiting, and nobody hears who. Then the account is deleted
	const signOut = async page => {
		await page.choose('SIGN OUT');
		await page.note('signed out');
	};
	const end = async page => {
		await page.choose('DELETE ACCOUNT');
		await page.tap('Enter');
		await page.note('off every board');
		await page.run('redline.settings.online = true; redline.app.settingsChanged()');
	};
	await signOut(a);
	await signIn(a, 'yves', 'yves');
	await a.note('You are YVES');
	const yves = await a.who();
	await signOut(a);
	await signIn(a, 'xaver');
	await a.note('You are XAVER');
	await b.open();
	await b.begin();
	await b.play('hurdle');
	await over(b);
	await b.run(`{
		const records = JSON.parse(localStorage['redline.records']);
		delete records.hurdle.sent;
		localStorage['redline.records'] = JSON.stringify(records);
	}`);
	b.asked.length = 0;
	await during(b, UNHEARD, () => signIn(b, 'yves'));
	await sleep(500);
	same(
		[(await b.who()).account, (await b.kept('redline.records')).hurdle.sent, b.asked.includes('run')],
		['joining', undefined, false],
		'a run that waits is not sent for somebody else who signs in',
	);
	await end(a);
	await b.open();
	await b.begin();
	await b.wait(`JSON.parse(localStorage['redline.runner']).account === 'in'`, 'who it is');
	same(
		[(await b.who()).id, await has(b), await b.kept('redline.records')],
		[yves.id, ['', 0.8], null],
		'and nothing of an account that has been deleted becomes theirs',
	);

	// put away twice, as the browser has not heard that they were there again
	await b.run('redline.settings.online = false; redline.app.settingsChanged()');
	await b.play('under');
	await b.run('redline.app.toMenu()');
	await b.settings();
	await signOut(b);
	await b.run('redline.settings.online = true; redline.app.settingsChanged()');
	await b.play('run');
	await during(b, LOST, () => signIn(b, 'yves'));
	await b.choose('SIGN OUT');
	await b.note('so they stay here');
	await b.open();
	await b.begin();
	await signIn(b, 'zoe', 'zoe');
	await b.note('You are ZOE');
	same(await has(b), ['', 0.8], 'whoever signs in next has nothing of theirs');
	await signOut(b);
	await signIn(b, 'yves');
	await b.note('You are YVES');
	await b.wait(`JSON.parse(localStorage['redline.records']).under?.sent`, 'the run that was put away first');
	same(
		[(await has(b))[0], await ours(b, 'under', yves.id), await ours(b, 'run', yves.id)],
		['run,under', 1, 1],
		'and they have all of it back, whenever it was put away',
	);

	// nor if they are new
	await over(b);
	await signIn(a, 'yves');
	await a.note('You are YVES');
	await end(a);
	await signIn(b, 'will', 'will');
	await b.note('You are WILL');
	same(
		[await has(b), await b.kept('redline.records'), (await b.who()).id === yves.id],
		[['', 0.8], null, false],
		'nor of somebody who is new',
	);
	for (const p of [a, b]) p.noErrors('strangers');
	await Promise.all([a.close(), b.close()]);
}

/** No connection, ONLINE off, and another tab. */
async function troubles(site) {
	const page = await openGame(site);
	const { run, wait, choose, note, at } = page;
	await page.open();
	await page.begin();
	await page.play('run');
	await run('redline.app.toMenu()');
	await page.settings();
	await page.offline(true);
	await choose(SIGN_IN);
	await note('No connection');
	same(await run('location.pathname'), '/settings', 'without a connection nobody is sent to Google');
	await page.offline(false);
	await run(`redline.settings.online = false; redline.app.settingsChanged()`);
	page.asked.length = 0;
	await choose(SIGN_IN);
	await note('ONLINE on first');
	same(page.asked, [], 'with ONLINE off there is no signing in, and no question');
	await run(`redline.settings.online = true; redline.app.settingsChanged()`);
	await page.signIn('troubles');
	await at('naming');
	await page.offline(true);
	await page.type('troubles');
	await note('No connection');
	await page.offline(false);
	await run('redline.app.menu.stopTyping(true)');
	await choose('TAKE THIS NAME');
	await note('You are TROUBLES');
	ok(true, 'a name waits for the connection');
	await page.offline(true);
	await page.type('trouble');
	await note('You are still TROUBLES');
	await choose('SIGN OUT');
	await note('You are still signed in');
	await choose('DELETE ACCOUNT');
	await page.tap('Enter');
	await note('No connection');
	same(
		[(await page.who()).account, (await page.kept('redline.records')).run.sent],
		['in', true],
		'without a connection all stays as it is',
	);
	await page.offline(false);

	// another tab: a whole game in a frame, which has the same storage
	await run(`new Promise(done => {
		const frame = document.createElement('iframe');
		Object.assign(frame, { src: '/?dev', onload: done });
		frame.style.cssText = 'position: fixed; width: 300px; height: 200px; opacity: 0; pointer-events: none';
		document.body.append(frame);
	})`);
	const tab = 'frames[0].redline';
	await wait(`!!${tab} && !!frames[0].document.querySelector('#cover.ready')`, 'another tab', 30000);
	await run(`frames[0].document.getElementById('run').click()`);
	await wait(`frames[0].document.querySelector('.menu').dataset.at === 'title'`);
	await run(`${tab}.app.openSettings()`);
	const there = () =>
		run(`[...frames[0].document.querySelectorAll('.row .name')].map(e => e.textContent)
		.filter(r => /SIGN|ACCOUNT|NAME/.test(r)).join()`);
	same(await there(), 'NAME,SIGN OUT,DELETE ACCOUNT', 'another tab knows who is signed in');
	await choose('SIGN OUT');
	await note('signed out');
	await sleep(300);
	// two frames have one history, which real tabs do not, so it may have gone back with the other
	await run(`${tab}.app.openSettings()`);
	same([await there(), await run(`${tab}.settings.finished.length`)], [SIGN_IN, 0], 'and when they have signed out');
	// what it does now is the next one's
	await run(`${tab}.settings.music = 0.5; ${tab}.app.settingsChanged()`);
	const { whose, finished, music } = await page.kept('redline');
	same([whose, finished, music], ['', [], 0.5], 'from then on it is a guest as well');
	await page.signIn('troubles');
	await note('You are TROUBLES');
	same((await page.kept('redline')).finished, ['run'], 'signed in again');

	// nothing at all with ONLINE off, except for getting out
	await run(`redline.settings.online = false; redline.app.settingsChanged()`);
	page.asked.length = 0;
	await page.open();
	await page.begin();
	await page.play('under');
	await run('redline.app.toMenu()');
	await sleep(500);
	same(page.asked, [], 'with ONLINE off nothing is asked and nothing sent, signed in or not');
	await page.settings();
	await choose('SIGN OUT');
	await note('signed out');
	same(page.asked, ['out'], 'but one can sign out');
	const away = await run(
		`Object.keys(localStorage).filter(k => k.startsWith('redline.away.') && k.endsWith('tape.under')).length`,
	);
	same(away, 1, 'and the run that was not sent is kept');
	await run(`redline.settings.online = true; redline.app.settingsChanged()`);
	await page.signIn('troubles');
	await wait(`JSON.parse(localStorage['redline.records']).under?.sent`, 'that it is sent after all');
	ok(true, 'until they sign in again, and then it is sent');

	// no room
	const room = most =>
		run(`{
		const { setItem } = Storage.prototype;
		window.roomy ??= setItem;
		Storage.prototype.setItem = ${
			most
				? `function (key, text) {
			if (${most}) throw new DOMException('full', 'QuotaExceededError');
			roomy.call(this, key, text);
		}`
				: 'roomy'
		};
	}`);
	await room(`key.startsWith('redline.away.')`);
	await choose('SIGN OUT');
	await note('no room to put them away');
	same(
		[(await page.who()).account, (await page.kept('redline')).finished.length],
		['out', 2],
		'without room to put anything away it stays where it is',
	);
	await room('text.length > 2000');
	page.asked.length = 0;
	await choose(SIGN_IN);
	await note('no room left');
	same(
		[page.asked, await run('location.pathname + redline.app.menu.busy')],
		[[], '/settingsfalse'],
		'and nobody is sent to Google whom this browser could not remember',
	);
	await room('');

	// signed out again before the server has answered
	const fresh = await openGame(site);
	await fresh.open();
	await fresh.begin();
	const ran = await fresh.play('hurdle');
	await fresh.run('redline.app.toMenu()');
	await fresh.settings();
	const before = await fresh.who();
	await fresh.send('Page.addScriptToEvaluateOnNewDocument', { source: UNHEARD });
	await fresh.signIn('troubles');
	await fresh.wait(`JSON.parse(localStorage['redline.runner']).account === 'joining'`, 'who is signing in');
	await fresh.choose('SIGN OUT');
	await fresh.note('so they stay here');
	same(
		[await fresh.who(), (await fresh.kept('redline.records')).hurdle.ms],
		[{ ...before, met: true }, ran],
		'whoever signs out before the server has heard of them is the guest they were, with their times',
	);
	fresh.noErrors('no answer');
	await fresh.close();
	page.noErrors('troubles');
	await page.close();
}

/** The name with a gamepad, and with a thumb. */
async function hands(site) {
	const pad = await openGame(site);
	await pad.open('settings');
	await pad.run('press(0)');
	await pad.at('settings');
	await pad.signIn('pad');
	await pad.at('naming');
	const press = (...buttons) => pad.run(`(async () => { for (const b of [${buttons}]) await press(b); })()`);
	const [A, B, UP, DOWN, LEFT, RIGHT] = [0, 1, 12, 13, 14, 15];
	await pad.run('redline.app.menu.stopTyping(true)');
	// C, B, extra, and that one away again. Then A
	await press(A, UP, UP, UP, RIGHT, UP, RIGHT, RIGHT, LEFT);
	const typed = await pad.run(`document.querySelector('.row input').value`);
	same(typed, 'CBA', 'a pad can spell a name');
	await press(DOWN);
	same(await pad.run(`document.querySelector('.row input').value`), 'CB-', 'in both directions');
	await press(UP, A);
	await pad.note('You are CBA');
	ok(true, 'and A takes it');
	await press(B);
	await pad.wait(`document.querySelector('.menu').dataset.at === 'title'`);
	pad.noErrors('a pad');
	await pad.close();

	const phone = await openGame(site, { width: 740, height: 340, scale: 2, touch: true });
	await phone.open('settings');
	await phone.begin();
	await phone.at('settings');
	await phone.signIn('thumb');
	await phone.at('naming');
	const fits = await phone.run(`[...document.querySelectorAll('.page.naming > *, .page.naming .row')].every(e => {
		const { left, top, right, bottom } = e.getBoundingClientRect();
		return left >= -60 && top >= 0 && right <= innerWidth && bottom <= innerHeight;
	})`);
	ok(fits, 'the screen for the name fits on a small phone');
	await phone.type('thumb');
	await phone.note('You are THUMB');
	ok(true, 'and a tap and its keyboard are enough');
	phone.noErrors('a phone');
	await phone.close();
}

/** Where there are no accounts, all is as it was. */
async function without(site) {
	const page = await openGame(site);
	// there were some once
	const called = { called: 'RUNNER 0000', token: '12'.repeat(32), id: 'ab'.repeat(8) };
	const source = `if (!localStorage['redline.runner']) localStorage['redline.runner'] = '${JSON.stringify(called)}'`;
	await page.send('Page.addScriptToEvaluateOnNewDocument', { source });
	await page.open();
	await page.begin();
	await page.play('run');
	const says = await page.run(`document.querySelector('.standing').textContent`);
	await page.run('redline.app.toMenu()');
	await page.settings();
	await page.type('nobody');
	await page.note('You are NOBODY on every board');
	const rows = (await page.rows()).filter(r => /SIGN|ACCOUNT|FORGET|NAME/.test(r));
	same(
		[rows, /CHANGE BOTH IN SETTINGS/.test(says), page.asked.filter(a => !['run', 'board', 'name'].includes(a))],
		[['NAME', 'FORGET ME'], true, []],
		'without accounts guests choose a name as before, and nobody hears of Google',
	);
	await page.run('redline.app.toMenu()');
	await page.settings();
	same(
		[await page.run(`document.querySelector('.row input').value`), (await onBoard(page, 'run'))[0][1]],
		['NOBODY', 'NOBODY'],
		'also where somebody has been called something else by a server that had them',
	);

	// a time whose tape is gone, and which no board has ever had
	await page.run(`{
		const records = JSON.parse(localStorage['redline.records']);
		delete records.run.sent;
		delete localStorage['redline.tape.run'];
		localStorage['redline.records'] = JSON.stringify(records);
	}`);
	await page.open();
	await page.begin();
	await page.settings();
	await page.choose('FORGET ME');
	await page.tap('Enter');
	await page.note('off every board');
	ok((await page.kept('redline.records')).run?.ms > 0, 'and FORGET ME leaves them every time they have run');
	page.noErrors('without accounts');
	await page.close();
}

process.setMaxListeners(20);
const limit = setTimeout(() => {
	console.log('SIGNING IN  FAIL: time limit');
	process.exit(1);
}, 150000);
const only = process.argv[2];
const parts = [browsers, apart, strangers, trips, troubles, hands, without].filter(p => !only || p.name === only);
const player = async () => {
	for (let part; (part = parts.shift());) {
		// boards of its own: the autopilot's runs are all alike, and nobody can send what somebody else has sent
		const site = await (part === without ? openSite() : openSiteWithAccounts());
		await part(site).catch(e => ok(false, `${part.name}: ${e.message}`));
		site.close();
	}
};
await Promise.all([player(), player()]);
clearTimeout(limit);
console.log(`SIGNING IN        ${failed ? `${failed} FAILED,` : 'ok'}  ${passed + failed} checks`);
process.exit(failed ? 1 : 0);
