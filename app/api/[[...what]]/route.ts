import { server } from '../../../server/handler.ts';
import { MemoryStore } from '../../../server/memory.ts';
import { storeFrom } from '../../../server/store.ts';

/** Seconds. Vercel gives up after these. */
export const maxDuration = 15;
/** What is kept, and for how long, is for the handler to say. */
export const dynamic = 'force-dynamic';

/** What outlives this file, which is loaded again after an edit. */
const kept = globalThis as { boards?: MemoryStore };

const memory = () => (kept.boards ??= new MemoryStore({ patient: true }));

/**
 * The tools ask for boards in memory, whatever database the environment knows of. Elsewhere only development gets those: on
 * Vercel each copy of the server would have boards of its own, so without a database there are none.
 */
const store =
	process.env.REDLINE_BOARDS === 'memory'
		? memory()
		: (storeFrom(process.env) ?? (process.env.NODE_ENV === 'development' ? memory() : null));

const handle = server(store);

// also those it has no answer for, which it says in its own words
export {
	handle as GET,
	handle as POST,
	handle as PUT,
	handle as PATCH,
	handle as DELETE,
	handle as HEAD,
	handle as OPTIONS,
};
