import type { Actions } from '../game/actions.ts';
import { TO_OPEN, finishedIn, isOpen, isVisit, medalOfLevel, medalOfSeries, record } from '../game/records.ts';
import { BOARDS_PAGE } from '../game/pages.ts';
import { clock } from '../game/settings.ts';
import { LEVELS, SERIES, firstOf, placeOf } from '../levels/index.ts';
import { type Goals, nextMedal } from '../levels/medals.ts';
import { BoardCorner, type BoardScreen } from './board.ts';
import { controls } from './controls.ts';
import { type Course, levelCourse, seriesCourse } from './course.ts';
import { setClass, setText } from './dom.ts';
import { goalMarks, medalMark } from './medals.ts';
import { type Around, type Row, type Screen, slideIn, two } from './screen.ts';

/** The film behind the menu changes once the selection has rested this long. */
const PREVIEW_AFTER = 0.14;

/** What the title and the page of a series share: where the player is, the film of it, and the board in the corner. */
export class Whereabouts {
	readonly corner = new BoardCorner();
	/** The series, and the row last selected in each of them. */
	series = 0;
	readonly rows = SERIES.map(() => 0);
	private readonly actions: Actions;
	/** The level being filmed. */
	private filmed = -1;
	private next = -1;
	private wait = -1;

	constructor(actions: Actions) {
		this.actions = actions;
	}

	/** Stand at a level, or at the series run it was part of. */
	at(level: number, asSeries = false) {
		const { series, at } = placeOf(level);
		this.series = series;
		this.rows[series] = asSeries ? SERIES[series].levels.length : at;
		this.filmed = level;
		this.wait = -1;
	}

	/** The level to film for a series. */
	levelOf(series: number): number {
		return firstOf(series) + Math.min(this.rows[series], SERIES[series].levels.length - 1);
	}

	/** Film this level, once the player has stopped at it. */
	film(level: number) {
		this.next = level;
		this.wait = level === this.filmed ? -1 : PREVIEW_AFTER;
	}

	update(dt: number) {
		this.corner.update(dt);
		if (this.wait > 0 && (this.wait -= dt) <= 0) {
			this.filmed = this.next;
			this.actions.preview(this.next);
		}
	}
}

/** The first screen: the six series. */
export class TitleScreen implements Screen {
	readonly name = 'title';
	/** The row to come back to from the settings. */
	readonly settingsRow = SERIES.length;
	private readonly here: Whereabouts;
	private readonly actions: Actions;
	private readonly menu: Around;
	private readonly open: (series: number) => void;
	private page!: HTMLElement;

	constructor(here: Whereabouts, actions: Actions, menu: Around, open: (series: number) => void) {
		this.here = here;
		this.actions = actions;
		this.menu = menu;
		this.open = open;
	}

	rows(): Row[] {
		return [
			...SERIES.map((s, i): Row => {
				const first = firstOf(i);
				const marks = s.levels.map((_, k) => medalMark(medalOfLevel(first + k)));
				return {
					name: s.name,
					number: String(i + 1),
					// nothing can have been won where nobody has been
					value: () => (isOpen(i) ? `${marks.join('')}<span class="whole">${medalMark(medalOfSeries(i))}</span>` : ''),
					locked: !isOpen(i),
					run: () => this.open(i),
				};
			}),
			{ name: 'SETTINGS', run: () => this.actions.openSettings(), cls: 'apart' },
			{ name: 'BOARDS', run: () => this.actions.leave(BOARDS_PAGE) },
		];
	}

	head(): string {
		return `
			<h1><svg class="logo" role="img" aria-label="REDLINE"><use href="#logo"/></svg></h1>
			<p class="creed">DON'T LOOK DOWN.</p>
			<div class="chosen">
				<b class="number red"></b>
				<b class="name"></b>
				<p class="tagline"></p>
				<p class="best"></p>
			</div>`;
	}

	built(page: HTMLElement) {
		this.page = page;
	}

	moved(i: number, heard: boolean) {
		const box = this.page.querySelector<HTMLElement>('.chosen')!;
		box.hidden = i >= SERIES.length;
		if (box.hidden) return this.here.film(this.here.levelOf(this.here.series));
		this.here.series = i;
		const { name, tagline, levels } = SERIES[i];
		const open = isOpen(i);
		setText(box.querySelector('.number')!, String(i + 1));
		setName(box, name);
		setText(box.querySelector('.tagline')!, open ? tagline : howToOpen(i));
		setText(box.querySelector('.best')!, open ? `${finishedIn(i)} OF ${levels.length} FINISHED` : '');
		setClass(box, 'locked', !open);
		if (heard) slideIn(box.querySelector('.name'), box.querySelector('.tagline'));
		this.here.film(this.here.levelOf(i));
	}

	back() {}

	aside(d: number) {
		const { sel } = this.menu;
		if (d > 0 && sel < SERIES.length && isOpen(sel)) this.open(sel);
	}

	update(dt: number) {
		this.here.update(dt);
	}
}

/** Large, and all of it on the screen. */
function setName(box: HTMLElement, name: string) {
	box.style.setProperty('--letters', String(name.length));
	setText(box.querySelector('.name')!, name);
}

/** How much is missing to the next medal. */
function toNext(best: number, goals: Goals | null): string {
	const next = nextMedal(best, goals);
	return next ? ` / ${((best - goals![next]) / 1000).toFixed(3)} TO ${next}` : '';
}

function howToOpen(series: number): string {
	const before = SERIES[series - 1];
	if (!isOpen(series - 1)) return `Opens after ${before.name}.`;
	const left = TO_OPEN - finishedIn(series - 1);
	return `Finish ${left} more ${left === 1 ? 'level' : 'levels'} of ${before.name}.`;
}

/** One series: its levels, and all of them as one run. */
export class SeriesScreen implements Screen {
	readonly name = 'series';
	private readonly here: Whereabouts;
	private readonly actions: Actions;
	private readonly menu: Around;
	private readonly boards: BoardScreen;
	private readonly title: Screen;
	private page!: HTMLElement;

	constructor(here: Whereabouts, actions: Actions, menu: Around, boards: BoardScreen, title: Screen) {
		this.here = here;
		this.actions = actions;
		this.menu = menu;
		this.boards = boards;
		this.title = title;
	}

	/** The row to select when it opens. */
	get at(): number {
		return this.here.rows[this.here.series];
	}

	rows(): Row[] {
		const { series } = this.here;
		const { levels } = SERIES[series];
		const first = firstOf(series);
		const open = isOpen(series);
		const time = (board: string) => {
			const best = record(board);
			return best ? clock(best.ms) : '';
		};
		return [
			...levels.map((l, k): Row => {
				const i = first + k;
				return {
					name: l.name,
					number: two(i),
					value: () => time(l.id) + medalMark(medalOfLevel(i)),
					locked: !open,
					shows: true,
					run: () => this.actions.play(i),
				};
			}),
			{
				name: 'SERIES RUN',
				value: () => time(seriesCourse(series).board) + medalMark(medalOfSeries(series)),
				locked: !open,
				shows: true,
				run: () => this.actions.playSeries(series),
				cls: 'apart',
			},
			{ name: 'BACK', run: () => this.back() },
		];
	}

	head(): string {
		const { series } = this.here;
		const { name, tagline } = SERIES[series];
		return `
			<h2>${name}</h2>
			<p class="creed"><b class="red">SERIES ${series + 1}</b> ${tagline}</p>
			<div class="chosen">
				<b class="number red"></b>
				<b class="name"></b>
				<p class="tagline"></p>
				<p class="best"></p>
				<div class="goals"></div>
				${controls.device === 'touch' ? '<button class="slab play" tabindex="-1">RUN</button>' : ''}
			</div>`;
	}

	built(page: HTMLElement) {
		this.page = page;
		page.append(this.here.corner.el);
	}

	/** What a row is about, or null for BACK. */
	private course(i: number): Course | null {
		const { series } = this.here;
		const { levels } = SERIES[series];
		if (i > levels.length) return null;
		return i === levels.length ? seriesCourse(series) : levelCourse(firstOf(series) + i);
	}

	moved(i: number, heard: boolean) {
		const { here } = this;
		const course = this.course(i);
		const box = this.page.querySelector<HTMLElement>('.chosen')!;
		box.hidden = !course;
		here.corner.show(course);
		if (!course) return;
		here.rows[here.series] = i;
		const best = record(course.board)?.ms ?? 0;
		setText(box.querySelector('.number')!, course.number);
		setName(box, course.name);
		setText(box.querySelector('.tagline')!, course.tagline);
		// or it would be a mystery why a level with a medal is not among the finished ones
		const more = isVisit(course) ? ' FROM A LINK / RUN IT AGAIN TO FINISH IT' : toNext(best, course.goals);
		setText(box.querySelector('.best')!, best ? `BEST ${clock(best)}${more}` : '');
		box.querySelector('.goals')!.innerHTML = goalMarks(course.goals, best);
		const play = box.querySelector<HTMLElement>('.play');
		if (play) play.hidden = !course.open;
		if (heard) slideIn(box.querySelector('.name'), box.querySelector('.tagline'));
		if (course.board === LEVELS[here.levelOf(here.series)].id) here.film(here.levelOf(here.series));
	}

	back() {
		this.menu.go(this.title, this.here.series);
	}

	aside(d: number) {
		if (d < 0) this.back();
		else this.toBoard();
	}

	toBoard() {
		const course = this.course(this.menu.sel);
		if (course) this.boards.open(course, this);
	}

	clicked(target: Element): boolean {
		if (!target.closest('.corner')) return false;
		this.toBoard();
		return true;
	}

	update(dt: number) {
		this.here.update(dt);
	}
}
