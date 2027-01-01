/**
 * Long work, done a few milliseconds at a time in between pictures, so that none of them comes late. It is written as a
 * generator that yields wherever it can be put down, which should be at least once a millisecond. Where the next step
 * cannot be cut that short, it yields how many milliseconds that may take.
 *
 * The game goes on in between, with another level in view. So whatever such work keeps across a yield must be its own: no
 * scratch vectors that others use too, and nothing read from `world`, which describes the level in view.
 */
export type Work<T> = Generator<number | void, T, void>;

/** Milliseconds of work after each picture. */
const SLICE = 4;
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

/** For the checks: the longest that work has kept a picture waiting, in milliseconds. */
export const longest = { slice: 0 };

/** There is work going on, so late pictures say nothing about how many pixels are too many. */
export const isWorking = () => working;

/** Do this when there is time. Null if it was not wanted any more: it is asked before every step. */
export function work<T>(steps: Work<T>, wanted = () => true): Promise<T | null> {
	return new Promise((done, failed) => {
		jobs.push({ steps, wanted, done: done as Job['done'], failed, needs: 0 });
		if (!working) void go();
	});
}

/** Until after the next picture, when there is time for something that cannot be cut up. */
export const breather = () => work((function* (): Work<void> {})());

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
		const polite = !rushes;
		const began = performance.now();
		let spent = 0;
		do {
			step(jobs[0]);
			spent = performance.now() - began;
		} while (jobs.length && spent + jobs[0].needs < (rushes ? RUSH : SLICE));
		if (polite) longest.slice = Math.max(longest.slice, spent);
	}
	working = false;
}

/** One step of the work that was asked for first. */
function step(job: Job) {
	try {
		const { done, value } = job.wanted() ? job.steps.next() : { done: true, value: null };
		if (!done) {
			job.needs = Number(value ?? 0);
			return;
		}
		job.done(value);
	} catch (error) {
		job.failed(error);
	}
	jobs.shift();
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
		requestAnimationFrame(() => setTimeout(done));
		setTimeout(done, HIDDEN);
	});
