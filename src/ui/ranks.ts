/** A rank compares your time with the echo's: at most this many times as long. */
export const RANKS = [
	['S', 1.12],
	['A', 1.4],
	['B', 1.9],
	['C', Infinity],
] as const;
export type Rank = (typeof RANKS)[number][0];

/** Without an echo to compare with it is a C. */
export const rankOf = (time: number, echo: number): Rank => RANKS.find(([, most]) => time <= echo * most)?.[0] ?? 'C';

/** The next rank up and the time it takes, or null at the top. */
export function nextRank(time: number, echo: number): { rank: Rank; time: number } | null {
	const i = RANKS.findIndex(([, most]) => time <= echo * most);
	return i > 0 ? { rank: RANKS[i - 1][0], time: echo * RANKS[i - 1][1] } : null;
}
