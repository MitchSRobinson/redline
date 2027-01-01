import { type Place, pathOf, placeAt, titleOf } from './places.ts';

/** Handed every move through the history by the page: see app/(game)/early.ts. */
declare let moved: () => void;

/** What the trail needs of the game. */
interface Game {
	/** The way from the title to the screen that is up. Each place on it has an entry in the history. */
	readonly way: readonly Place[];
	/** Something chosen is on its way, and the screen is still the one before it. */
	readonly busy: boolean;
	/** To the screen that this one was opened from, unless there is a reason to stay. */
	up(): void;
	/** To a place, or to the nearest one that is open. */
	goTo(place: Place): void;
	/** Forget what is on its way. */
	toMenu(): void;
}

/** What an entry of the history remembers: how many of the game's own entries are below it, and the row. */
interface Entry {
	depth: number;
	row?: number;
}

/**
 * The browser's functions themselves. Next.js puts others in front of them, which tell its router, and that would fetch and
 * draw the page of another address. The one page that was opened is all there is to draw.
 */
const { pushState, replaceState } = History.prototype;

/** Milliseconds a row stays selected before the entry remembers it. Browsers do not take many of these in a row. */
const REST = 400;

/**
 * Keeps the address and the browser's history in step with the screens. The game goes wherever it likes and says so, and
 * the history is made to agree: one entry for each step of the way from the title. So BACK, Esc and the browser's Back are
 * the same step, and there is always the title below somebody who came by a link.
 */
export class Trail {
	private readonly game: Game;
	/** What the page was opened with, such as ?dev, goes along everywhere. */
	private readonly query = location.search;
	/** The loading page is gone. Until then the address is the browser's alone. */
	private started = false;
	/** The screen has changed, and the history is about to be told. */
	private due = false;
	/** The game itself is moving through the history, and has not arrived yet. */
	private going = false;
	private resting = 0;

	constructor(game: Game) {
		this.game = game;
		moved = () => this.moved();
		// back from another site, with the game as it was left
		addEventListener('pageshow', e => e.persisted && this.moved());
	}

	/** The place that the address names. */
	get place(): Place {
		return { ...placeAt(location.pathname), row: entry()?.row };
	}

	/** From now on the game decides the address. */
	start() {
		this.started = true;
		this.follow();
	}

	/** The game is somewhere else now. What it does in one go counts as one step. */
	follow() {
		if (!this.started || this.due) return;
		this.due = true;
		queueMicrotask(() => {
			this.due = false;
			if (!this.going && !this.game.busy) this.agree();
		});
	}

	/** Make the history that of the screen which is up. */
	private agree() {
		clearTimeout(this.resting);
		const { way } = this.game;
		const last = way.length - 1;
		const depth = entry()?.depth ?? 0;
		if (depth > last) return this.go(last - depth);
		const here = way[depth];
		if (location.pathname !== pathOf(here) || !entry()) this.write(replaceState, here, depth);
		else if (depth === last && entry()!.row !== here.row)
			this.resting = window.setTimeout(() => this.write(replaceState, here, depth), REST);
		for (let i = depth + 1; i <= last; i++) this.write(pushState, way[i], i);
		document.title = titleOf(way[last]);
	}

	private write(how: typeof pushState, place: Place, depth: number) {
		const mine: Entry = { depth, row: place.row };
		try {
			how.call(history, mine, '', pathOf(place) + this.query);
		} catch {
			// Safari takes only so many within half a minute. The next step tries again
		}
	}

	private go(steps: number) {
		this.going = true;
		history.go(steps);
	}

	/** Back or Forward, whoever asked for it. */
	private moved() {
		if (!this.started) return;
		// that was for the entry before
		clearTimeout(this.resting);
		if (this.going) {
			this.going = false;
			return this.follow();
		}
		const { game } = this;
		if (game.busy) game.toMenu();
		const depth = entry()?.depth;
		// somebody has added to the address, as in /#here: the same place
		if (depth === undefined) return this.follow();
		if (depth >= game.way.length) {
			game.goTo(this.place);
			return this.follow();
		}
		for (let before = Infinity; game.way.length - 1 > depth && game.way.length < before;) {
			before = game.way.length;
			game.up();
		}
		// It wants to stay. The entry is still there, and going to it is better than making it anew: browsers skip entries
		// that were made without a click or a key, and the next Back would leave the site.
		const left = game.way.length - 1 - depth;
		if (left > 0) this.go(left);
		else this.follow();
	}
}

const entry = (): Entry | null => (typeof history.state?.depth === 'number' ? (history.state as Entry) : null);
