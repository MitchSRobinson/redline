import type { Metadata } from 'next';
import { Frame } from './(site)/frame.tsx';
import { Gone } from './(site)/gone.tsx';
import { COMMON } from './common.ts';

export const metadata: Metadata = { ...COMMON, title: 'NOT HERE / REDLINE' };

/** For every address that no page has. It has to bring its own frame, as the game and the public pages share none. */
export default function NotFound() {
	return (
		<Frame>
			<Gone />
		</Frame>
	);
}
