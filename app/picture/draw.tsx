import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import type { ReactNode } from 'react';
import frame from '../../src/ui/frame.html' with { type: 'text' };

const read = (name: string) => readFileSync(path.join(process.cwd(), 'app/picture', name));
// next/og reads no WOFF2. This is what of public/fonts it takes to write a name and a time
const font = read('BarlowCondensed-Black.ttf');
/** public/poster.jpg in 40 colours: some chat apps show no picture that is larger than 300 KB. */
const runner = `data:image/png;base64,${read('runner.png').toString('base64')}`;
/** The logo of the game's own page, as a picture. */
const logo = frame
	.slice(frame.indexOf('<symbol'), frame.indexOf('</symbol>'))
	.replace('<symbol id="logo"', '<svg xmlns="http://www.w3.org/2000/svg" color="#17181c"');

/** An SVG as the address of a picture. */
export const asPicture = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/** How wide a name is in this font, against the size of it: never less than it turns out to be. */
const widthOf = (name: string) =>
	[...name].reduce((n, c) => n + (c === 'W' ? 0.72 : c === 'M' ? 0.57 : 'I1 .-'.includes(c) ? 0.35 : 0.54), 0);
/** Pixels between the edge and the red line. */
const ROOM = 600;

/** What a chat app shows of a page: four lines, the second a name and the third the largest, beside the runner. */
export function draw(lines: { above: string; name: string; large: ReactNode; below: string }, cache?: string) {
	const { above, name, large, below } = lines;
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
				<img src={asPicture(`${logo}</svg>`)} width={331} height={80} />
				<div style={{ fontSize: 46, marginTop: 52 }}>{above}</div>
				<div style={{ fontSize: Math.min(132, ROOM / widthOf(name)), lineHeight: 1 }}>{name}</div>
				<div
					style={{ display: 'flex', alignItems: 'center', height: 150, fontSize: 150, lineHeight: 1, color: '#ff0d08' }}
				>
					{large}
				</div>
				<div style={{ fontSize: 46 }}>{below}</div>
			</div>
		</div>,
		{
			width: 1200,
			height: 630,
			fonts: [{ name: 'Barlow Condensed', data: font, weight: 900 }],
			headers: cache ? { 'cache-control': cache } : undefined,
		},
	);
}
