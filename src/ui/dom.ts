import { clamp, lerp } from '../sim/math.ts';

/** Small helpers for building the interface and for changing it without touching what stayed the same. */

/** Add an element with a class, and maybe some HTML, to a parent. */
export function add(parent: Element, cls: string, html = '', tag = 'div'): HTMLElement {
	const el = document.createElement(tag);
	el.className = cls;
	el.innerHTML = html;
	parent.append(el);
	return el;
}

// what was last written to each element
const texts = new WeakMap<HTMLElement, string>();
const places = new WeakMap<HTMLElement, string>();
const opacities = new WeakMap<HTMLElement, number>();

export function setText(el: HTMLElement, text: string) {
	if (texts.get(el) === text) return;
	texts.set(el, text);
	el.textContent = text;
}

export function setTransform(el: HTMLElement, transform: string) {
	if (places.get(el) === transform) return;
	places.set(el, transform);
	el.style.transform = transform;
}

/** At 0 the element is taken off the page, so it costs nothing. */
export function setOpacity(el: HTMLElement, opacity: number) {
	const k = Math.round(opacity * 100) / 100;
	if (opacities.get(el) === k) return;
	opacities.set(el, k);
	el.style.opacity = String(k);
	el.style.visibility = k > 0 ? 'visible' : 'hidden';
}

export function setClass(el: Element, name: string, on: boolean) {
	if (el.classList.contains(name) !== on) el.classList.toggle(name, on);
}

export function setHidden(el: HTMLElement, hidden: boolean) {
	if (el.hidden !== hidden) el.hidden = hidden;
}

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/**
 * Figures that change many times a second. Each digit is a strip of 0 to 9 that slides behind a window, so a running
 * clock moves things about and never lays out text.
 */
export class Figures {
	private readonly strips: HTMLElement[] = [];
	private shown = '';

	/** `pattern` is the longest text it will show, such as 00:00.00. Shorter ones are aligned right. */
	constructor(parent: Element, pattern: string) {
		parent.classList.add('figures');
		for (const c of pattern) {
			const cell = add(parent, 'cell', c === '0' ? '<i>0\n1\n2\n3\n4\n5\n6\n7\n8\n9</i>' : c, 'span');
			cell.hidden = true;
			this.strips.push(cell);
		}
		this.shown = ' '.repeat(pattern.length);
	}

	set(text: string) {
		const { strips, shown } = this;
		const from = strips.length - text.length;
		if (text === shown) return;
		for (let i = 0; i < strips.length; i++) {
			const c = i < from ? ' ' : text[i - from];
			const was = shown[i];
			if (c === was) continue;
			if (c === ' ' || was === ' ') strips[i].hidden = c === ' ';
			if (c >= '0' && c <= '9') (strips[i].firstChild as HTMLElement).style.transform = `translateY(-${c}em)`;
		}
		this.shown = text.padStart(strips.length);
	}
}

const WORD_TIME = 0.36;
const LAST_WORD_TIME = 0.62;
/** Seconds until the halves of a word hit each other, and until it starts to thin out. */
const SLAM = 0.1;
const SOLID = 0.17;

/** One word, huge, for a beat. It arrives cut in two, like the logo, and the halves slam together. */
export class Flash {
	/** Seconds this word has been up, and how long it stays. */
	private t = 9;
	private time = 0;
	private readonly el: HTMLElement;
	private readonly halves: HTMLElement[];
	private readonly size: number;
	private readonly rest: number;
	/** Width of each word at a font size of 1. */
	private readonly widths = new Map<string, number>();

	/** `size` is a share of the window's height, and `rest` how solid the word stays once it has landed. */
	constructor(parent: Element, size: number, rest: number) {
		this.size = size;
		this.rest = rest;
		this.el = add(parent, 'flash');
		this.halves = [add(this.el, 'upper'), add(this.el, 'lower')];
		this.el.hidden = true;
	}

	get busy(): boolean {
		return this.t < this.time;
	}

	/** `last` is the word that matters: red, and up for longer. */
	show(word: string, last: boolean, time = last ? LAST_WORD_TIME : WORD_TIME) {
		const { el, halves } = this;
		el.hidden = false;
		el.classList.toggle('last', last);
		for (const half of halves) half.textContent = word;
		let width = this.widths.get(word);
		if (!width) {
			el.style.fontSize = '100px';
			width = halves[0].offsetWidth / 100;
			this.widths.set(word, width);
		}
		el.style.fontSize = `${Math.min(innerHeight * this.size, (innerWidth * 0.93) / width)}px`;
		this.t = 0;
		this.time = time;
		this.pose();
	}

	hide() {
		this.t = this.time;
		this.el.hidden = true;
	}

	/** True on the frame the word goes away. */
	update(dt: number): boolean {
		if (!this.busy) return false;
		this.t += dt;
		if (!this.busy) {
			this.el.hidden = true;
			return true;
		}
		this.pose();
		return false;
	}

	private pose() {
		const { t, time, rest, el, halves } = this;
		const late = Math.pow(1 - Math.min(t / SLAM, 1), 2);
		const thud = t < SLAM ? 0 : Math.exp((SLAM - t) * 26);
		const still = reducedMotion.matches;
		const solid = lerp(0.95, rest, clamp((t - SOLID) / 0.09, 0, 1));
		el.style.opacity = String(solid * (1 - late * 0.8) * Math.min((time - t) / 0.08, 1));
		el.style.transform = still ? '' : `scale(${1 + late * 1.1 - thud * 0.07 + t * 0.06})`;
		const cut = still ? 0 : 0.006 + late * 0.4;
		halves[0].style.transform = `translate(${cut}em, 0)`;
		halves[1].style.transform = `translate(${-cut}em, 0)`;
	}
}
