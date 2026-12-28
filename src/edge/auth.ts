import { normalizeEmail } from '../lib/email';
import { canSchedule } from '../lib/sport/data';
import type { Account } from '../lib/sport/data';
import { HttpError, json, requireMethod } from './runtime';
import type { Sports } from './store';

const encoder = new TextEncoder();
function toHex(buffer: Uint8Array) {
  return Array.from(buffer, (n) => n.toString(16).padStart(2, '0')).join('');
}
async function handle(token: string) {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token))));
}

type Action = 'teams' | 'favorites' | 'reminders';
const actions: Action[] = ['teams', 'favorites', 'reminders'];
export async function accountRoute(api: Sports): Promise<Response> {
  const path = api.url.pathname;
  const method = api.request.method;
  const secure = api.url.protocol === 'https:';
  const cookieName = secure ? '__Host-cp_session' : 'cp_local_session';
  const cookie = (value: string) => ({
    'Set-Cookie':
      cookieName +
      '=' +
      value +
      '; Path=/; Max-Age=' +
      (value ? 2592000 : 0) +
      '; HttpOnly; SameSite=Lax' +
      (secure ? '; Secure' : ''),
  });
  if (method !== 'GET') api.assertOrigin();
  if (path === '/api/auth/signup' || path === '/api/auth/signin') {
    requireMethod(api.request, 'POST');
    await api.throttle('AUTH_LIMIT', 'auth');
    const body = await api.body();
    const email = typeof body.email === 'string' ? normalizeEmail(body.email) : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /\p{Cc}/u.test(email)) {
      throw new HttpError(400, 'Enter a valid email address.');
    }
    // Older accounts were created with bcryptjs and a 128-character form limit.
    if (!password || password.length > 128 || password.includes('\0'))
      throw new HttpError(400, 'Enter a valid password.');
    if (path.endsWith('signup') && ([...password].length < 8 || encoder.encode(password).length > 72)) {
      throw new HttpError(400, 'Use at least eight characters and no more than 72 bytes for your password.');
    }
    if (path.endsWith('signup')) {
      if (name.length > 100 || /\p{Cc}/u.test(name))
        throw new HttpError(400, 'Enter a name of up to 100 characters.');
      await api.query('select centrepass_web.register($1,$2,$3) as result', [email, name, password]);
      // Identical response for an address already on file.
      return json({ success: true }, 201);
    }
    const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
    const authenticated = await api.query<boolean>('select centrepass_web.login($1,$2,$3) as result', [
      email,
      password,
      await handle(token),
    ]);
    if (!authenticated) throw new HttpError(401, 'Check your email address and password and try again.');
    return json({ success: true }, 200, cookie(token));
  }
  const current = api.request.headers
    .get('Cookie')
    ?.split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(cookieName + '='))
    ?.slice(cookieName.length + 1);
  const digest = current && /^[\da-f]{64}$/.test(current) ? await handle(current) : null;
  if (path === '/api/auth/signout') {
    requireMethod(api.request, 'POST');
    if (digest) await api.query("select centrepass_web.account($1,'logout') as result", [digest]);
    return json({ success: true }, 200, cookie(''));
  }
  const action = path.startsWith('/api/user/') ? (path.slice(10) as Action) : undefined;
  if (!actions.includes(action!) && path !== '/api/user/home' && path !== '/api/auth/session') {
    throw new HttpError(404, 'Page unavailable.');
  }
  requireMethod(api.request, ...(actions.includes(action!) ? ['GET', 'POST', 'DELETE'] : ['GET']));
  const unauthenticated = () => {
    if (path === '/api/auth/session') return json({ user: null }, 200, current ? cookie('') : {});
    throw new HttpError(401, 'Sign in to save favourites.');
  };
  if (!digest) return unauthenticated();
  let preference: string | null = null;
  if (action && method !== 'GET') {
    await api.throttle('QUERY_LIMIT', 'preferences');
    const body = await api.body();
    const key = action === 'teams' ? 'teamId' : 'matchId';
    const id = body[key];
    if (typeof id !== 'string' || !/^[\w-]{1,110}$/.test(id)) throw new HttpError(400, 'Missing selection.');
    if (method === 'POST') {
      const d = await api.data();
      const available =
        action === 'teams'
          ? d.teams.some((t) => t.id === id)
          : d.matches.some(
              (m) =>
                m.id === id &&
                (action !== 'reminders' || (canSchedule(m) && Date.parse(m.start) > Date.now())),
            );
      if (!available) throw new HttpError(404, 'That selection is no longer available.');
    }
    preference = id;
  }
  const user = await api.query<Account | null>('select centrepass_web.account($1,$2,$3,$4) as result', [
    digest,
    preference ? action : 'read',
    preference,
    method === 'POST',
  ]);
  if (!user) return unauthenticated();
  if (path === '/api/auth/session' || method !== 'GET') return json({ user });
  const d = await api.data();
  if (action === 'teams')
    return json(d.teams.filter((t) => user.teams.includes(t.id)).map((team) => ({ teamId: team.id, team })));
  if (action === 'reminders' || action === 'favorites') {
    return json(
      d.matches.filter((m) => user[action].includes(m.id)).map((match) => ({ matchId: match.id, match })),
    );
  }
  return json(
    d.teams
      .filter((t) => user.teams.includes(t.id))
      .map((team) => {
        const games = d.matches.filter((m) => m.home === team.id || m.away === team.id);
        return {
          team,
          latest: games.find((m) => m.status === 'COMPLETED'),
          next: games.filter((m) => m.status === 'SCHEDULED').at(-1),
        };
      }),
  );
}
