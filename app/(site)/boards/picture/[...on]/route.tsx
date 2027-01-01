import { kept } from '../../../../../server/boards.ts';
import { courseAt, runOf } from '../../../../../src/game/places.ts';
import { clock } from '../../../../../src/game/settings.ts';
import { draw } from '../../../../picture/draw.tsx';
import { boardAt, runners } from '../../../words.ts';

/** Kept as long as the page of the board is. */
export const revalidate = 604800;
export const dynamic = 'force-static';
export const generateStaticParams = () => [];

/** What a chat app shows of a board: who is the first. */
export async function GET(_: Request, { params }: { params: Promise<{ on: string[] }> }) {
	const board = boardAt((await params).on);
	const part = await kept.page(board);
	if (!part) return new Response(null, { status: 404 });
	const { total, rows } = part;
	const course = courseAt(runOf(board)!);
	if (!rows.length)
		return draw({ above: course, name: 'NO ONE YET.', large: 'BE FIRST', below: 'PLAY IN YOUR BROWSER' });
	const [{ name, ms }] = rows;
	return draw({ above: `FIRST ON ${course}`, name, large: clock(ms), below: `OF ${runners(total)}` });
}
