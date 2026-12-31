import type { Mode, Split } from '../game/actions.ts';
import { record, seriesBoard } from '../game/records.ts';
import { clock, gap } from '../game/settings.ts';
import type { Tour } from '../game/tour.ts';
import { LEVELS, SERIES } from '../levels/index.ts';
import { type Goals, goalsOf, goalsOfSeries, nextMedal } from '../levels/medals.ts';
import type { Level } from '../sim/level.ts';
import { Vector3, clamp, ease, lerp } from '../sim/math.ts';
import type { Run } from '../sim/run.ts';
import type { Core } from '../sim/things.ts';
import type { Frame } from '../view/frame.ts';
import { caps, controls } from './controls.ts';
import { Figures, Flash, add, setClass, setHidden, setOpacity, setText, setTransform } from './dom.ts';
import './ui.css';

const TRICK_TIME = 1.1;
/** Seconds a hint stays, and the least it stays when the runner has already done something. */
const HINT_TIME = 3.8;
const HINT_LEAST = 1.6;
const HINT_FADE = 0.25;
const SPLIT_TIME = 2.2;
/** The big words stay in the sky, see-through: what they are about is right below them. */
const WORD_SIZE = 0.38;
const WORD_REST = 0.5;
/** Cores nearer than this need no pointing out, metres. */
const NEAR = 7;

/** What is on screen while you run: level, clock, cores, flow, the names of your moves, hints and the big words. */
export class Hud {
	/** Called when a flashed word appears, for its sound. */
	onBeat?: (last: boolean) => void;

	private readonly el: HTMLElement;
	private readonly number: HTMLElement;
	private readonly title: HTMLElement;
	private readonly tagline: HTMLElement;
	private readonly time: Figures;
	private readonly gap: HTMLElement;
	private readonly gapTime: HTMLElement;
	private readonly gapName: HTMLElement;
	private readonly target: HTMLElement;
	private readonly part: HTMLElement;
	private readonly partTime: Figures;
	private readonly legs: HTMLElement;
	private readonly cores: HTMLElement;
	private readonly hunter: HTMLElement;
	private readonly hunterAway: HTMLElement;
	private readonly flowBar: HTMLElement;
	private readonly flowFill: HTMLElement;
	private readonly speed: Figures;
	private readonly tricks: Trick[] = [];
	private readonly hintBar: HTMLElement;
	private readonly help: HTMLElement;
	private readonly markers: Marker[] = [];
	private readonly markerBox: HTMLElement;
	private readonly veil: HTMLElement;
	private readonly word: Flash;

	private words: string[] = [];
	private hintAge = HINT_TIME;
	/** The age at which the hint goes, and how high its box is. */
	private hintEnd = HINT_TIME;
	private hintHeight = 0;
	/** How far the names of moves are lifted to stay clear of it. */
	private lift = 0;
	private gapAge = SPLIT_TIME;
	/** What this run is trying to beat. Null until it has been looked up. */
	private aim: string | null = null;
	/** The cores of a level in the order in which a run takes them. */
	private coreOrder: Core[] = [];
	private orderIn: Level | null = null;
	private orderBy: Run | null = null;
	private flow = 0;
	private fadeLeft = 0;
	private width = innerWidth;
	private height = innerHeight;
	/** One hundredth of a 16:9 window, the same as --u in the style sheet. */
	private unit = 7.2;
	private readonly spot = new Vector3();

	constructor(root: HTMLElement) {
		this.el = add(root, 'hud');
		const el = this.el;
		el.hidden = true;
		add(el, 'dot');
		const where = add(el, 'where');
		this.number = add(where, 'red', '', 'b');
		this.title = add(where, 'title', '', 'b');
		this.tagline = add(where, 'tagline');
		this.legs = add(where, 'legs');
		const middle = add(el, 'middle');
		const time = add(middle, 'time');
		this.time = new Figures(time, '00:00.000');
		this.gap = add(time, 'gap');
		this.gapTime = add(this.gap, 'by');
		this.gapName = add(this.gap, 'than');
		this.part = add(middle, 'part');
		this.partTime = new Figures(add(this.part, 'one'), '00:00.000');
		this.target = add(middle, 'target');
		this.cores = add(middle, 'cores');
		this.hunter = add(middle, 'hunter', `${DIAMOND}<b></b>`);
		this.hunterAway = this.hunter.querySelector('b')!;
		this.markerBox = add(el, 'markers');
		const low = add(el, 'low');
		for (let i = 0; i < 4; i++) this.tricks.push({ el: add(low, 'trick'), text: '', age: TRICK_TIME, up: 0 });
		this.flowBar = add(low, 'flow');
		this.flowFill = add(this.flowBar, 'fill');
		this.speed = new Figures(add(low, 'speed'), '00.0');
		this.help = add(el, 'help');
		const help = () => (this.help.innerHTML = caps(controls.label(HELP[controls.device])));
		controls.onChange(help);
		help();
		this.word = new Flash(el, WORD_SIZE, WORD_REST);
		this.hintBar = add(el, 'hint');
		this.veil = add(root, 'veil');
		addEventListener('resize', this.measure);
		this.measure();
	}

	private readonly measure = () => {
		this.width = innerWidth;
		this.height = innerHeight;
		this.unit = clamp(Math.min(innerHeight / 100, innerWidth * 0.005625), 4.4, 15);
	};

	/** Flash words across the screen, one after the other. The last one is red. */
	flash(words: readonly string[]) {
		this.words = [...words];
		this.nextWord();
	}

	private nextWord() {
		const word = this.words.shift();
		if (word === undefined) return;
		const last = this.words.length === 0;
		this.word.show(word, last);
		this.onBeat?.(last);
	}

	/** A line of advice in the lower half, or '' to take it away. [NAMES] in brackets become key caps. */
	hint(text: string) {
		if (!text) {
			this.hintEnd = Math.min(this.hintEnd, this.hintAge + HINT_FADE);
			return;
		}
		this.hintBar.innerHTML = `<span>${caps(text)}</span>`;
		this.hintHeight = this.hintBar.offsetHeight;
		this.hintAge = 0;
		this.hintEnd = HINT_TIME;
	}

	/** At a checkpoint or the exit: how many milliseconds behind someone you are, or ahead of them when less than 0. */
	split(ms: number, than: string) {
		setText(this.gapTime, gap(ms));
		setText(this.gapName, than);
		setClass(this.gap, 'red', ms < 0);
		this.gapAge = 0;
	}

	/** The name of a move, above the flow line. */
	trick(text: string) {
		const { tricks } = this;
		// a hint is about the next move, so it has done its work; but not if this one was still from before
		if (this.hintAge > 0.3) this.hintEnd = Math.min(this.hintEnd, Math.max(this.hintAge + 0.5, HINT_LEAST));
		if (tricks[0].text === text && tricks[0].age < 0.3) return;
		// the oldest line is used again for the newest
		const t = tricks.pop()!;
		tricks.unshift(t);
		t.text = text;
		setText(t.el, text);
		t.age = 0;
		t.up = 0;
		tricks.forEach((other, i) => other.el.classList.toggle('red', i === 0));
	}

	/** The diamond of the core just taken jumps. */
	corePop() {
		const taken = this.cores.querySelectorAll('.got').length;
		this.cores.children[taken]?.animate([{ transform: 'scale(3.4)' }, { transform: 'none' }], {
			duration: 450,
			easing: 'cubic-bezier(.2, 1, .3, 1)',
		});
	}

	/** For a new attempt. `gap`: also put away the difference at the last checkpoint. */
	clear(gap = true) {
		this.words.length = 0;
		this.word.hide();
		this.hintAge = HINT_TIME;
		if (gap) this.gapAge = SPLIT_TIME;
		this.aim = null;
		for (const t of this.tricks) t.age = TRICK_TIME;
	}

	/** Start a white fade-in from k, 0..1. */
	fade(k: number) {
		this.fadeLeft = k;
	}

	/** `run` is the echo's, which knows the order of the cores. `tour` is there in a series run. */
	update(f: Frame, view: { mode: Mode; levelIndex: number; run: Run; tour: Tour | null }) {
		const { dt } = f;
		this.fadeLeft = Math.max(0, this.fadeLeft - dt * 2.6);
		setOpacity(this.veil, this.fadeLeft * this.fadeLeft);
		const paused = view.mode === 'pause';
		const won = view.mode === 'win';
		const on = view.mode === 'play' || paused || won;
		setHidden(this.el, !on);
		if (!on) return;
		setClass(this.el, 'paused', paused);
		// in the slow motion after the exit only the time stays
		setClass(this.el, 'won', won);
		if (!paused) {
			if (this.word.update(dt)) this.nextWord();
			// once it is in place, a hint waits for a runner who stands still to read it
			this.hintAge += this.hintAge < 0.3 ? dt : dt * Math.max(0.2, f.session.level.clock.speed);
			this.gapAge += dt;
			for (const t of this.tricks) t.age += dt;
		}
		this.drawWhere(f, view.levelIndex, view.tour);
		this.drawTop(f, view.levelIndex, view.tour);
		this.drawLow(f);
		this.drawMarkers(f, view.run);
	}

	/** Which level this is, and how a series run has gone so far. */
	private drawWhere(f: Frame, index: number, tour: Tour | null) {
		const { name, tagline } = LEVELS[index];
		const number = tour ? `${tour.at + 1} / ${tour.levels.length}` : String(index + 1).padStart(2, '0');
		setText(this.number, number);
		setText(this.title, name);
		setText(this.tagline, tagline);
		setOpacity(this.tagline, tour ? 0 : clamp(5 - f.session.level.time, 0, 1));
		setHidden(this.tagline, tour !== null);
		setHidden(this.legs, !tour);
		if (!tour) return;
		const { levels, splits } = tour;
		if (this.legs.childElementCount !== levels.length)
			this.legs.replaceChildren(...levels.map(() => add(this.legs, 'leg', '<span></span><b></b><small></small>')));
		levels.forEach((level, i) => this.drawLeg(this.legs.children[i], level.name, splits[i], i === tour.at));
	}

	private drawLeg(el: Element, name: string, split: Split | undefined, now: boolean) {
		const [where, time, by] = el.children as unknown as HTMLElement[];
		setText(where, name);
		setText(time, split ? clock(split.ms) : '');
		const than = split?.old ? split.ms - split.old : 0;
		setText(by, split?.old ? gap(than) : '');
		setClass(by, 'red', than < 0);
		setClass(el, 'now', now && !split);
		setClass(el, 'later', !now && !split);
	}

	private drawTop(f: Frame, index: number, tour: Tour | null) {
		const { session } = f;
		const { level } = session;
		const ms = level.ms || level.time * 1000;
		// a level that is through its exit is one of the legs already
		const before = tour && !level.over ? tour.ms : 0;
		this.time.set(clock(tour && level.over ? tour.ms : before + ms));
		setHidden(this.part, !tour);
		if (tour) this.partTime.set(clock(ms));
		this.aim ??= tour
			? target(record(seriesBoard(tour.series))?.ms, goalsOfSeries(SERIES[tour.series]))
			: target(record(LEVELS[index].id)?.ms, goalsOf(LEVELS[index]));
		setText(this.target, this.aim);

		setOpacity(this.gap, clamp((SPLIT_TIME - this.gapAge) * 4, 0, 1));
		setTransform(this.gap, `scale(${(1 + Math.pow(1 - clamp(this.gapAge / 0.14, 0, 1), 2)).toFixed(3)})`);

		const total = level.cores.length;
		if (this.cores.childElementCount !== total) this.cores.innerHTML = DIAMOND.repeat(total);
		for (let i = 0; i < total; i++) {
			setClass(this.cores.children[i], 'got', i < total - level.coresLeft);
		}

		const chased = level.hasHunter && session.hunterAt >= 0;
		setHidden(this.hunter, !chased);
		if (chased) {
			const away = session.hunter.posAt(session.hunterAt, this.spot).distanceTo(level.player.pos);
			const near = clamp(1 - away / 16, 0, 1);
			setText(this.hunterAway, `${Math.round(away)} m`);
			setClass(this.hunter, 'near', near > 0.55);
			setTransform(this.hunter, `scale(${(1 + near * 0.5).toFixed(2)})`);
		}

		setHidden(this.help, level.time > 0 || index > 0 || tour !== null || this.word.busy);
	}

	private drawLow(f: Frame) {
		const { player } = f.session.level;
		this.flow = lerp(this.flow, player.flow, ease(8, f.dt));
		const { flow, unit } = this;
		const full = flow > 0.96;
		const beat = full ? 1.15 + 0.35 * Math.sin(f.time * 14) : 0.5 + 0.5 * flow;
		setTransform(this.flowFill, `scale(${flow.toFixed(3)}, ${beat.toFixed(3)})`);
		setClass(this.el, 'full', full);
		this.speed.set(player.speed.toFixed(1));

		const h = this.hintAge;
		const shown = clamp(h * 9, 0, 1) * clamp((this.hintEnd - h) / HINT_FADE, 0, 1);
		setOpacity(this.hintBar, shown);
		if (shown > 0) {
			const late = Math.pow(1 - clamp(h / 0.22, 0, 1), 3);
			setTransform(this.hintBar, `translateX(-50%) translateX(${(-late * unit * 9).toFixed(1)}px)`);
		}

		this.lift = lerp(this.lift, shown > 0 ? this.hintHeight + unit * 0.5 : 0, ease(16, f.dt));
		for (let i = 0; i < this.tricks.length; i++) {
			const t = this.tricks[i];
			if (t.age >= TRICK_TIME) {
				setOpacity(t.el, 0);
				continue;
			}
			// newest at the bottom, above the hint; each new one pushes the others up
			t.up = lerp(t.up, i * 4.3, ease(22, f.dt));
			const pop = 1 + 0.55 * Math.pow(1 - Math.min(t.age / 0.12, 1), 2);
			const up = t.up * unit + this.lift;
			setTransform(t.el, `translateY(${(-up).toFixed(1)}px) scale(${pop.toFixed(3)})`);
			setOpacity(t.el, clamp((TRICK_TIME - t.age) * 3, 0, 1) * (1 - i * 0.22));
		}
	}

	private drawMarkers(f: Frame, run: Run) {
		const { level } = f.session;
		if (this.orderIn !== level || this.orderBy !== run) {
			this.orderIn = level;
			this.orderBy = run;
			const at = new Map(level.cores.map(c => [c, run.timeNearest(c.pos)]));
			this.coreOrder = [...level.cores].sort((a, b) => at.get(a)! - at.get(b)!);
		}
		let n = 0;
		f.camera.updateMatrixWorld();
		for (const core of this.coreOrder) {
			if (!core.taken) n += this.point(n, f, core.pos, 0, n === 0 ? 'next' : 'later');
		}
		const { exit } = level;
		if (level.coresLeft === 0 && !exit.done) n += this.point(n, f, exit.pos, 2, 'exit');
		for (let i = n; i < this.markers.length; i++) setOpacity(this.markers[i].el, 0);
	}

	/**
	 * Put marker `i` over a place in the world, or at the edge of the screen in its direction. Cores for later are only
	 * a small mark where they are. Returns 1 if it shows.
	 */
	private point(i: number, f: Frame, at: Vector3, above: number, kind: 'next' | 'later' | 'exit'): 0 | 1 {
		const { camera } = f;
		const p = this.spot.copy(at);
		p.y += above;
		const away = p.distanceTo(camera.position);
		if (away < NEAR) return 0;
		p.applyMatrix4(camera.matrixWorldInverse);
		// from the middle of the screen, in half screens; behind you is off to the nearer side
		const ahead = p.z < -0.1;
		let x = ahead ? (p.x * camera.projectionMatrix.elements[0]) / -p.z : Math.sign(p.x || 1) * 9;
		let y = ahead ? (p.y * camera.projectionMatrix.elements[5]) / -p.z : 0;
		const limitX = 1 - (this.unit * 14) / this.width;
		const limitY = 1 - (this.unit * 34) / this.height;
		const over = Math.max(Math.abs(x) / limitX, Math.abs(y) / limitY);
		const outside = over > 1;
		const later = kind === 'later';
		if (outside) {
			if (later) return 0;
			x /= over;
			y /= over;
		}
		const m = (this.markers[i] ??= new Marker(this.markerBox));
		setTransform(
			m.el,
			`translate(${((x + 1) * this.width * 0.5).toFixed(1)}px, ${((1 - y) * this.height * 0.5).toFixed(1)}px)`,
		);
		setOpacity(m.el, clamp((away - NEAR) / 2, 0, later ? 0.5 : 1));
		setText(m.away, later ? '' : String(Math.floor(away)));
		setClass(m.el, 'exit', kind === 'exit');
		setClass(m.el, 'later', later);
		setClass(m.el, 'outside', outside);
		if (outside) setTransform(m.arrow, `rotate(${Math.atan2(-y * this.height, x * this.width).toFixed(2)}rad)`);
		return 1;
	}
}

/** What there is to beat: the next medal, or your own best when you have them all. */
function target(best = 0, goals: Goals | null): string {
	const medal = nextMedal(best, goals);
	if (medal) return `${medal} ${clock(goals![medal])}`;
	return best > 0 ? `BEST ${clock(best)}` : '';
}

interface Trick {
	el: HTMLElement;
	text: string;
	age: number;
	/** How far up it has been pushed. */
	up: number;
}

const DIAMOND = '<svg class="diamond" viewBox="-12 -16 24 32"><path d="M0-13.5 10 0 0 13.5-10 0Z"/></svg>';

/** Points to a core or the exit. */
class Marker {
	readonly el: HTMLElement;
	readonly away: HTMLElement;
	readonly arrow: HTMLElement;

	constructor(box: HTMLElement) {
		this.el = add(box, 'marker', DIAMOND);
		this.arrow = add(this.el, 'arrow');
		this.away = add(this.el, 'away');
	}
}

/** Before the first step of the first level. */
const HELP = {
	keys: '{move}RUN {jump}JUMP {slide}SLIDE, ROLL {line}SHOW THE LINE {restart}RESTART',
	pad: '{run}RUN {jump}JUMP {slide}SLIDE, ROLL {line}SHOW THE LINE {restart}RESTART',
	touch: '{run}RUN {look}LOOK',
};
