'use client';

import { type ReactNode, useState, useSyncExternalStore } from 'react';

const never = () => () => {};

/**
 * What the page comes with belongs to the game from then on, which changes it and takes it away. So React keeps to what it
 * found there, whatever an edit in development makes of it, and a page that somebody goes to from inside the game gets
 * nothing: a second loading page would never go away.
 */
export function Once({ children }: { children: ReactNode }) {
	// true on the server, and while React takes over what the server has sent
	const sent = useSyncExternalStore(
		never,
		() => false,
		() => true,
	);
	const [first] = useState(sent ? children : null);
	return first;
}
