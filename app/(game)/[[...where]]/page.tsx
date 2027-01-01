import type { Metadata } from 'next';
import { PLACES, pathOf, placeAt } from '../../../src/game/places.ts';
import { about } from '../about.ts';
import { Cover } from '../cover.tsx';

/**
 * A page for each address inside the game, made when the game is built. They all show the same loading page, and the game
 * then opens where the address says. Any other address is a 404.
 */
export const dynamicParams = false;

export const generateStaticParams = () => PLACES.map(p => ({ where: pathOf(p).split('/').filter(Boolean) }));

export async function generateMetadata({ params }: { params: Promise<{ where?: string[] }> }): Promise<Metadata> {
	const { where = [] } = await params;
	return about(placeAt(`/${where.join('/')}`));
}

export default Cover;
