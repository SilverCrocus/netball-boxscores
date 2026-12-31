// @vitest-environment node
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountRoute } from './auth';
import { googleEnabled } from './google';
import type { Bindings } from './runtime';
import { Sports } from './store';

const origin = 'https://www.centrepass.io';
const callback = '/api/auth/callback/google';
const limiter = { limit: async () => ({ success: true }) };
const env = {
  GOOGLE_CLIENT_ID: 'local-web.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'local-test-only',
  AUTH_LIMIT: limiter,
  QUERY_LIMIT: limiter,
  AI_LIMIT: limiter,
  ASSETS: { fetch: vi.fn() },
  DB: { connectionString: '' },
  RELEASE: 'test',
} satisfies Bindings;
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const query = vi.fn();
const session = '__Host-cp_session=' + 'a'.repeat(64);

function api(path: string, cookie = '', body?: object, url = origin) {
  const request = new Request(url + path, {
    method: body ? 'POST' : 'GET',
    headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const backend = new Sports(request, env, { waitUntil: vi.fn() });
  backend.query = query;
  return backend;
}

async function start(next = '/matches?edition=ssn#final', connect = false) {
  const response = await accountRoute(api('/api/auth/google', connect ? session : '', { next, connect }));
  const cookie = response.headers.get('Set-Cookie')!.split(';')[0];
  const { url } = await response.json();
  const params = new URL(url).searchParams;
  const path = callback + '?code=test-code&state=' + params.get('state');
  return { url, params, cookie, path, response };
}

// Use the real token checks, replacing only the two external Google endpoints.
function mockGoogle(nonce: string | null, overrides: Record<string, unknown> = {}, badSignature = false) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: 'https://accounts.google.com',
    aud: env.GOOGLE_CLIENT_ID,
    nonce,
    exp: now + 300,
    iat: now,
    sub: 'google-id',
    email_verified: true,
    email: 'Fan@Example.test',
    ...overrides,
  };
  const encoded = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const data = encoded({ alg: 'RS256', kid: 'test' }) + '.' + encoded(claims);
  const signature = sign('RSA-SHA256', Buffer.from(data), privateKey);
  if (badSignature) signature[0] ^= 1;
  const remote = vi.fn(async (url: string, init: RequestInit) => {
    if (url === 'https://www.googleapis.com/oauth2/v3/certs')
      return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test' }] });
    if (url !== 'https://oauth2.googleapis.com/token' || init.method !== 'POST')
      throw Error('Unexpected URL');
    return Response.json({
      access_token: 'temporary',
      token_type: 'Bearer',
      id_token: data + '.' + signature.toString('base64url'),
    });
  });
  vi.stubGlobal('fetch', remote);
  return remote;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  query.mockReset();
});

describe('Google sign-in on the Worker', () => {
  it('requires both credentials, an approved host and a same-origin POST', async () => {
    const local = api('/', '', undefined, 'http://127.0.0.1:4174');
    expect(googleEnabled(local)).toBe(true);
    expect(googleEnabled(api('/', '', undefined, 'https://preview.example'))).toBe(false);
    expect(googleEnabled({ url: local.url, env: { ...env, GOOGLE_CLIENT_SECRET: ' ' } })).toBe(false);
    await expect(accountRoute(api('/api/auth/google'))).rejects.toMatchObject({ status: 405 });
    const other = api('/api/auth/google', '', {});
    other.request.headers.set('Origin', 'https://other.example');
    await expect(accountRoute(other)).rejects.toMatchObject({ status: 403 });
    await expect(accountRoute(api('/api/auth/google', '', { connect: true }))).rejects.toMatchObject({
      status: 401,
    });
  });

  it('exchanges the code with PKCE, issues a normal session and preserves the internal destination', async () => {
    const { url, path, response, params, cookie } = await start();
    expect(response.headers.get('Set-Cookie')).toMatch(/Max-Age=600; HttpOnly; SameSite=Lax; Secure/);
    expect(cookie).toMatch(/^__Host-cp_google=/);
    expect(url).not.toContain('matches');
    expect(url).not.toContain(env.GOOGLE_CLIENT_SECRET);
    expect(params.get('scope')).toBe('openid email');
    expect(params.get('redirect_uri')).toBe(origin + callback);
    const remote = mockGoogle(params.get('nonce'));
    query.mockResolvedValue(true);
    const result = await accountRoute(api(path, cookie));
    expect(result.headers.get('Location')).toBe('/matches?edition=ssn#final');
    const body = new URLSearchParams(String(remote.mock.calls[0][1].body));
    const challenge = createHash('sha256').update(body.get('code_verifier')!).digest('base64url');
    expect(params.get('code_challenge')).toBe(challenge);
    expect(body.get('redirect_uri')).toBe(origin + callback);
    expect(body.get('client_secret')).toBe(env.GOOGLE_CLIENT_SECRET);
    expect(result.status).toBe(303);
    expect(result.headers.get('Cache-Control')).toBe('no-store');
    const [clear, issued] = result.headers.getSetCookie();
    expect(clear).toMatch(/^__Host-cp_google=; Path=\/; Max-Age=0/);
    expect(issued).toMatch(
      /^__Host-cp_session=[a-f0-9]{64}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure$/,
    );
    const digest = createHash('sha256').update(issued.split(';')[0].split('=')[1]).digest('hex');
    expect(query).toHaveBeenCalledWith(expect.stringContaining('google_login'), [
      'google-id',
      'fan@example.test',
      digest,
      false,
    ]);
  });

  it.each(['//other.test', '/settings/..//other.test', '/api/user/home', '/auth/signin'])(
    'rejects a return to %s',
    async (next) => {
      const { path, params, cookie } = await start(next);
      mockGoogle(params.get('nonce'));
      query.mockResolvedValue(true);
      const result = await accountRoute(api(path, cookie));
      expect(result.headers.get('Location')).toBe('/settings');
    },
  );

  it('handles cancellation, missing cookies, wrong state and expiry before calling Google', async () => {
    vi.useFakeTimers();
    const { path, cookie } = await start('/settings');
    const remote = vi.fn();
    vi.stubGlobal('fetch', remote);
    for (const [route, value, reason] of [
      [path.replace('code=test-code', 'error=access_denied'), cookie, 'cancelled'],
      [path, '', 'expired'],
      [path + 'wrong', cookie, 'failed'],
    ]) {
      const result = await accountRoute(api(route, value));
      expect(result.headers.get('Location')).toBe('/auth/signin?google=' + reason);
      expect(result.headers.getSetCookie()).toHaveLength(1);
    }
    vi.advanceTimersByTime(601000);
    expect((await accountRoute(api(path, cookie))).headers.get('Location')).toContain('google=expired');
    expect(remote).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    { email_verified: false },
    { email: null },
    { aud: 'other' },
    { iss: 'https://other.test' },
    { exp: 1 },
    { nonce: 'wrong' },
    { azp: 'different' },
    { badSignature: true },
  ])('rejects invalid identity claims or signatures %j', async (overrides) => {
    const { path, params, cookie } = await start('/settings');
    mockGoogle(params.get('nonce'), overrides, 'badSignature' in overrides);
    const response = await accountRoute(api(path, cookie));
    expect(response.headers.get('Location')).toBe('/auth/signin?google=failed');
    expect(query).not.toHaveBeenCalled();
  });

  it('requires an explicit connection from the same signed-in session on an email collision', async () => {
    const first = await start('/settings');
    mockGoogle(first.params.get('nonce'));
    query.mockResolvedValue(false);
    const collision = await accountRoute(api(first.path, first.cookie));
    expect(collision.headers.get('Location')).toBe('/auth/signin?google=existing');
    expect(collision.headers.getSetCookie()).toHaveLength(1);

    const { path, params, cookie } = await start('/settings', true);
    const remote = mockGoogle(params.get('nonce'));
    const changed = await accountRoute(api(path, cookie + '; __Host-cp_session=' + 'b'.repeat(64)));
    expect(changed.headers.get('Location')).toBe('/settings?google=expired');
    expect(remote).not.toHaveBeenCalled();
    query.mockResolvedValue(true);
    const connected = await accountRoute(api(path, cookie + '; ' + session));
    expect(connected.headers.get('Location')).toBe('/settings');
    expect(connected.headers.getSetCookie()).toHaveLength(1);
    expect(query.mock.lastCall?.[1]).toEqual([
      'google-id',
      'fan@example.test',
      createHash('sha256').update('a'.repeat(64)).digest('hex'),
      true,
    ]);
  });
});
