import type { Actions } from '../game/actions.ts';
import type { Board, Row as Runner } from '../game/api.ts';
import { type Standings, boardOf, myId, myName, rankOn } from '../game/online.ts';
import { boardPage, runnerPage } from '../game/pages.ts';
import { record } from '../game/records.ts';
import { clock, gap, settings } from '../game/settings.ts';
import { medalFor } from '../levels/medals.ts';
import { caps, controls } from './controls.ts';
import type { Course } from './course.ts';
import { add, setClass, setHidden, setText } from './dom.ts';
import { medalMark } from './medals.ts';
import { type Around, type Row, type Screen, slideIn } from './screen.ts';

/** Seconds the selection must rest before a board is asked for. */
const REST = 0.3;
/** Runners on the small board. */
const FIRST = 5;

const count = (n: number) => `${n} ${n === 1 ? 'RUNNER' : 'RUNNERS'}`;
const isMe = (r: Runner) => r.id === myId();

/** Make a name smaller if it is wider than its box may be: sixteen Ws are. */
function fit(name: HTMLElement, box: HTMLElement) {
	name.style.fontSize = '';
	const style = getComputedStyle(name);
	const k = parseFloat(getComputedStyle(box).maxWidth) / name.offsetWidth;
	if (k < 1) name.style.fontSize = `${parseFloat(style.fontSize) * k}px`;
}

/** Where this player stands on a board they are not among the first 100 of, or null. */
async function rankBelow(course: Course, board: Board) {
	if (!settings.online || !record(course.board)?.sent || board.rows.some(isMe)) return null;
	const mine = await rankOn(course.board);
	return mine?.rank ? mine : null;
}

/**
 * The first of a board and the player's own row, on a sheet of paper in the corner. It has the same size whatever is on
 * it, and without a server it is not there at all.
 */
export class BoardCorner {
	readonly el = document.createElement('div');
	private readonly total: HTMLElement;
	private readonly lines: HTMLElement[] = [];
	private readonly none: HTMLElement;
	private readonly key: HTMLElement;
	private course: Course | null = null;
	private wait = -1;

	constructor() {
		const { el } = this;
		el.className = 'corner away';
		el.role = 'button';
		el.ariaLabel = 'BOARD';
		const head = add(el, 'head');
		add(head, '', 'BOARD', 'b');
		this.total = add(head, 'total', '', 'span');
		this.key = add(head, 'cap', '', 'span');
		for (let i = 0; i <= FIRST; i++)
			this.lines.push(add(el, 'line', '<i></i><b class="name"></b><span class="time"></span>'));
		this.none = add(el, 'none', 'NO ONE YET. BE FIRST.');
	}

	/** Ask for this board, once the player has stopped at it. */
	show(course: Course | null) {
		this.key.innerHTML = controls.device === 'touch' ? '' : caps(controls.label('{board}'));
		this.wait = course ? REST : -1;
		if (course?.board !== this.course?.board) this.el.classList.add('old');
		setClass(this.el, 'put', !course);
		this.course = course;
	}

	update(dt: number) {
		if (this.wait > 0 && (this.wait -= dt) <= 0) void this.load(this.course!);
	}

	private async load(course: Course) {
		const board = await boardOf(course.board);
		if (course.board !== this.course?.board) return;
		setClass(this.el, 'away', !board);
		if (!board) return;
		this.el.classList.remove('old');
		setText(this.total, board.total ? count(board.total) : '');
		setHidden(this.none, board.rows.length > 0);
		this.lines.forEach((_, i) => this.write(i, null));
		board.rows.slice(0, FIRST).forEach((r, i) => this.write(i, r, r.rank ?? i + 1));
		const at = board.rows.findIndex(isMe);
		if (at >= FIRST) this.write(FIRST, board.rows[at], board.rows[at].rank ?? at + 1);
		const below = await rankBelow(course, board);
		if (below && course.board === this.course?.board)
			this.write(FIRST, { id: myId(), name: myName(), ms: below.ms, tape: false }, below.rank);
	}

	private write(i: number, r: Runner | null, rank = 0) {
		const line = this.lines[i];
		const [number, name, time] = line.children as unknown as HTMLElement[];
		setText(number, r ? String(rank) : '');
		setText(name, r?.name ?? '');
		setText(time, r ? clock(r.ms) : '');
		setClass(line, 'mine', !!r && isMe(r));
	}
}

/** The first 100 of a board. Choosing a runner races them. */
export class BoardScreen implements Screen {
	readonly name = 'board';
	private readonly menu: Around;
	private readonly actions: Actions;
	course!: Course;
	private board: Standings | null = null;
	private state: 'asking' | 'here' | 'away' = 'asking';
	private from!: { screen: Screen; sel: number };
	private page!: HTMLElement;
	/** Where the player stands when that is below the first 100. */
	private rank = 0;
	private opened = 0;

	constructor(menu: Around, actions: Actions) {
		this.menu = menu;
		this.actions = actions;
	}

	open(course: Course, from: Screen) {
		this.course = course;
		this.from = { screen: from, sel: this.menu.sel };
		this.board = null;
		this.state = 'asking';
		this.rank = 0;
		this.menu.go(this);
		void this.load(++this.opened);
	}

	/** The screen it was opened from. */
	get parent(): Screen {
		return this.from.screen;
	}

	private async load(turn: number) {
		const { course } = this;
		const board = await boardOf(course.board);
		if (turn !== this.opened) return;
		this.board = board;
		this.state = board ? 'here' : 'away';
		// on the player's own row, if there is one
		this.menu.redraw(this, Math.max(board?.rows.findIndex(isMe) ?? 0, 0));
		const below = board && (await rankBelow(course, board));
		if (!below || turn !== this.opened) return;
		this.rank = below.rank;
		this.count();
	}

	rows(): Row[] {
		const { course, board } = this;
		const first = board?.rows[0]?.ms ?? 0;
		return [
			...(board?.rows ?? []).map((r, i): Row => {
				return {
					name: r.name,
					number: String(r.rank ?? i + 1),
					mark: medalMark(medalFor(r.ms, course.goals)),
					value: () => `<small>${i ? gap(r.ms - first) : ''}</small><b>${clock(r.ms)}</b>`,
					run: () => this.actions.race(course.board, r),
					locked: !r.tape || !course.open,
					shows: true,
					cls: isMe(r) ? 'mine' : '',
				};
			}),
			{ name: 'BACK', run: () => this.back(), foot: true },
			// with no more than are here already, there is still more to see of each of them
			...(board?.rows.length
				? [{ name: 'ALL RUNNERS', run: () => this.actions.leave(boardPage(course.board)), foot: true }]
				: []),
		];
	}

	head(): string {
		const { course, state } = this;
		const says = {
			asking: 'LOADING',
			here: 'NO ONE YET. BE FIRST.',
			away: settings.online ? 'THE BOARDS ARE AWAY. TRY AGAIN LATER.' : 'ONLINE IS OFF, SO THERE ARE NO BOARDS.',
		};
		const empty = !this.board?.rows.length;
		return `
			<h2>${course.name}</h2>
			<p class="creed"><b class="red">${course.parts ? '' : course.number}</b> <span class="count"></span></p>
			${empty ? `<p class="none" role="status">${says[state]}</p>` : ''}
			<div class="chosen runner" hidden>
				<b class="number red"></b>
				<b class="name"></b>
				<p class="time"></p>
				<div class="splits"></div>
				<p class="how"></p>
				<p class="who"><span></span><button tabindex="-1"></button></p>
				${controls.device === 'touch' ? '<button class="slab play" tabindex="-1">RACE</button>' : ''}
			</div>`;
	}

	built(page: HTMLElement) {
		this.page = page;
		this.count();
	}

	private count() {
		const { board, course, rank } = this;
		const words = [course.parts ? 'SERIES RUN' : '', board?.total ? count(board.total) : ''];
		if (rank) words.push(`YOU ARE #${rank}`);
		const text = words.filter(Boolean).join(' / ');
		setText(this.page.querySelector('.count')!, text && !course.parts ? `/ ${text}` : text);
	}

	moved(i: number, heard: boolean) {
		const r = this.board?.rows[i];
		const box = this.page.querySelector<HTMLElement>('.runner')!;
		box.hidden = !r;
		if (!r) return;
		const { course } = this;
		const races = r.tape && course.open;
		setText(box.querySelector('.number')!, `#${r.rank ?? i + 1}`);
		const name = box.querySelector<HTMLElement>('.name')!;
		setText(name, r.name);
		fit(name, box);
		setText(box.querySelector('.time')!, clock(r.ms));
		// what each level took them
		box.querySelector('.splits')!.innerHTML =
			course.parts && r.splits
				? course.parts.map((l, k) => `<p>${l.name} <b>${clock(r.splits![k] ?? 0)}</b></p>`).join('')
				: '';
		const how = box.querySelector<HTMLElement>('.how')!;
		if (!races) how.textContent = course.open ? 'THIS RUN LEFT NO GHOST.' : 'NOT OPEN YET.';
		else if (controls.device !== 'touch') how.innerHTML = `${caps(controls.label('{ok}'))} RACE THIS RUNNER`;
		how.hidden = races && controls.device === 'touch';
		setText(box.querySelector('.who button')!, isMe(r) ? 'ALL YOUR RUNS' : 'ALL THEIR RUNS');
		const key = controls.device === 'touch' ? '' : caps(controls.label('{respawn}'));
		box.querySelector('.who span')!.innerHTML = key;
		const play = box.querySelector<HTMLElement>('.play');
		if (play) play.hidden = !races;
		if (heard) slideIn(box.querySelector('.name'), box.querySelector('.time'));
	}

	/** To the page of the runner who is selected. */
	respawn() {
		const r = this.board?.rows[this.menu.sel];
		if (r) this.actions.leave(runnerPage(r.id));
	}

	clicked(target: Element): boolean {
		const who = !!target.closest('.who button');
		if (who) this.respawn();
		return who;
	}

	back() {
		this.opened++;
		this.menu.go(this.from.screen, this.from.sel);
	}

	aside(d: number) {
		if (d < 0) this.back();
	}
}
