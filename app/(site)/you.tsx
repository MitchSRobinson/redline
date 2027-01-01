'use client';

import { useSyncExternalStore } from 'react';
import { runnerPage } from '../../src/game/pages.ts';

/** Whoever has runs on the boards from this browser, or ''. The game keeps this: see online.ts and records.ts. */
function mine(): string {
	try {
		const { id } = JSON.parse(localStorage.getItem('redline.runner') ?? '{}');
		const sent = localStorage.getItem('redline.records')?.includes('"sent":true');
		return sent && /^[0-9a-f]{16}$/.test(id) ? id : '';
	} catch {
		return '';
	}
}

const never = () => () => {};

/** A link to the page of whoever looks, and a word at their place on a board. The server is not told who that is. */
export function You() {
	const id = useSyncExternalStore(never, mine, () => '');
	if (!id) return null;
	const page = runnerPage(id);
	return (
		<>
			<a href={page} rel="nofollow">
				YOU
			</a>
			<style>{`.name:has(a[href="${page}"])::after { content: 'YOU'; }`}</style>
		</>
	);
}
