import cover from '../../src/ui/cover.html' with { type: 'text' };
import { Once } from './once.tsx';

/** The loading page, there before any of the game is. From then on it belongs to src/ui/cover.ts. */
export const Cover = () => (
	<Once>
		<div dangerouslySetInnerHTML={{ __html: cover }} suppressHydrationWarning />
	</Once>
);
