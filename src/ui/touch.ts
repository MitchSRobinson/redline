import { clamp } from '../sim/math.ts';
import { add, setClass, setHidden, setTransform } from './dom.ts';

/** What the buttons on the glass ask for, once per touch. */
export type Press = 'jump' | 'crouch' | 'pause' | 'restart' | 'line' | 'respawn';

/** How far the stick reaches from where the thumb came down, in CSS pixels. */
const REACH = 58;
/** Past this much of its reach you run as fast as you can. */
const FULL = 0.62;
/** Radians per pixel at the standard sensitivity. */
const TURN = 0.0052;

/**
 * Playing on glass. The left thumb is a stick wherever it lands on the left half. The right thumb looks around anywhere
 * on the right half, also while it holds JUMP or SLIDE.
 */
export class Touch {
	/** Where the left thumb pushes: x right, y forward, length up to 1. */
	readonly move = { x: 0, y: 0 };
	jump = false;
	slide = false;

	private readonly el: HTMLElement;
	private readonly turn: HTMLElement;
	private readonly stick: HTMLElement;
	private readonly knob: HTMLElement;
	private readonly look: (dx: number, dy: number) => void;
	private readonly press: (what: Press) => void;
	/** What each finger on the glass is doing. */
	private readonly fingers = new Map<number, Finger>();
	/** Where the stick is centred. */
	private readonly centre = { x: 0, y: 0 };

	constructor(canvas: HTMLElement, look: (dx: number, dy: number) => void, press: (what: Press) => void) {
		this.look = look;
		this.press = press;
		this.el = document.createElement('div');
		this.el.className = 'touch';
		this.el.hidden = true;
		canvas.after(this.el);
		this.stick = add(this.el, 'stick');
		this.knob = add(this.stick, 'knob');
		for (const [press, name] of BUTTONS) {
			add(this.el, `button ${press}`, `<b>${name}</b>`).dataset.press = press;
		}
		// only shown on a phone held upright
		this.turn = add(
			document.body,
			'turn',
			'<div class="phone"></div><b>TURN YOUR PHONE</b><p>or tap to run like this</p>',
		);
		this.turn.hidden = true;
		this.turn.addEventListener('click', () => this.turn.remove());
		this.el.addEventListener('pointerdown', this.down);
		this.el.addEventListener('pointermove', this.drag);
		for (const end of ['pointerup', 'pointercancel']) this.el.addEventListener(end, e => this.up(e as PointerEvent));
		// otherwise Safari zooms, selects and shows its magnifying glass
		this.el.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
		document.addEventListener('gesturestart', e => e.preventDefault());
	}

	show(on: boolean) {
		if (this.el.hidden === !on) return;
		setHidden(this.el, !on);
		setHidden(this.turn, !on);
		this.clear();
	}

	/** Let go of everything. */
	clear() {
		this.fingers.clear();
		this.jump = this.slide = false;
		this.rest();
		for (const b of this.el.querySelectorAll('.held')) b.classList.remove('held');
	}

	private readonly down = (e: PointerEvent) => {
		this.el.setPointerCapture(e.pointerId);
		const button = (e.target as Element).closest<HTMLElement>('.button');
		const f: Finger = { does: 'look', button, x: e.clientX, y: e.clientY, at: e.timeStamp };
		this.fingers.set(e.pointerId, f);
		if (button) {
			const what = button.dataset.press as Press;
			button.classList.add('held');
			if (what === 'jump') this.jump = true;
			else if (what === 'crouch') this.slide = true;
			else f.does = 'nothing';
			this.press(what);
			return;
		}
		if (e.clientX > innerWidth / 2) return;
		if ([...this.fingers.values()].some(o => o.does === 'run')) {
			f.does = 'nothing';
			return;
		}
		f.does = 'run';
		this.centre.x = e.clientX;
		this.centre.y = e.clientY;
		this.push(e.clientX, e.clientY);
		setClass(this.stick, 'held', true);
	};

	private readonly drag = (e: PointerEvent) => {
		const f = this.fingers.get(e.pointerId);
		if (!f) return;
		if (f.does === 'run') this.push(e.clientX, e.clientY);
		if (f.does !== 'look') return;
		const dx = e.clientX - f.x;
		const dy = e.clientY - f.y;
		// slow drags are exact, quick ones turn further
		const speed = Math.hypot(dx, dy) / Math.max(e.timeStamp - f.at, 4);
		const k = TURN * (0.85 + 0.75 * clamp((speed - 0.25) / 1.6, 0, 1));
		f.x = e.clientX;
		f.y = e.clientY;
		f.at = e.timeStamp;
		this.look(dx * k, dy * k * 0.8);
	};

	private up(e: PointerEvent) {
		const f = this.fingers.get(e.pointerId);
		if (!f) return;
		this.fingers.delete(e.pointerId);
		if (f.does === 'run') this.rest();
		if (!f.button) return;
		f.button.classList.remove('held');
		if (f.button.dataset.press === 'jump') this.jump = false;
		if (f.button.dataset.press === 'crouch') this.slide = false;
	}

	/** The thumb is here now. The centre follows when it is pulled too far, so turning back is immediate. */
	private push(x: number, y: number) {
		const { centre, move } = this;
		let dx = x - centre.x;
		let dy = y - centre.y;
		const far = Math.hypot(dx, dy);
		if (far > REACH * 1.25) {
			const pull = 1 - (REACH * 1.25) / far;
			centre.x += dx * pull;
			centre.y += dy * pull;
			dx -= dx * pull;
			dy -= dy * pull;
		}
		const length = Math.hypot(dx, dy) / REACH;
		const strength = clamp((length - 0.12) / (FULL - 0.12), 0, 1);
		// a thumb never points exactly ahead: a little to the side still means straight on
		const angle = Math.atan2(dx, -dy);
		const side = Math.abs(Math.sin(angle)) < 0.24 ? 0 : Math.sin(angle);
		move.x = side * strength;
		move.y = Math.cos(angle) * strength;
		const k = Math.min(1, 1 / Math.max(length, 0.001));
		setTransform(this.stick, `translate(${centre.x.toFixed(1)}px, ${centre.y.toFixed(1)}px)`);
		setTransform(this.knob, `translate(${(dx * k).toFixed(1)}px, ${(dy * k).toFixed(1)}px)`);
		setClass(this.stick, 'full', strength >= 1 && move.y > 0.5);
	}

	/** Back to its resting place in the corner, which the style sheet knows. */
	private rest() {
		this.move.x = this.move.y = 0;
		setTransform(this.stick, '');
		setTransform(this.knob, '');
		setClass(this.stick, 'held', false);
		setClass(this.stick, 'full', false);
	}
}

interface Finger {
	does: 'run' | 'look' | 'nothing';
	button: HTMLElement | null;
	x: number;
	y: number;
	at: number;
}

/** An arrow going round. */
const AGAIN = '<svg viewBox="0 0 24 24"><path d="M19.5 12A7.5 7.5 0 1 1 16 5.6M10.5 5.2H17V-1"/></svg>';
const BUTTONS = [
	['jump', 'JUMP'],
	['crouch', 'SLIDE'],
	['pause', ''],
	['restart', AGAIN],
	['line', 'LINE'],
	['respawn', 'RETRY'],
] as const;
