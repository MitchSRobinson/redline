// Does every engine play a tape the same way? node tools/lib/engines.mjs. tools/check runs this.
// The server judges runs in V8, and players run them in any browser, so not one bit may differ. First: does the
// simulation keep away from the maths that browsers do not agree on? Then, on a Mac: do V8 and Safari's engine agree?
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const ROOT = path.resolve(import.meta.dirname, '../..');
const JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc';
let failed = false;
const fail = what => {
	failed = true;
	console.log('    -> ' + what);
};

const files = ['src/sim', 'src/levels'].flatMap(d =>
	fs.readdirSync(path.join(ROOT, d), { recursive: true }).map(f => path.join(d, f)),
);
for (const f of files.filter(f => f.endsWith('.ts'))) {
	const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n');
	lines.forEach((line, i) => {
		if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
		const used = line.match(
			/Math\.(a?(sin|cos|tan)h?|atan2|exp|expm1|pow|hypot|log\w*|cbrt)\b|\*\*|setFromAxisAngle|applyAxisAngle|setFromEuler|angleTo|slerp/,
		);
		if (used && !/2 \*\* \d+/.test(line))
			fail(`${f}:${i + 1} uses ${used[0]}, which differs between browsers. src/sim/math.ts has its own`);
	});
}

const out = path.join(ROOT, `build/engines-${process.pid}`);
process.on('exit', () => fs.rmSync(out, { recursive: true, force: true }));
const tapes = Object.fromEntries(
	fs
		.readdirSync(path.join(ROOT, 'tools/red'))
		.map(f => [f.replace('.tape', ''), [...fs.readFileSync(path.join(ROOT, 'tools/red', f))]]),
);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(
	path.join(out, 'main.ts'),
	`import { LEVELS } from '../../src/levels/index.ts';
	import { playTape, revOf } from '../../src/sim/verify.ts';
	const tapes: Record<string, number[]> = ${JSON.stringify(tapes)};
	const say = (globalThis as any).print ?? console.log;
	for (const level of LEVELS) {
		const tape = tapes[level.id];
		const run = tape && playTape(level, Uint8Array.from(tape));
		// every bit of every number counts
		let h = 7;
		if (run) for (const b of new Uint32Array(Float64Array.from(run.recording).buffer)) h = Math.imul(h ^ b, 16777619);
		say([level.id, revOf(level), run ? run.ms : 'none', h >>> 0].join(' '));
	}`,
);
await build({
	root: ROOT,
	configFile: false,
	logLevel: 'warn',
	publicDir: false,
	build: {
		outDir: out,
		emptyOutDir: false,
		minify: false,
		lib: { entry: path.join(out, 'main.ts'), formats: ['iife'], name: 'x', fileName: () => 'main.js' },
	},
});
const main = path.join(out, 'main.js');
const node = execFileSync('node', [main], { encoding: 'utf8' }).trim();
let note = 'V8 only: there is no other engine here';
if (fs.existsSync(JSC)) {
	const jsc = execFileSync(JSC, [main], { encoding: 'utf8' }).trim();
	note = "V8 and Safari's engine agree to the last bit";
	const theirs = jsc.split('\n');
	node.split('\n').forEach((line, i) => {
		if (line !== theirs[i]) fail(`V8 says "${line}", Safari's engine says "${theirs[i]}"`);
	});
}
console.log(`ENGINES           ${failed ? 'FAIL' : 'ok  '} ${failed ? '' : note}`);
process.exit(failed ? 1 : 0);
