// Builds what tools/deploy publishes, in build/deploy, and asks it something the way it will be asked up there.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT, build, serve } from './site.ts';

const OUT = 'build/deploy';
const wrong = [];
const expect = (got, wanted, what) => {
	if (got !== wanted) wrong.push(`${what}: ${got}, not ${wanted}`);
};

fs.rmSync(path.join(ROOT, OUT), { recursive: true, force: true });
build(OUT);
const site = await serve(OUT, '');
// without a database it says so
const answer = await fetch(`${site.url}api/board?b=run&rev=x`);
expect(`${answer.status} ${await answer.text()}`, '503 {"error":"off"}', 'the server');
const page = await fetch(site.url);
const html = await page.text();
expect(page.status, 200, 'the page');
expect(html.includes('id="cover"'), true, 'the loading page is in it');
expect(page.headers.get('x-powered-by'), null, 'what made it');
expect((await fetch(`${site.url}nowhere`)).status, 404, 'an address that leads nowhere');
const scripts = new Set(html.match(/\/_next\/static\/chunks\/[\w.-]+\.js/g));
for (const script of scripts) {
	const { headers } = await fetch(new URL(script, site.url));
	expect(headers.get('cache-control'), 'public, max-age=31536000, immutable', script);
}
site.close();

const chunks = path.join(ROOT, OUT, 'static/chunks');
const code = fs.readdirSync(chunks).filter(f => f.endsWith('.js'));
// the simulation's vectors and the renderer's are the same class
const copies = code.flatMap(f => fs.readFileSync(path.join(chunks, f), 'utf8').match(/\.isVector3\s*=/g) ?? []).length;
expect(copies, 1, 'copies of three.js');
for (const w of wrong) console.log(`NOT AS IT SHOULD BE  ${w}`);
if (!wrong.length) {
	const size = code.reduce((n, f) => n + zlib.gzipSync(fs.readFileSync(path.join(chunks, f))).length, 0);
	console.log(`BUILT ${OUT}, ${Math.round(size / 1000)} KB of code in all, and the server answers`);
}
process.exit(wrong.length ? 1 : 0);
