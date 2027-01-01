import { createHash } from 'node:crypto';
import * as oauth from 'oauth4webapi';

/**
 * Signing in with Google, as OpenID Connect has it: they go there, come back with a code, and the server asks Google whose
 * it is. Of all that Google says only the number of the account is used, and only a hash of it leaves this file.
 */

/** From accounts.google.com/.well-known/openid-configuration. Written down, as it does not change: one question less. */
const GOOGLE: oauth.AuthorizationServer = {
	issuer: 'https://accounts.google.com',
	authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
	token_endpoint: 'https://oauth2.googleapis.com/token',
	jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
	id_token_signing_alg_values_supported: ['RS256'],
	authorization_response_iss_parameter_supported: true,
};

/**
 * No email address, name or picture: what we are not told we cannot lose. Google's pages only promise `openid email`. If
 * this is refused, that is what to put here, and nothing else changes, as it would not be read.
 */
const SCOPE = 'openid';

/** Where Google sends them back to. Google has to know it, to the letter, for each of SITES. */
const BACK = '/api/google';
/** The addresses of each stage that Google knows. The one for previews is that of a branch called "preview". */
const SITES: Record<string, string[]> = {
	production: ['https://redline-parkour.vercel.app'],
	preview: ['https://redline-parkour-git-preview-mitchsrobinsons-projects.vercel.app'],
};
/** While developing, and in the checks, any port will do. Google only knows that of tools/play, 8060. */
const THIS_MACHINE = /^(localhost|127\.0\.0\.1)(:\d+)?$/;

/** Seconds that Google may take for an answer. */
const PATIENCE = 5;

export interface Google {
	id: string;
	secret: string;
	stage?: string;
}

/** What the environment has for signing in. Null without it, and then there are no accounts. */
export function googleFrom(env: Record<string, string | undefined>): Google | null {
	const { GOOGLE_ID: id, GOOGLE_SECRET: secret, VERCEL_ENV: stage } = env;
	return id && secret ? { id, secret, stage } : null;
}

/** The address the browser sees, if people can sign in there. Next.js makes up that of a request, so its header counts. */
export function originOf({ stage }: Google, request: Request): string | null {
	const host = request.headers.get('host') ?? new URL(request.url).host;
	if (!stage) return THIS_MACHINE.test(host) ? `http://${host}` : null;
	return SITES[stage]?.find(site => new URL(site).host === host) ?? null;
}

/** The same for a page, which is made before anybody asks for it: where people can sign in, or the beginning of that. */
export const sitesFor = ({ stage }: Google) =>
	stage ? (SITES[stage] ?? []) : ['http://localhost', 'http://127.0.0.1'];

/** What a browser has to remember while it is there, to prove that it is the one who went. */
export interface Trip {
	state: string;
	nonce: string;
	verifier: string;
}

export async function toGoogle({ id }: Google, origin: string): Promise<{ to: string; trip: Trip }> {
	const [state, nonce, verifier] = [
		oauth.generateRandomState(),
		oauth.generateRandomNonce(),
		oauth.generateRandomCodeVerifier(),
	];
	const to = new URL(GOOGLE.authorization_endpoint!);
	to.search = new URLSearchParams({
		response_type: 'code',
		client_id: id,
		redirect_uri: origin + BACK,
		scope: SCOPE,
		state,
		nonce,
		code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
		code_challenge_method: 'S256',
		// or whoever has one account at Google would be in it at once, also on somebody else's machine
		prompt: 'select_account',
	}).toString();
	return { to: to.href, trip: { state, nonce, verifier } };
}

/** What they came back with, if this browser went there. Throws if not, or if they said no: see saidNo(). */
export const cameBack = ({ id }: Google, url: URL, { state }: Trip) =>
	oauth.validateAuthResponse(GOOGLE, { client_id: id }, url, state);
export const saidNo = (e: unknown) => e instanceof oauth.AuthorizationResponseError && e.error === 'access_denied';

/** Who that is: a hash, which is always the same for the same person. */
export async function personFrom(google: Google, origin: string, params: URLSearchParams, trip: Trip): Promise<string> {
	const client = { client_id: google.id };
	const patient = () => ({ signal: AbortSignal.timeout(PATIENCE * 1000) });
	const secret = oauth.ClientSecretPost(google.secret);
	const answer = await oauth.authorizationCodeGrantRequest(
		GOOGLE,
		client,
		secret,
		params,
		origin + BACK,
		trip.verifier,
		patient(),
	);
	const how = { expectedNonce: trip.nonce, requireIdToken: true };
	const said = await oauth.processAuthorizationCodeResponse(GOOGLE, client, answer, how);
	// it came straight from Google, so this is one lock more than there has to be
	await oauth.validateApplicationLevelSignature(GOOGLE, answer, patient());
	const { sub } = oauth.getValidatedIdTokenClaims(said)!;
	// No secret in it: if that were ever another one, nobody could get into their account again
	return createHash('sha256').update(`google ${sub}`).digest('hex').slice(0, 32);
}
