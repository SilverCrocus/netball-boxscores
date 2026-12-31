import * as oauth from 'oauth4webapi';
import { normalizeEmail } from '../lib/email';
import { canonical } from '../lib/sport/data';
import { afterLogin } from '../lib/sport/routes';
import { type Backend, HttpError, json, requireMethod } from './runtime';
import { handle, newSessionToken, readCookie, sessionCookie, setCookie } from './session';

const google = {
  issuer: 'https://accounts.google.com',
  authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_endpoint: 'https://oauth2.googleapis.com/token',
  jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
};
const lifetime = 600;

export function googleEnabled({ env, url }: Pick<Backend, 'env' | 'url'>) {
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  return (
    (url.origin === canonical || local) &&
    !!env.GOOGLE_CLIENT_ID?.trim() &&
    !!env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

async function start(api: Backend, digest: string | null, clientId: string, redirectUri: string) {
  requireMethod(api.request, 'POST');
  await api.throttle('AUTH_LIMIT', 'auth');
  const body = await api.body();
  const connect = body.connect === true;
  if (connect && !digest) throw new HttpError(401, 'Please sign in first.');
  const next = afterLogin(typeof body.next === 'string' ? body.next : null);
  const verifier = oauth.generateRandomCodeVerifier();
  const state = oauth.generateRandomState();
  const nonce = oauth.generateRandomNonce();
  // Keep the return path and PKCE verifier on this host, out of the Google URL.
  const flow = new URLSearchParams({
    state,
    nonce,
    verifier,
    expires: String(Date.now() + lifetime * 1000),
    next: encodeURIComponent(next).length <= 2000 ? next : '/settings',
    link: connect && digest ? digest : '',
  });
  const url = new URL(google.authorization_endpoint);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email',
    prompt: 'select_account',
    state,
    nonce,
    code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
    code_challenge_method: 'S256',
  }).toString();
  return json({ url: url.href }, 200, { 'Set-Cookie': setCookie(api, 'google', flow.toString(), lifetime) });
}

export async function googleRoute(api: Backend, digest: string | null) {
  if (!googleEnabled(api)) throw new HttpError(404, 'Google sign-in is unavailable.');
  const client = { client_id: api.env.GOOGLE_CLIENT_ID!.trim(), id_token_signed_response_alg: 'RS256' };
  const redirectUri = api.url.origin + '/api/auth/callback/google';
  if (api.url.pathname === '/api/auth/google') return start(api, digest, client.client_id, redirectUri);

  requireMethod(api.request, 'GET');
  const flow = new URLSearchParams(readCookie(api, 'google'));
  const next = afterLogin(flow.get('next'));
  const link = flow.get('link');
  const headers = new Headers({ 'Cache-Control': 'no-store', 'Set-Cookie': setCookie(api, 'google', '', 0) });
  function redirect(path: string) {
    headers.set('Location', path);
    return new Response(null, { status: 303, headers });
  }
  function failure(reason: string) {
    const params = new URLSearchParams({ google: reason });
    if (!link && next !== '/settings') params.set('next', next);
    return redirect((link ? '/settings?' : '/auth/signin?') + params);
  }

  const state = flow.get('state');
  const nonce = flow.get('nonce');
  const verifier = flow.get('verifier');
  if (
    !state ||
    !nonce ||
    !verifier ||
    !(Number(flow.get('expires')) > Date.now()) ||
    (link && link !== digest)
  )
    return failure('expired');

  try {
    const params = oauth.validateAuthResponse(google, client, api.url, state);
    await api.throttle('AUTH_LIMIT', 'google-callback');
    const response = await oauth.authorizationCodeGrantRequest(
      google,
      client,
      oauth.ClientSecretPost(api.env.GOOGLE_CLIENT_SECRET!.trim()),
      params,
      redirectUri,
      verifier,
      { signal: AbortSignal.timeout(8000) },
    );
    const tokens = await oauth.processAuthorizationCodeResponse(google, client, response, {
      expectedNonce: nonce,
      requireIdToken: true,
    });
    await oauth.validateApplicationLevelSignature(google, response, { signal: AbortSignal.timeout(5000) });
    const claims = oauth.getValidatedIdTokenClaims(tokens);
    if (
      !claims ||
      typeof claims.sub !== 'string' ||
      !/^[!-~]{1,255}$/.test(claims.sub) ||
      typeof claims.email !== 'string' ||
      (claims.email_verified !== true && claims.email_verified !== 'true') ||
      (claims.azp !== undefined && claims.azp !== client.client_id)
    )
      return failure('failed');
    const email = normalizeEmail(claims.email);
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /\p{Cc}/u.test(email))
      return failure('failed');

    const token = newSessionToken();
    const ok = await api.query<boolean>('select centrepass_web.google_login($1,$2,$3,$4) as result', [
      claims.sub,
      email,
      link || (await handle(token)),
      Boolean(link),
    ]);
    if (!ok) return failure(link ? 'mismatch' : 'existing');
    if (link) return redirect('/settings');
    headers.append('Set-Cookie', sessionCookie(api, token));
    return redirect(next);
  } catch (error) {
    if (error instanceof oauth.AuthorizationResponseError && error.error === 'access_denied')
      return failure('cancelled');
    if (error instanceof HttpError && error.status === 429) return failure('limited');
    // Never log Google's response, tokens, authorization code or callback URL.
    return failure('failed');
  }
}
