import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import frame from '../../../../../src/ui/frame.html' with { type: 'text' };
import { raceAt } from '../../race.ts';

/** Kept as long as the page is. */
export const revalidate = 3600;
export const dynamic = 'force-static';
export const generateStaticParams = () => [];

const read = (name: string) => readFileSync(path.join(process.cwd(), 'app/(game)/race', name));
// next/og reads no WOFF2. This is what of public/fonts it takes to write a name and a time
const font = read('BarlowCondensed-Black.ttf');
/** public/poster.jpg in 40 colours: some chat apps show no picture that is larger than 300 KB. */
const runner = `data:image/png;base64,${read('runner.png').toString('base64')}`;
/** The logo of the game's own page, as a picture. */
const logo = frame
	.slice(frame.indexOf('<symbol'), frame.indexOf('</symbol>'))
	.replace('<symbol id="logo"', '<svg xmlns="http://www.w3.org/2000/svg" color="#17181c"');

/** How wide a name is in this font, against the size of it: never less than it turns out to be. */
const widthOf = (name: string) =>
	[...name].reduce((n, c) => n + (c === 'W' ? 0.72 : c === 'M' ? 0.57 : 'I1 .-'.includes(c) ? 0.35 : 0.54), 0);
/** Pixels between the edge and the red line. */
const ROOM = 600;

/** What a chat app shows of a shared run. */
export async function GET(_: Request, { params }: { params: Promise<{ code: string }> }) {
	const race = await raceAt((await params).code);
	if (!race) return new Response(null, { status: 404 });
	const { name, time, course, changed } = race;
	return new ImageResponse(
		<div style={{ display: 'flex', width: 1200, height: 630, background: '#f4f5f6', color: '#17181c' }}>
			<img src={runner} width={560} height={630} style={{ position: 'absolute', right: 0 }} />
			<div
				style={{
					position: 'absolute',
					left: -400,
					width: 1113,
					height: 630,
					background: '#f4f5f6',
					borderRight: '14px solid #ff0d08',
					transform: 'skewX(-10deg)',
				}}
			/>
			<div style={{ display: 'flex', flexDirection: 'column', position: 'absolute', left: 64, top: 62 }}>
				<img src={`data:image/svg+xml,${encodeURIComponent(`${logo}</svg>`)}`} width={331} height={80} />
				<div style={{ fontSize: 46, marginTop: 52 }}>{changed ? 'THE RUN OF' : 'CAN YOU BEAT'}</div>
				<div style={{ fontSize: Math.min(132, ROOM / widthOf(name)), lineHeight: 1 }}>{name}</div>
				<div style={{ fontSize: 150, lineHeight: 1, color: '#ff0d08' }}>{time}</div>
				<div style={{ fontSize: 46 }}>{`ON ${course}`}</div>
			</div>
		</div>,
		{ width: 1200, height: 630, fonts: [{ name: 'Barlow Condensed', data: font, weight: 900 }] },
	);
}
