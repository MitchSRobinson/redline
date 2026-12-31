/** Seconds to wait before asking again. */
const PAUSES = [0.4, 1.5];

/** Fetch a file. A connection may drop, or a server be busy for a moment, so it asks up to three times. */
export async function get(url: string, priority?: RequestPriority): Promise<ArrayBuffer> {
	for (let i = 0; ; i++) {
		try {
			const answer = await fetch(url, { priority });
			if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
			return await answer.arrayBuffer();
		} catch (error) {
			if (i === PAUSES.length) throw error;
			await new Promise(done => setTimeout(done, PAUSES[i] * 1000));
		}
	}
}
