import type { Metadata } from 'next';

const { VERCEL_ENV, VERCEL_BRANCH_URL, VERCEL_URL } = process.env;

/** A preview has boards and shared runs of its own, which the public game knows nothing of. Nothing of it is to be listed. */
export const PREVIEW = VERCEL_ENV === 'preview';

/** Where this is published, for the addresses that chat apps and search engines are told. */
export const HERE = `https://${(PREVIEW && (VERCEL_BRANCH_URL || VERCEL_URL)) || 'redline-parkour.vercel.app'}`;

/** The same for every page. */
export const COMMON: Metadata = {
	metadataBase: new URL(HERE),
	icons: { icon: { url: '/icon.svg', type: 'image/svg+xml' }, apple: '/icon-180.png' },
};

/** The preview of a shared link. Apps remember a picture by its address: give a new one a new name. */
const PICTURE = {
	url: '/dont-look-down.jpg',
	type: 'image/jpeg',
	width: 1600,
	height: 840,
	alt: "REDLINE. Don't look down. A red runner leaps between platforms high above the clouds.",
};

/** A picture that is drawn for one page: see picture/draw.tsx. */
export const drawn = (url: string, alt: string): typeof PICTURE => {
	return { url, type: 'image/png', width: 1200, height: 630, alt };
};

/** What a page says about itself to browsers, search engines and chat apps. */
export function telling(page: {
	url: string;
	title: string;
	description: string;
	/** What chat apps are told instead. */
	shared?: { title?: string; description?: string };
	/** Search engines may list it. */
	listed?: boolean;
	picture?: typeof PICTURE;
}): Metadata {
	const { url, title, description, shared, listed = false, picture = PICTURE } = page;
	return {
		title,
		description,
		alternates: { canonical: url },
		robots: listed && !PREVIEW ? undefined : { index: false },
		openGraph: {
			type: 'website',
			siteName: 'REDLINE',
			locale: 'en_US',
			url,
			title: shared?.title ?? title,
			description: shared?.description ?? description,
			images: picture,
		},
		twitter: { card: 'summary_large_image' },
	};
}
