import type { Actions, Mode, Result } from '../game/actions.ts';
import type { Place } from '../game/places.ts';
import { isOpen } from '../game/records.ts';
import { SERIES, firstOf, placeOf } from '../levels/index.ts';
import { clamp } from '../sim/math.ts';
import { BoardScreen } from './board.ts';
import { controls } from './controls.ts';
import { add, setClass } from './dom.ts';
import { levelCourse, seriesCourse } from './course.ts';
import { SeriesScreen, TitleScreen, Whereabouts } from './levels.ts';
import './menu.css';
import { NameScreen } from './name_page.ts';
import { PauseScreen } from './pause.ts';
import { ResultScreen } from './result.ts';
import type { Around, Row, Screen } from './screen.ts';
import { SettingsScreen } from './settings_page.ts';

export type MenuKey = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'restart' | 'respawn' | 'board';

/** Seconds a chosen level may take before the menu says that it is loading. */
const PATIENCE = 0.15;

/**
 * The menus: which screen is up, its rows, and moving through them with keys, pad, mouse and fingers. What the screens
 * show is in levels.ts, board.ts, result.ts, settings_page.ts and pause.ts.
 */
export class Menu implements Around {
	/** A chosen level is on its way: until it is here, nothing else can be chosen. */
	busy = false;
	/** The row that is selected. */
	sel = 0;

	private readonly actions: Actions;
	private readonly el: HTMLElement;
	private readonly page: HTMLElement;
	private readonly here: Whereabouts;
	private readonly title: TitleScreen;
	private readonly series: SeriesScreen;
	private readonly boards: BoardScreen;
	private readonly settings: SettingsScreen;
	private readonly naming: NameScreen;
	private readonly pause: PauseScreen;
	private readonly result: ResultScreen;
	private screen: Screen | null = null;
	/** Where the settings were opened from. */
	private before: Screen | null = null;
	private rows: Row[] = [];
	private rowEls: HTMLElement[] = [];
	/** The text being typed, and its row. */
	private typing: { input: HTMLInputElement; row: Row } | null = null;
	/** What is being run, or was last: this is what to come back to. */
	private running: Place = { at: 'play', series: 0, level: 0 };
	/** The levels have been up before. */
	private beenHere = false;
	/** Seconds spent busy. */
	private waited = 0;
	/** The names of the controls have changed since the page was built. */
	private stale = false;

	constructor(root: HTMLElement, actions: Actions) {
		this.actions = actions;
		this.el = add(root, 'menu');
		this.el.dataset.at = 'none';
		add(this.el, 'scrim');
		add(this.el, 'panel');
		add(this.el, 'panel right');
		this.page = add(this.el, 'page');
		this.here = new Whereabouts(actions);
		this.boards = new BoardScreen(this, this.actions);
		this.title = new TitleScreen(this.here, this.actions, this, () => this.go(this.series, this.series.at));
		this.series = new SeriesScreen(this.here, this.actions, this, this.boards, this.title);
		this.settings = new SettingsScreen(this, this.actions);
		this.naming = new NameScreen(this, actions);
		this.pause = new PauseScreen(this, actions);
		this.result = new ResultScreen(this.el, this, this.actions, this.boards);
		this.page.addEventListener('pointermove', this.hover);
		// on all of the screen: a click anywhere cuts the chant short, when the page is not to be seen yet
		this.el.addEventListener('click', this.click);
		this.page.addEventListener('contextmenu', this.click);
		this.page.addEventListener('pointerdown', this.drag);
		this.page.addEventListener('pointermove', this.drag);
		// a click or tap selects by itself: only Tab may do it by moving the focus
		this.page.addEventListener('mousedown', e => {
			if (e.target !== this.typing?.input) e.preventDefault();
		});
		this.page.addEventListener('focusin', this.focus);
		// Tab opens the board where there is one, and moves on through the rows everywhere else
		this.el.addEventListener('keydown', e => {
			if (e.code !== 'Tab' || e.shiftKey || e.repeat || !this.screen?.toBoard) return;
			e.preventDefault();
			this.key('board');
		});
		document.addEventListener('fullscreenchange', () => this.refresh());
		controls.onChange(() => (this.stale = true));
	}

	/**
	 * Go to the screen for this mode, or put the menus away. `level` is the one that is there, `race` somebody's run, and
	 * `again` where the run was that this result is of, for somebody who was on another page meanwhile.
	 */
	show(mode: Mode, data: { level?: number; result?: Result; leg?: number; race?: Place; again?: Place } = {}) {
		const from = this.screen;
		const { level = 0 } = data;
		this.result.hide();
		if (mode === 'settings') {
			this.before = from;
			this.go(this.settings);
		} else if (mode === 'pause') {
			this.pause.level = level;
			this.pause.leg = data.leg ?? 0;
			this.go(this.pause, from === this.settings ? this.pause.settingsRow : 0);
		} else if (mode === 'result' && from === this.settings) this.go(this.result, this.result.settingsRow);
		else if (mode === 'result') {
			this.result.set(data.result!, !!data.again);
			this.running = data.again ?? this.running;
			this.go(this.result);
		} else if (mode === 'menu') this.showLevels(from === this.settings ? this.before : from, from, level);
		else {
			const { series } = placeOf(level);
			this.running = data.race ?? (data.leg ? { at: 'play', series } : { at: 'play', series, level });
			this.stopTyping(true);
			this.screen = null;
			this.place();
			this.actions.moved();
		}
	}

	/** Back to where the player was among the levels: at first the title, and after a run the level that was run. */
	private showLevels(was: Screen | null, from: Screen | null, level: number) {
		this.result.look();
		if (was === this.boards) was = this.boards.parent;
		if (from === this.settings && was === this.title) return this.go(this.title, this.title.settingsRow);
		if (was === this.series) return this.go(this.series, this.series.at);
		if (was === this.title) return this.go(this.title, this.here.series);
		this.here.at(level, this.running.level === undefined);
		if (this.beenHere && isOpen(this.here.series)) this.go(this.series, this.series.at);
		else this.go(this.title, this.here.series);
		this.beenHere = true;
	}

	go(screen: Screen, sel = 0) {
		this.stopTyping(true);
		this.screen = screen;
		this.sel = sel;
		this.build();
		this.actions.moved();
	}

	/** The way from the title to the screen that is up, or to the run. */
	get way(): Place[] {
		return this.wayTo(this.screen);
	}

	private wayTo(screen: Screen | null): Place[] {
		const { here, running } = this;
		const title: Place = { at: 'title', row: here.series };
		if (screen === this.title) return [title];
		if (screen === this.settings) return [...this.wayTo(this.before), { at: 'settings' }];
		if (screen === this.naming) return [...this.wayTo(this.naming.parent), { at: 'name' }];
		if (screen === this.boards) {
			const { series, level } = this.boards.course;
			return [...this.wayTo(this.boards.parent), { at: 'board', series, level }];
		}
		const { series } = here;
		if (screen === this.series) return [title, { at: 'series', series, row: this.series.at }];
		// somebody's link may lead to a series that is not open
		return isOpen(running.series!) ? [title, { at: 'series', series: running.series }, running] : [title, running];
	}

	/** To the screen that this one was opened from, as with BACK. */
	up() {
		if (this.screen?.deaf) this.screen.hush?.();
		else this.screen?.back();
	}

	/** Go to a place. Whoever comes to a series that is not open yet gets the title, which says how to open it. */
	goTo({ at, series, level, row }: Place) {
		const { here } = this;
		if (at === 'settings') return this.actions.openSettings();
		// the board of the run that is on the result screen
		if (at === 'board' && this.screen === this.result) return this.result.toBoard();
		if (at === 'title' || !isOpen(series!)) return this.go(this.title, series ?? row ?? here.series);
		if (at === 'series') row ??= here.rows[series!];
		else row = level === undefined ? SERIES[series!].levels.length : level - firstOf(series!);
		here.series = series!;
		this.go(this.series, row);
		if (at === 'board') this.boards.open(level === undefined ? seriesCourse(series!) : levelCourse(level), this.series);
		else if (at !== 'play') return;
		else if (level === undefined) this.actions.playSeries(series!);
		else this.actions.play(level);
	}

	/** Select the row of this name. */
	pick(name: string) {
		const i = this.rows.findIndex(r => r.name === name);
		if (i >= 0) this.select(i, false);
	}

	/** Somebody new chooses a name, over the screen that is up. */
	askName() {
		if (!this.screen || this.screen === this.naming) return;
		this.naming.open(this.screen, this.sel);
		// a phone only shows its keyboard after a tap
		if (controls.device !== 'touch') this.type(this.rows[0]);
	}

	/** Times, settings or a name have come from another browser, or whoever plays is somebody else now. */
	renewed() {
		const { screen } = this;
		// what is open by now was not opened by the next run
		if (screen) this.result.look();
		if (this.typing || this.busy) return;
		if (screen === this.result) this.result.standingChanged();
		else if (screen === this.title || screen === this.series || screen === this.settings) {
			const name = this.rows[this.sel]?.name;
			const sel = screen.rows().findIndex(r => r.name === name);
			// not drawn anew without need, as it would all slide in again
			if (looks(screen.rows()) !== looks(this.rows)) return this.redraw(screen, Math.max(sel, 0));
			this.refresh();
			if (screen === this.settings) this.settings.explain();
			else screen.moved?.(this.sel, false);
		}
	}

	redraw(screen: Screen, sel = this.sel) {
		if (this.screen !== screen) return;
		this.sel = sel;
		this.build();
	}

	/** What the server says about the run on the result screen has changed. */
	standingChanged() {
		if (this.screen === this.result) this.result.standingChanged();
	}

	/** A key or button, already translated by Input. False while the menu does not listen. */
	key(what: MenuKey): boolean {
		const { screen } = this;
		if (!screen || this.busy) return false;
		if (screen.deaf) {
			if (what === 'restart') screen.restart?.();
			else if (what === 'ok') screen.hush?.();
			return false;
		}
		// a pad while a text is being typed: it has no keyboard, so its stick goes through the letters
		if (this.typing) {
			if (what === 'ok') this.typed();
			else if (what === 'back') this.stopTyping(true);
			else this.spell(what);
			return true;
		}
		const row = this.rows[this.sel];
		const n = this.rows.length;
		if (what === 'down') this.select((this.sel + 1) % n);
		else if (what === 'up') this.select((this.sel + n - 1) % n);
		else if (what === 'left' || what === 'right') {
			const d = what === 'right' ? 1 : -1;
			if (row.change) this.change(row, d);
			else screen.aside?.(d);
		} else if (what === 'ok') this.choose();
		else if (what === 'restart') screen.restart?.();
		else if (what === 'respawn') screen.respawn?.();
		else if (what === 'board') screen.toBoard?.();
		else screen.back();
		return true;
	}

	update(dt: number) {
		if (!this.screen) return;
		if (this.stale && !this.typing) this.build();
		this.waited = this.busy ? this.waited + dt : 0;
		setClass(this.page, 'loading', this.waited > PATIENCE);
		if (!this.busy) this.screen.update?.(dt);
		this.place();
	}

	/** Move the sheets of paper to where this screen wants them. */
	private place() {
		const at = !this.screen ? 'none' : this.screen.deaf ? 'chant' : this.screen.name;
		if (this.el.dataset.at === at) return;
		const arrived = this.el.dataset.at === 'chant';
		this.el.dataset.at = at;
		// what is hidden cannot have the focus, so it comes with the page
		if (arrived) this.rowEls[this.sel]?.focus({ preventScroll: true });
	}

	// --- drawing -----------------------------------------------------------------
	private build() {
		const screen = this.screen!;
		this.stale = false;
		this.place();
		this.rows = screen.rows();
		this.page.className = `page ${screen.name}`;
		this.page.innerHTML = screen.head();
		const list = add(this.page, 'rows');
		const foot = add(this.page, 'rows foot');
		this.rowEls = this.rows.map((r, i) => {
			const el = add(r.foot ? foot : list, `row ${r.cls ?? ''}`);
			el.style.setProperty('--i', String(r.foot ? 0 : i));
			el.dataset.row = String(i);
			el.tabIndex = 0;
			el.role = r.share ? 'slider' : r.on ? 'switch' : r.field ? 'group' : 'button';
			// a slider and a switch are not named by what is in them
			if (r.change || r.field) el.ariaLabel = r.name;
			if (r.locked) el.ariaDisabled = 'true';
			if (r.number) add(el, '', r.number, 'i');
			if (r.mark) el.insertAdjacentHTML('beforeend', r.mark);
			add(el, 'name', '', 'b').textContent = r.name;
			if (r.share) add(el, 'track', '<span></span>', 'span');
			if (r.change) add(el, 'step less', '', 'span').dataset.d = '-1';
			if (r.value) add(el, 'value', '', 'span');
			if (r.change) add(el, 'step more', '', 'span').dataset.d = '1';
			if (r.field) this.addField(el, r);
			setClass(el, 'locked', !!r.locked);
			return el;
		});
		this.sel = clamp(this.sel, 0, this.rows.length - 1);
		screen.built?.(this.page);
		this.refresh();
		this.select(this.sel, false);
	}

	/** Show every value as it is now. */
	refresh() {
		this.rows.forEach((r, i) => {
			const el = this.rowEls[i];
			if (r.value) el.querySelector('.value')!.innerHTML = r.value();
			if (r.on) el.ariaChecked = String(r.on());
			if (r.field && this.typing?.row !== r) el.querySelector('input')!.value = r.field.text();
			if (!r.share) return;
			el.querySelector<HTMLElement>('.track span')!.style.transform = `scaleX(${r.share()})`;
			el.ariaValueNow = String(Math.round(r.share() * 100));
			el.ariaValueText = r.value!();
		});
	}

	/** Move to a row. `heard` is off when it was not the player who moved, `seen` when it is in view anyway. */
	private select(i: number, heard = true, seen = false) {
		if (heard && i === this.sel) return;
		this.stopTyping();
		this.sel = i;
		this.rowEls.forEach((el, k) => setClass(el, 'on', k === i));
		this.rowEls[i].focus({ preventScroll: true });
		if (!seen) this.bringIntoView(this.rowEls[i], heard);
		if (heard) this.actions.sound('ui_move', -10);
		this.screen!.moved?.(i, heard);
		this.actions.moved();
	}

	/** Rows that scroll: just far enough, or, on a new page, to the middle, with a whole row at the top. */
	private bringIntoView(el: HTMLElement, near: boolean) {
		const list = el.parentElement!;
		if (list.scrollHeight <= list.clientHeight) return;
		const { offsetTop: at, offsetHeight: high } = el;
		const top = near
			? clamp(list.scrollTop, at + high + EDGE - list.clientHeight, at)
			: Math.round((at - list.clientHeight / 2) / high) * high;
		list.scrollTop = top;
	}

	private choose() {
		const row = this.rows[this.sel];
		if (row.locked) {
			this.actions.sound('land', -8);
			this.rowEls[this.sel].animate(SHAKE, 240);
		} else if (row.run) {
			this.actions.sound('ui_ok', -8);
			row.run();
		} else if (row.field) this.type(row);
		else this.change(row, 1);
	}

	private change(row: Row, d: number) {
		if (!row.change) return;
		row.change(d);
		this.changed(-10);
	}

	private changed(db: number) {
		this.actions.settingsChanged();
		this.actions.sound('ui_move', db);
		this.refresh();
		this.settings.explain();
	}

	// --- typing ------------------------------------------------------------------
	private addField(el: HTMLElement, row: Row) {
		const field = row.field!;
		const input = document.createElement('input');
		Object.assign(input, { maxLength: field.longest, tabIndex: -1, spellcheck: false, ariaLabel: row.name });
		input.placeholder = 'TYPE HERE';
		for (const [k, v] of Object.entries(PLAIN)) input.setAttribute(k, v);
		el.append(input);
		input.addEventListener('keydown', e => {
			// none of this is for the menu or the game. A key let go still is: Input counts which ones are down
			e.stopPropagation();
			if (e.isComposing || !this.typing) return;
			if (e.code === 'Tab') e.preventDefault();
			// the Enter that began it may still be down
			if (e.key === 'Enter' && !e.repeat) this.typed();
			else if (e.code === 'Tab') this.stopTyping(false, true);
			else if (e.key === 'Escape') this.stopTyping(true);
		});
		input.addEventListener('input', () => {
			const tidy = field.tidy(input.value);
			if (tidy === input.value) return;
			const at = (input.selectionStart ?? tidy.length) - (input.value.length - tidy.length);
			input.value = tidy;
			input.setSelectionRange(at, at);
		});
		input.addEventListener('blur', () => this.stopTyping());
	}

	private type(row: Row) {
		const input = this.rowEls[this.rows.indexOf(row)].querySelector('input')!;
		this.typing = { input, row };
		input.focus({ preventScroll: true });
		input.select();
		this.actions.sound('ui_ok', -8);
	}

	/** With a pad: up and down change the last letter, right adds another, left takes it away. */
	private spell(what: MenuKey) {
		const { input, row } = this.typing!;
		const { value } = input;
		const at = LETTERS.indexOf(value.at(-1)!);
		const step = what === 'up' ? 1 : what === 'down' ? -1 : 0;
		let text = value;
		if (what === 'left') text = value.slice(0, -1);
		else if (!value || (what === 'right' && value.length < row.field!.longest)) text = value + LETTERS[0];
		else if (step) text = value.slice(0, -1) + LETTERS[(at + step + LETTERS.length) % LETTERS.length];
		if (text === value) return;
		input.value = text;
		input.setSelectionRange(Math.max(text.length - 1, 0), text.length);
		this.actions.sound('ui_move', -14);
	}

	/** They are done, and say so. */
	private typed() {
		const { row } = this.typing!;
		this.stopTyping(false, true);
		if (!this.typing) row.field!.done?.();
	}

	/** Take what was typed, or forget it. `insist` stays with a text that will not do. */
	private stopTyping(forget = false, insist = false) {
		const { typing } = this;
		if (!typing) return;
		const { input, row } = typing;
		if (!forget && !row.field!.put(input.value) && insist) {
			this.actions.sound('land', -8);
			this.rowEls[this.sel].animate(SHAKE, 240);
			return;
		}
		this.typing = null;
		input.setSelectionRange(0, 0);
		this.refresh();
		// the focus goes back to the row, and with it a phone's keyboard goes away
		if (document.activeElement === input) this.rowEls[this.sel].focus({ preventScroll: true });
	}

	// --- mouse and fingers -------------------------------------------------------
	private get deaf(): boolean {
		return this.busy || !!this.screen?.deaf;
	}

	private rowAt(e: Event): number {
		return Number((e.target as Element).closest<HTMLElement>('.row')?.dataset.row ?? -1);
	}

	private readonly hover = (e: PointerEvent) => {
		// a browser also reports a move, of no distance, when a page changes under a resting mouse
		if (e.pointerType !== 'mouse' || (!e.movementX && !e.movementY) || this.deaf || this.typing) return;
		const i = this.rowAt(e);
		if (i >= 0) this.select(i, true, true);
	};

	private readonly focus = (e: Event) => {
		const i = this.rowAt(e);
		if (i >= 0 && this.screen && !this.deaf && !this.typing) this.select(i);
	};

	private readonly click = (e: Event) => {
		const target = e.target as Element;
		if (target === this.typing?.input) return;
		e.preventDefault();
		const { screen } = this;
		if (this.busy || !screen) return;
		if (screen.deaf) return screen.hush?.();
		if (target.closest('.play')) return this.choose();
		if (screen.clicked?.(target)) return;
		const i = this.rowAt(e);
		if (i < 0 || target.closest('.track')) return;
		const was = this.sel;
		this.select(i, true, true);
		const row = this.rows[i];
		const step = target.closest<HTMLElement>('[data-d]')?.dataset.d;
		if (row.change) this.change(row, step ? Number(step) : e.type === 'contextmenu' ? -1 : 1);
		// a finger cannot hover: the first tap shows a level, the second runs it
		else if (e.type === 'click' && (controls.device !== 'touch' || !row.shows || was === i)) this.choose();
	};

	/** Slide a setting along its track. */
	private readonly drag = (e: PointerEvent) => {
		const track = (e.target as Element).closest<HTMLElement>('.track');
		if (!track || !(e.buttons & 1) || this.deaf) return;
		if (e.type === 'pointerdown') track.setPointerCapture(e.pointerId);
		const i = this.rowAt(e);
		const row = this.rows[i];
		const box = track.getBoundingClientRect();
		const before = row.value!();
		row.put!(clamp((e.clientX - box.left) / box.width, 0, 1));
		this.select(i, true, true);
		if (row.value!() !== before) this.changed(-14);
	};
}

/** All that rows say. */
const looks = (rows: readonly Row[]) => JSON.stringify(rows.map(r => [r.name, r.value?.(), r.locked]));
/** Pixels kept free below the last row in view. */
const EDGE = 8;
const SHAKE = [0, 9, -7, 5, -3, 0].map(x => ({ transform: `translateX(${x}px)` }));
/** What a pad can spell, in this order. */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _.-';
/** What a phone's keyboard is told about a name: no corrections, and a key that says it is done. */
const PLAIN = { autocomplete: 'off', autocorrect: 'off', autocapitalize: 'characters', enterkeyhint: 'done' };
