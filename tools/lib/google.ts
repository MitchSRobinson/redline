// A pretend Google: the page that asks who somebody is, the code they come back with, and the token for it. Whoever imports
// this file first reaches it instead of the real one, as fetch() is the only way from the server to Google: site.ts does so
// for the servers of the tools. Nothing in server/ or app/ knows of it, so no setting could switch it on where the game is
// published. In a browser, whoever drives it answers for accounts.google.com by going on to visit().
// A code has in it who is asking and what goes wrong, so that this may be another process than that of the server.
import { createHash, createSign, generateKeyPairSync } from 'node:crypto';
import { SIGN_IN } from './site.ts';

/** What the real one would tell if it were asked for it. None of it may ever turn up in a table, a cookie or a log. */
export const PRIVATE = {
	email: 'jane.doe@private.example',
	name: 'Jane Q. Private',
	picture: 'https://lh3.googleusercontent.com/a/private-picture',
	access: 'ya29.private-access-token',
};

/** Everything that Google may get wrong, or somebody who passes for it. */
export const FAULTS = [
	...['signature', 'audience', 'issuer', 'nonce', 'expired', 'no token'],
	...['down', 'nonsense', 'elsewhere', 'slow'],
] as const;

interface Grant {
	sub: string;
	fault: string;
	scope: string;
	nonce: string;
	challenge: string;
	redirect: string;
	/** No two are the same. */
	n: number;
}

const WHERE = {
	page: 'https://accounts.google.com/o/oauth2/v2/auth',
	token: 'https://oauth2.googleapis.com/token',
	keys: 'https://www.googleapis.com/oauth2/v3/certs',
};
let codes = 0;

/**
 * Where Google's page sends somebody on to, who is `sub` there. It stands still, with an error of its own, if it does not
 * know this game, or the address to go back to.
 */
export function visit(address: string, { sub = '1', deny = false, fault = '' } = {}): string {
	const url = new URL(address);
	const q = (name: string) => url.searchParams.get(name) ?? '';
	if (url.origin + url.pathname !== WHERE.page) throw new Error('this is not its page');
	if (q('client_id') !== SIGN_IN.GOOGLE_ID || q('response_type') !== 'code') throw new Error('invalid_request');
	if (q('code_challenge_method') !== 'S256') throw new Error('invalid_request');
	const known = /^(http:\/\/(localhost|127\.0\.0\.1):\d+|https:\/\/redline-parkour[\w-]*\.vercel\.app)\/api\/google$/;
	const redirect = q('redirect_uri');
	if (!known.test(redirect)) throw new Error('redirect_uri_mismatch');
	const back = new URL(redirect);
	back.searchParams.set('state', q('state'));
	back.searchParams.set('iss', 'https://accounts.google.com');
	if (deny) {
		back.searchParams.set('error', 'access_denied');
		return back.href;
	}
	const grant = {
		sub,
		fault,
		scope: q('scope'),
		nonce: q('nonce'),
		challenge: q('code_challenge'),
		redirect,
		n: ++codes,
	};
	back.searchParams.set('code', Buffer.from(JSON.stringify(grant)).toString('base64url'));
	back.searchParams.set('scope', q('scope'));
	back.searchParams.set('prompt', 'consent');
	return back.href;
}

/** What is needed of a browser of chrome.mjs. */
interface Page {
	on(method: string, act: (said: { requestId: string; request: { url: string } }) => void): void;
	send(method: string, params: object): Promise<unknown>;
}

/**
 * Answers a browser in place of Google's page: whoever comes there is sent on as `who` says, or stays there, if that is
 * null.
 */
export async function standIn(page: Page, who: () => Parameters<typeof visit>[1] | null) {
	page.on('Fetch.requestPaused', ({ requestId, request }) => {
		const how = who();
		const answer = how
			? { responseCode: 302, responseHeaders: [{ name: 'location', value: visit(request.url, how) }] }
			: { responseCode: 200, body: Buffer.from('<title>GOOGLE</title>').toString('base64') };
		void page.send('Fetch.fulfillRequest', { requestId, ...answer });
	});
	await page.send('Fetch.enable', { patterns: [{ urlPattern: 'https://accounts.google.com/*' }] });
}

const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const [ours, another] = [pair(), pair()];
const text = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const json = (o: object, status = 200) => new Response(JSON.stringify(o), { status, headers: JSON_TYPE });
const JSON_TYPE = { 'content-type': 'application/json; charset=utf-8' };
const used = new Set<string>();

async function token(sent: URLSearchParams): Promise<Response> {
	const q = (name: string) => sent.get(name) ?? '';
	if (q('client_id') !== SIGN_IN.GOOGLE_ID || q('client_secret') !== SIGN_IN.GOOGLE_SECRET)
		return json({ error: 'invalid_client' }, 401);
	let grant: Grant;
	try {
		grant = JSON.parse(Buffer.from(q('code'), 'base64url').toString());
	} catch {
		return json({ error: 'invalid_grant' }, 400);
	}
	const challenge = createHash('sha256').update(q('code_verifier')).digest('base64url');
	const fits = grant.challenge === challenge && grant.redirect === q('redirect_uri') && !used.has(q('code'));
	used.add(q('code'));
	if (!fits || q('grant_type') !== 'authorization_code') return json({ error: 'invalid_grant' }, 400);
	const { fault, scope } = grant;
	// what it says then may be about somebody too
	if (fault === 'down') return json({ error: 'server_error', error_description: PRIVATE.email }, 503);
	if (fault === 'nonsense')
		return new Response(`<p>${PRIVATE.email}</p>`, { headers: { 'content-type': 'text/html' } });
	if (fault === 'elsewhere') return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:1/' } });
	if (fault === 'slow') await new Promise(done => setTimeout(done, 7000).unref());
	const at = Math.floor(Date.now() / 1000) - (fault === 'expired' ? 7200 : 0);
	const claims = {
		iss: fault === 'issuer' ? 'https://evil.example' : 'https://accounts.google.com',
		aud: fault === 'audience' ? 'someone-else' : SIGN_IN.GOOGLE_ID,
		azp: SIGN_IN.GOOGLE_ID,
		sub: grant.sub,
		iat: at,
		exp: at + 3600,
		nonce: fault === 'nonce' ? 'another' : grant.nonce,
		...(/email/.test(scope) && { email: PRIVATE.email, email_verified: true }),
		...(/profile/.test(scope) && { name: PRIVATE.name, picture: PRIVATE.picture }),
	};
	const told = `${text({ alg: 'RS256', kid: 'one', typ: 'JWT' })}.${text(claims)}`;
	const key = (fault === 'signature' ? another : ours).privateKey;
	const id_token = `${told}.${createSign('RSA-SHA256').update(told).sign(key).toString('base64url')}`;
	return json({
		access_token: PRIVATE.access,
		expires_in: 3599,
		scope,
		token_type: 'Bearer',
		...(fault !== 'no token' && { id_token }),
	});
}

const { fetch } = globalThis;
globalThis.fetch = async (what, how) => {
	const request = what instanceof Request ? what : null;
	const address = request?.url ?? String(what);
	// as Google would take it, and not answer any more
	const patient = (answer: Promise<Response>) =>
		new Promise<Response>((done, no) => {
			const signal = how?.signal ?? request?.signal;
			signal?.addEventListener('abort', () => no(signal.reason));
			answer.then(done, no);
		});
	if (address === WHERE.token)
		return patient(token(new URLSearchParams(request ? await request.text() : String(how?.body))));
	if (address === WHERE.keys)
		return json({ keys: [{ ...ours.publicKey.export({ format: 'jwk' }), kid: 'one', use: 'sig', alg: 'RS256' }] });
	if (/^https?:\/\/[^/]*google/.test(address)) throw new Error('a tool would have asked the real Google');
	return fetch(what, how);
};
