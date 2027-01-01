import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { COMMON } from '../common.ts';
import { Frame } from './frame.tsx';

export const metadata: Metadata = COMMON;
export const viewport: Viewport = {
	width: 'device-width',
	initialScale: 1,
	viewportFit: 'cover',
	themeColor: '#f4f5f6',
};

/** Around the public pages. It is not that of the game, so going from one to the other loads another page. */
export default function Layout({ children }: { children: ReactNode }) {
	return <Frame>{children}</Frame>;
}
