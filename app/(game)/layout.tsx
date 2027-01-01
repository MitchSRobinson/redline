import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { preload } from 'react-dom';
import frame from '../../src/ui/frame.html' with { type: 'text' };
import { EARLY } from './early.ts';
import { Once } from './once.tsx';
import { Start } from './start.tsx';

/**
 * Where this is published, for the addresses that chat apps are told. A preview has shared runs of its own, which the
 * public game knows nothing of.
 */
const { VERCEL_ENV, VERCEL_BRANCH_URL, VERCEL_URL } = process.env;
const PREVIEW = VERCEL_ENV === 'preview' && (VERCEL_BRANCH_URL || VERCEL_URL);

/** The same for every page. The rest is in about.ts. */
export const metadata: Metadata = {
	metadataBase: new URL(`https://${PREVIEW || 'redline-parkour.vercel.app'}`),
	icons: { icon: { url: '/icon.svg', type: 'image/svg+xml' }, apple: '/icon-180.png' },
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
		<html lang="en" suppressHydrationWarning>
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
