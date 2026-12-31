import type { Actions } from '../game/actions.ts';
import { LEVELS } from '../levels/index.ts';
import { caps, controls } from './controls.ts';
import { type Row, type Screen, two } from './screen.ts';

export class PauseScreen implements Screen {
	readonly name = 'pause';
	level = 0;
	/** The row to come back to from the settings. */
	readonly settingsRow = 3;
	private readonly actions: Actions;

	constructor(actions: Actions) {
		this.actions = actions;
	}

	rows(): Row[] {
		const { actions } = this;
		return [
			{ name: 'RESUME', run: () => actions.resume() },
			{ name: 'LAST CHECKPOINT', run: () => actions.respawn() },
			{ name: 'RESTART', run: () => actions.restart() },
			{ name: 'SETTINGS', run: () => actions.openSettings() },
			{ name: 'MENU', run: () => actions.toMenu() },
		];
	}

	head(): string {
		return `
			<h2>PAUSED</h2>
			<p class="which"><b class="red">${two(this.level)}</b> <b>${LEVELS[this.level].name}</b></p>
			<div class="keys">${caps(controls.label(controls.device === 'touch' ? '' : HELP))}</div>`;
	}

	back() {
		this.actions.resume();
	}

	restart() {
		this.actions.restart();
	}

	respawn() {
		this.actions.respawn();
	}
}

const HELP =
	'{jump}JUMP, WALL KICK\n{slide}SLIDE, DROP, ROLL BEFORE LANDING\n{line}SHOW THE LINE\n{respawn}BACK TO CHECKPOINT\n{restart}RESTART';
