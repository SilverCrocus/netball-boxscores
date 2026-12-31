// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { publicResponse } from './public-response';
import { Sports } from './store';
import type { Bindings } from './runtime';
import type { Directory } from '../lib/sport/data';

const origin = 'https://www.centrepass.io';
function fixture() {
  const entries = new Map<string, Response>();
  const storage = {
    open: async () => ({
      match: async (r: Request) => entries.get(r.url)?.clone(),
      put: async (r: Request, s: Response) => entries.set(r.url, s),
    }),
  } as unknown as CacheStorage;
  const catalogue = (name: string): Directory => ({
    teams: [{ id: 'club', name, aliases: [], slug: 'club', abbreviation: 'C' }],
    editions: [],
    matches: [],
    players: [],
    entries: [],
    standings: [],
  });
  let version = 'a',
    requests = 0,
    renders = 0;
  const query = vi.fn(async (_sql: string, args: unknown[]) => {
    requests++;
    if (version === 'offline') throw Error('Database offline');
    return { tag: version, directory: version === args[0] ? null : catalogue(version) };
  });
  const serve = async (path = '/', options: RequestInit = {}, duration = 60000, release = 'c'.repeat(40)) => {
    const pending: Promise<unknown>[] = [];
    const api = new Sports(new Request(origin + path, options), { RELEASE: release } as Bindings, {
      waitUntil(p) {
        pending.push(p);
      },
    });
    api.query = query as unknown as Sports['query'];
    const response = await publicResponse(
      api,
      async () => {
        renders++;
        const changed = api.renderState === undefined && query.mock.calls.at(-1)?.[1][0] !== version;
        api.catalogueTag = version;
        api.reusableUntil = Date.now() + duration;
        // For a changed publication, read the already-fetched replacement.
        const value = changed && version === 'b' ? (await api.data()).teams[0].name : version;
        return new Response(value, {
          headers: { 'Content-Type': 'text/html', 'Cache-Control': 'private,no-cache' },
        });
      },
      storage,
    );
    await Promise.all(pending);
    return { response, state: api.renderState };
  };
  return {
    entries,
    serve,
    change: (v: string) => {
      version = v;
    },
    count: () => ({ renders, requests }),
  };
}
describe('Anonymous response reuse', () => {
  it('revalidates each hit, reflects withdrawal immediately and refuses a database outage', async () => {
    const f = fixture();
    expect((await f.serve()).state).toBe('miss');
    const hit = await f.serve();
    expect(hit.state).toBe('hit');
    expect(await hit.response.text()).toBe('a');
    expect(hit.response.headers.get('Cache-Control')).toBe('private,no-cache');
    expect(hit.response.headers.has('X-Publication-Tag')).toBe(false);
    f.change('b');
    expect(await (await f.serve()).response.text()).toBe('b');
    expect(f.count()).toEqual({ requests: 2, renders: 2 });
    f.change('offline');
    await expect(f.serve()).rejects.toThrow('Database offline');
  });
  it('bypasses private contexts, unsafe methods and user-controlled query strings', async () => {
    const f = fixture();
    for (const path of [
      '/settings',
      '/auth/signup',
      '/api/auth/session',
      '/api/stats/query',
      '/explore?q=x',
      '/records?team=club',
      '/api/lines?edition=a&x=y',
      '/api/search',
      '/api/directory',
      '/api/matches/id/report',
    ]) {
      expect((await f.serve(path)).state).toBeUndefined();
    }
    for (const headers of [
      new Headers({ Cookie: 'name=value' }),
      new Headers({ Authorization: 'Bearer example' }),
    ])
      expect((await f.serve('/', { headers })).state).toBeUndefined();
    await f.serve('/', { method: 'POST' });
    await f.serve('/', {}, 0);
    expect(f.entries.size).toBe(0);
  });
  it('isolates unique versions, pages, season lines and history scope', async () => {
    const f = fixture();
    const keys = [
      '/',
      '/matches',
      '/api/lines?edition=abc',
      '/api/lines?edition=abc&history=series',
      '/api/lines?edition=def',
    ];
    for (const path of keys) await f.serve(path);
    expect((await f.serve('/', {}, 10000, 'd'.repeat(40))).state).toBe('miss');
    expect(f.entries.size).toBe(6);
    const lines = await f.serve('/api/lines?edition=abc');
    expect(lines.state).toBe('hit');
    expect(lines.response.headers.get('Cache-Control')).toBe('no-store');
  });
});
