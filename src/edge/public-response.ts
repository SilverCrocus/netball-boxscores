import { catalogueQuery, type Catalogue } from './catalogue';
import type { Sports } from './store';

const pages = new Set([
  '/',
  '/matches',
  '/live',
  '/standings',
  '/bracket',
  '/teams',
  '/players',
  '/rankings',
  '/records',
  '/explore',
  '/about',
  '/compare/players',
  '/competitions',
]);
const revisionHeader = 'X-Publication-Tag';
const expiryHeader = 'X-Publication-Until';

function cacheKey(api: Sports) {
  const { request, url, env } = api;
  if (
    !['GET', 'HEAD'].includes(request.method) ||
    url.protocol !== 'https:' ||
    (url.hostname !== 'www.centrepass.io' && !url.hostname.endsWith('.workers.dev')) ||
    request.headers.has('Cookie') ||
    request.headers.has('Authorization') ||
    !/^[a-f0-9]{40}$/.test(env.RELEASE)
  )
    return;
  const page = pages.has(url.pathname) && !url.search;
  const lines =
    url.pathname === '/api/lines' && /^\?edition=[a-z0-9-]{1,45}(?:&history=(?:all|series))?$/.test(url.search);
  if (!page && !lines) return;
  return new Request(url.origin + '/_centrepass/site/' + env.RELEASE + url.pathname + url.search);
}

// The named cache is private to the Worker. It never handles user pages,
// unknown query strings, search or model responses. An unchanged release and
// a new, matching database snapshot are both required before streaming a hit.
export async function publicResponse(
  api: Sports,
  render: () => Promise<Response>,
  storage: CacheStorage | undefined = globalThis.caches,
) {
  const key = cacheKey(api);
  if (!key || !storage) return render();
  const cache = await storage.open('site-pages-v1').catch(() => undefined);
  if (!cache) return render();
  const cached = await cache.match(key).catch(() => undefined);
  const tag = cached?.headers.get(revisionHeader);
  if (cached && tag && Number(cached.headers.get(expiryHeader)) > Date.now()) {
    const t = Date.now();
    const current = await api.query<Catalogue>(catalogueQuery, [tag]);
    if (!current.directory) {
      if (current.tag !== tag) throw Error('Directory revision mismatch');
      api.catalogueState = 'unchanged';
      api.catalogueMs = Date.now() - t;
      api.renderState = 'hit';
      return new Response(cached.body, {
        headers: {
          'Content-Type': cached.headers.get('Content-Type')!,
          'Cache-Control': api.url.pathname === '/api/lines' ? 'no-store' : 'private,no-cache',
        },
      });
    }
    api.prime({ directory: current.directory, tag: current.tag });
  }
  const response = await render();
  const remaining = Math.floor((api.reusableUntil - Date.now()) / 1000);
  if (response.status === 200 && api.catalogueTag && remaining > 0 && !response.headers.has('Set-Cookie')) {
    const copy = response.clone();
    const entry = new Response(copy.body, {
      headers: {
        [revisionHeader]: api.catalogueTag,
        [expiryHeader]: String(api.reusableUntil),
        'Cache-Control': 'public,max-age=' + remaining,
        'Content-Type': copy.headers.get('Content-Type')!,
      },
    });
    api.renderState = 'miss';
    api.ctx.waitUntil(cache.put(key, entry).catch(() => console.warn('Page cache write unavailable')));
  }
  return response;
}
