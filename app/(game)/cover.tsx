import cover from '../../src/ui/cover.html' with { type: 'text' };

/**
 * The loading page, there before any of the game is. From then on it belongs to src/ui/cover.ts, which changes it and
 * takes it away: React only knows the box it came in.
 */
export const Cover = () => <div dangerouslySetInnerHTML={{ __html: cover }} suppressHydrationWarning />;
