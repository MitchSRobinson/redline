'use client';

/**
 * In place of a page that the server cannot make just now: a shared run that nobody has asked for yet, while the database is
 * away. Everything else is made when the game is built.
 */
export default function Away() {
	return (
		<html lang="en">
			<body style={{ margin: '12vh 8vw', background: '#f4f5f6', color: '#17181c', font: '700 24px sans-serif' }}>
				<p>THIS PAGE CANNOT BE HAD RIGHT NOW.</p>
				<button onClick={() => location.reload()} style={{ font: 'inherit', padding: '0.4em 1em' }}>
					TRY AGAIN
				</button>{' '}
				<a href="/" style={{ color: '#ff0d08' }}>
					PLAY
				</a>
			</body>
		</html>
	);
}
