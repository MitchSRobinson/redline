// The public pages: what is on them, what search engines are told, that they do without the game and without any script, and
// the ways between them and the game. node tools/lib/pages.mjs. tools/check runs this. The boards are those of crowd.ts.
// How seldom they ask the database is for kept.ts to check, and how much code they load for published.mjs.
import zlib from 'node:zlib';
import { ROWS } from '../../server/kept.ts';
import { PRIVACY_PAGE, boardPage, runnerPage } from '../../src/game/pages.ts';
import { boardList, courseAt, runOf } from '../../src/game/places.ts';
import { gap } from '../../src/game/settings.ts';
import { LEVELS } from '../../src/levels/index.ts';
import { goalsOf } from '../../src/levels/medals.ts';
import { openChrome } from './chrome.mjs';
import { EMPTY, FULL, everywhere, once } from './crowd.ts';
import { shared } from './shared.ts';
import { built, serveCrowd } from './site.ts';

/** KB of a page with a hundred runners on it, compressed. */
const LARGEST = 22;
const PUBLIC = 'https://redline-parkour.vercel.app';

let passed = 0;
let failed = 0;
function ok(yes, what) {
	if (yes) passed++;
	else failed++;
	console.log((yes ? '  pass  ' : '  FAIL  ') + what);
}
const same = (got, wanted, what) => {
	const good = JSON.stringify(got) === JSON.stringify(wanted);
	ok(good, good ? what : `${what}: got ${JSON.stringify(got)?.slice(0, 400)}, not ${JSON.stringify(wanted)}`);
};

const site = await serveCrowd(built());
const full = boardPage(FULL.board).slice(1);
const empty = boardPage(EMPTY).slice(1);
const nova = runnerPage(everywhere.id).slice(1);

/** A page, and what it says about itself. */
async function read(where) {
	const a = await fetch(site.url + where);
	const html = await a.text();
	const find = pattern => html.match(pattern)?.[1]?.replaceAll('&amp;', '&') ?? null;
	// the numbers in front of the rows, and their names
	const rows = [
		...html.matchAll(/class="number" role="cell">([^<]*)<.*?class="name" role="cell"><a href="([^"]*)"[^>]*>([^<]*)</g),
	];
	return {
		status: a.status,
		html,
		rows: rows.map(([, number, href, name]) => ({ number, href, name })),
		title: find(/<title>(.*?)<\/title>/),
		description: find(/<meta name="description" content="(.*?)"/),
		behind: [...html.matchAll(/class="more" role="cell">(.*?)</g)].map(m => m[1]),
		heading: find(/<h1.*?>(.*?)<\/h1>/),
		canonical: find(/<link rel="canonical" href="(.*?)"/),
		picture: find(/<meta property="og:image" content="(.*?)"/),
		listed: !/<meta name="robots" content="noindex/.test(html) && !a.headers.get('x-robots-tag'),
		header: a.headers.get('x-robots-tag'),
		kept: a.headers.get('x-nextjs-cache'),
	};
}

/** Without a browser: what a crawler and a chat app get. */
async function served() {
	const all = await read('boards');
	same(
		[all.status, all.heading, all.canonical, all.listed, all.rows.length],
		[200, 'BOARDS', `${PUBLIC}/boards`, true, boardList().length],
		'all boards are on one page, which may be listed',
	);
	const wrong = [];
	for (const board of boardList()) {
		const where = boardPage(board);
		const { status, title, canonical, listed, picture } = await read(where.slice(1));
		const wanted = [200, `${courseAt(runOf(board))} BOARD / REDLINE`, PUBLIC + where, true];
		const good = JSON.stringify([status, title, canonical, listed]) === JSON.stringify(wanted);
		if (!good || !picture?.startsWith(`${PUBLIC}/boards/picture/`) || !all.html.includes(`href="${where}"`))
			wrong.push(where);
	}
	same(wrong, [], 'each board has a page of its own, which may be listed, and the first leads to all of them');

	const first = await read(full);
	same(
		[first.rows.length, first.rows[0], first.rows[99].number],
		[ROWS, { number: '1', href: runnerPage(everywhere.id), name: 'NOVA' }, '100'],
		'a page has a hundred runners, and each leads to their own',
	);
	const size = Math.round(zlib.gzipSync(first.html).length / 1000);
	ok(size <= LARGEST, `and ${size} KB, of ${LARGEST} at most`);
	const races = [...first.html.matchAll(/<a href="\/play\/run\/vs\/[0-9a-f]{16}" rel="nofollow"/g)].length;
	same(races, 50, 'the first fifty can be raced');
	const loose = [...first.html.matchAll(/<a [^>]*href="[^"]*(?:\/runners\/|\/vs\/|page=)[^>]*>/g)].filter(
		([a]) => !/rel="[^"]*nofollow/.test(a),
	);
	same(loose, [], 'and no link to a person, a race or a later page is to be followed');

	const last = await read(`${full}?page=4`);
	same(
		[last.status, last.rows.length, last.rows[0].number, last.listed, last.canonical],
		[200, 40, '301', false, `${PUBLIC}/${full}`],
		'the last page has the rest, and is not to be listed',
	);
	const best = goalsOf(LEVELS[0]).REDLINE - 480;
	same([first.behind[0], last.behind[39]], ['', gap(99_000 - best)], 'whoever is behind, is behind the first of all');
	ok(
		last.html.includes(`href="/${full}"`) && last.html.includes('aria-current="page">4<'),
		'it leads back to the first',
	);
	const found = await read(`${full}?q=sprinter+1`);
	ok(
		found.rows.length > 5 && found.rows.every(r => r.name.startsWith('SPRINTER 1')) && !found.listed,
		`a search finds all who have it in their name (${found.rows.length}), and is not to be listed`,
	);
	ok(
		found.rows[0].number !== '1' && found.html.includes('value="sprinter 1"'),
		'with the ranks they have on the board',
	);
	ok(found.behind[0], `and how far they are behind the first (${found.behind[0]})`);
	const many = await read(`${full}?q=runner&page=2`);
	ok(
		many.rows.length === ROWS && many.html.includes(`/${full}?q=runner&amp;page=3`),
		'what is found has pages as well',
	);
	const none = await read(`${full}?q=%22%3E%3Cscript%3Ehacked()%3C/script%3E`);
	ok(
		none.status === 200 && !none.rows.length && /NO ONE HERE/.test(none.html) && !none.html.includes('<script>hacked'),
		'nonsense finds nobody, and is only text',
	);
	const nobody = await read(empty);
	ok(!nobody.rows.length && /NO ONE YET/.test(nobody.html) && nobody.listed, 'an empty board says so');
	const nothing = await read(`${full}?q=`);
	same([nothing.rows.length, nothing.canonical], [ROWS, `${PUBLIC}/${full}`], 'looking for nothing finds everybody');
	const same1 = await read(`${full}?utm_source=x`);
	same([same1.kept, same1.canonical], ['HIT', `${PUBLIC}/${full}`], 'anything else behind an address is the same page');

	const runner = await read(nova);
	same(
		[runner.status, runner.heading, runner.title, runner.canonical, runner.listed, runner.header],
		[200, 'NOVA', 'NOVA / REDLINE', `${PUBLIC}/${nova}`, false, 'noindex'],
		'a runner has a page, which is not to be listed',
	);
	ok(
		runner.rows.length === 32 + 2 && /SHARED RUNS/.test(runner.html) && /href="\/race\/more/.test(runner.html),
		`with every board they are on, and what they share (${runner.rows.length})`,
	);
	// whoever listens to a table hears the head of each cell
	const tables = [all, first, last, runner].flatMap(({ html }) => html.split('role="table"').slice(1));
	const uneven = tables.filter(t => {
		const [heads, ...rows] = t.split('role="row"').slice(1);
		const count = (text, role) => text.split(`role="${role}"`).length;
		return rows.some(r => count(r, 'cell') !== count(heads, 'columnheader'));
	});
	same([tables.length, uneven.length], [10, 0], 'each column has its name');
	const far = await read(runnerPage(once.id).slice(1));
	same(
		[far.rows.length, far.rows[0].href],
		[1, `/${full}?page=4#${once.id}`],
		'a rank leads to their row on the board',
	);
	ok((await read(far.rows[0].href.slice(1))).html.includes(`id="${once.id}"`), 'where they are');

	const missing = [
		...['boards/nowhere', 'boards/series', 'boards/series/nowhere', 'boards/wire/board', 'boards/some', 'boards/%ff'],
		...[`${full}?page=5`, `${full}?page=0`, `${full}?page=x`, `${full}?page=1&page=2`, `${empty}?page=2`],
		...['runners', 'runners/x', 'runners/0123456789abcdef', `${nova}/x`, 'nowhere', 'play/wire/vs/x'],
	];
	const gone = await Promise.all(missing.map(async where => [where, await read(where)]));
	same(
		gone.filter(([, { status, listed }]) => status !== 404 || listed).map(([where]) => where),
		[],
		'what there is not is not found',
	);
	// WIRE is not wire. Each of these has one of many spellings, and there are as many of the pictures
	const spelled = [
		...['boards/nowhere', 'boards/WIRE', 'boards/wIre/', 'boards/Series/air', 'boards/series/AIR'],
		...['boards/picture/WIRE', 'boards/some/WIRE', `play/Wire/vs/${shared.slow.id}`, `PLAY/wire/vs/${shared.slow.id}`],
		...['play/wire/vs/AAAAAAAAAAAAAAAA', 'series/AIR/vs/AAAAAAAAAAAAAAAA'],
	];
	same(
		(await Promise.all(spelled.map(read))).map(({ status, heading, kept }) => [status, heading, kept].join()),
		spelled.map(() => '404,NOTHING HERE.,HIT'),
		'and there is one page that says so, which needs no script',
	);
	// each of these would be one more thing to keep
	const made = await Promise.all(
		[`${full}?page=2`, `${full}?q=a`, nova, 'boards/nowhere'].map(async where => [
			(await read(where)).kept,
			(await read(where)).kept,
		]),
	);
	same(
		made,
		[
			[null, null],
			[null, null],
			[null, null],
			['HIT', 'HIT'],
		],
		'nothing is kept for an address that anybody can make up',
	);

	const robots = await (await fetch(`${site.url}robots.txt`)).text();
	ok(!/Disallow/i.test(robots) && robots.includes(`Sitemap: ${PUBLIC}/sitemap.xml`), 'robots.txt keeps nobody out');
	const map = [...(await (await fetch(`${site.url}sitemap.xml`)).text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]);
	same(
		map,
		[`${PUBLIC}/`, `${PUBLIC}/boards`, PUBLIC + PRIVACY_PAGE, ...boardList().map(b => PUBLIC + boardPage(b))],
		'the sitemap has the game, the boards and what is stored of whom',
	);
	for (const where of [
		`boards/picture/${FULL.board}`,
		`boards/picture/${EMPTY}`,
		'boards/picture/series/walls',
		`${nova}/picture.png`,
	]) {
		const a = await fetch(site.url + where);
		const { byteLength } = await a.arrayBuffer();
		ok(
			a.headers.get('content-type') === 'image/png' && byteLength < 300_000,
			`a picture for chats: ${where} (${Math.round(byteLength / 1000)} KB)`,
		);
	}
	same((await fetch(`${site.url}runners/0123456789abcdef/picture.png`)).status, 404, 'but none of nobody');
	const again = await fetch(`${site.url}${nova}/picture.png?n=1`, { redirect: 'manual' });
	same([again.status, again.headers.get('location')], [308, `/${nova}/picture.png`], 'and not one for every query');
	same(
		[runner, far, first, nobody].map(({ description }) => /Race their/.test(description)),
		[true, false, true, false],
		'nobody is asked to race a ghost that is not there',
	);
}

/** Where the browser is, once it has arrived. */
async function arrived(page, path) {
	const there = `location.pathname + location.search + location.hash === '${path}' && document.readyState === 'complete'`;
	return page.until(there, 15000).then(
		() => true,
		async () => {
			const where = `[location.href, document.activeElement.textContent, document.querySelector('.menu')?.innerText]`;
			console.log(`  W     at ${JSON.stringify(await page.run(where)).slice(0, 400)}, not ${path}`);
			return false;
		},
	);
}
const noErrors = (page, who) => {
	const errors = page.log.filter(l => l.startsWith('ERROR') && !l.includes('404'));
	ok(!errors.length, `no script errors ${who}${errors.map(e => `\n    -> ${e.slice(0, 300)}`).join('')}`);
};

/** With scripts turned off, and with a keyboard. */
async function plain() {
	const page = await openChrome({ width: 1280, height: 720 });
	const { send, go, tap, run, log } = page;
	const wide = (await read(`${full}?q=wwww`)).rows[0].href;
	const asked = [];
	page.on('Network.requestWillBeSent', ({ request: { url } }) => asked.push(new URL(url).pathname));
	await send('Network.enable');
	await send('Emulation.setScriptExecutionDisabled', { value: true });
	await go(site.url + full);
	ok(await arrived(page, `/${full}`), 'without scripts a board is there');
	const heading = await run(`document.querySelector('h1').innerText + document.querySelectorAll('.rows .row').length`);
	same(heading, `RUN${ROWS}`, 'with everybody on it');
	await run(`document.querySelector('input').focus()`);
	await send('Input.insertText', { text: 'wwww' });
	await tap('Enter');
	ok(await arrived(page, `/${full}?q=wwww`), 'a name can be looked for');
	same(await run(`document.querySelectorAll('.rows .row').length`), 1, 'and is found');
	await run(`document.querySelector('.rows .row .name a').focus()`);
	await tap('Enter');
	ok(await arrived(page, wide), 'a row leads to the runner');
	same(
		asked.filter(path => /^\/(models|ghosts|light|audio|api)\//.test(path)),
		[],
		'and nothing of the game is asked for',
	);
	noErrors({ log }, 'there');
	await page.close();
}

/** On each size of window everything fits, and no name is too long. */
async function fits() {
	const wide = (await read(`${full}?q=wwww`)).rows[0].href.slice(1);
	const where = [
		'boards',
		full,
		`${full}?page=4`,
		`${full}?page=4#${once.id}`,
		`${full}?q=wwww`,
		`${full}?q=zzz`,
		empty,
		boardPage('series:walls').slice(1),
		nova,
		wide,
		PRIVACY_PAGE.slice(1),
		'nowhere',
	];
	const sizes = {
		phone: [390, 844],
		narrow: [360, 640],
		small: [320, 568],
		sideways: [844, 390],
		short: [667, 375],
		shorter: [568, 320],
		// a desk where everything is twice and three times as large
		twice: [640, 360],
		thrice: [427, 240],
		half: [756, 860],
		desk: [1280, 720],
		large: [2200, 1100],
	};
	const page = await openChrome({});
	// there is one link more for somebody who is on the boards
	await page.go(`${site.url}nowhere`);
	await page.run(`localStorage['redline.runner'] = JSON.stringify({ id: '${everywhere.id}' });
		localStorage['redline.records'] = '{"run":{"sent":true}}'`);
	const wrong = [];
	for (const [name, [width, height]] of Object.entries(sizes)) {
		await page.send('Emulation.setDeviceMetricsOverride', {
			width,
			height,
			deviceScaleFactor: 1,
			mobile: width < 900 && height < 900,
		});
		for (const path of where) {
			await page.go(site.url + path);
			await arrived(page, `/${path}`);
			const out = await page.run(`(async () => {
				await document.fonts.ready;
				await Promise.all(document.getAnimations().map(a => a.finished));
				const main = document.querySelector('main');
				const style = getComputedStyle(main);
				const box = main.getBoundingClientRect();
				const [left, right] = [box.left + parseFloat(style.paddingLeft), box.right - parseFloat(style.paddingRight)];
				const out = [];
				// a phone makes its window wider when something sticks out
				if (innerWidth > ${width} || document.documentElement.scrollWidth > ${width}) out.push('sticks out');
				const inside = (el, from, to) => {
					const range = document.createRange();
					range.selectNodeContents(el);
					const b = range.getBoundingClientRect();
					if (b.width && (b.left < from - 2 || b.right > to + 2)) out.push(el.textContent.slice(0, 20));
				};
				for (const el of main.querySelectorAll('h1, h2, .creed, .goals, form, .row .time, .row .name, .row small, .pages')) inside(el, left, right);
				for (const el of document.querySelectorAll('aside p:not(.slabs)')) inside(el, 0, innerWidth);
				const header = [...document.querySelectorAll('header .home, header nav a')].map(el => el.getBoundingClientRect());
				if (header.length !== 4 || header.some((b, i) => b.right > (header[i + 1]?.left ?? ${width}))) out.push('header');
				// behind it is the city, unless it lies on top of the page
				const city = document.querySelector('.city').getBoundingClientRect();
				if (city.height >= innerHeight && header.at(-1).right > right + 2) out.push('header under the city');
				// a name in one word is not broken, but for the widest there is
				for (const el of main.querySelectorAll('.row .name a'))
					if (!/ |W{9}/.test(el.textContent) && el.getClientRects().length > 1) out.push(el.textContent + ' in pieces');
				// the end of the page, and the buttons over the city, can be seen
				const slab = document.querySelector('.slab');
				if (slab && slab.getBoundingClientRect().bottom > innerHeight) out.push('button');
				return out.join(', ');
			})()`);
			if (out) wrong.push(`${name} /${path}: ${out}`);
		}
	}
	same(wrong, [], 'on every size of window everything has its place');
	noErrors(page, 'on any page');
	await page.close();
}

/** From the pages into a race, from the game to the pages, and back. */
async function ways() {
	const page = await openChrome({ width: 960, height: 540 });
	const { run, until, tap, go, send } = page;
	const pressed = async (from, selector, to) => {
		await go(site.url + from);
		await arrived(page, `/${from}`);
		await page.click(...(await page.middle(selector)));
		return arrived(page, to);
	};
	const became = (expression, ms = 8000) =>
		until(expression, ms).then(
			() => true,
			() => false,
		);
	const ready = () => until(`document.querySelector('#cover.ready')`, 30000, 'the loading page');
	const race = `/play/hurdle/vs/${shared.slow.id}`;
	ok(await pressed('boards/hurdle', '.rows .go a', race), 'a race starts from a row of a board');
	await ready();
	ok(
		(await run(`document.querySelector('#cover .name').textContent`)) === shared.slow.name,
		'against whoever is in it',
	);
	await tap('Enter');
	ok(await became(`document.documentElement.dataset.mode === 'play'`), 'with one press');
	ok(await pressed(runnerPage(shared.slow.id).slice(1), 'aside .slab', race), 'and from the page of a runner');

	const titles = [];
	for (const where of ['runners/0123456789abcdef', `${full}?page=9`, 'play/wire/vs/AAAAAAAAAAAAAAAA']) {
		await go(site.url + where);
		await became(`document.querySelector('h1')?.textContent === 'NOTHING HERE.'`);
		titles.push(await run('document.title'));
	}
	same(titles, Array(3).fill('NOT HERE / REDLINE'), 'a page about nobody says so in the tab as well');

	// the game, and a run of its own, which takes its time on the way to the server
	const begin = async path => {
		await go(`${site.url}${path}?dev`);
		await until(`!!window.redline && !!document.querySelector('#cover.ready')`, 30000, 'the loading page');
		await tap('Enter');
	};
	const at = name => became(`document.querySelector('.menu').dataset.at === '${name}' && !redline.app.menu.busy`);
	const choose = async name => {
		const selected = () => run(`document.querySelector('.row.on .name')?.textContent`);
		for (let i = 0; i < 20 && (await selected()) !== name; i++) await tap('ArrowUp');
		await tap('Enter');
	};
	await begin('');
	await became(`document.documentElement.dataset.mode === 'play'`);
	await run(`window.fetch = new Proxy(fetch, { apply: async (f, w, a) => {
		if (a[0] === '/api/run') await new Promise(done => setTimeout(done, 1500));
		return Reflect.apply(f, w, a);
	} })`);
	await run(`redline.replay('wire')`);
	await run(`redline.app.leave('/boards/wire')`);
	ok(await arrived(page, '/boards/wire'), 'whoever leaves while a run is on its way');
	const sent = await run(`JSON.parse(localStorage['redline.records']).wire.sent`);
	const { id } = JSON.parse(await run(`localStorage['redline.runner']`));
	const mine = async () =>
		run(`getComputedStyle(document.querySelector('.name:has([href="${runnerPage(id)}"])'), '::after').content`);
	const marked = await mine().catch(e => e.message);
	ok(sent === true && marked === '"YOU"', `finds it on the board, marked as theirs (${marked})`);
	ok(await pressed('boards/wire', 'nav a[rel]', runnerPage(id)), 'and their own page');

	await begin('series/footwork');
	await at('series');
	await tap('Escape');
	await at('title');
	await choose('BOARDS');
	ok(await arrived(page, '/boards'), 'the title leads to the boards');
	const { entries, currentIndex } = await send('Page.getNavigationHistory');
	await send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id });
	ok(await became(`!!window.redline && location.pathname === '/'`, 30000), 'and Back to the game');
	// a browser may have kept the game as it was left, which Chrome does not with its graphics
	await begin('series/footwork');
	await at('series');
	const left = `redline.app.menu.busy = true;
		dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); redline.app.menu.busy`;
	ok((await run(left)) === false, 'which goes on, if it was still there');
	await begin('play/hurdle/board');
	await at('board');
	await became(`document.querySelectorAll('.page .row').length > 2`);
	await page.click(...(await page.middle('.who button')));
	ok(await arrived(page, runnerPage(shared.slow.id)), 'the board leads to whoever is selected');
	await begin('play/hurdle/board');
	await at('board');
	await became(`document.querySelectorAll('.page .row').length > 2`);
	await tap('KeyF');
	ok(await arrived(page, runnerPage(shared.slow.id)), 'also with a key');
	await begin('play/hurdle/board');
	await at('board');
	await became(`document.querySelectorAll('.page .row').length > 2`);
	await choose('ALL RUNNERS');
	ok(await arrived(page, '/boards/hurdle'), 'and to everybody on it');
	ok(await pressed('boards', 'header .home', '/'), 'the logo leads to the game');

	// with the result still up, and the run on its way for longer than anybody waits
	await begin('series/footwork');
	await at('series');
	await run(`window.fetch = new Proxy(fetch, { apply: (f, w, a) =>
		a[0] === '/api/run' ? new Promise(() => {}) : Reflect.apply(f, w, a) })`);
	await run(`redline.replay('hurdle')`);
	await at('result');
	await run(`redline.app.menu.result.toBoard()`);
	await at('board');
	await became(`document.querySelectorAll('.page .row').length > 2`);
	await choose('ALL RUNNERS');
	ok(await run('redline.app.menu.busy'), 'whoever is waiting to leave');
	await run('history.back()');
	const stays = await at('result');
	await new Promise(done => setTimeout(done, 4500));
	ok(
		stays && (await run(`!!window.redline && redline.app.mode === 'result'`)),
		'is back at the result with Back, and stays',
	);
	noErrors(page, 'on the way');
	await page.close();
}

const limit = setTimeout(() => {
	console.log('PAGES  FAIL: time limit');
	process.exit(1);
}, 90000);
// what is kept is asked for by nobody else until this has seen it
await served().catch(e => ok(false, `served: ${e.stack}`));
await Promise.all([plain, fits, ways].map(part => part().catch(e => ok(false, `${part.name}: ${e.message}`))));
clearTimeout(limit);
console.log(`PAGES             ${failed ? `${failed} FAILED,` : 'ok '} ${passed + failed} checks`);
site.close();
process.exit(failed ? 1 : 0);
