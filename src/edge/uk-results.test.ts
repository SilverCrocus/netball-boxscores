// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import snapshot from '../../data/results/nsl-2027.json';
import { canSchedule, isResult, type Directory } from '../lib/sport/data';
import { planQuestion } from '../lib/sport/questions';
import type { Backend } from './runtime';
import { attachSuperLeague, drawSource, type UKGame } from './super-league';
import { articleBody } from './uk-source';
import { ukResults } from './uk-results';

const draw = snapshot as UKGame[];
const start = Date.parse(draw[0].start);
const min = 60000;
function article(score = '60-52', year = 2027, path = new URL(drawSource).pathname) {
  const data = {
    '@type': 'NewsArticle',
    headline: 'Netball Super League ' + year,
    mainEntityOfPage: { url: path },
    articleBody:
      '<h3>Round One</h3><ul><li><strong>Friday, March 5:</strong> AO Thunder ' +
      score +
      ' Loughborough Lightning</li></ul>',
  };
  return '<script type="application/ld+json">' + JSON.stringify(data) + '</script>';
}

function fixture() {
  let cache: string | undefined;
  const queue: Promise<unknown>[] = [];
  const get = vi.fn(async () => (cache ? JSON.parse(cache) : null));
  const put = vi.fn(async (_key: string, payload: string) => {
    cache = payload;
  });
  const api = {
    env: { PUBLIC_MATCHES: { get, put } },
    ctx: { waitUntil: (job: Promise<unknown>) => queue.push(job) },
  } as unknown as Backend;
  const fetcher = vi.fn(async () => new Response(article()));
  vi.stubGlobal('fetch', fetcher);
  const request = async (after: number, games = draw) => {
    const answers = await ukResults(api, games, start + after * min);
    await Promise.all(queue.splice(0));
    return answers;
  };
  return { fetcher, get, put, request };
}
const directory = (games: UKGame[], now: number) => {
  const d: Directory = { editions: [], entries: [], teams: [], matches: [], players: [], standings: [] };
  attachSuperLeague(d, games, now);
  return { d, opener: d.matches.find((m) => m.id === 'nsl-2027-aot-lbl')! };
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe('Request-driven UK scores', () => {
  it('only reads the correct article and published season', () => {
    expect(articleBody(article(), drawSource, 2027)).toContain('60-52');
    expect(() => articleBody(article('60-52', 2026), drawSource, 2027)).toThrow();
    expect(() => articleBody(article('60-52', 2027, '/other'), drawSource, 2027)).toThrow();
    expect(() => articleBody('<main>not an article</main>', drawSource, 2027)).toThrow();
  });
  it('does no pre-season fetch and never calls a match live solely from its start time', async () => {
    const { request, fetcher, get } = fixture();
    await request(-1);
    const { d, opener } = directory(await request(89), start + 89 * min);
    expect(get).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
    expect(opener.status).toBe('AWAITING_RESULT');
    expect(canSchedule(opener)).toBe(false);
    expect(opener.hs).toBeNull();
    expect(planQuestion('AO Thunder results', d, d.editions[0])).toMatchObject({
      type: 'games',
      subtitle: expect.stringContaining('pending'),
    });
  });
  it('publishes only the exact reported score on the next visit and leaves the archive unchanged', async () => {
    const { request, fetcher, put } = fixture();
    expect((await request(120))[0].result).toBeUndefined();
    const games = await request(123);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(
      drawSource,
      expect.objectContaining({ redirect: 'error' }),
    );
    expect(put).toHaveBeenCalledTimes(1);
    expect(draw[0].result).toBeUndefined();
    expect(games.filter((g) => g.result)).toHaveLength(1);
    const { d, opener } = directory(games, start + 123 * min);
    expect(opener).toMatchObject({
      status: 'COMPLETED',
      quality: 'UNOFFICIAL_FINAL',
      hs: 60,
      aws: 52,
      source: drawSource,
      caps: { FINAL_SCORE: 'PROVISIONAL' },
    });
    expect(d.standings).toEqual([]);
    expect(isResult(opener)).toBe(false);
    expect(planQuestion('AO Thunder results', d, d.editions[0])).toMatchObject({
      type: 'games',
      title: 'AO Thunder 60–52 Loughborough Lightning',
      subtitle: expect.stringContaining('Provisional'),
    });
    expect(
      (await request(124, [{ ...draw[0], start: '2027-03-04T19:00:00Z' }, ...draw.slice(1)]))[0].result,
    ).toBeUndefined();
  });
  it('backs off on a rate limit, preserves prior results and holds a conflicting score for review', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { request, fetcher } = fixture();
    await request(120);
    fetcher.mockResolvedValueOnce(new Response(null, { status: 429 }));
    await request(138);
    expect((await request(139))[0].result?.home).toBe(60);
    expect(fetcher).toHaveBeenCalledTimes(2);
    fetcher.mockResolvedValueOnce(new Response(article('62-52')));
    await request(155);
    expect((await request(156))[0].result).toBeUndefined();
    await request(180);
    expect((await request(181))[0].result).toBeUndefined();
    const reviewed = { home: 62, away: 52, source: drawSource };
    expect((await request(182, [{ ...draw[0], result: reviewed }, ...draw.slice(1)]))[0].result).toEqual(
      reviewed,
    );
  });
  it('stops making requests after the reporting window and during a storage outage', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { request, get, fetcher } = fixture();
    await request(365 * 1440);
    get.mockRejectedValueOnce(new Error('KV outage'));
    await request(120);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
