import cover from '../../src/ui/cover.html' with { type: 'text' };
import { Once } from './once.tsx';

/**
 * The loading page, there before any of the game is. From then on it belongs to src/ui/cover.ts. A page may put its own
 * words, as HTML, in place of the creed, and on the button.
 */
export function Cover({ words = '', button = 'RUN' }) {
	const html = cover
		.replace('id="cover"', `id="cover"${words && ' class="told"'}`)
		.replace(/<!-- what .*? -->/, () => words || `<p class="creed">DON'T LOOK DOWN.</p>`)
		.replace(/<!-- and what .*? -->/, button);
	return (
		<Once>
			<div dangerouslySetInnerHTML={{ __html: html }} suppressHydrationWarning />
		</Once>
	);
}

/** For a text that somebody else has written. */
export const escaped = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
