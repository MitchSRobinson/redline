import { notFound } from 'next/navigation';
import { boardAt } from '../../../words.ts';
import { Board, sayingOf } from '../../board.tsx';

/**
 * Some of a board: /boards/wire?q=nova&page=2. Made for every visit, from what is kept, as there is no end to what somebody
 * may look for, and each would be kept.
 */
export const dynamic = 'force-dynamic';

type Props = {
	params: Promise<{ on: string[] }>;
	searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function asked({ params, searchParams }: Props) {
	const { q = '', page = '1' } = await searchParams;
	if (typeof q !== 'string' || typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) notFound();
	return { board: boardAt((await params).on), text: q.slice(0, 64).trim(), page: Number(page) };
}

export const generateMetadata = async (props: Props) => sayingOf(await asked(props));

const Page = async (props: Props) => <Board asked={await asked(props)} />;
export default Page;
