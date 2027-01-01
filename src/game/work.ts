/**
 * Long work, done a few milliseconds at a time in between pictures, so that none of them comes late. It is written as a
 * generator that yields wherever it can be put down, which should be at least once a millisecond. Where the next step
 * cannot be cut that short, it yields how many milliseconds that may take.
 *
 * The game goes on in between, with another level in view. So whatever such work keeps across a yield must be its own: no
 * scratch vectors that others use too, and nothing read from `world`, which describes the level in view.
 */
export type Work<T> = Generator<number | void, T, void>;

/** The share of the time between two pictures that goes to work: less while somebody runs. */
const IN_MENUS = 0.42;
const IN_PLAY = 0.24;
/** Milliseconds between two pictures on a slow screen. Fast ones leave less time after each, but have more of them. */
const SLOWEST = 1000 / 60;
/** Somebody is waiting: only as many breaks as the page needs to stay alive. */
const RUSH = 30;
/** No pictures are drawn while the page is hidden. Work goes on all the same, this often. */
const HIDDEN = 100;

interface Job {
	steps: Work<unknown>;
	wanted: () => boolean;
	done: (result: unknown) => void;
	failed: (error: unknown) => void;
	/** Milliseconds that its next step may take. */
	needs: number;
}

const jobs: Job[] = [];
/** How many are waiting. */
let rushes = 0;
let working = false;
let wake = () => {};
let share = IN_MENUS;
/** Milliseconds between the last pictures, and when the last one was due. */
let every = SLOWEST;
let last = 0;

/** For the checks: nothing stands back for pictures. */
export const isRushed = () => rushes > 0;

/** There is work going on, so late pictures say nothing about how many pixels are too many. */
export const isWorking = () => working;

/** Tell it whether somebody is running. */
export const setPlaying = (playing: boolean) => void (share = playing ? IN_PLAY : IN_MENUS);

/**
 * Do this when there is time, and before whatever was asked for earlier: that is for a level somebody has passed by. Null
 * if it was not wanted any more, which is asked before every step. `needs` is how long the first step may take.
 */
export function work<T>(steps: Work<T>, wanted = () => true, needs = 0): Promise<T | null> {
	return new Promise((done, failed) => {
		jobs.push({ steps, wanted, done: done as Job['done'], failed, needs });
		if (!working) void go();
	});
}

/** Until after the next picture, when there is time for something that cannot be cut up. */
export const breather = () => work((function* (): Work<void> {})(), undefined, Infinity);

/** Somebody waits for this. Until it is there, no work stands back for pictures. */
export async function rush<T>(result: Promise<T>): Promise<T> {
	rushes++;
	wake();
	try {
		return await result;
	} finally {
		rushes--;
	}
}

async function go() {
	working = true;
	while (jobs.length) {
		await (rushes ? nextTask() : nextPicture());
		const began = performance.now();
		// whoever waited for a result goes on with it right away, and may have more to do while there is time
		do if (step(jobs.at(-1)!)) await nextTask();
		while (jobs.length && performance.now() - began + jobs.at(-1)!.needs < (rushes ? RUSH : every * share));
	}
	working = false;
}

/** One step of the newest work. True if that was the last. */
function step(job: Job): boolean {
	try {
		const { done, value } = job.wanted() ? job.steps.next() : { done: true, value: null };
		if (!done) {
			job.needs = Number(value ?? 0);
			return false;
		}
		job.done(value);
	} catch (error) {
		job.failed(error);
	}
	jobs.pop();
	return true;
}

const channel = new MessageChannel();
const nextTask = () =>
	new Promise<void>(done => {
		channel.port1.onmessage = () => done();
		channel.port2.postMessage(0);
	});

/** Once the next picture has been handed over, so that there is time until the one after it. Or when somebody rushes. */
const nextPicture = () =>
	new Promise<void>(done => {
		wake = done;
		requestAnimationFrame(now => {
			// a late picture says little about the screen
			every = Math.min(now - last || SLOWEST, every * 1.1, SLOWEST);
			last = now;
			setTimeout(done);
		});
		setTimeout(done, HIDDEN);
	});
