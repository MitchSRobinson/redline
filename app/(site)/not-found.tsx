import { Gone } from './gone.tsx';

/** In place of a runner who is not there, or a page after the last. The name of the tab as well: metadata would not stay. */
export default function NotFound() {
	return (
		<>
			<title>NOT HERE / REDLINE</title>
			<Gone />
		</>
	);
}
