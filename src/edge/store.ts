import type { Directory, Edition, Fixture, Timeline, WireLine } from '../lib/sport/data';
import { isResult } from '../lib/sport/data';
import type { CDFixtureResponse } from '../types/champion-data';
import { fetchJsonWithinLimits } from '../lib/bounded-fetch';
import {
  fixtureFromSource,
  readReport,
  type ProviderData,
  type ProviderMatch,
  type ProviderSummary,
  type ProviderTimeline,
} from '../lib/sport/provider';
import { attachReports, publications, reportLines, timeline, markVerified } from './reports';
import { Backend, HttpError } from './runtime';

// During a published draw, refresh only from that draw's configured feeds.
// Cloudflare shares short-lived upstream reads. No scheduled job or database
// writer runs on a visitor request.
async function source<T>(feed: number, file: 'fixture' | number, seconds: number) {
  const init = {
    redirect: 'error' as const,
    cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': seconds, '400-599': 0 } },
  };
  return fetchJsonWithinLimits<T>({
    url: 'https://mc.championdata.com/data/' + feed + '/' + file + '.json',
    label: 'Netball feed',
    timeoutMs: 3500,
    maxBytes: 2_000_000,
    init,
  });
}
export class Sports extends Backend {
  private directory?: Promise<Directory>;
  private recent = new Map<number, ReturnType<typeof readReport>>();
  private async load(): Promise<Directory> {
    const data = await this.query<Directory>('select centrepass_web.directory() as result');
    const indexes = [...publications];
    const now = Date.now();
    for (const [i, pack] of indexes.entries()) {
      const active = pack.games.filter(
        (m) => m.status !== 'COMPLETED' && Date.parse(m.start) < now + 7 * 86400000,
      );
      if (pack.linked || !active.length) continue;
      const copy = { ...pack, games: [...pack.games], athletes: [...pack.athletes] };
      const matchDay = active.some((m) => Math.abs(Date.parse(m.start) - now) < 3 * 3600000);
      for (const feed of pack.feeds) {
        try {
          const { fixture } = await source<CDFixtureResponse>(feed, 'fixture', matchDay ? 15 : 1800);
          if (!Array.isArray(fixture.match)) continue;
          for (const row of fixture.match) {
            const j = copy.games.findIndex((m) => m.id === row.matchId && m.feed === feed);
            if (j < 0 || copy.games[j].status === 'COMPLETED') continue;
            const game = fixtureFromSource(feed, row, pack.kind === 'SERIES');
            if (game.home !== copy.games[j].home || game.away !== copy.games[j].away) continue;
            copy.games[j] = game;
          }
        } catch {
          console.warn('Draw refresh unavailable', feed);
        }
      }
      // Bound provider work. Release refreshed reports after each completed round.
      const current = copy.games
        .filter((m) => ['LIVE', 'COMPLETED'].includes(m.status) && active.some((a) => a.id === m.id))
        .sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
      await Promise.all(
        current.slice(0, 8).map(async (m) => {
          try {
            const answer = await this.newReport(m);
            for (const person of answer.athletes)
              if (!copy.athletes.some((a) => a[0] === person[0])) copy.athletes.push(person);
          } catch {
            console.warn('New match report unavailable', m.id);
          }
        }),
      );
      indexes[i] = copy;
    }
    const d = attachReports(data, indexes);
    for (const m of d.matches) {
      if (!m.game) continue;
      const feed = publications.find((p) => p.feeds.includes(m.feed!));
      if (!feed?.games.some((r) => r.id === m.game && r.status !== 'COMPLETED') || m.status === 'SCHEDULED')
        continue;
      m.liveSource = true;
      if (this.recent.has(m.game)) {
        markVerified(m, feed.kind === 'LEAGUE');
        m.caps.LINEUPS = 'AVAILABLE';
      } else {
        m.verified = false;
        m.caps = { FINAL_SCORE: 'AVAILABLE' };
      }
    }
    return d;
  }
  private async newReport(game: ProviderMatch) {
    if (!this.recent.has(game.id)) {
      const result = readReport(
        game,
        await source<ProviderData>(game.feed, game.id, game.status === 'LIVE' ? 15 : 3600),
      );
      this.recent.set(game.id, result);
    }
    return this.recent.get(game.id)!;
  }
  data() {
    return (this.directory ??= this.load());
  }
  async lines(e: Edition, quarter?: number): Promise<WireLine[]> {
    const d = await this.data();
    const games = d.matches.filter((m) => m.edition === e.id && isResult(m));
    if (quarter && ![1, 2, 3, 4, 5, 6].includes(quarter)) return [];
    const checked = games.filter((m) => m.verified);
    let result: WireLine[] = [];
    if (e.provider && checked.length) {
      const path = '/_reports/s-' + e.provider[0] + (quarter ? '-q' + quarter : '') + '.json';
      const reports: ProviderSummary = checked.some((m) => !m.liveSource) ? await this.read(path) : {};
      for (const game of checked) {
        const live = game.game && this.recent.get(game.game);
        if (live && game.game)
          reports[game.game] = quarter ? (live.timeline.periods[quarter - 1] ?? []) : live.lines;
      }
      result = reportLines(d, e, reports);
    }
    if (
      !quarter &&
      !e.id.startsWith('feed-') &&
      games.some((m) => !m.verified && (m.caps.TEAM_BOX_SCORE || m.caps.PLAYER_BOX_SCORE))
    ) {
      const extra = await this.query<WireLine[]>('select centrepass_web.lines($1) as result', [e.id]);
      const fromDB = new Set(games.filter((m) => !m.verified).map((m) => m.id));
      result.push(...extra.filter((row) => fromDB.has(row[0])));
    }
    return result;
  }
  async detail(m: Fixture): Promise<Timeline> {
    const d = await this.data();
    const e = d.editions.find((e) => e.id === m.edition)!;
    if (m.game && (m.verified || this.recent.has(m.game))) {
      const info =
        this.recent.get(m.game)?.timeline ??
        (await this.read<ProviderTimeline>('/_reports/m-' + m.game + '.json'));
      return timeline(d, e, m, info);
    }
    const result = await this.query<Timeline | null>('select centrepass_web.timeline($1) as result', [m.id]);
    if (!result) throw new HttpError(404, 'No match report is available.');
    // Some early snapshots stored made shots rather than the weighted period scores.
    if (
      isResult(m) &&
      result.quarters &&
      (result.quarters.reduce((s, q) => s + q[1], 0) !== m.hs ||
        result.quarters.reduce((s, q) => s + q[2], 0) !== m.aws)
    )
      result.quarters = null;
    if (m.caps.PLAYER_BOX_SCORE || m.caps.TEAM_BOX_SCORE) {
      result.lines = (await this.lines(e)).filter((x) => x[0] === m.id);
    }
    return result;
  }
}
