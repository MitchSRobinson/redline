import type { MetadataRoute } from 'next';
import { BOARDS_PAGE, PRIVACY_PAGE, boardPage } from '../src/game/pages.ts';
import { boardList } from '../src/game/places.ts';
import { HERE, PREVIEW } from './common.ts';

/** What search engines may list: the game, the boards, and what is stored of whom. Nobody's page, and no race. */
export default function sitemap(): MetadataRoute.Sitemap {
	if (PREVIEW) return [];
	return ['/', BOARDS_PAGE, PRIVACY_PAGE, ...boardList().map(boardPage)].map(page => ({ url: HERE + page }));
}
