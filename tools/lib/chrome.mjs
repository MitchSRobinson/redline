// A Chrome of our own, in the background, driven over the DevTools protocol. Needs Chrome and Node 24+.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Stands in for the browser's mouse capture, so the game behaves as if it has the mouse and yours stays free. */
const PRETEND_MOUSE = `{
	let holder = null;
	const set = to => { holder = to; document.dispatchEvent(new Event('pointerlockchange')); };
	Object.defineProperty(document, 'pointerLockElement', { get: () => holder });
	Element.prototype.requestPointerLock = async function () { set(this); };
	document.exitPointerLock = () => set(null);
}`;

const KEYS = {
	Enter: ['Enter', 13],
	Escape: ['Escape', 27],
	Space: [' ', 32],
	ArrowUp: ['ArrowUp', 38],
	ArrowDown: ['ArrowDown', 40],
	ArrowLeft: ['ArrowLeft', 37],
	ArrowRight: ['ArrowRight', 39],
	ShiftLeft: ['Shift', 16],
	ControlLeft: ['Control', 17],
	Tab: ['Tab', 9],
};

/** Start Chrome with one page. Returns helpers that drive it. */
export async function openChrome({ width = 1280, height = 720, scale = 1, touch = false, flags = [] } = {}) {
	const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'redline-chrome-'));
	const chrome = spawn(
		CHROME,
		[
			'--headless=new',
			`--user-data-dir=${profile}`,
			'--remote-debugging-port=0',
			'--no-first-run',
			'--disable-sync',
			'--disable-extensions',
			// sound goes nowhere, though its clock runs. --mute-audio still opens the speakers, and a browser that ends while
			// it holds them can stay behind in macOS's coreaudiod: with 200 of those it used 3 cores and 33 GB
			'--disable-audio-output',
			'--use-mock-keychain',
			'--use-angle=metal',
			'--enable-gpu',
			'--enable-unsafe-webgpu',
			'--ignore-gpu-blocklist',
			'--autoplay-policy=no-user-gesture-required',
			`--window-size=${width},${height}`,
			'about:blank',
		],
		{ stdio: ['ignore', 'ignore', 'pipe'] },
	);
	process.on('exit', () => chrome.kill('SIGKILL')); // however the script ends, leave no browser behind
	const port = await new Promise((ok, no) => {
		let text = '';
		chrome.stderr.on('data', d => {
			text += d;
			const found = text.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/);
			if (found) ok(found[1]);
		});
		chrome.on('error', no);
		chrome.on('exit', () => no(new Error('Chrome did not start\n' + text)));
	});
	const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
	const socket = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
	await new Promise(r => (socket.onopen = r));

	const log = [];
	const waiting = new Map();
	const heard = new Map();
	/** What a trace has found so far, and who waits for the rest of it. */
	let traced = [];
	let traceOver = () => {};
	let id = 0;
	socket.onmessage = e => {
		const m = JSON.parse(e.data);
		if (m.id) {
			const [ok, no] = waiting.get(m.id);
			waiting.delete(m.id);
			if (m.error) no(new Error(m.error.message));
			else ok(m.result);
		} else if (m.method === 'Runtime.consoleAPICalled') {
			const text = m.params.args.map(a => a.value ?? a.description ?? '').join(' ');
			log.push((m.params.type === 'error' ? 'ERROR ' : m.params.type === 'warning' ? 'WARNING ' : '') + text);
		} else if (m.method === 'Runtime.exceptionThrown') {
			const d = m.params.exceptionDetails;
			log.push('ERROR ' + (d.exception?.description || d.text));
		} else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
			log.push(`ERROR ${m.params.entry.text} ${m.params.entry.url ?? ''}`);
		} else if (m.method === 'Tracing.dataCollected') {
			traced.push(...m.params.value);
		} else if (m.method === 'Tracing.tracingComplete') {
			traceOver();
		}
		heard.get(m.method)?.(m.params);
	};
	const send = (method, params = {}) =>
		new Promise((ok, no) => {
			waiting.set(++id, [ok, no]);
			socket.send(JSON.stringify({ id, method, params }));
		});
	/** Have something done whenever Chrome tells of this. */
	const on = (method, act) => heard.set(method, act);
	/** Evaluate an expression in the page. */
	const run = async expression => {
		const r = await send('Runtime.evaluate', {
			expression,
			awaitPromise: true,
			returnByValue: true,
			userGesture: true,
		});
		if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
		return r.result.value;
	};
	/** Wait until an expression in the page is true. */
	const until = async (expression, ms, what = expression) => {
		for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
			const value = await run(expression).catch(() => false);
			if (value) return value;
		}
		throw new Error('timed out waiting for ' + what + (log.length ? '\n' + log.slice(-8).join('\n') : ''));
	};
	/** `again` is how a key that is held down repeats. */
	const key = (code, down, again = false) => {
		const [name, number] = KEYS[code] ?? [code.replace(/^Key|^Digit/, '').toLowerCase(), code.at(-1).charCodeAt(0)];
		return send('Input.dispatchKeyEvent', {
			type: down ? 'keyDown' : 'keyUp',
			code,
			key: name,
			windowsVirtualKeyCode: number,
			// without the text, Enter would not press a link or send a form
			text: !down ? undefined : name === 'Enter' ? '\r' : name.length === 1 ? name : undefined,
			autoRepeat: again,
		});
	};
	const tap = async code => {
		await key(code, true);
		await sleep(50);
		await key(code, false);
		await sleep(50);
	};
	const click = async (x, y) => {
		for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
			await send('Input.dispatchMouseEvent', {
				type,
				x,
				y,
				button: type === 'mouseMoved' ? 'none' : 'left',
				clickCount: 1,
			});
			await sleep(40);
		}
	};
	/** The fingers on the glass from now on, [x, y] each. */
	const fingers = (type, ...at) =>
		send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) });
	/** Where something is, once it has slid in and come to rest. */
	const middle = async selector => {
		for (let was = [-1]; ; await sleep(60)) {
			const box = `document.querySelector('${selector}').getBoundingClientRect()`;
			const at = await run(`(b => [b.x + b.width / 2, b.y + b.height / 2])(${box})`);
			if (at[0] > 0 && at.join() === was.join()) return at;
			was = at;
		}
	};
	const tapOn = async selector => {
		await fingers('touchStart', await middle(selector));
		await sleep(60);
		await fingers('touchEnd');
		await sleep(60);
	};
	/** The left thumb comes down at 150, 280 and pushes the stick ahead, as far as 150, 220. */
	const pushStick = async () => {
		await fingers('touchStart', [150, 280]);
		for (let y = 270; y >= 220; y -= 10) await fingers('touchMove', [150, y]).then(() => sleep(20));
	};
	/** What the page looks like, in base64. */
	const picture = async (format = 'jpeg') => {
		const quality = format === 'jpeg' ? 88 : undefined;
		return (await send('Page.captureScreenshot', { format, quality })).data;
	};
	/** Save it. The name ends in .jpg, or in .png to look at pixels. */
	const shot = async file => {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, Buffer.from(await picture(file.endsWith('.png') ? 'png' : 'jpeg'), 'base64'));
	};
	/** Write down what the browser does, until the function it returns is called. That gives the events. */
	const trace = async categories => {
		traced = [];
		await send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: categories } });
		return async () => {
			const over = new Promise(r => (traceOver = r));
			await send('Tracing.end');
			await over;
			return traced;
		};
	};
	const close = async () => {
		const gone = new Promise(r => chrome.once('exit', r));
		chrome.kill();
		await Promise.race([gone, sleep(3000)]);
		if (chrome.exitCode === null && !chrome.signalCode) chrome.kill('SIGKILL');
		await sleep(200);
		fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
	};

	for (const domain of ['Page', 'Runtime', 'Log']) await send(domain + '.enable');
	await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: touch });
	if (touch) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
	await send('Emulation.setFocusEmulationEnabled', { enabled: true }); // the game pauses without focus
	await send('Page.addScriptToEvaluateOnNewDocument', { source: PRETEND_MOUSE });
	const go = url => send('Page.navigate', { url });
	return {
		send,
		on,
		run,
		until,
		key,
		tap,
		click,
		fingers,
		middle,
		tapOn,
		pushStick,
		picture,
		shot,
		trace,
		close,
		go,
		log,
	};
}
