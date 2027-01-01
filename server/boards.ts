import { revalidatePath } from 'next/cache';
import { sharedRun } from './handler.ts';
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

// so the page of a race can be kept until then. tools/board is another program and cannot say so: see its top
if (store) {
	store.changed = codes => {
		for (const code of codes) revalidatePath(`/race/${code}`);
	};
}

/**
 * The shared run behind a race link, for the server to put into its page. Null: nobody shares one by this code, or no
 * longer. Throws if there is no database or it does not answer, which is no reason to remember that there is no run.
 */
export async function raceOf(code: string) {
	if (!store) throw new Away('there is none');
	return sharedRun(store, code);
}
