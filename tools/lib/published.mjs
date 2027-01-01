// Builds what tools/deploy publishes, in build/deploy, and asks it something the way it will be asked up there: in a folder
// with nothing else in it. Also sees to what would be sent, and how much there is to download.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { shared } from './shared.ts';
import { ROOT, build, serveAlone } from './site.ts';

const OUT = 'build/deploy';
/** KB of code, compressed. It was 529 when this was written, and 557 when three.js was not trimmed well. */
const MOST = 545;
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
preview.close();

const list = name =>
	fs
		.readFileSync(path.join(ROOT, name), 'utf8')
		.split('\n')
		.filter(l => l && l[0] !== '#');
for (const line of list('.gitignore'))
	if (!list('.vercelignore').includes(line)) wrong.push(`.vercelignore lacks ${line}, so Vercel would be sent it`);

const chunks = path.join(ROOT, OUT, 'static/chunks');
// one is for browsers that know no modules, and the others never ask for it
const [, ancient] = html.match(/([\w.-]+\.js)" noModule/) ?? [];
const code = fs.readdirSync(chunks).filter(f => f.endsWith('.js') && f !== ancient);
// the simulation's vectors and the renderer's are the same class
const copies = code.flatMap(f => fs.readFileSync(path.join(chunks, f), 'utf8').match(/\.isVector3\s*=/g) ?? []).length;
expect(copies, 1, 'copies of three.js');
const bytes = code.reduce((n, f) => n + zlib.gzipSync(fs.readFileSync(path.join(chunks, f))).length, 0);
const size = Math.round(bytes / 1000);
if (size > MOST) wrong.push(`the code: ${size} KB, more than ${MOST}`);
for (const w of wrong) console.log(`NOT AS IT SHOULD BE  ${w}`);
if (!wrong.length) console.log(`BUILT ${OUT}, ${size} KB of code in all, and the server answers`);
process.exit(wrong.length ? 1 : 0);
