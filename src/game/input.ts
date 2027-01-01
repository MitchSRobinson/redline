import { clamp, wrapAngle } from '../sim/math.ts';
import { State, type Player } from '../sim/player.ts';
import { controls, learnKey, namePad, type Device } from '../ui/controls.ts';
import type { MenuKey } from '../ui/menu.ts';
import { Touch } from '../ui/touch.ts';
import type { Actions, Mode } from './actions.ts';
import { settings } from './settings.ts';

type Key = 'fwd' | 'back' | 'left' | 'right' | 'jump' | 'crouch' | 'restart' | 'line' | 'pause' | 'respawn' | 'ok';

/** By where the key is on the keyboard, not what is printed on it. Ctrl is left alone: Ctrl+W closes the page. */
const KEYS: Record<string, Key> = {
	KeyW: 'fwd',
	ArrowUp: 'fwd',
	KeyS: 'back',
	ArrowDown: 'back',
	KeyA: 'left',
	ArrowLeft: 'left',
	KeyD: 'right',
	ArrowRight: 'right',
	Space: 'jump',
	ShiftLeft: 'crouch',
	ShiftRight: 'crouch',
	KeyC: 'crouch',
	KeyR: 'restart',
	KeyQ: 'line',
	KeyE: 'line',
	Escape: 'pause',
	KeyP: 'pause',
	KeyF: 'respawn',
	Enter: 'ok',
	NumpadEnter: 'ok',
};
/** Pad buttons by number, in the standard layout. The left shoulder jumps, the right one slides; triggers too. */
const PAD: Record<number, Key> = {
	0: 'jump',
	1: 'crouch',
	2: 'respawn',
	3: 'line',
	4: 'jump',
	5: 'crouch',
	6: 'jump',
	7: 'crouch',
	8: 'restart',
	9: 'pause',
};
const IN_MENUS: Partial<Record<Key, MenuKey>> = {
	fwd: 'up',
	back: 'down',
	left: 'left',
	right: 'right',
	jump: 'ok',
	ok: 'ok',
	pause: 'back',
	restart: 'restart',
	respawn: 'respawn',
};
/** Holding one of these down goes on moving through a menu. The others count once. */
const REPEATING: readonly MenuKey[] = ['up', 'down', 'left', 'right'];
const PAD_IN_MENUS: Record<number, MenuKey> = {
	0: 'ok',
	1: 'back',
	2: 'respawn',
	3: 'board',
	8: 'restart',
	9: 'ok',
	12: 'up',
	13: 'down',
	14: 'left',
	15: 'right',
};

const SENS = 0.0022;
/** Pad look at full tilt, radians per second, sideways and up. */
const PAD_TURN = 4.4;
const PAD_TILT = 2.8;
const PITCH = 1.5;

// A page may hold the mouse only after a click or key press. The browser can take it back at any time (Esc) and then
// refuses it for about a second. So: ask until it is given, and pause when it is taken.
const ASK_EVERY = 0.3;
/** Seconds without the mouse before telling the player to click. */
const HINT_AFTER = 1.8;
/** The Esc that released the mouse may also arrive as a key press, just after. */
const ESC_ECHO = 400;

/** Everything the player does: keyboard, mouse, gamepad and touch, for the runner and for the menus. */
export class Input {
	/** A key or button for the menu. False if the menu is not listening. */
	onMenu: (what: MenuKey) => boolean = () => false;
	/** A gamepad wants to start, on the loading page. */
	onStart: () => void = () => {};
	/** The mouse, the window or the gamepad was lost while playing. */
	onLost: () => void = () => {};
	/** Something to tell the player, or nothing any more. */
	onHint: (text: string) => void = () => {};

	private readonly canvas: HTMLCanvasElement;
	private readonly actions: Actions;
	private readonly touch: Touch;
	private player: Player | null = null;
	private mode: Mode = 'loading';

	/** Codes of the keys that are down, and how many of them mean each thing. */
	private readonly codes = new Set<string>();
	private readonly held: Record<Key, number> = {
		fwd: 0,
		back: 0,
		left: 0,
		right: 0,
		jump: 0,
		crouch: 0,
		restart: 0,
		line: 0,
		pause: 0,
		respawn: 0,
		ok: 0,
	};
	/** The key the menu got last. Only this one may repeat: not one that was already down when the menu came. */
	private menuKey = '';
	/** Seconds that crouch still counts as down: a tap may begin and end between two ticks. */
	private crouchFor = 0;

	/** The game wants the mouse, and has it. */
	private wanted = false;
	private captured = false;
	private asking = 0;
	private lostAt = -1e4;
	/** Mouse movement without the system's acceleration, where the browser can. */
	private raw = true;
	private lastMove = 0;
	/** A mouse movement too large to believe, until the next one tells whether it was real. */
	private doubted: { x: number; y: number } | null = null;
	/** Keeps the screen on. */
	private awake: Promise<WakeLockSentinel | undefined> | undefined;

	private pads = 0;
	/** The buttons that are down, for each pad. */
	private readonly padButtons: number[] = [];
	private padCrouch = false;
	private padJump = false;
	private readonly stick = { x: 0, y: 0 };
	/** The direction the pad holds in a menu, and seconds until it repeats. */
	private padDir: MenuKey | null = null;
	private padWait = 0;
	/** The pad was already pushed when this menu came. It counts again once let go. */
	private padStale = false;

	constructor(canvas: HTMLCanvasElement, actions: Actions) {
		this.canvas = canvas;
		this.actions = actions;
		this.touch = new Touch(
			canvas,
			(x, y) => this.look((x * settings.sens) / SENS, (y * settings.sens) / SENS),
			what => this.press(what),
		);
		addEventListener('keydown', this.keyDown);
		addEventListener('keyup', this.keyUp);
		addEventListener('mousemove', this.mouseMove);
		addEventListener('pointerdown', this.pointerDown, true);
		// the thumb's buttons mean Back and Forward: in a menu that is fine, but nobody means to leave a run with them
		addEventListener(
			'mouseup',
			e => e.button > 2 && (this.mode === 'play' || this.mode === 'win') && e.preventDefault(),
		);
		addEventListener('blur', this.away);
		addEventListener('contextmenu', e => e.preventDefault());
		document.addEventListener('visibilitychange', () => document.hidden && this.away());
		// a phone turned upright shows a notice over the picture
		matchMedia('(orientation: portrait)').addEventListener(
			'change',
			e => e.matches && controls.device === 'touch' && this.away(),
		);
		document.addEventListener('pointerlockchange', this.lockChanged);
		// in fullscreen Esc can open the pause menu instead of leaving, where the browser allows it
		document.addEventListener('fullscreenchange', () => {
			const { keyboard } = navigator as { keyboard?: { lock?(keys: string[]): Promise<void> } };
			if (document.fullscreenElement) keyboard?.lock?.(['Escape']).catch(() => {});
		});
		addEventListener('gamepadconnected', () => this.pads++);
		addEventListener('gamepaddisconnected', e => {
			this.pads--;
			if (controls.device === 'pad' && e.gamepad.index === controls.pad) this.away();
		});
	}

	get device(): Device {
		return controls.device;
	}

	/** Fill {jump} {slide} {run} {look} {line} {respawn} {restart} with their names on the device in use. */
	label(text: string): string {
		return controls.label(text);
	}

	/** Steer this runner from now on. */
	attach(player: Player) {
		this.player = player;
	}

	/** Play begins: hold the mouse. Keeps asking until the browser gives it. */
	grab() {
		this.wanted = true;
		this.asking = 0;
		this.captured = document.pointerLockElement === this.canvas;
		this.ask();
	}

	/** Give the mouse back, for a menu. */
	release() {
		this.wanted = this.captured = false;
		if (document.pointerLockElement) document.exitPointerLock();
	}

	/** Once a frame, before the simulation. */
	update(dt: number, mode: Mode) {
		if (mode !== this.mode) {
			this.mode = mode;
			document.documentElement.dataset.mode = mode;
			this.menuKey = '';
			this.padStale = true;
			this.stayAwake(mode === 'play');
		}
		// also through the exit: a thumb on the stick goes on into the next level of a series
		this.touch.show((mode === 'play' || mode === 'win') && controls.device === 'touch');
		if (this.pads > 0) this.readPad(dt);
		if (mode !== 'play') return;
		this.askAgain(dt);
		const p = this.player;
		if (!p) return;
		const { held, stick, touch } = this;
		const x = Math.sign(held.right) - Math.sign(held.left) + stick.x + touch.move.x;
		const y = Math.sign(held.fwd) - Math.sign(held.back) + stick.y + touch.move.y;
		const k = 1 / Math.max(1, Math.hypot(x, y));
		p.inMove.x = x * k;
		p.inMove.y = y * k;
		p.inJumpHeld = held.jump > 0 || this.padJump || touch.jump;
		p.inCrouch = held.crouch > 0 || this.padCrouch || touch.slide || this.crouchFor > 0;
		this.crouchFor -= dt;
	}

	/** Something pressed in play. The runner reads and clears inJump at its next tick, so no press is lost or doubled. */
	private press(what: Key) {
		const { actions, player } = this;
		// behind the exit there is only one more thing to do
		if (this.mode === 'win' && what !== 'restart' && what !== 'pause') return;
		if (what === 'jump') {
			if (player && player.state !== State.FROZEN) player.inJump = true;
		} else if (what === 'crouch') this.crouchFor = 0.06;
		else if (what === 'pause') actions.pause();
		else if (what === 'restart') actions.restart();
		else if (what === 'respawn') actions.respawn();
		else if (what === 'line') actions.showLine();
	}

	/** Turn by these many radians: right and down. */
	private look(x: number, y: number) {
		const p = this.player;
		if ((this.mode !== 'play' && this.mode !== 'win') || !p || p.state === State.FROZEN) return;
		p.yaw = wrapAngle(p.yaw - x);
		p.pitch = clamp(p.pitch - (settings.invert ? -y : y), -PITCH, PITCH);
	}

	/** Playing with a gamepad does not count as using the computer: without this the screen goes dark. */
	private stayAwake(on: boolean) {
		void this.awake?.then(lock => lock?.release());
		this.awake = on ? navigator.wakeLock?.request('screen').catch(() => undefined) : undefined;
	}

	private clear() {
		this.codes.clear();
		for (const k in this.held) this.held[k as Key] = 0;
		this.crouchFor = 0;
		this.stick.x = this.stick.y = 0;
		this.padJump = this.padCrouch = false;
		this.doubted = null;
		this.touch.clear();
	}

	/** Nobody tells us which keys are let go while the player is somewhere else. */
	private readonly away = () => {
		this.clear();
		if (this.mode === 'play' || this.mode === 'win') this.onLost();
	};

	// --- keyboard ----------------------------------------------------------------
	private readonly keyDown = (e: KeyboardEvent) => {
		learnKey(e.code, e.key);
		// the browser's own shortcuts stay its own. Alt with an arrow is Back and Forward, but in a run it is a slip
		const running = this.mode === 'play' || this.mode === 'win';
		if (e.ctrlKey || e.metaKey || (e.altKey && !running) || this.mode === 'loading') return;
		const key = KEYS[e.code];
		if (!key) {
			// Tab would move the focus, and Alt opens a menu bar
			if (this.mode === 'play' && (e.code === 'Tab' || e.key === 'Alt')) e.preventDefault();
			return;
		}
		e.preventDefault();
		controls.use('keys');
		if (key === 'pause' && performance.now() - this.lostAt < ESC_ECHO) return;
		if (!this.codes.has(e.code)) {
			this.codes.add(e.code);
			this.held[key]++;
		}
		if (running) {
			if (!e.repeat) this.press(key);
			return;
		}
		const what = IN_MENUS[key];
		if (!what || (e.repeat && (this.menuKey !== e.code || !REPEATING.includes(what)))) return;
		this.menuKey = this.onMenu(what) ? e.code : '';
	};

	private readonly keyUp = (e: KeyboardEvent) => {
		// a Mac does not report keys let go while Command is down
		if (e.key === 'Meta') this.clear();
		if (this.codes.delete(e.code)) this.held[KEYS[e.code]]--;
	};

	// --- mouse -------------------------------------------------------------------
	private readonly mouseMove = (e: MouseEvent) => {
		const { movementX: x, movementY: y } = e;
		const far = Math.hypot(x, y);
		if (far === 0) return;
		// Some browsers now and then report one huge jump. A quick flick of the wrist looks the same at first, but it goes
		// on the same way: then both count.
		const { doubted } = this;
		this.doubted = !doubted && far > 160 && far > 10 * (this.lastMove + 8) ? { x, y } : null;
		this.lastMove = far;
		if (this.doubted) return;
		if (controls.device !== 'keys') {
			// a phone sends mouse events after a tap
			if (this.mode === 'play' && !this.captured && controls.device === 'touch') return;
			controls.use('keys');
		}
		// the browser may refuse to hand over the mouse: steer anyway
		this.look(x * settings.sens, y * settings.sens);
		if (doubted && x * doubted.x + y * doubted.y > 0 && far > Math.hypot(doubted.x, doubted.y) / 4) {
			this.look(doubted.x * settings.sens, doubted.y * settings.sens);
		}
	};

	private readonly pointerDown = (e: PointerEvent) => {
		controls.use(e.pointerType === 'touch' ? 'touch' : 'keys');
		if (this.wanted && !this.captured) this.ask();
	};

	private ask() {
		if (controls.device !== 'keys' || document.pointerLockElement) return;
		// older browsers return nothing
		const asked = this.canvas.requestPointerLock?.(this.raw ? { unadjustedMovement: true } : undefined) as
			Promise<void> | undefined;
		asked?.catch?.((e: DOMException) => {
			if (e.name !== 'NotSupportedError' || !this.raw) return;
			this.raw = false;
			this.ask();
		});
	}

	private askAgain(dt: number) {
		if (!this.wanted || this.captured || controls.device !== 'keys') return;
		const before = this.asking;
		this.asking += dt;
		if (Math.floor(this.asking / ASK_EVERY) !== Math.floor(before / ASK_EVERY)) this.ask();
		if (before < HINT_AFTER && this.asking >= HINT_AFTER) this.onHint('CLICK TO LOOK AROUND WITH THE  [MOUSE]');
	}

	private readonly lockChanged = () => {
		if (document.pointerLockElement === this.canvas) {
			this.captured = true;
			this.lastMove = 0;
			this.doubted = null;
			if (this.asking >= HINT_AFTER) this.onHint('');
			// it may arrive after play has ended
			if (!this.wanted) document.exitPointerLock();
			return;
		}
		if (!this.captured || !this.wanted) return;
		this.captured = false;
		this.lostAt = performance.now();
		if (this.mode === 'play' || this.mode === 'win') this.onLost();
	};

	// --- gamepad -----------------------------------------------------------------
	/**
	 * The pad in the player's hands: the one in use, until another is touched. Pedals, wheels and pads the browser does
	 * not know are left out, because nobody can tell what their axes and buttons mean.
	 */
	private choosePad(): { pad: Gamepad; down: number; pressed: number } | null {
		let chosen: { pad: Gamepad; down: number; pressed: number } | null = null;
		let sure = false;
		for (const pad of navigator.getGamepads()) {
			if (!pad?.connected || pad.mapping !== 'standard') continue;
			let down = 0;
			for (let i = 0; i < Math.min(pad.buttons.length, 16); i++) {
				if (pad.buttons[i].pressed || pad.buttons[i].value > 0.3) down |= 1 << i;
			}
			const pressed = down & ~this.padButtons[pad.index];
			this.padButtons[pad.index] = down;
			const { axes } = pad;
			const touched = down !== 0 || Math.hypot(axes[0], axes[1]) > 0.4 || Math.hypot(axes[2], axes[3]) > 0.4;
			if (sure || (chosen && !touched && pad.index !== controls.pad)) continue;
			chosen = { pad, down, pressed };
			sure = touched;
		}
		if (sure) controls.use('pad');
		if (chosen && chosen.pad.index !== controls.pad) {
			controls.pad = chosen.pad.index;
			namePad(chosen.pad.id);
		}
		return chosen;
	}

	private readPad(dt: number) {
		const chosen = this.choosePad();
		if (!chosen || controls.device !== 'pad') {
			this.stick.x = this.stick.y = 0;
			this.padJump = this.padCrouch = false;
			return;
		}
		const { down, pressed } = chosen;
		const { axes } = chosen.pad;
		const tilt = Math.hypot(axes[0], axes[1]);
		const turn = Math.hypot(axes[2], axes[3]);
		const k = tilt > 0.2 ? Math.min((tilt - 0.2) / 0.7, 1) / tilt : 0;
		this.stick.x = axes[0] * k;
		this.stick.y = -axes[1] * k;
		this.padJump = (down & 0b1010001) !== 0;
		this.padCrouch = (down & 0b10100010) !== 0;

		// exact near the middle, quick at the edge
		const dead = 0.14;
		if (turn > dead) {
			const rate = (Math.pow(Math.min((turn - dead) / (1 - dead), 1), 1.8) / turn) * settings.padSens * dt;
			this.look(axes[2] * rate * PAD_TURN, axes[3] * rate * PAD_TILT);
		}
		if (this.mode === 'play' || this.mode === 'win') {
			for (let i = 0; i < 10; i++) if (pressed & (1 << i)) this.press(PAD[i]);
			return;
		}
		if (this.mode === 'loading') {
			if (pressed & 0b1000000001) this.onStart();
			return;
		}
		for (let i = 0; i < 16; i++) {
			if (pressed & (1 << i) && PAD_IN_MENUS[i])
				this.onMenu(i === 9 && this.mode === 'pause' ? 'back' : PAD_IN_MENUS[i]);
		}
		this.padMenu(dt, down, axes);
	}

	/** Holding a direction keeps moving through a menu. */
	private padMenu(dt: number, down: number, axes: readonly number[]) {
		const [x, y] = axes;
		let dir: MenuKey | null = null;
		if (Math.abs(y) > 0.55) dir = y < 0 ? 'up' : 'down';
		else if (Math.abs(x) > 0.55) dir = x < 0 ? 'left' : 'right';
		const cross = down >> 12;
		if (cross) dir = PAD_IN_MENUS[12 + Math.floor(Math.log2(cross & -cross))];
		if (this.padStale) {
			if (dir) return;
			this.padStale = false;
		}
		this.padWait -= dt;
		if (dir !== this.padDir) {
			this.padDir = dir;
			this.padWait = 0.38;
			// the cross has already been counted as a button
			if (dir && !cross) this.padStale = !this.onMenu(dir);
		} else if (dir && this.padWait <= 0) {
			this.padWait = 0.11;
			this.padStale = !this.onMenu(dir);
		}
	}
}
