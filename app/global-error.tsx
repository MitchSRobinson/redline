'use client';

/**
 * In place of a page that the server cannot make just now: a board or a shared run that nobody has asked for yet, while the
 * database is away. What is kept is shown all the same, and everything else is made when the game is built.
 */
export default function Away() {
	return (
		<html lang="en">
			<body style={{ margin: '12vh 8vw', background: '#f4f5f6', color: '#17181c' }}>
				<title>AWAY / REDLINE</title>
				<style>{`
					@font-face { font-family: 'Barlow Condensed'; font-weight: 900; src: url(/fonts/BarlowCondensed-Black.woff2) format('woff2'); }
					body { font: 900 26px/1.1 'Barlow Condensed', 'Arial Narrow', Impact, sans-serif; border-top: 6px solid #ff0d08; padding-top: 40px; }
					h1 { font-size: clamp(44px, 9vw, 110px); line-height: 0.85; margin: 0 0 0.4em; }
					button, a { display: inline-block; margin: 1em 0.8em 0 0; padding: 0.4em 0.8em; border: 0; font: inherit; color: #fff; background: #17181c; text-decoration: none; transform: skewX(-10deg); cursor: pointer; }
					a { background: #ff0d08; }
				`}</style>
				<h1>THE BOARDS ARE AWAY.</h1>
				<p>THIS PAGE CANNOT BE HAD RIGHT NOW. THE GAME IS STILL HERE.</p>
				<button onClick={() => location.reload()}>TRY AGAIN</button>
				<a href="/">RUN</a>
			</body>
		</html>
	);
}
