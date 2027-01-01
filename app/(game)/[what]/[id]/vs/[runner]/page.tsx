import { notFound } from 'next/navigation';
import { RacePage, raceOn, sayingOf } from '../../../../race/race.tsx';

/**
 * /play/<level>/vs/<runner>, and /series/<series>/vs/<runner>: against the run that they have on the board now. Made for
 * every visit, as anybody can make up runners without end, and each would be kept. What it is made of is kept instead, and
 * only for runners who are there: see kept.ts.
 */
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ what: string; id: string; runner: string }> };

async function raceFor({ params }: Props) {
	const { what, id, runner } = await params;
	const board = what === 'play' ? id : what === 'series' ? `series:${id}` : '';
	const race = /^[0-9a-f]{16}$/.test(runner) ? await raceOn(board, runner) : null;
	return race ?? notFound();
}

export const generateMetadata = async (props: Props) => sayingOf(await raceFor(props));

const Page = async (props: Props) => <RacePage race={await raceFor(props)} />;
export default Page;
