import { NAME } from '../src/game/api.ts';

/** What someone is called who has not said: every browser shows the same for itself, see myName() in online.ts. */
export const defaultName = (id: string) => `RUNNER ${id.slice(0, 4).toUpperCase()}`;

/** Digits that pass for letters. A 1 may be an I or an L, so both are tried. */
const LOOKALIKES: Record<string, string> = { 0: 'O', 1: 'I', 3: 'E', 4: 'A', 5: 'S', 7: 'T', 8: 'B', 9: 'G' };

/** Nobody may pass for the people behind the game. */
const RESERVED =
	/^(THE)?(ADMIN|ADMINISTRATOR|MOD|MODERATOR|OFFICIAL|OWNER|STAFF|SUPPORT|SYSTEM|SERVER|DEVELOPER)S?\d*$/;

/**
 * Words nobody should have to read on a board. A short list on purpose: it keeps out the worst, and tools/board removes
 * the rest. The first ones count wherever they are in a name, the second only as a word, since they are in others too.
 */
const ANYWHERE = /NIGGER|NIGGA|FAGGOT|TRANNY|WETBACK|RETARD|HITLER|SIEGHEIL|KKK|PEDOPHIL|CHILDPORN/;
const AS_A_WORD = /^(CUNT|FAG|KIKE|SPIC|CHINK|GOOK|COON|DYKE|PAKI|NAZI|RAPE|RAPIST|PEDO)S?$/;

const letters = (text: string, one: string) => text.replace(/\d/g, d => (d === '1' ? one : (LOOKALIKES[d] ?? d)));

/**
 * A name as it goes on the boards: '' for the default one, or null if it is not a name we can show. The pattern leaves
 * no room for anything but capitals, digits, spaces and _ . -, so no name can ever be a piece of a page.
 */
export function tidyName(name: string, id: string): string | null {
	// long before the pattern gets to see it
	if (name.length > 64) return null;
	const tidy = name.trim().toUpperCase();
	if (!tidy || tidy === defaultName(id)) return '';
	// called like someone who has no name yet
	if (!NAME.test(tidy) || /^RUNNER[ _.-]?[0-9A-F]{4}$/.test(tidy)) return null;
	for (const one of ['I', 'L']) {
		const words = tidy.split(/[ _.-]+/);
		const whole = words.join('');
		if (RESERVED.test(whole) || RESERVED.test(letters(whole, one)) || ANYWHERE.test(letters(whole, one))) return null;
		if ([whole, ...words].some(w => AS_A_WORD.test(letters(w, one)))) return null;
	}
	return tidy;
}
