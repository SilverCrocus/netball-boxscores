// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProviderData, ProviderMatch, ReportIndex } from '../lib/sport/provider';
import { readReport } from '../lib/sport/provider';
import { catalogue } from './catalogue';
import type { Backend, MatchCache } from './runtime';
import { SeasonReports } from './season';

const scheduled: ProviderMatch = {
  id: 111,
  feed: 11,
  home: 801,
  away: 804,
  start: '2027-03-20T08:00:00Z',
  venue: 'Arena',
  round: 1,
  final: null,
  hs: null,
  aws: null,
  status: 'SCHEDULED',
  clock: null,
  period: null,
};
const now = Date.parse(scheduled.start) + 9000000;
const finished: ProviderMatch = { ...scheduled, status: 'COMPLETED', hs: 2, aws: 1 };
const pack: ReportIndex = {
  series: 'league',
  kind: 'LEAGUE',
  source: '',
  year: 2027,
  name: 'Competition',
  feeds: [11],
  games: Array.from({ length: 12 }, (_, i) => ({ ...scheduled, id: 111 + i })),
  athletes: [],
};
function matchData(id = 111) {
  const squads = [801, 804];
  const phases = [1, 2, 3, 4];
  const points = (s: number) => (s === 801 ? 2 : 1);
  const stats = (s: number, q = 1) => ({
    squadId: s,
    goalAttempts: Number(q === 1),
    goals: Number(q === 1),
    goal2: Number(q === 1 && s === 801),
    attempt2: Number(q === 1 && s === 801),
    points: q === 1 ? points(s) : 0,
  });
  const player = (s: number, q = 1) => ({
    ...stats(s, q),
    playerId: s + 10,
    minutesPlayed: 15,
    startingPositionCode: 'GS',
  });
  return {
    matchStats: {
      matchInfo: { matchId: id, homeSquadId: 801, awaySquadId: 804, matchStatus: 'complete' },
      periodInfo: { qtr: phases.map((period) => ({ period, periodSeconds: 900 })) },
      playerInfo: {
        player: squads.map((s) => ({ playerId: s + 10, firstname: 'Test', surname: 'Player ' + s })),
      },
      teamStats: { team: squads.map((s) => stats(s)) },
      playerStats: { player: squads.map((s) => player(s)) },
      teamPeriodStats: {
        team: phases.flatMap((period) => squads.map((s) => ({ ...stats(s, period), period }))),
      },
      playerPeriodStats: {
        player: phases.flatMap((period) => squads.map((s) => ({ ...player(s, period), period }))),
      },
      scoreFlow: {
        score: squads.map((s) => ({
          period: 1,
          periodSeconds: 760,
          squadId: s,
          playerId: s + 10,
          scorepoints: points(s),
          scoreName: s === 801 ? '2pt Goal' : 'goal',
          positionCode: 1,
          distanceCode: 2,
        })),
      },
    },
  } as unknown as ProviderData;
}
function harness() {
  const kv = new Map<string, string>();
  const jobs: Promise<unknown>[] = [];
  const values = (key: string): unknown => JSON.parse(kv.get(key) ?? 'null');
  const PUBLIC_MATCHES = {
    get: async (key: string | string[]) =>
      Array.isArray(key) ? new Map(key.map((k) => [k, values(k)])) : values(key),
    put: async (key: string, value: string) => {
      kv.set(key, value);
    },
  } as MatchCache;
  const api = {
    env: { PUBLIC_MATCHES, RELEASE: 'test' },
    url: new URL('https://www.centrepass.io/'),
    ctx: { waitUntil: (p: Promise<unknown>) => jobs.push(p) },
  } as unknown as Backend;
  const source = { available: true, status: 'complete', score: 2, calls: 0 };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (!source.available) return new Response(null, { status: 503 });
      if (url.endsWith('/fixture.json')) {
        const match = pack.games.map((g) => ({
          matchId: g.id,
          homeSquadId: g.home,
          awaySquadId: g.away,
          matchStatus: source.status,
          homeSquadScore: source.score,
          awaySquadScore: 1,
          roundNumber: 1,
          utcStartTime: g.start,
          venueName: g.venue,
        }));
        return Response.json({ fixture: { match } });
      }
      source.calls++;
      return Response.json(matchData(Number(url.split('/').at(-1)?.split('.')[0])));
    }),
  );
  return {
    kv,
    api,
    source,
    async finish() {
      await Promise.all(jobs.splice(0));
    },
  };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe('Published catalogue', () => {
  it('rechecks visibility even on a cache hit and fails closed on an outage', async () => {
    const { api, finish } = harness();
    let value: Response | undefined;
    const cache = {
      match: async () => value?.clone(),
      put: async (_k: Request, v: Response) => {
        value = v;
      },
    };
    const storage = { open: async () => cache } as unknown as CacheStorage;
    const query = vi
      .fn()
      .mockResolvedValueOnce({ tag: 'a', directory: { teams: [{ name: 'A' }] } })
      .mockResolvedValueOnce({ tag: 'a', directory: null })
      .mockResolvedValueOnce({ tag: 'b', directory: { teams: [] } })
      .mockRejectedValueOnce(new Error('Database offline'));
    api.query = query;
    const first = await catalogue(api, storage);
    await finish();
    first.directory.teams.splice(0);
    expect((await catalogue(api, storage)).directory.teams).toHaveLength(1);
    expect(query.mock.calls[1][1]).toEqual(['a']);
    expect((await catalogue(api, storage)).directory.teams).toHaveLength(0);
    await expect(catalogue(api, storage)).rejects.toThrow('Database offline');
    expect(query).toHaveBeenCalledTimes(4);
  });
});
describe('Draw and report refresh', () => {
  it('keeps all rounds searchable across requests and on provider failure', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, finish, source, kv } = harness();
    const first = new SeasonReports(api, now);
    await first.refresh([pack]);
    await finish();
    expect(first.facts.size).toBe(6);
    const second = new SeasonReports(api, now + 60_000);
    await second.refresh([pack]);
    await finish();
    expect(second.facts.size).toBe(12);
    expect(source.calls).toBe(12);
    expect(kv.size).toBe(13);
    source.available = false;
    const offline = new SeasonReports(api, now + 120_000);
    const [draw] = await offline.refresh([pack]);
    expect(draw.games.every((g) => g.status === 'COMPLETED')).toBe(true);
    expect(offline.facts.size).toBe(12);
    expect((await offline.timelines([...offline.facts.keys()])).size).toBe(12);
    expect(pack.games.every((g) => g.status === 'SCHEDULED')).toBe(true);
    expect(pack.athletes).toEqual([]);
    expect(draw.athletes).toHaveLength(2);
  });
  it('does not persist live reports and drops data on conflicting scores or a cancellation', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api, finish, source, kv } = harness();
    const current = { ...pack, games: [scheduled] };
    const refresh = async () => {
      const r = new SeasonReports(api, now);
      await r.refresh([current]);
      await finish();
      return r;
    };
    source.status = 'playing';
    expect((await refresh()).facts.size).toBe(1);
    expect(kv.size).toBe(0);
    source.status = 'complete';
    expect((await refresh()).facts.size).toBe(1);
    expect(kv.size).toBe(2);
    source.score = 3;
    expect((await refresh()).facts.size).toBe(0);
    source.status = 'cancelled';
    expect((await refresh()).facts.size).toBe(0);
  });
  it('leaves linked publications and future draws untouched', async () => {
    const { api } = harness();
    await new SeasonReports(api, now).refresh([{ ...pack, linked: true }]);
    await new SeasonReports(api, now - 30 * 86400000).refresh([pack]);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('checks identity, individual shots, points, and period bounds before publishing', () => {
    expect(readReport(finished, matchData()).timeline.quarters[0]).toEqual([1, 2, 1]);
    expect(() => readReport(finished, matchData(112))).toThrow('Wrong report');
    const changed = matchData();
    changed.matchStats.playerStats.player[1].goalAttempts = 2;
    expect(() => readReport(finished, changed)).toThrow(/Player shot/);
    const period = matchData();
    period.matchStats.scoreFlow.score[0].periodSeconds = 1000;
    expect(() => readReport(finished, period)).toThrow(/shot/);
    const partial = matchData();
    partial.matchStats.teamPeriodStats!.team[0].points = 1;
    expect(() => readReport(finished, partial)).toThrow(/Period points/);
  });
});
