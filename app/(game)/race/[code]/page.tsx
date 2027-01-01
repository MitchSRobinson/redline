import { RacePage, raceAt, sayingOf } from '../race.tsx';

/**
 * The page of a shared run. It is made when somebody first asks for it, and then kept until it is told that something has
 * changed (see boards.ts), or for a week, so that the next ones do not wake the database. If that is away when it is time
 * for a new one, the old one stays, until it is too old: see next.config.ts.
 */
export const revalidate = 604800;
export const generateStaticParams = () => [];

type Props = { params: Promise<{ code: string }> };

export const generateMetadata = async ({ params }: Props) => sayingOf(await raceAt((await params).code));

const Page = async ({ params }: Props) => <RacePage race={await raceAt((await params).code)} />;
export default Page;
