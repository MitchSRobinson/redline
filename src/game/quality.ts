import type { Stage } from '../view/stage.ts';
import { settings } from './settings.ts';

/** Steady frames matter more than sharp ones: draws at most this many pixels, and fewer if frames come late. */
const MOST = 3.7e6;
const TOUCH_MOST = 1.8e6;
/** Down to here to keep up with a fast display, and down to LEAST to keep up with a slow one. */
const FAIR = 1.5e6;
const LEAST = 0.55e6;
/** Frames are judged a second at a time. */
const WINDOW = 1;
/** They may take this much longer than the display does. One in ten is late then, which can just be felt. */
const LATE = 1.12;
/** Seconds of steady frames before it tries more pixels, and seconds of peace after fewer pixels did not help. */
const PATIENCE = 8;
const PEACE = 45;

/** How many pixels are drawn. It goes down while frames come late, and up again when they no longer do. */
export class Quality {
	private readonly stage: Stage;
	private readonly most = matchMedia('(pointer: coarse)').matches ? TOUCH_MOST : MOST;
	private budget = this.most;
	/** The window's pixel density when the picture was last sized. */
	private density = 0;
	/** Seconds between the screen's refreshes: the shortest seen, and never thought to be more than this. */
	private refresh = 1 / 60;
	/** Times between recent frames, and their sum. */
	private seen: number[] = [];
	private time = 0;
	/** How it was before the pixels went down, until that turns out to help. */
	private before: { budget: number; mean: number; steps: number } | null = null;
	/** Seconds of peace left, and how many there will be next time. */
	private peace = 0;
	private nextPeace = PEACE;
	/** Seconds that frames have been steady, and how many it takes. */
	private steady = 0;
	private patience = PATIENCE;
	/** The pixels have just gone up, to see if that works. */
	private trying = false;

	constructor(stage: Stage) {
		this.stage = stage;
		addEventListener('resize', () => this.fit());
		this.fit();
	}

	/** Size the picture to the window. */
	fit() {
		const w = Math.max(1, innerWidth);
		const h = Math.max(1, innerHeight);
		const budget = settings.detail === 'high' ? 9e6 : settings.detail === 'low' ? 1e6 : this.budget;
		this.density = devicePixelRatio;
		this.stage.resize(w, h, Math.min(this.density, 2, Math.sqrt(budget / (w * h))));
	}

	/** Call once a frame. A window that moves to another screen may change its density and tell nobody. */
	check() {
		if (this.density === devicePixelRatio) return;
		this.refresh = 1 / 60;
		this.fit();
	}

	/** Call with the raw time between frames, for each frame that is drawn. */
	watch(dt: number) {
		if (settings.detail !== 'auto' || dt > 0.25) return;
		this.seen.push(dt);
		this.time += dt;
		if (this.time < WINDOW) return;
		const seen = this.seen.sort((a, b) => a - b);
		this.calm();
		// without the few that stand out
		const few = Math.ceil(seen.length / 20);
		const mean = seen.slice(few, -few).reduce((sum, x) => sum + x) / (seen.length - 2 * few);
		this.refresh = Math.min(this.refresh, seen[Math.floor(seen.length / 5)]);
		// pixels that the window cannot show are not there to be saved
		const room = innerWidth * innerHeight * Math.min(devicePixelRatio, 2) ** 2;
		const drawn = Math.min(this.budget, room);
		this.peace -= WINDOW;
		const wanted = drawn > FAIR ? this.refresh : Math.max(this.refresh, 1 / 60);
		const late = mean > wanted * LATE;

		if (this.before && mean < this.before.mean * 0.93) {
			this.before = null;
			this.nextPeace = PEACE;
		} else if (this.before && (this.before.steps >= 3 || drawn <= LEAST || !late)) {
			// fewer pixels did not help: this is the pace here, so rather have them
			this.budget = this.before.budget;
			this.before = null;
			this.peace = this.nextPeace;
			this.nextPeace *= 2;
			this.fit();
			return;
		}
		if (late) this.lower(drawn, mean, wanted);
		else if (drawn < Math.min(this.most, room)) this.raise();
	}

	private lower(drawn: number, mean: number, wanted: number) {
		// more pixels were too many: wait longer before the next try
		if (this.trying) this.patience *= 2;
		this.trying = false;
		this.steady = 0;
		if (this.peace > 0 || drawn <= LEAST) return;
		this.before ??= { budget: this.budget, mean, steps: 0 };
		this.before.steps++;
		this.budget = Math.max(LEAST, drawn * Math.min(0.8, Math.max(0.45, wanted / mean)));
		this.fit();
	}

	private raise() {
		this.steady += WINDOW;
		if (this.steady > 3) this.trying = false;
		if (this.steady < this.patience) return;
		this.steady = 0;
		this.trying = true;
		this.budget = Math.min(this.most, this.budget * 1.25);
		this.fit();
	}

	/** Forget recent frames, after a pause or a load. */
	calm() {
		this.seen = [];
		this.time = 0;
	}
}
