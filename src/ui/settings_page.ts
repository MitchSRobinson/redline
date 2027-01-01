import { account, news, signedIn, wake } from '../game/account.ts';
import type { Actions } from '../game/actions.ts';
import { NAME } from '../game/api.ts';
import { accounts, forgetMe, myId, myName, rename } from '../game/online.ts';
import { PRIVACY_PAGE } from '../game/pages.ts';
import { GHOSTS, type Ghost, settings } from '../game/settings.ts';
import { clamp } from '../sim/math.ts';
import { controls } from './controls.ts';
import { NAME_NOTE, tidyName, welcome } from './name_page.ts';
import type { Around, Row, Screen } from './screen.ts';

const GHOST_NAMES: Record<Ghost, string> = {
	auto: 'AUTO',
	best: 'MY BEST',
	echo: 'ECHO',
	red: 'REDLINE',
	record: 'RECORD',
	off: 'OFF',
};
const GHOST_NOTES: Record<Ghost, string> = {
	auto: 'Race the nearest runner who is faster than you.',
	best: 'Race your own best run.',
	echo: 'Race a clean run without tricks.',
	red: 'Race the fastest run we know of.',
	record: 'Race the first on the board.',
	off: 'Run alone.',
};
export const SIGN_IN = 'SIGN IN WITH GOOGLE';
const DELETE = 'DELETE ACCOUNT';
const NEWS: Record<typeof news.of, () => string> = {
	'': () => '',
	welcome: () => (account() === 'in' ? welcome() : 'Signed in. Your times are on their way.'),
	failed: () => 'The sign-in did not work. Nothing has changed.',
	deleted: () => 'Your account has been deleted, and ONLINE is off.',
};

export class SettingsScreen implements Screen {
	readonly name = 'settings';
	private readonly menu: Around;
	private readonly actions: Actions;
	private note: HTMLElement | null = null;
	/** What was just said about a row, instead of its usual note. */
	private said = '';
	/** FORGET ME or DELETE ACCOUNT has been asked for once. */
	private sure = false;

	constructor(menu: Around, actions: Actions) {
		this.menu = menu;
		this.actions = actions;
	}

	head(): string {
		return '<h2>SETTINGS</h2><p class="note" role="status"></p>';
	}

	built(page: HTMLElement) {
		this.note = page.querySelector('.note');
	}

	moved(_ = 0, heard = false) {
		this.said = '';
		if (heard) news.of = '';
		if (this.sure) {
			this.sure = false;
			this.menu.refresh();
		}
		this.explain();
	}

	back() {
		this.actions.closeSettings();
	}

	/** A line about the selected row, for those that need one. */
	explain() {
		const about = this.notes[this.rows()[this.menu.sel]?.name];
		if (this.note) this.note.textContent = this.said || NEWS[news.of]() || (about?.() ?? '');
	}

	private readonly notes: Record<string, () => string> = {
		GHOST: () => GHOST_NOTES[settings.ghost],
		NAME: () => NAME_NOTE,
		ONLINE: () =>
			settings.online
				? 'Your best runs and your name go on the boards. Others can race your ghost.'
				: 'Nothing is sent. Your times stay in this browser.',
		'ALL LEVELS': () => 'Every level is open, finished or not.',
		'FORGET ME': () => 'Takes your runs and your name off every board.',
		[SIGN_IN]: () =>
			account() === 'out'
				? `You are ${myName()}. Sign in to have your times and settings wherever you play.`
				: `You are ${myName()}. An account lets you choose a name, and takes your times along.`,
		'SIGN OUT': () => 'For somebody else to play here. Your times wait until you are back.',
		[DELETE]: () => 'Takes you off every board, and your account with you.',
		PRIVACY: () => 'What is stored about you, and who sees it.',
	};

	say(text: string) {
		this.said = text;
		this.explain();
	}

	rows(): Row[] {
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
		const toggle = (name: string, key: 'invert' | 'roll' | 'online', then = () => {}): Row => ({
			name,
			value: () => (settings[key] ? 'ON' : 'OFF'),
			on: () => settings[key],
			change: () => {
				settings[key] = !settings[key];
				then();
			},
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
		const mine = signedIn();
		const sure = () => (this.sure ? 'SURE?' : '');
		rows.push(
			{
				name: 'GHOST',
				value: () => GHOST_NAMES[settings.ghost],
				change: d => (settings.ghost = GHOSTS[(GHOSTS.indexOf(settings.ghost) + d + GHOSTS.length) % GHOSTS.length]),
			},
			// where there are accounts, a name comes with one
			accounts && !mine
				? { name: SIGN_IN, run: () => void this.ask('One moment.', () => actions.signIn()) }
				: {
						name: 'NAME',
						field: {
							text: myName,
							longest: 16,
							tidy: tidyName,
							put: text => (mine ? this.renameAccount(text) : this.rename(text)),
						},
					},
			toggle('ONLINE', 'online', () => {
				if (!settings.online) return;
				// it may have been changed in the meantime
				if (settings.name && myId() && !accounts) void rename(settings.name);
				void wake();
			}),
			{
				name: 'ALL LEVELS',
				value: () => (settings.allOpen ? 'OPEN' : 'UNLOCK'),
				change: () => (settings.allOpen = true),
			},
		);
		if (mine) rows.push({ name: 'SIGN OUT', run: () => void this.ask('Signing out.', () => actions.signOut()) });
		if (account()) rows.push({ name: DELETE, value: sure, run: () => this.forget() });
		// only somebody the server knows can be forgotten
		else if (myId()) rows.push({ name: 'FORGET ME', value: sure, run: () => this.forget() });
		rows.push(
			{ name: 'BACK', run: () => this.back(), foot: true },
			{ name: 'PRIVACY', run: () => actions.leave(PRIVACY_PAGE), foot: true },
		);
		return rows;
	}

	/** Something that takes a moment, and what came of it. */
	private async ask(meanwhile: string, what: () => Promise<string>) {
		news.of = '';
		this.say(meanwhile);
		this.say(await what());
	}

	/** An account is called what the server says, so it has to agree first. */
	private renameAccount(text: string): boolean {
		const name = text.trim();
		if (name === myName() || !name) return true;
		if (!NAME.test(name)) {
			this.say(NAME_NOTE);
			return false;
		}
		if (!settings.online) {
			this.say('Turn ONLINE on first.');
			return true;
		}
		void this.ask('Saving.', async () => {
			const a = await rename(name);
			this.menu.refresh();
			if (!a) return `No connection. You are still ${myName()}.`;
			if (!('error' in a)) return welcome();
			if (a.error === 'taken') return `${name} is taken. You are still ${myName()}.`;
			if (a.error === 'name') return 'That name is not allowed. Try another.';
			if (a.error === 'busy') return 'That is enough names for today.';
			void wake();
			return 'You were signed out. Sign in once more.';
		});
		return true;
	}

	private rename(text: string): boolean {
		const name = text.trim();
		if (name === myName() || !name) return true;
		if (!NAME.test(name)) {
			this.say(NAME_NOTE);
			return false;
		}
		const before = settings.name;
		settings.name = name;
		this.actions.settingsChanged();
		if (!settings.online) {
			this.say(`You are ${name}.`);
			return true;
		}
		this.say('Saving.');
		void rename(name).then(answer => {
			// another name may have been typed meanwhile
			if (answer && 'error' in answer && answer.error === 'name' && settings.name === name) {
				settings.name = before;
				this.actions.settingsChanged();
				this.say('That name is not allowed. Try another.');
			} else if (!answer || 'error' in answer) this.say('No connection. The name goes along with your next best run.');
			else this.say(`You are ${name} on every board.`);
			this.menu.refresh();
		});
		return true;
	}

	/** Asks once more. */
	private forget() {
		if (!this.sure) {
			this.sure = true;
			this.menu.refresh();
			this.say('This cannot be undone. Your times in this browser stay. Once more to do it.');
			return;
		}
		this.sure = false;
		this.say('Asking the server.');
		this.menu.refresh();
		void forgetMe().then(how => {
			// other rows than before
			if (how === 'done') this.menu.redraw(this);
			if (how === 'done') this.say('You are off every board, and ONLINE is off.');
			else this.say(how === 'out' ? 'You were signed out. Sign in once more.' : 'No connection. Try again later.');
			this.menu.refresh();
		});
	}
}
