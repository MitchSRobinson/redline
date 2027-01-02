/**
 * The addresses of the public pages, which any browser shows without the game: see app/(site)/. They are not places in the
 * game, and going to one of them loads another page. This file needs nothing else, as those pages have it in the browser too.
 */
export const BOARDS_PAGE = '/boards';
/** The page of a board, such as wire or series:air. */
export const boardPage = (board: string) => `${BOARDS_PAGE}/${board.replace(':', '/')}`;
export const runnerPage = (id: string) => `/runners/${id}`;
/** What is stored of whom. */
export const PRIVACY_PAGE = '/privacy';
