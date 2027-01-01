'use client';

import { useSyncExternalStore } from 'react';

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
	// Not from pages.ts, which the game has as well: a file that both load makes Next.js cut the game up in another way, and
	// then a part of that is in there twice
	const page = `/runners/${id}`;
	return (
		<>
			<a href={page} rel="nofollow">
				YOU
			</a>
			<style>{`.name:has(a[href="${page}"])::after { content: 'YOU'; }`}</style>
		</>
	);
}
