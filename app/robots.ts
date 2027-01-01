import type { MetadataRoute } from 'next';
import { HERE, PREVIEW } from './common.ts';

/** Nothing is kept out. A page that should not be listed says so itself, and can only be heard if it may be read. */
export default function robots(): MetadataRoute.Robots {
	return { rules: { userAgent: '*', allow: '/' }, sitemap: PREVIEW ? undefined : `${HERE}/sitemap.xml` };
}
