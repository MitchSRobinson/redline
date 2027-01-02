import { revalidatePath, revalidateTag } from 'next/cache';
import { after } from 'next/server';
import { googleFrom } from './google.ts';
import { Kept, tagsOf } from './kept.ts';
import { MemoryStore } from './memory.ts';
import { type News, type Store, storeFrom } from './store.ts';

/** What outlives this file, which is loaded again after an edit, and once for the pages and once for the API. */
const page = globalThis as { boards?: MemoryStore };

const memory = () => (page.boards ??= new MemoryStore({ patient: true }));

/**
 * The boards of this server. The tools ask for boards in memory, whatever database the environment knows of. Elsewhere only
 * development gets those: on Vercel each copy of the server would have boards of its own, so without a database there are
 * none.
 */
export const store: Store | null =
	process.env.REDLINE_BOARDS === 'memory'
		? memory()
		: (storeFrom(process.env) ?? (process.env.NODE_ENV === 'development' ? memory() : null));

/** For signing in. Without it there are no accounts, and everything else is as it is. */
export const google = googleFrom(process.env);

/** What the public pages are made of, without a question to the database for each of them. */
export const kept = new Kept(store);

/** Seconds until it is told once more: longer than the database may take. */
const AGAIN = 6;

/** Nobody is to see any of this as it was, from now on. */
function tell(news: News) {
	for (const tag of tagsOf(news)) revalidateTag(tag, { expire: 0 });
	const { codes = [], all } = news;
	for (const code of codes) for (const page of ['', '/picture.png']) revalidatePath(`/race/${code}${page}`);
	if (all) revalidatePath('/', 'layout');
}

if (store) {
	store.changed = news => {
		if (!news.unsure) tell(news);
		after(async () => {
			await new Promise(done => setTimeout(done, AGAIN * 1000));
			// Something that was being made just then had read the old already, and was only kept after the first time.
			// And if an answer got lost, the database may have one now
			const { unsure, boards = [], codes = [] } = news;
			if (!unsure) return tell(news);
			const found = await store.traces(unsure).catch(() => null);
			// while it is away, pages cannot be made anew
			const all = found && { boards: [...boards, ...found.boards], codes: [...codes, ...found.codes] };
			tell({ gone: [unsure], ...all });
		});
	};
}
