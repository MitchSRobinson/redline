import { store } from '../../../server/boards.ts';
import { server } from '../../../server/handler.ts';

/** Seconds. Vercel gives up after these. */
export const maxDuration = 15;
/** What is kept, and for how long, is for the handler to say. */
export const dynamic = 'force-dynamic';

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
