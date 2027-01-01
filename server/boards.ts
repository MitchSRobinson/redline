import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { isCode, isOurs, sharedRun } from './handler.ts';
import { MemoryStore } from './memory.ts';
import { Away, type Store, storeFrom } from './store.ts';

/** What outlives this file, which is loaded again after an edit, and once for the pages and once for the API. */
const kept = globalThis as { boards?: MemoryStore };

const memory = () => (kept.boards ??= new MemoryStore({ patient: true }));

/**
 * The boards of this server. The tools ask for boards in memory, whatever database the environment knows of. Elsewhere only
 * development gets those: on Vercel each copy of the server would have boards of its own, so without a database there are
 * none.
 */
export const store: Store | null =
	process.env.REDLINE_BOARDS === 'memory'
		? memory()
		: (storeFrom(process.env) ?? (process.env.NODE_ENV === 'development' ? memory() : null));

/** Seconds until pages are told once more: longer than the database may take. */
const AGAIN = 6;

// The page of a race and its picture are kept until then. tools/board is another program and cannot say so: see its top
if (store) {
	store.changed = codes => {
		const tell = () => {
			for (const code of codes) for (const page of ['', '/picture.png']) revalidatePath(`/race/${code}${page}`);
		};
		tell();
		// one that is being made right now has read the run already, and will only be kept after this
		after(async () => {
			await new Promise(done => setTimeout(done, AGAIN * 1000));
			tell();
		});
	};
}

/** Made-up codes that this server looks up within a minute: pages are not told whose address it is that asks. */
const MISSES = 60;
let misses = 0;
let minute = 0;

/**
 * The shared run behind a race link, for the server to put into its page. Null: nobody shares one by this code, or no
 * longer. Throws if that cannot be said now, which is no reason to remember that there is no run.
 */
export async function raceOf(code: string) {
	if (!isCode(code)) return null;
	if (!store) throw new Away('there is none');
	// however many make codes up, a link that was made here always works
	if (isOurs(code, store.secret)) return sharedRun(store, code);
	const now = Math.floor(Date.now() / 60_000);
	if (now !== minute) misses = 0;
	minute = now;
	if (misses >= MISSES) throw new Away('too many ask for runs that are not there');
	// before the answer, as many may ask at once
	misses++;
	const run = await sharedRun(store, code);
	// it is from before the secret of this store was another one
	if (run) misses--;
	return run;
}
