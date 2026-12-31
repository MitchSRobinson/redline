import type { Actions, Mode, Result } from '../game/actions.ts';
import { clock, settings } from '../game/settings.ts';
import { LEVELS } from '../levels/index.ts';
import { clamp } from '../sim/math.ts';
import { caps, controls } from './controls.ts';
import { Figures, Flash, add, setClass, setText } from './dom.ts';
import { nextRank, rankOf } from './ranks.ts';
import './ui.css';

export type MenuKey = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'restart' | 'respawn';
type Screen = 'menu' | 'pause' | 'settings' | 'result';

/** RED / LINE / RED / LINE before the result appears: how long, and how long each word. */
const CHANT_TIME = 1.75;
const CHANT_BEAT = 0.29;
/** Seconds the result takes to count up the time. */
const COUNT_TIME = 0.8;
/** The film behind the title changes once the selection has rested this long. */
const PREVIEW_AFTER = 0.14;
/** Seconds a chosen level may take before the menu says that it is loading. */
const PATIENCE = 0.15;

/** One row of a screen. */
interface Row {
	name: string;
	/** Level number, in front of the name. */
	number?: string;
	/** Shown on the right. */
	value?: () => string;
	/** What choosing it does. */
	run?: () => void;
	/** Or, for a setting: step it by d, +1 or -1. */
	change?: (d: number) => void;
	/** Where it is in its range, 0..1, for settings that have one, and how to put it there. */
	share?: () => number;
	put?: (k: number) => void;
	/** Or whether it is on, for a switch. */
	on?: () => boolean;
	locked?: boolean;
	cls?: string;
}

/** Every menu screen: the title with its levels, pause, settings and the result. */
export class Menu {
	/** The echo's time for each level, by index. The game fills this in; ranks and gaps need it. */
	readonly echoes: number[] = [];
	/** A chosen level is on its way: until it is here, nothing else can be chosen. */
	busy = false;

	private readonly actions: Actions;
	private readonly el: HTMLElement;
	private readonly page: HTMLElement;
	private readonly chant: Flash;
	private screen: Screen | null = null;
	private rows: Row[] = [];
	private rowEls: HTMLElement[] = [];
	private sel = 0;
	private level = 0;
	private previewIn = -1;
	/** The level being filmed behind the title. */
	private filmed = -1;
	/** Your bests before this run, to compare with. */
	private bests: Record<number, number> = {};
	private result: Result | null = null;
	/** Seconds since the result was shown, chant included. */
	private t = 0;
	private count: Figures | null = null;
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
		this.chant = new Flash(this.el, 0.74, 0.95);
		this.page.addEventListener('pointermove', this.hover);
		// on all of the screen: a click anywhere cuts the chant short, when the page is not to be seen yet
		this.el.addEventListener('click', this.click);
		this.page.addEventListener('contextmenu', this.click);
		this.page.addEventListener('pointerdown', this.drag);
		this.page.addEventListener('pointermove', this.drag);
		// a click or tap selects by itself: only Tab may do it by moving the focus
		this.page.addEventListener('mousedown', e => e.preventDefault());
		this.page.addEventListener('focusin', this.focus);
		document.addEventListener('fullscreenchange', () => this.refresh());
		controls.onChange(() => (this.stale = true));
	}

	/** Go to the screen for this mode, or put the menus away. `level` is the one to select on the title. */
	show(mode: Mode, data: { level?: number; result?: Result } = {}) {
		const from = this.screen;
		if (data.level !== undefined) this.level = data.level;
		this.screen = mode === 'menu' || mode === 'pause' || mode === 'settings' || mode === 'result' ? mode : null;
		this.chant.hide();
		// a film still to come was for the screen before
		this.previewIn = -1;
		if (mode === 'play') this.bests = { ...settings.best };
		if (!this.screen) {
			this.el.dataset.at = 'none';
			return;
		}
		this.sel = 0;
		if (mode === 'menu') this.sel = this.filmed = this.level;
		if (mode === 'result') {
			this.result = data.result!;
			this.level = this.result.level;
			this.t = 0;
			this.el.dataset.at = 'chant';
			this.beat(0);
		} else {
			this.el.dataset.at = mode;
		}
		this.build();
		// back from the settings: their row is where you left
		if (from === 'settings')
			this.select(
				this.rows.findIndex(r => r.name === 'SETTINGS'),
				false,
			);
	}

	/** A key or button, already translated by Input. False while the menu does not listen. */
	key(what: MenuKey): boolean {
		if (!this.screen || this.busy) return false;
		if (this.chanting) {
			if (what === 'restart') this.actions.restart();
			else if (what === 'ok') this.hush();
			return false;
		}
		const row = this.rows[this.sel];
		const n = this.rows.length;
		if (what === 'down') this.select((this.sel + 1) % n);
		else if (what === 'up') this.select((this.sel + n - 1) % n);
		else if (what === 'left' || what === 'right') this.change(row, what === 'right' ? 1 : -1);
		else if (what === 'ok') this.choose();
		else if (what === 'restart') {
			if (this.screen === 'result' || this.screen === 'pause') this.actions.restart();
		} else if (what === 'respawn') {
			if (this.screen === 'pause') this.actions.respawn();
		} else if (this.screen === 'pause') this.actions.resume();
		else if (this.screen === 'settings') this.actions.closeSettings();
		else if (this.screen === 'result') this.actions.toMenu();
		return true;
	}

	update(dt: number) {
		if (!this.screen) return;
		if (this.stale) this.build();
		this.waited = this.busy ? this.waited + dt : 0;
		setClass(this.page, 'loading', this.waited > PATIENCE);
		if (!this.busy && this.previewIn > 0 && (this.previewIn -= dt) <= 0) {
			this.filmed = this.sel;
			this.actions.preview(this.sel);
		}
		if (this.screen === 'result') this.tickResult(dt);
	}

	// --- rows --------------------------------------------------------------------
	private list(screen: Screen): Row[] {
		const { actions } = this;
		if (screen === 'pause') {
			return [
				{ name: 'RESUME', run: () => actions.resume() },
				{ name: 'LAST CHECKPOINT', run: () => actions.respawn() },
				{ name: 'RESTART', run: () => actions.restart() },
				{ name: 'SETTINGS', run: () => actions.openSettings() },
				{ name: 'MENU', run: () => actions.toMenu() },
			];
		}
		if (screen === 'result') {
			const rows: Row[] = [
				{ name: 'RUN IT AGAIN', run: () => actions.restart() },
				{ name: 'MENU', run: () => actions.toMenu() },
			];
			if (this.level < LEVELS.length - 1) {
				rows.unshift({ name: 'NEXT LEVEL', run: () => actions.play(this.level + 1) });
			}
			return rows;
		}
		if (screen === 'settings') return this.settingRows();
		return [
			...LEVELS.map((l, i): Row => {
				const best = settings.best[i] ?? 0;
				const rank = best > 0 && this.echoes[i] > 0 ? rankOf(best, this.echoes[i]) : '';
				return {
					name: l.name,
					number: two(i),
					value: () => (best > 0 ? `${clock(best)}<b class="rank ${rank}">${rank}</b>` : ''),
					locked: i >= settings.unlocked,
					run: () => actions.play(i),
				};
			}),
			{ name: 'SETTINGS', run: () => actions.openSettings(), cls: 'apart' },
		];
	}

	private settingRows(): Row[] {
		const { actions } = this;
		type Numbers = 'sens' | 'padSens' | 'fov' | 'music' | 'sound' | 'bob';
		const range = (
			name: string,
			key: Numbers,
			lo: number,
			hi: number,
			step: number,
			text: (x: number) => string,
		): Row => {
			const set = (x: number) => (settings[key] = clamp(lo + Math.round((x - lo) / step) * step, lo, hi));
			return {
				name,
				value: () => text(settings[key]),
				change: d => set(settings[key] + d * step),
				share: () => (settings[key] - lo) / (hi - lo),
				put: k => set(lo + k * (hi - lo)),
			};
		};
		const toggle = (name: string, key: 'invert' | 'roll' | 'echo'): Row => ({
			name,
			value: () => (settings[key] ? 'ON' : 'OFF'),
			on: () => settings[key],
			change: () => (settings[key] = !settings[key]),
		});
		const percent = (x: number) => String(Math.round(x * 100));
		const details = ['auto', 'high', 'low'] as const;
		const { device } = controls;
		const rows: Row[] = [
			// a stick has a speed of its own; whoever opens the settings with a pad is asking about that one
			device === 'pad'
				? range('PAD LOOK SPEED', 'padSens', 0.2, 2.5, 0.1, percent)
				: range(device === 'keys' ? 'MOUSE SPEED' : 'LOOK SPEED', 'sens', 0.0004, 0.008, 0.0002, x =>
						(x * 1000).toFixed(1),
					),
			toggle('INVERT LOOK', 'invert'),
			range('FIELD OF VIEW', 'fov', 60, 96, 2, String),
			range('MUSIC', 'music', 0, 1, 0.1, percent),
			range('SOUND', 'sound', 0, 1, 0.1, percent),
			range('CAMERA MOTION', 'bob', 0, 1.5, 0.25, percent),
			toggle('CAMERA ROLL', 'roll'),
			toggle('ECHO RUNNER', 'echo'),
			{
				name: 'DETAIL',
				value: () => settings.detail.toUpperCase(),
				change: d => (settings.detail = details[(details.indexOf(settings.detail) + d + 3) % 3]),
			},
		];
		// phones that cannot do it are not offered it
		if (document.fullscreenEnabled) {
			rows.push({
				name: 'FULLSCREEN',
				value: () => (actions.isFullscreen() ? 'ON' : 'OFF'),
				on: () => actions.isFullscreen(),
				change: () => actions.toggleFullscreen(),
			});
		}
		rows.push(
			{
				name: 'ALL LEVELS',
				value: () => (settings.unlocked >= LEVELS.length ? 'OPEN' : 'UNLOCK'),
				change: () => (settings.unlocked = LEVELS.length),
			},
			{ name: 'BACK', run: () => actions.closeSettings(), cls: 'apart' },
		);
		return rows;
	}

	// --- drawing -----------------------------------------------------------------
	private build() {
		const screen = this.screen!;
		this.stale = false;
		this.rows = this.list(screen);
		this.page.className = `page ${screen === 'menu' ? 'title' : screen}`;
		this.page.innerHTML = HEADS[screen](this);
		const list = add(this.page, 'rows');
		this.rowEls = this.rows.map((r, i) => {
			const el = add(list, `row ${r.cls ?? ''}`);
			el.style.setProperty('--i', String(i));
			el.dataset.row = String(i);
			el.tabIndex = 0;
			el.role = r.share ? 'slider' : r.on ? 'switch' : 'button';
			// a slider and a switch are not named by what is in them
			if (r.change) el.ariaLabel = r.name;
			if (r.locked) el.ariaDisabled = 'true';
			let html = `${r.number ? `<i>${r.number}</i>` : ''}<b class="name">${r.name}</b>`;
			if (r.share) html += '<span class="track"><span></span></span>';
			if (r.change) html += '<span class="step less" data-d="-1"></span>';
			if (r.value) html += '<span class="value"></span>';
			if (r.change) html += '<span class="step more" data-d="1"></span>';
			el.innerHTML = html;
			setClass(el, 'locked', !!r.locked);
			return el;
		});
		if (screen === 'result') this.drawResult();
		this.refresh();
		this.select(this.sel, false);
	}

	/** Show every value as it is now. */
	private refresh() {
		this.rows.forEach((r, i) => {
			const el = this.rowEls[i];
			if (r.value) el.querySelector('.value')!.innerHTML = r.value();
			if (r.on) el.ariaChecked = String(r.on());
			if (!r.share) return;
			el.querySelector<HTMLElement>('.track span')!.style.transform = `scaleX(${r.share()})`;
			el.ariaValueNow = String(Math.round(r.share() * 100));
			el.ariaValueText = r.value!();
		});
	}

	/** Move to a row. `heard` is off when it was not the player who moved. */
	private select(i: number, heard = true) {
		if (heard && i === this.sel) return;
		this.sel = i;
		this.rowEls.forEach((el, k) => setClass(el, 'on', k === i));
		this.rowEls[i].focus({ preventScroll: true });
		if (heard) this.actions.sound('ui_move', -10);
		if (this.screen === 'menu') this.drawChosen(i, heard);
	}

	/** The selected level, large, in the corner of the title. */
	private drawChosen(i: number, film: boolean) {
		const box = this.page.querySelector<HTMLElement>('.chosen')!;
		box.hidden = i >= LEVELS.length;
		if (box.hidden) {
			this.previewIn = -1;
			return;
		}
		const { name, tagline } = LEVELS[i];
		const open = i < settings.unlocked;
		setText(box.querySelector('.name')!, name);
		setText(box.querySelector('.tagline')!, open ? tagline : `Finish ${LEVELS[settings.unlocked - 1].name} to go on.`);
		setText(box.querySelector('.number')!, two(i));
		box.querySelector('.times')!.innerHTML = this.echoes[i] > 0 ? `ECHO&ensp;<b>${clock(this.echoes[i])}</b>` : '';
		setClass(box, 'locked', !open);
		for (const el of box.querySelectorAll('.name, .tagline')) {
			if (film)
				el.animate(
					[
						{ transform: 'translateX(9vw)', opacity: 0 },
						{ transform: 'none', opacity: 1 },
					],
					SNAP,
				);
		}
		this.previewIn = film && i !== this.filmed ? PREVIEW_AFTER : -1;
	}

	private choose() {
		const row = this.rows[this.sel];
		if (row.locked) {
			this.actions.sound('land', -8);
			this.rowEls[this.sel].animate(SHAKE, 240);
			return;
		}
		if (row.run) {
			this.actions.sound('ui_ok', -8);
			row.run();
		} else {
			this.change(row, 1);
		}
	}

	private change(row: Row, d: number) {
		if (!row.change) return;
		row.change(d);
		this.actions.settingsChanged();
		this.actions.sound('ui_move', -10);
		this.refresh();
	}

	// --- mouse and fingers -------------------------------------------------------
	private rowAt(e: Event): number {
		return Number((e.target as Element).closest<HTMLElement>('.row')?.dataset.row ?? -1);
	}

	private readonly hover = (e: PointerEvent) => {
		// a browser also reports a move, of no distance, when a page changes under a resting mouse
		if (e.pointerType !== 'mouse' || (!e.movementX && !e.movementY) || this.deaf) return;
		const i = this.rowAt(e);
		if (i >= 0) this.select(i);
	};

	private readonly focus = (e: Event) => {
		const i = this.rowAt(e);
		if (i >= 0 && !this.deaf) this.select(i);
	};

	private readonly click = (e: Event) => {
		e.preventDefault();
		if (this.busy) return;
		if (this.chanting) return this.hush();
		const target = e.target as Element;
		if (target.closest('.play')) return this.choose();
		const i = this.rowAt(e);
		if (i < 0 || target.closest('.track')) return;
		const was = this.sel;
		this.select(i);
		const row = this.rows[i];
		const step = target.closest<HTMLElement>('[data-d]')?.dataset.d;
		if (row.change) this.change(row, step ? Number(step) : e.type === 'contextmenu' ? -1 : 1);
		// a finger cannot hover: the first tap shows a level, the second runs it
		else if (
			e.type === 'click' &&
			(controls.device !== 'touch' || this.screen !== 'menu' || !row.number || was === i)
		) {
			this.choose();
		}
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
		this.select(i);
		if (row.value!() === before) return;
		this.actions.settingsChanged();
		this.actions.sound('ui_move', -14);
		this.refresh();
	};

	// --- the result --------------------------------------------------------------
	private get chanting(): boolean {
		return this.screen === 'result' && this.t < CHANT_TIME;
	}

	private get deaf(): boolean {
		return this.busy || this.chanting;
	}

	/** Straight to the result: its next frame is the first after the chant. */
	private hush() {
		this.t = CHANT_TIME - 1e-6;
	}

	private beat(k: number) {
		const red = k % 2 === 0;
		this.chant.show(red ? 'RED' : 'LINE', red);
		this.actions.sound('hit', -4, red ? 1 : 0.84, 0);
	}

	private tickResult(dt: number) {
		const before = this.t;
		this.t += dt;
		const { t } = this;
		this.chant.update(dt);
		if (t < CHANT_TIME) {
			const k = Math.floor(t / CHANT_BEAT);
			if (k !== Math.floor(before / CHANT_BEAT)) this.beat(k);
			return;
		}
		if (before < CHANT_TIME) {
			this.chant.hide();
			this.el.dataset.at = 'result';
			this.page.classList.add('in');
		}
		const r = this.result!;
		const since = t - CHANT_TIME;
		const k = clamp((since - 0.2) / COUNT_TIME, 0, 1);
		if (before - CHANT_TIME < 0.2 + COUNT_TIME) this.count!.set(clock(r.time * (1 - Math.pow(1 - k, 3))));
		const passed = (at: number) => since >= at && before - CHANT_TIME < at;
		if (passed(0.2 + COUNT_TIME)) {
			this.page.classList.add('counted');
			if (r.newBest) this.actions.sound('checkpoint', -10, 1.2);
		}
		if (passed(0.45 + COUNT_TIME)) {
			this.page.classList.add('stamped');
			this.actions.sound(r.rank === 'S' ? 'slam' : 'hit', -5, 1, 0);
		}
	}

	private drawResult() {
		const r = this.result!;
		const echo = this.echoes[r.level] ?? 0;
		const old = this.bests[r.level] ?? 0;
		const gap = (than: number) => {
			const d = r.time - than;
			return `<span class="${d <= 0 ? 'red' : ''}">${Math.abs(d).toFixed(2)} ${d <= 0 ? 'FASTER' : 'SLOWER'}</span>`;
		};
		const next = echo > 0 ? nextRank(r.time, echo) : null;
		const lines: [string, string, string][] = [];
		if (echo > 0) lines.push(['ECHO', clock(echo), gap(echo)]);
		if (old > 0) lines.push([r.newBest ? 'OLD BEST' : 'BEST', clock(old), gap(old)]);
		if (next) lines.push([`RANK ${next.rank}`, clock(next.time), 'OR FASTER']);
		lines.push(['FALLS', String(r.deaths), ''], ['TOP SPEED', r.topSpeed.toFixed(1), '']);
		this.page.querySelector('.stats')!.innerHTML = lines
			.map(([a, b, c], i) => `<div style="--i:${i}"><span>${a}</span><b>${b}</b><small>${c}</small></div>`)
			.join('');
		this.count = new Figures(this.page.querySelector('.time')!, '00:00.00');
		this.count.set('0:00.00');
		if (this.t >= CHANT_TIME) {
			// the screen was rebuilt for another device
			this.count.set(clock(r.time));
			this.page.classList.add('in', 'counted', 'stamped');
		}
	}

	/** What stands above the rows. */
	heading(): string {
		return `<b class="red">${two(this.level)}</b> <b>${LEVELS[this.level].name}</b>`;
	}

	get outcome(): Result {
		return this.result!;
	}
}

const two = (i: number) => String(i + 1).padStart(2, '0');
const SNAP = { duration: 260, easing: 'cubic-bezier(.16, 1, .3, 1)' };
const SHAKE = [0, 9, -7, 5, -3, 0].map(x => ({ transform: `translateX(${x}px)` }));

const HEADS: Record<Screen, (m: Menu) => string> = {
	menu: () => `
		<h1><svg class="logo" role="img" aria-label="REDLINE"><use href="#logo"/></svg></h1>
		<p class="creed">DON'T LOOK DOWN.</p>
		<div class="chosen">
			<b class="number red"></b>
			<b class="name"></b>
			<p class="tagline"></p>
			<p class="times"></p>
			${controls.device === 'touch' ? '<button class="slab play" tabindex="-1">RUN</button>' : ''}
		</div>`,
	pause: m => `
		<h2>PAUSED</h2>
		<p class="which">${m.heading()}</p>
		<div class="keys">${caps(controls.label(controls.device === 'touch' ? '' : PAUSE_HELP))}</div>`,
	settings: () => '<h2>SETTINGS</h2>',
	result: m => `
		<p class="replay">REPLAY</p>
		<p class="which">${m.heading()}</p>
		<div class="time ${m.outcome.newBest ? 'red' : ''}"></div>
		${m.outcome.newBest ? '<b class="best">NEW BEST</b>' : ''}
		<div class="stats"></div>
		<b class="stamp ${m.outcome.rank}">${m.outcome.rank}</b>`,
};

const PAUSE_HELP =
	'{jump}JUMP, WALL KICK\n{slide}SLIDE, DROP, ROLL BEFORE LANDING\n{line}SHOW THE LINE\n{respawn}BACK TO CHECKPOINT\n{restart}RESTART';
