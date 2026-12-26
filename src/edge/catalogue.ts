import type { Directory } from '../lib/sport/data';
import type { Backend } from './runtime';

// Always evaluate the database's publication and coverage policy in the
// current statement, including on cache hits. Only skip sending the same JSON
// across Hyperdrive. No time-based grace period for unpublished content.
export const catalogueQuery = `
  with published as materialized (select centrepass_web.directory() as d),
  revision as materialized (select encode(sha256(convert_to(d::text,'UTF8')), 'hex') as tag from published)
  select json_build_object('tag',tag,'directory',case when tag is distinct from $1::text then d end) as result
  from published cross join revision`;

export type Catalogue = { tag: string; directory: Directory | null };
export type CatalogueState = 'changed' | 'unchanged' | 'uncached';

export async function catalogue(api: Backend, cacheStorage: CacheStorage | undefined = globalThis.caches) {
  const key = new Request(new URL('/_centrepass/editions/' + api.env.RELEASE, api.url.origin));
  const cache = await cacheStorage?.open('published-directory-v1').catch(() => undefined);
  const entry = await cache?.match(key).catch(() => undefined);
  // Parse and check the cached object on the server. Never accept a version
  // supplied by a request. Responses containing account data use a separate path.
  const previous = entry && ((await entry.json().catch(() => undefined)) as Catalogue | undefined);
  const tag = previous?.directory && previous.tag ? previous.tag : null;
  const { tag: version, directory } = await api.query<Catalogue>(catalogueQuery, [tag]);
  if (directory) {
    if (cache)
      api.ctx.waitUntil(
        cache
          .put(
            key,
            Response.json(
              { tag: version, directory },
              {
                headers: { 'Cache-Control': 'public, max-age=86400' },
              },
            ),
          )
          .catch(() => console.warn('Catalogue cache write unavailable')),
      );
    return { directory, tag: version, state: cache ? ('changed' as const) : ('uncached' as const) };
  }
  if (!previous?.directory || !tag || version !== tag) throw new Error('Unavailable publication revision');
  return { directory: previous.directory, tag: version, state: 'unchanged' as const };
}
