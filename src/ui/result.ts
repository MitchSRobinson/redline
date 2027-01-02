import { account, news } from '../game/account.ts';
import type { Actions, Result } from '../game/actions.ts';
import { accounts, introduced, myName } from '../game/online.ts';
import { isOpen } from '../game/records.ts';
import { clock, gap, settings } from '../game/settings.ts';
import { LEVELS, SERIES, placeOf } from '../levels/index.ts';
import { nextMedal } from '../levels/medals.ts';
import { clamp } from '../sim/math.ts';
import type { BoardScreen } from './board.ts';
import { type Course, levelCourse, seriesCourse } from './course.ts';
import { caps, controls } from './controls.ts';
import { Figures, Flash } from './dom.ts';
import { medalMark } from './medals.ts';
import { type Around, type Row, type Screen } from './screen.ts';
import { Share } from './share.ts';

/** RED / LINE / RED / LINE before the result appears: how long, and how long each word. */
const CHANT_TIME = 1.75;
const CHANT_BEAT = 0.29;
/** Seconds the result takes to count up the time. */
const COUNT_TIME = 0.8;
/** So many, and everything on it has arrived. */
const LONG_AGO = 60;
const OFFER = 'SIGN IN TO CHOOSE A NAME';

/** How a run went, and where that puts the runner. */
export class ResultScreen implements Screen {
	readonly name = 'result';
	private readonly menu: Around;
	private readonly actions: Actions;
	private readonly boards: BoardScreen;
	private readonly chant: Flash;
	private page!: HTMLElement;
	private r!: Result;
	private course!: Course;
	private share!: Share;
	/** The series that this run has opened, or -1. */
	private opened = -1;
	/** The series the player knows to be open. */
	private known: boolean[] | null = null;
	/** Seconds since the result was shown, chant included. */
	private t = 0;
	private count: Figures | null = null;
	/** Why there is no signing in right now. */
	private why = '';

	constructor(root: HTMLElement, menu: Around, actions: Actions, boards: BoardScreen) {
		this.menu = menu;
		this.actions = actions;
		this.boards = boards;
		this.chant = new Flash(root, 0.74, 0.95);
	}

	/** A new result, or `again` the one that was there before the player left the page. */
	set(result: Result, again = false) {
		this.r = result;
		this.course = result.series ? seriesCourse(result.series.index) : levelCourse(result.level);
		this.share = new Share(result, this.actions, () => this.r === result && this.menu.refresh());
		this.t = again ? LONG_AGO : 0;
		this.why = '';
		const known = this.known ?? SERIES.map(() => true);
		this.opened = settings.allOpen ? -1 : SERIES.findIndex((_, i) => isOpen(i) && !known[i]);
		this.look();
		if (!again) this.beat(0);
	}

	/** Remember which series are open, to tell when a run opens another. */
	look() {
		this.known = SERIES.map((_, i) => isOpen(i));
	}

	/** Leave the chant. */
	hide() {
		this.chant.hide();
	}

	/** The row to come back to from the settings: only sharing leads there. */
	get settingsRow(): number {
		return this.rows().findIndex(r => r.cls === 'share');
	}

	// --- what is on it -------------------------------------------------------------

	private get stale(): boolean {
		const { standing } = this.r;
		return standing.state === 'refused' && standing.error === 'stale';
	}

	rows(): Row[] {
		const { actions, r } = this;
		const rows: Row[] = [
			{ name: r.series ? 'RUN THEM AGAIN' : 'RUN IT AGAIN', run: () => actions.restart() },
			{
				name: r.rival ? 'SHARE BACK' : 'SHARE',
				value: () => this.share.says,
				run: () => void this.share.press(),
				cls: 'share',
			},
			// the boards of a new version are not for this page: it has to be loaded again anyway
			this.stale ? { name: 'RELOAD', run: () => location.reload() } : { name: 'BOARD', run: () => this.toBoard() },
			{ name: 'MENU', run: () => actions.toMenu() },
		];
		const next = r.level + 1;
		if (next < LEVELS.length && isOpen(placeOf(next).series)) {
			const same = placeOf(next).series === placeOf(r.level).series;
			// whoever came to race somebody wants to go on with that
			rows.splice(r.rival ? 2 : 0, 0, { name: same ? 'NEXT LEVEL' : 'NEXT SERIES', run: () => actions.play(next) });
		}
		return rows;
	}

	head(): string {
		const { r, course } = this;
		const opened = SERIES[this.opened];
		return `
			<p class="replay">REPLAY</p>
			<div class="news">
				${r.rival ? '<b class="how red"></b><b class="name rival"></b><b class="by"></b>' : ''}
				${opened ? `<b class="red">NOW OPEN</b><b class="name">${opened.name}</b>` : ''}
			</div>
			<p class="which"><b class="red">${course.parts ? '' : course.number}</b> <b>${course.name}</b>${course.parts ? ' <b class="red">SERIES RUN</b>' : ''}</p>
			<div class="time ${r.newBest ? 'red' : ''}"></div>
			${r.newBest ? '<b class="tag best">NEW BEST</b>' : ''}
			<div class="stats"></div>
			<div class="stats parts"></div>
			<div class="standing" role="status"></div>
			${r.medal ? `<div class="stamp ${r.medal.toLowerCase()}">${medalMark(r.medal, false)}<b>${r.medal}</b></div>` : ''}`;
	}

	built(page: HTMLElement) {
		this.page = page;
		page.querySelector('.stats')!.innerHTML = this.stats();
		page.querySelector('.parts')!.innerHTML = this.parts();
		this.count = new Figures(page.querySelector('.time')!, '00:00.000');
		this.count.set('0:00.000');
		page.classList.toggle('long', !!this.r.series);
		if (this.t >= CHANT_TIME) {
			// back from the board, or the screen was rebuilt for another device
			this.count.set(clock(this.r.ms));
			page.classList.add('in', 'counted', 'stamped', 'still');
		}
		page.querySelector('.share .value')!.role = 'status';
		this.drawStanding();
		this.drawRace();
	}

	/** Who won, and by how much. */
	private drawRace() {
		const { rival, ms } = this.r;
		if (!rival) return;
		const d = ms - rival.ms;
		const put = (cls: string, text: string) =>
			(this.page.querySelector<HTMLElement>(`.news .${cls}`)!.textContent = text);
		put('how', d < 0 ? 'YOU BEAT' : d > 0 ? 'YOU LOST TO' : 'A TIE WITH');
		put('rival', rival.name);
		put('by', d ? `BY ${seconds(Math.abs(d))}` : '');
		const letters = rival.name.replaceAll(/[WM]/g, '$&.').length;
		this.page.querySelector<HTMLElement>('.news')!.style.setProperty('--letters', String(letters));
	}

	private stats(): string {
		const { r, course } = this;
		const { goals } = course;
		const lines: string[] = [];
		const line = (...what: [string, string, string?]) => lines.push(statLine(lines.length, ...what));
		const next = nextMedal(r.ms, goals);
		if (next) line(medalMark(next, false) + next, clock(goals![next]), `${seconds(r.ms - goals![next])} TO GO`);
		if (r.old > 0) line(r.newBest ? 'OLD BEST' : 'BEST', clock(r.old), than(r.ms, r.old));
		line('FALLS', String(r.deaths));
		if (!r.series) line('TOP SPEED', r.topSpeed.toFixed(1));
		return lines.join('');
	}

	/** What each level of a series run took. */
	private parts(): string {
		const splits = this.r.series?.splits ?? [];
		return splits
			.map((s, i) => statLine(i, this.course.parts?.[i]?.name ?? '', clock(s.ms), than(s.ms, s.old)))
			.join('');
	}

	/** The server has answered, or not. Only this part changes. */
	standingChanged() {
		const row = [...this.page.querySelectorAll('.row .name')].find(el => el.textContent === 'BOARD');
		if (this.stale && row) this.menu.redraw(this, this.menu.sel);
		else this.drawStanding();
	}

	private drawStanding() {
		const { standing } = this.r;
		const box = this.page.querySelector<HTMLElement>('.standing')!;
		let big = '';
		let small = '';
		const { state } = standing;
		if (state === 'sending') small = 'SENDING';
		else if (state === 'waiting') small = 'NO CONNECTION.\nSENT NEXT TIME.';
		else if (state === 'refused') small = REFUSED[standing.error] ?? REFUSED.invalid;
		else if (state === 'judged') {
			const { rank, total } = standing.judged;
			big = `#${rank}`;
			small = `OF ${total}`;
			if (standing.first && !account())
				small += `\nON THE BOARD AS ${myName()}.\nANYONE CAN RACE THIS RUN.${accounts ? '' : '\nCHANGE BOTH IN SETTINGS.'}`;
		}
		if (this.why) small += `\n${this.why}`;
		else if (news.of === 'failed') small += '\nTHE SIGN-IN DID NOT WORK.';
		else if (news.of === 'deleted') small += '\nYOUR ACCOUNT HAS BEEN DELETED.';
		else if (news.of === 'welcome') small += `\n${account() === 'in' ? `YOU ARE ${myName()} NOW.` : 'SIGNED IN.'}`;
		box.className = `standing ${state}`;
		box.style.setProperty('--letters', String(big.length));
		box.replaceChildren();
		for (const [tag, text] of [
			['b', big],
			['p', small],
		]) {
			if (!text) continue;
			const el = document.createElement(tag);
			el.textContent = text.trim();
			box.append(el);
		}
		if (this.offers) {
			const key = controls.device === 'touch' ? '' : caps(controls.label('{respawn}'));
			box.insertAdjacentHTML(
				'beforeend',
				`<p class="who"><span>${key}</span><button tabindex="-1">${OFFER}</button></p>`,
			);
		}
		this.told();
	}

	/** Whoever is told what they are called is told how to be called something else, and not again. */
	private get offers(): boolean {
		const { standing } = this.r;
		return accounts && !account() && standing.state === 'judged' && !!standing.first;
	}

	/** To Google and back. */
	respawn() {
		if (!this.offers) return;
		void this.actions.signIn().then(why => {
			this.why = why.toUpperCase();
			this.drawStanding();
		});
	}

	clicked(target: Element): boolean {
		const who = !!target.closest('.who button');
		if (who) this.respawn();
		return who;
	}

	/** Once the player can read what they are called on the boards, it need not be said again. */
	private told() {
		const { standing } = this.r;
		if (standing.state === 'judged' && standing.first && this.page.classList.contains('counted')) introduced();
	}

	// --- in time -------------------------------------------------------------------

	get deaf(): boolean {
		return this.t < CHANT_TIME;
	}

	/** Straight to the result: its next frame is the first after the chant. */
	hush() {
		this.t = CHANT_TIME - 1e-6;
	}

	private beat(k: number) {
		const red = k % 2 === 0;
		this.chant.show(red ? 'RED' : 'LINE', red);
		this.actions.sound('hit', -4, red ? 1 : 0.84, 0);
	}

	update(dt: number) {
		const before = this.t;
		this.t += dt;
		const { t, r, page } = this;
		this.chant.update(dt);
		if (t < CHANT_TIME) {
			const k = Math.floor(t / CHANT_BEAT);
			if (k !== Math.floor(before / CHANT_BEAT)) this.beat(k);
			return;
		}
		if (before < CHANT_TIME) {
			this.chant.hide();
			page.classList.add('in');
		}
		const since = t - CHANT_TIME;
		const k = clamp((since - 0.2) / COUNT_TIME, 0, 1);
		if (before - CHANT_TIME < 0.2 + COUNT_TIME) this.count!.set(clock(r.ms * (1 - Math.pow(1 - k, 3))));
		const passed = (at: number) => since >= at && before - CHANT_TIME < at;
		if (passed(0.2 + COUNT_TIME)) {
			page.classList.add('counted');
			this.told();
			if (r.newBest) this.actions.sound('checkpoint', -10, 1.2);
		}
		if (passed(0.45 + COUNT_TIME) && r.medal) {
			page.classList.add('stamped');
			this.actions.sound(r.medal === 'REDLINE' ? 'slam' : 'hit', -5, 1, 0);
		}
	}

	back() {
		this.actions.toMenu();
	}

	restart() {
		this.actions.restart();
	}

	toBoard() {
		if (!this.stale) this.boards.open(this.course, this);
	}
}

const statLine = (i: number, name: string, value: string, more = '') =>
	`<div style="--i:${i}"><span>${name}</span><b>${value}</b><small>${more}</small></div>`;

/** Against an older time, red if it is less. */
function than(ms: number, old: number): string {
	const d = ms - old;
	return old > 0 ? `<span class="${d < 0 ? 'red' : ''}">${d ? gap(d) : 'THE SAME'}</span>` : '';
}

const seconds = (ms: number) => (ms / 1000).toFixed(3);

const REFUSED: Record<string, string> = {
	stale: 'A NEW VERSION IS OUT.\nRELOAD.',
	name: 'THE BOARD\nREFUSED YOUR NAME.\nCHANGE IT IN SETTINGS.',
	copied: 'THIS RUN IS ON THE BOARD\nUNDER ANOTHER NAME.',
	invalid: 'THE BOARD COULD NOT\nCHECK THIS RUN.',
};
