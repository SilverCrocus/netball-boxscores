import type { Backend } from './runtime';

const encoder = new TextEncoder();
function toHex(buffer: Uint8Array) {
  return Array.from(buffer, (n) => n.toString(16).padStart(2, '0')).join('');
}
export async function handle(token: string) {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token))));
}

export function newSessionToken() {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

type CookieName = 'session' | 'google';

function prefix(api: Backend) {
  return api.url.protocol === 'https:' ? '__Host-cp_' : 'cp_local_';
}

export function readCookie(api: Backend, name: CookieName) {
  const key = prefix(api) + name + '=';
  return api.request.headers
    .get('Cookie')
    ?.split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(key))
    ?.slice(key.length);
}

export function setCookie(api: Backend, name: CookieName, value: string, lifetime: number) {
  const secure = api.url.protocol === 'https:' ? '; Secure' : '';
  return `${prefix(api)}${name}=${value}; Path=/; Max-Age=${value ? lifetime : 0}; HttpOnly; SameSite=Lax${secure}`;
}

export function sessionCookie(api: Backend, token: string) {
  return setCookie(api, 'session', token, 30 * 24 * 60 * 60);
}
