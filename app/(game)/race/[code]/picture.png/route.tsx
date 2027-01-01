import { draw } from '../../../../picture/draw.tsx';
import { raceAt } from '../../race.tsx';

/** Kept as long as the page is. */
export const revalidate = 604800;
export const dynamic = 'force-static';
export const generateStaticParams = () => [];

/** What a chat app shows of a shared run. */
export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
	const race = await raceAt((await params).code);
	if (!race) return new Response(null, { status: 404 });
	const { name, time, course, why } = race;
	return draw({ above: why ? 'THE RUN OF' : 'CAN YOU BEAT', name, large: time, below: `ON ${course}` });
}
