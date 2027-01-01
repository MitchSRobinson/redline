import { keep, tagOf } from '../../../../../server/kept.ts';
import { courseAt, runOf } from '../../../../../src/game/places.ts';
import { MEDALS } from '../../../../../src/levels/medals.ts';
import { draw } from '../../../../picture/draw.tsx';
import { medalPicture } from '../../../../picture/medal.ts';
import { bestOf, runnerAt } from '../../runner.ts';

/** Like the page, or Next.js would keep something for every id that somebody makes up. But what has been drawn is kept here. */
export const dynamic = 'force-dynamic';
/** Seconds. After that it is drawn again: it may look different by now. */
const WEEK = 7 * 86_400;

/** Those that are there are kept at the edge for a moment, which is as long as somebody who was forgotten may be seen. */
const FOR_A_MOMENT = 'public, max-age=60, s-maxage=300';

/** What a chat app shows of a runner: their medals, and where they do best. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
	// each of these would be another one to the edge
	const { pathname, search } = new URL(request.url);
	if (search) return new Response(null, { status: 308, headers: { location: pathname } });
	const runner = await runnerAt((await params).id);
	if (!runner) return new Response(null, { status: 404 });
	const { id, name, medals } = runner;
	const { board, rank } = bestOf(runner);
	const won = MEDALS.filter(m => medals[m]).toReversed();
	const large = won.length
		? won.map(m => (
				<div key={m} style={{ display: 'flex', alignItems: 'center', fontSize: 72, marginRight: 26, color: '#17181c' }}>
					<img src={medalPicture(m)} width={73} height={90} style={{ marginRight: 6 }} />
					{medals[m]}
				</div>
			))
		: `#${rank}`;
	const below = `${won.length ? `#${rank} ` : ''}ON ${courseAt(runOf(board)!)}`;
	// all that is on it, and it ends when they are forgotten
	const key = ['picture', id, name, below, String(rank), won.map(m => m + medals[m]).join()];
	const picture = await keep(key, { tags: [tagOf.runner(id)], revalidate: WEEK }, async () => {
		const drawn = draw({ above: 'CAN YOU CATCH', name, large, below });
		return Buffer.from(await drawn.arrayBuffer()).toString('base64');
	});
	const headers = { 'content-type': 'image/png', 'cache-control': FOR_A_MOMENT };
	return new Response(Buffer.from(picture, 'base64'), { headers });
}
