import type { Actions } from '../game/actions.ts';
import { LEVELS, SERIES, placeOf } from '../levels/index.ts';
import { caps, controls } from './controls.ts';
import { type Row, type Screen, two } from './screen.ts';

export class PauseScreen implements Screen {
	readonly name = 'pause';
	level = 0;
	/** Which level of a series run this is, from 1. 0 for a level by itself. */
	leg = 0;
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
			{ name: this.leg ? 'RESTART SERIES' : 'RESTART', run: () => actions.restart() },
			{ name: 'SETTINGS', run: () => actions.openSettings() },
			{ name: 'MENU', run: () => actions.toMenu() },
		];
	}

	head(): string {
		const series = SERIES[placeOf(this.level).series];
		const number = this.leg ? `${series.name} ${this.leg} / ${series.levels.length}` : two(this.level);
		return `
			<h2>PAUSED</h2>
			<p class="which"><b class="red">${number}</b> <b>${LEVELS[this.level].name}</b></p>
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
