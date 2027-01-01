import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { preload } from 'react-dom';
import frame from '../../src/ui/frame.html' with { type: 'text' };
import { EARLY } from './early.ts';
import { Once } from './once.tsx';
import { Start } from './start.tsx';

const DESCRIPTION =
	'Run, slide and wall-kick across a white city above the clouds, against the clock. The world moves only while you do.';

export const metadata: Metadata = {
	metadataBase: new URL('https://redline-parkour.vercel.app'),
	title: 'REDLINE',
	description: `A first-person parkour game in your browser. ${DESCRIPTION}`,
	alternates: { canonical: '/' },
	icons: { icon: { url: '/icon.svg', type: 'image/svg+xml' }, apple: '/icon-180.png' },
	manifest: '/manifest.webmanifest',
	// The preview of a shared link. Apps remember a picture by its address: give a new one a new name.
	openGraph: {
		type: 'website',
		siteName: 'REDLINE',
		locale: 'en_US',
		url: '/',
		title: 'REDLINE: first-person parkour in your browser',
		description: `${DESCRIPTION} Nothing to install.`,
		images: {
			url: '/dont-look-down.jpg',
			type: 'image/jpeg',
			width: 1600,
			height: 840,
			alt: "REDLINE. Don't look down. A red runner leaps between platforms high above the clouds.",
		},
	},
	twitter: { card: 'summary_large_image' },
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
