/** Files that are imported as they are, with { type: 'text' }. */
declare module '*.html' {
	const text: string;
	export default text;
}
