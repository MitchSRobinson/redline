import { revalidatePath } from 'next/cache';
import { isCode, sharedRun } from './handler.ts';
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

// The page of a race and its picture are kept until then. tools/board is another program and cannot say so: see its top
if (store) {
	store.changed = codes => {
		for (const code of codes) for (const page of ['', '/picture.png']) revalidatePath(`/race/${code}${page}`);
	};
}

/** Links to nothing that this server looks up within a minute: pages are not told whose address it is that asks. */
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
	const now = Math.floor(Date.now() / 60_000);
	if (now !== minute) misses = 0;
	minute = now;
	if (misses >= MISSES) throw new Away('too many ask for runs that are not there');
	const run = await sharedRun(store, code);
	if (!run) misses++;
	return run;
}
