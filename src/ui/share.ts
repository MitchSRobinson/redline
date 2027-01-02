import type { Actions, Result } from '../game/actions.ts';
import { type Unshared, share } from '../game/online.ts';
import { courseAt, runOf } from '../game/places.ts';
import { clock } from '../game/settings.ts';

/** What the row says when there is no link. */
const WHY: Record<Unshared, string> = {
	silent: 'ONLINE IS OFF. CHANGE IT?',
	waiting: 'NO CONNECTION. TRY AGAIN',
	busy: 'TOO MANY. TRY LATER',
	full: 'NO ROOM RIGHT NOW',
	name: 'NAME REFUSED. CHANGE IT?',
	copied: 'SOMEONE ELSE RAN THIS FIRST',
	stale: 'A NEW VERSION IS OUT. RELOAD',
	invalid: 'THE SERVER CANNOT CHECK IT',
	gone: 'NOT POSSIBLE RIGHT NOW',
	taken: 'NOT POSSIBLE RIGHT NOW',
	out: 'NOT POSSIBLE RIGHT NOW',
	off: 'NOT POSSIBLE RIGHT NOW',
};

/** The setting that is in the way: the next press leads to it, and the run is still there afterwards. */
const SETTING: Partial<Record<Unshared, string>> = { silent: 'ONLINE', name: 'NAME' };

/**
 * Gives away the link to a run: with the share sheet of the device, or else by copying it. Browsers allow both only right
 * after a click or a key, and the link has to come from the server first. That is mostly quick enough. If it is not, the
 * link is ready for the next press. A gamepad's buttons never count, so in the end the link is there to be read.
 */
export class Share {
	/** What came of it, for the row. Only ever our own words, or the link. */
	says = '';
	private link = '';
	private refused = 0;
	private busy = false;
	private setting = '';
	private readonly run: Result;
	private readonly actions: Actions;
	private readonly changed: () => void;

	constructor(run: Result, actions: Actions, changed: () => void) {
		this.run = run;
		this.actions = actions;
		this.changed = changed;
	}

	async press() {
		if (this.busy) return;
		const { setting } = this;
		if (setting) {
			this.says = this.setting = '';
			return this.actions.openSettings(setting);
		}
		this.busy = true;
		if (!this.link) {
			this.say('ONE MOMENT');
			const a = await share(this.run);
			if ('error' in a) {
				this.setting = SETTING[a.error] ?? '';
				this.say(WHY[a.error] ?? WHY.off);
			} else this.link = `${location.origin}/race/${a.code}`;
		}
		this.busy = false;
		if (this.link) await this.give();
	}

	private async give() {
		const { link, run } = this;
		const text = `${clock(run.ms)} on ${courseAt(runOf(run.board)!)}. Can you beat it?`;
		const sheet = { title: 'REDLINE', text, url: link };
		try {
			if (navigator.canShare?.(sheet)) {
				this.say('');
				await navigator.share(sheet);
			} else {
				await navigator.clipboard.writeText(link);
				this.say('LINK COPIED');
			}
		} catch (e) {
			// closed without choosing anything, or still open
			if (e instanceof Error && ['AbortError', 'InvalidStateError'].includes(e.name)) return;
			this.say(this.refused++ ? link : 'READY. PRESS AGAIN');
		}
	}

	private say(what: string) {
		this.says = what;
		this.changed();
	}
}
