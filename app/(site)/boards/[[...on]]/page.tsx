import { AllBoards, sayingOfAll } from '../all.tsx';
import { boardAt } from '../../words.ts';
import { Board, sayingOf } from '../board.tsx';

/**
 * /boards, and the first page of each board: /boards/wire, /boards/series/air. Made when somebody first asks for it, and
 * then kept until what is on it changes, or for half a day: see boards.ts. Nothing of this is made with the game, as there are no
 * boards where that is built. Only boards that there are come this far, and those who look for a name or another page go to
 * some/: see next.config.ts.
 */
export const revalidate = 43200;
export const generateStaticParams = () => [];

type Props = { params: Promise<{ on?: string[] }> };

const askedBy = async ({ params }: Props) => {
	const { on } = await params;
	return on && { board: boardAt(on), text: '', page: 1 };
};

export async function generateMetadata(props: Props) {
	const asked = await askedBy(props);
	return asked ? sayingOf(asked) : sayingOfAll();
}

export default async function Page(props: Props) {
	const asked = await askedBy(props);
	return asked ? <Board asked={asked} /> : <AllBoards />;
}
