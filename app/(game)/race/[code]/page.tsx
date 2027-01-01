import { RacePage, raceAt, sayingOf } from '../race.tsx';

/**
 * The page of a shared run. It is made when somebody first asks for it, and then kept until it is told that something has
 * changed (see boards.ts), or for half a day. What it is made of is kept for longer: see kept.ts.
 */
export const revalidate = 43200;
export const generateStaticParams = () => [];

type Props = { params: Promise<{ code: string }> };

export const generateMetadata = async ({ params }: Props) => sayingOf(await raceAt((await params).code));

const Page = async ({ params }: Props) => <RacePage race={await raceAt((await params).code)} />;
export default Page;
