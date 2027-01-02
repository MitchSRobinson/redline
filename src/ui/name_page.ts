import { join, giveUp } from '../game/account.ts';
import type { Actions } from '../game/actions.ts';
import { NAME } from '../game/api.ts';
import { myName } from '../game/online.ts';
import { PRIVACY_PAGE } from '../game/pages.ts';
import { settings } from '../game/settings.ts';
import { controls } from './controls.ts';
import type { Around, Row, Screen } from './screen.ts';

export const NAME_NOTE = '3 to 16 letters, digits, spaces, dots and dashes.';
/** What may be typed for a name: see NAME. */
export const tidyName = (typed: string) =>
	typed
		.toUpperCase()
		.replace(/[^A-Z0-9_. -]/g, '')
		.replace(/ {2,}/g, ' ')
		.trimStart();

const WHY = {
	name: 'That name is not allowed. Try another.',
	out: 'That took too long. Sign in once more.',
	busy: 'Too many names. Try again later.',
	away: 'No connection. Try again.',
};

/** Somebody new is back from Google: once they have chosen a name they have an account, and not before. */
export class NameScreen implements Screen {
	readonly name = 'naming';
	private readonly menu: Around;
	private readonly actions: Actions;
	private from: { screen: Screen; sel: number } | null = null;
	private note: HTMLElement | null = null;
	private said = '';
	/** What has been typed. To begin with the name they had in the game, if they had chosen one. */
	private wanted = '';
	/** Too late for a name: first they have to go to Google again. */
	private late = false;
	private busy = false;

	constructor(menu: Around, actions: Actions) {
		this.menu = menu;
		this.actions = actions;
	}

	/** The screen it was opened over. */
	get parent(): Screen | null {
		return this.from?.screen ?? null;
	}

	open(screen: Screen, sel: number) {
		this.from = { screen, sel };
		this.wanted = settings.name;
		this.late = this.busy = false;
		this.said = '';
		this.menu.go(this);
	}

	head(): string {
		return '<h2>YOUR NAME</h2><p class="note" role="status"></p>';
	}

	built(page: HTMLElement) {
		this.note = page.querySelector('.note');
		this.explain();
	}

	private explain(said = this.said) {
		this.said = said;
		const pad = 'UP and DOWN change the letter, RIGHT adds one, LEFT takes one away.';
		const how = controls.device === 'pad' ? `${NAME_NOTE} ${pad}` : NAME_NOTE;
		if (this.note) this.note.textContent = said || `This is who you are on the boards. ${how}`;
	}

	rows(): Row[] {
		return [
			{
				name: 'NAME',
				field: {
					text: () => this.wanted,
					longest: 16,
					tidy: tidyName,
					put: text => this.put(text),
					done: () => void this.take(),
				},
			},
			this.late
				? { name: 'SIGN IN WITH GOOGLE', run: () => void this.again() }
				: { name: 'TAKE THIS NAME', run: () => void this.take() },
			{ name: 'NOT NOW', run: () => this.back(), foot: true },
			{ name: 'PRIVACY', run: () => this.actions.leave(PRIVACY_PAGE), foot: true },
		];
	}

	private put(text: string): boolean {
		if (text !== this.wanted) this.explain('');
		this.wanted = text.trim();
		const fits = NAME.test(this.wanted);
		if (!fits && this.wanted) this.explain(NAME_NOTE);
		return fits;
	}

	private async take() {
		const { wanted } = this;
		if (this.busy || this.late) return;
		if (!NAME.test(wanted)) return this.explain(NAME_NOTE);
		this.busy = true;
		this.explain('Asking the server.');
		const how = await join(wanted).finally(() => (this.busy = false));
		// they have gone back meanwhile
		if (!this.from) return;
		if (how === 'done') {
			this.actions.sound('checkpoint', -10, 1.2);
			return this.close();
		}
		this.late = how === 'out';
		this.explain(how === 'taken' ? `${wanted} is taken. Try another.` : WHY[how]);
		if (this.late) this.menu.redraw(this, 1);
	}

	private async again() {
		this.explain((await this.actions.signIn()) || this.said);
	}

	back() {
		// what is on its way has been chosen
		if (this.busy) return;
		giveUp();
		this.close();
	}

	private close() {
		const { screen, sel } = this.from!;
		this.from = null;
		this.menu.go(screen, sel);
	}
}

/** What is said to somebody who has just become an account, or come back to one. */
export const welcome = () => `You are ${myName()} on every board.`;
