import type { Actions } from '../game/actions.ts';
import { LEVELS, SERIES, placeOf } from '../levels/index.ts';
import { caps, controls } from './controls.ts';
import { type Around, type Row, type Screen, two } from './screen.ts';

export class PauseScreen implements Screen {
	readonly name = 'pause';
	level = 0;
	/** Which level of a series run this is, from 1. 0 for a level by itself. */
	leg = 0;
	/** The row to come back to from the settings. */
	readonly settingsRow = 3;
	private readonly menu: Around;
	private readonly actions: Actions;

	constructor(menu: Around, actions: Actions) {
		this.menu = menu;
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
		// a series run is too much to lose to one key: go to the row, and let the player choose it
		const at = this.rows().findIndex(r => r.name === 'RESTART SERIES');
		if (at < 0) this.actions.restart();
		else this.menu.redraw(this, at);
	}

	respawn() {
		this.actions.respawn();
	}
}

const HELP =
	'{jump}JUMP, WALL KICK\n{slide}SLIDE, DROP, ROLL BEFORE LANDING\n{line}SHOW THE LINE\n{respawn}BACK TO CHECKPOINT\n{restart}RESTART';
