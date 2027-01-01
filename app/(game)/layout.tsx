import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { preload } from 'react-dom';
import { google } from '../../server/boards.ts';
import { sitesFor } from '../../server/google.ts';
import frame from '../../src/ui/frame.html' with { type: 'text' };
import { COMMON } from '../common.ts';
import { EARLY } from './early.ts';
import { Once } from './once.tsx';
import { Start } from './start.tsx';

/** The same for every page of the game. The rest is in about.ts. */
export const metadata: Metadata = {
	...COMMON,
	manifest: '/manifest.webmanifest',
	other: { 'mobile-web-app-capable': 'yes', 'apple-mobile-web-app-capable': 'yes' },
};

export const viewport: Viewport = {
	width: 'device-width',
	initialScale: 1,
	maximumScale: 1,
	viewportFit: 'cover',
	themeColor: '#f4f5f6',
};

/** In the page itself, so that nothing is waited for. Turbopack does not hand out CSS as text. */
const style = () => readFileSync(path.join(process.cwd(), 'src/ui/cover.css'), 'utf8');

/**
 * The page around the game. The picture and the interface are the game's own: React puts them there and never looks at
 * them again, so they stay when somebody goes from one page of the game to another.
 */
export default function Layout({ children }: { children: ReactNode }) {
	for (const weight of ['Black', 'Bold'])
		preload(`/fonts/BarlowCondensed-${weight}.woff2`, { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
	return (
		// where people can sign in, if anywhere: the game would have to ask the server otherwise
		<html lang="en" data-accounts={google ? sitesFor(google).join(' ') : undefined} suppressHydrationWarning>
			<head>
				<style dangerouslySetInnerHTML={{ __html: style() }} />
				<script dangerouslySetInnerHTML={{ __html: EARLY }} />
			</head>
			<body>
				<Once>
					<div dangerouslySetInnerHTML={{ __html: frame }} suppressHydrationWarning />
				</Once>
				{children}
				<Start />
			</body>
		</html>
	);
}
