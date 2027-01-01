import { courseAt, runOf } from '../../../../../src/game/places.ts';
import { MEDALS } from '../../../../../src/levels/medals.ts';
import { draw } from '../../../../picture/draw.tsx';
import { medalPicture } from '../../../../picture/medal.ts';
import { bestOf, runnerAt } from '../../runner.ts';

/** Made for every visit, like the page, or there would be one for every id that somebody makes up. */
export const dynamic = 'force-dynamic';

/** Those that are there are kept at the edge for a moment, which is as long as somebody who was forgotten may be seen. */
const FOR_A_MOMENT = 'public, max-age=60, s-maxage=300';

/** What a chat app shows of a runner: their medals, and where they do best. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
	const runner = await runnerAt((await params).id);
	if (!runner) return new Response(null, { status: 404 });
	const { board, rank } = bestOf(runner);
	const won = MEDALS.filter(m => runner.medals[m]).toReversed();
	const large = won.length
		? won.map(m => (
				<div key={m} style={{ display: 'flex', alignItems: 'center', fontSize: 72, marginRight: 26, color: '#17181c' }}>
					<img src={medalPicture(m)} width={73} height={90} style={{ marginRight: 6 }} />
					{runner.medals[m]}
				</div>
			))
		: `#${rank}`;
	return draw(
		{
			above: 'CAN YOU CATCH',
			name: runner.name,
			large,
			below: `${won.length ? `#${rank} ` : ''}ON ${courseAt(runOf(board)!)}`,
		},
		FOR_A_MOMENT,
	);
}
