'use client';

const page = globalThis as { started?: boolean };

/**
 * Starts the game, in the browser only: when this file arrives, which is before React looks at the page, and as soon as all
 * of the page is there. An import() would be one more thing to wait for, and the server must not have the game at all.
 * Once, because after an edit in development this runs again: a game that runs stays as it is until the page is reloaded.
 */
if (typeof window !== 'undefined' && !page.started) {
	page.started = true;
	const start = () => void require('../../src/main.ts');
	if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start);
	else start();
}

export const Start = () => null;
