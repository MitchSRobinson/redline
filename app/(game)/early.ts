/**
 * Runs in the page before anything is drawn, and before any other file is here. A phone gets the touch controls. The line
 * never stands still, or a slow download looks like a broken page: it creeps until src/ui/cover.ts takes over. And a game
 * file that does not arrive, or that this browser is too old to read, would leave the page waiting forever. Once cover.ts
 * is here, each file is asked for twice, and src/main.ts says when that did not help either.
 *
 * Moves through the history are the game's: src/game/trail.ts. Next.js must not hear of them, because it would go and fetch
 * the page of each address. It must not find anything of its own there either: after a reload, the entries below this one
 * still tell of the page before.
 */
export const EARLY = `
	document.documentElement.dataset.device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
	var moved = () => {};
	addEventListener('popstate', e => {
		e.stopImmediatePropagation();
		const { depth, row } = history.state ?? {};
		if (history.state?.__NA) History.prototype.replaceState.call(history, { depth, row }, '');
		moved();
	});
	let crept = 0;
	var creeping = setInterval(() => {
		const cover = document.getElementById('cover');
		if (!cover || cover.classList.contains('failed')) return;
		crept += (0.1 - crept) * 0.025;
		cover.style.setProperty('--k', crept.toFixed(3));
		document.getElementById('state').textContent = Math.floor(crept * 100);
	}, 100);
	addEventListener('error', e => {
		const old = e.error instanceof SyntaxError && e.filename.includes('/_next/');
		if (!old && (!creeping || e.target.tagName !== 'SCRIPT')) return;
		const say = () => {
			document.getElementById('cover').classList.add('failed');
			document.getElementById('state').textContent = old
				? 'THIS BROWSER CANNOT DRAW IN 3D. UPDATE IT, OR TURN ON HARDWARE ACCELERATION.'
				: 'THE GAME DID NOT LOAD. CHECK YOUR CONNECTION AND TRY AGAIN.';
		};
		if (document.getElementById('state')) say();
		else addEventListener('DOMContentLoaded', say);
	}, true);
`;
