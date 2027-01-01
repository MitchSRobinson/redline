// Builds what tools/deploy publishes, in build/deploy, and asks it something the way it will be asked up there: in a folder
// with nothing else in it. Also sees to what would be sent, and how much there is to download.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { shared } from './shared.ts';
import { ROOT, build, serveAlone } from './site.ts';

const OUT = 'build/deploy';
/** KB of code for the game, compressed. It was 529 when this was written, and 557 when three.js was not trimmed well. */
const MOST = 545;
/** KB of code for each of the public pages: 1 of its own, and Next.js, which the game needs as well. */
const MOST_OF_PAGE = 142;
const wrong = [];
const expect = (got, wanted, what) => {
	if (got !== wanted) wrong.push(`${what}: ${got}, not ${wanted}`);
};

fs.rmSync(path.join(ROOT, OUT), { recursive: true, force: true });
build(OUT, { alone: true });
const site = await serveAlone(OUT, '');
// without a database it says so
const answer = await fetch(`${site.url}api/board?b=run&rev=x`);
expect(`${answer.status} ${await answer.text()}`, '503 {"error":"off"}', 'the server');
const page = await fetch(site.url);
const html = await page.text();
expect(page.status, 200, 'the page');
expect(html.includes('id="cover"'), true, 'the loading page is in it');
expect(page.headers.get('x-powered-by'), null, 'what made it');
expect((await fetch(`${site.url}nowhere`)).status, 404, 'an address that leads nowhere');
expect((await fetch(`${site.url}play/wire`)).status, 200, 'the address of a level');
const scripts = new Set(html.match(/\/_next\/static\/chunks\/[\w.-]+\.js/g));
for (const script of scripts) {
	const { headers } = await fetch(new URL(script, site.url));
	expect(headers.get('cache-control'), 'public, max-age=31536000, immutable', script);
}
const old = await fetch(`${site.url}index.html`, { redirect: 'manual' });
expect(old.headers.get('location'), '/', 'where /index.html leads');
expect((await fetch(`${site.url}race/${shared.tie.code}`)).status, 500, 'a shared run without a database');
expect((await fetch(`${site.url}play/wire/vs/${shared.fast.id}`)).status, 500, 'a run on a board without one');
expect((await fetch(`${site.url}boards`)).status, 500, 'the boards without one');
const lost = await fetch(`${site.url}boards/nowhere`);
expect(
	`${lost.status} ${/<h1.*?>(.*?)</.exec(await lost.text())?.[1]}`,
	'404 NOTHING HERE.',
	'a board that there is not',
);
site.close();
// the font and the runner in the picture have to be there as well, and a preview links to itself
const host = 'a-preview.vercel.app';
const preview = await serveAlone(OUT, 'memory', { VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: host });
const race = `race/${shared.tie.code}`;
const told = await (await fetch(preview.url + race)).text();
for (const [what, tag] of [
	['its address', `<link rel="canonical" href="https://${host}/${race}"/>`],
	['its picture', `<meta property="og:image" content="https://${host}/${race}/picture.png"/>`],
])
	expect(told.includes(tag), true, `the page of a shared run, in a preview, with ${what}`);
const picture = await fetch(`${preview.url}${race}/picture.png`);
expect(`${picture.status} ${picture.headers.get('content-type')}`, '200 image/png', 'the picture of a shared run');
const rival = `play/wire/vs/${shared.fast.id}`;
const there = await (await fetch(preview.url + rival)).text();
expect(there.includes(`>${shared.fast.name}</p>`), true, 'the page of a run on a board');
expect(there.includes(`<link rel="canonical" href="https://${host}/${rival}"/>`), true, 'its address');
// so do the public pages
const board = 'boards/hurdle';
const runner = `runners/${shared.slow.id}`;
const pages = {};
for (const where of ['boards', board, `${board}?q=two`, 'boards/series/air', runner, 'nowhere'])
	pages[where] = await (await fetch(preview.url + where)).text();
expect(
	pages[board].includes(`<link rel="canonical" href="https://${host}/${board}"/>`),
	true,
	'the address of a board',
);
for (const where of ['boards/picture/hurdle', 'boards/picture/hunted', `${runner}/picture.png`]) {
	const a = await fetch(preview.url + where);
	expect(`${a.status} ${a.headers.get('content-type')}`, '200 image/png', `the picture /${where}`);
}
preview.close();
// what is settled while it is built: nothing of a preview is to be listed
process.env.VERCEL_ENV = 'preview';
const { default: config } = await import('../../next.config.ts');
expect(
	JSON.stringify((await config.headers()).map(h => h.source)),
	'["/:path*"]',
	'what of a preview is not to be listed',
);

const list = name =>
	fs
		.readFileSync(path.join(ROOT, name), 'utf8')
		.split('\n')
		.filter(l => l && l[0] !== '#');
for (const line of list('.gitignore'))
	if (!list('.vercelignore').includes(line)) wrong.push(`.vercelignore lacks ${line}, so Vercel would be sent it`);

/** Every file of code that a page may ask for, and how many KB they are. */
const chunks = path.join(ROOT, OUT, 'static/chunks');
const codeOf = name => fs.readFileSync(path.join(chunks, name), 'utf8');
const files = fs.readdirSync(chunks).filter(f => f.endsWith('.js'));
function codeFor(page) {
	// one is for browsers that know no modules, and the others never ask for it
	const [, ancient] = page.match(/([\w.-]+\.js)" noModule/) ?? [];
	const found = new Set();
	const look = text => {
		for (const f of files.filter(f => f !== ancient && !found.has(f) && text.includes(f))) {
			found.add(f);
			look(codeOf(f));
		}
	};
	look(page);
	return { found, size: Math.round([...found].reduce((n, f) => n + zlib.gzipSync(codeOf(f)).length, 0) / 1000) };
}
const game = codeFor(html);
// the simulation's vectors and the renderer's are the same class
const copies = [...game.found].flatMap(f => codeOf(f).match(/\.isVector3\s*=/g) ?? []).length;
expect(copies, 1, 'copies of three.js');
// this is a name in it that stays
const sounds = [...game.found].filter(f => codeOf(f).includes('step_0')).length;
expect(sounds, 1, 'copies of audio.ts');
if (game.size > MOST) wrong.push(`the code of the game: ${game.size} KB, more than ${MOST}`);
let most = 0;
for (const [where, page] of Object.entries(pages)) {
	const { found, size } = codeFor(page);
	most = Math.max(most, size);
	if (size > MOST_OF_PAGE) wrong.push(`the code of /${where}: ${size} KB, more than ${MOST_OF_PAGE}`);
	if ([...found].some(f => /isVector3|redline\.tape/.test(codeOf(f)))) wrong.push(`/${where} loads some of the game`);
}
for (const w of wrong) console.log(`NOT AS IT SHOULD BE  ${w}`);
if (!wrong.length)
	console.log(
		`BUILT ${OUT}, ${game.size} KB of code for the game and ${most} for the public pages, and the server answers`,
	);
process.exit(wrong.length ? 1 : 0);
