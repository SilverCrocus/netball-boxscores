import type { CDFixtureResponse } from '../types/champion-data';
import { replayCourt, type CourtGame } from '../lib/sport/court';
import { fetchJsonWithinLimits } from '../lib/bounded-fetch';
import {
  fixtureFromSource,
  readReport,
  type ProviderData,
  type ProviderMatch,
  type ReportIndex,
  type ProviderTimeline,
} from '../lib/sport/provider';
import { resolveShootout } from './australia';
import { HttpError, type Backend } from './runtime';

const hour = 3_600_000;
type GameData = ReturnType<typeof readReport>;
type Fact = Omit<GameData, 'timeline'> & {
  match: ProviderMatch;
  checked: number;
  lineups: boolean;
  court?: CourtGame;
};
type Season = Record<number, Fact>;
const seasonKey = (feed: number) => 'public:v1:season:' + feed;
const reportKey = (m: ProviderMatch) =>
  ['public:v1:report', m.feed, m.id, m.home, m.hs, m.away, m.aws].join(':');

async function source<T>(feed: number, file: 'fixture' | number, seconds: number) {
  // Neither the URL nor either numeric component comes from the visitor.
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
const sameFixture = (a: ProviderMatch, b: ProviderMatch) =>
  a.id === b.id && a.feed === b.feed && a.home === b.home && a.away === b.away;
const sameResult = (a: ProviderMatch, b: ProviderMatch) =>
  sameFixture(a, b) &&
  a.status === 'COMPLETED' &&
  b.status === 'COMPLETED' &&
  a.hs === b.hs &&
  a.aws === b.aws;

// The checked-in draw is the publication allowlist. KV is a rebuildable cache
// only for new public results. It can never insert a competition or fixture,
// supplement a linked database fixture, or publish a provisional box score.
export class SeasonReports {
  readonly facts = new Map<number, Fact>();
  private reports = new Map<number, ProviderTimeline>();
  private budget = 6;
  constructor(
    private api: Backend,
    private now = Date.now(),
  ) {}

  async refresh(packs: ReportIndex[]) {
    const indexes = [...packs];
    for (const [i, pack] of indexes.entries()) {
      if (pack.linked) continue;
      const eligible = pack.games.filter(
        (g) => g.status !== 'COMPLETED' && Date.parse(g.start) < this.now + 7 * 24 * hour,
      );
      if (!eligible.length) continue;
      const copy: ReportIndex = {
        ...pack,
        games: [...pack.games],
        athletes: [...pack.athletes],
        court: { ...pack.court },
        adjusted: undefined,
      };
      for (const feed of pack.feeds) {
        const pending = eligible.filter((g) => g.feed === feed);
        if (pending.length) await this.update(copy, feed, pending);
      }
      indexes[i] = copy;
    }
    return indexes;
  }
  private async update(pack: ReportIndex, feed: number, pending: ProviderMatch[]) {
    const store = this.api.env.PUBLIC_MATCHES;
    const matchDay = pending.some((m) => Math.abs(Date.parse(m.start) - this.now) < 4 * hour);
    const [saved, sourceDraw] = await Promise.all([
      store?.get<Season>(seasonKey(feed), 'json').catch(() => null),
      source<CDFixtureResponse>(feed, 'fixture', matchDay ? 15 : 1200).catch(() => {
        console.warn('Draw refresh unavailable', feed);
        return null;
      }),
    ]);
    const draw = new Map<number, ProviderMatch>();
    for (const row of sourceDraw?.fixture?.match ?? []) {
      try {
        const game = fixtureFromSource(feed, row, pack.kind === 'SERIES');
        draw.set(game.id, game);
      } catch {
        console.warn('Ignoring an invalid fixture', feed);
      }
    }
    const toLoad: ProviderMatch[] = [];
    const recheck: ProviderMatch[] = [];
    const archive: Season = {};
    for (const original of pending) {
      const current = draw.get(original.id);
      const prior = saved?.[original.id];
      const game =
        current && sameFixture(current, original)
          ? current
          : !current &&
              prior?.match &&
              sameFixture(original, prior.match) &&
              prior.match.status === 'COMPLETED'
            ? prior.match
            : original;
      // A published correction supersedes a previously cached score. A
      // cancellation or postponement must not preserve an old box score.
      pack.games[pack.games.indexOf(original)] = game;
      if (resolveShootout(game) === 'pending') continue;
      if (game.status === 'LIVE') {
        toLoad.unshift(game);
        continue;
      }
      if (game.status !== 'COMPLETED') continue;
      if (prior?.match && sameResult(prior.match, game)) {
        archive[game.id] = prior;
        this.facts.set(game.id, prior);
        // Reconcile late player corrections even if the final score didn't change.
        if (
          current &&
          this.now - prior.checked > 12 * hour &&
          prior.checked < Date.parse(game.start) + 7 * 24 * hour
        )
          recheck.push(game);
      } else toLoad.push(game);
    }
    toLoad.sort(
      (a, b) =>
        Number(b.status === 'LIVE') - Number(a.status === 'LIVE') ||
        Date.parse(b.start) - Date.parse(a.start),
    );
    // A cold start mid-season fills gaps over consecutive requests. Rotate
    // through older games so an unavailable report cannot starve the others.
    if (toLoad.length > this.budget && this.budget > 2) {
      const backlog = toLoad.splice(2);
      const start = (Math.floor(this.now / 60_000) * (this.budget - 2)) % backlog.length;
      toLoad.push(...backlog.slice(start), ...backlog.slice(0, start));
    }
    const jobs = [...toLoad, ...recheck.slice(0, 1)].slice(0, this.budget);
    this.budget -= jobs.length;
    const changed: ProviderMatch[] = [];
    await Promise.all(
      jobs.map(async (game) => {
        try {
          const result = await this.read(game);
          const replay = replayCourt(game, result.timeline);
          const fact = {
            court: replay.ok ? replay.replay.players : undefined,
            match: game,
            athletes: result.athletes,
            lines: result.lines,
            lineups: !!result.timeline.starters,
            checked: this.now,
          };
          this.facts.set(game.id, fact);
          if (game.status === 'COMPLETED') {
            archive[game.id] = fact;
            changed.push(game);
          }
        } catch {
          console.warn('New match report unavailable', game.id);
        }
      }),
    );
    if (store && changed.length) {
      // Write the detail first. If an update races a read or a write fails,
      // the official feed validates the missing item on the next request.
      const put = async () => {
        await Promise.all(
          changed.map((g) => store.put(reportKey(g), JSON.stringify(this.reports.get(g.id)))),
        );
        await store.put(seasonKey(feed), JSON.stringify(archive));
      };
      this.api.ctx.waitUntil(put().catch(() => console.warn('Public report cache update unavailable', feed)));
    }
    const known = new Map(pack.athletes.map((a) => [a[0], a]));
    for (const game of pending) {
      const fact = this.facts.get(game.id);
      if (fact?.court && fact.match.status === 'COMPLETED' && pack.court) pack.court[game.id] = fact.court;
      for (const row of fact?.athletes ?? []) {
        const prev = known.get(row[0]);
        if (!prev) {
          known.set(row[0], row);
          pack.athletes.push([...row]);
        } else if (!prev[3] && row[3]) {
          const index = pack.athletes.findIndex((a) => a[0] === row[0]);
          pack.athletes[index] = [...row];
          known.set(row[0], row);
        }
      }
    }
  }
  private async read(game: ProviderMatch) {
    const result = readReport(
      game,
      await source<ProviderData>(game.feed, game.id, game.status === 'LIVE' ? 15 : 600),
    );
    this.reports.set(game.id, result.timeline);
    return result;
  }
  async timelines(ids: number[]) {
    const needed = ids
      .filter((id) => !this.reports.has(id))
      .map((id) => this.facts.get(id)?.match)
      .filter((m): m is ProviderMatch => !!m && m.status === 'COMPLETED');
    const kv = this.api.env.PUBLIC_MATCHES;
    if (needed.length && kv) {
      for (let i = 0; i < needed.length; i += 100) {
        const batch = needed.slice(i, i + 100);
        const rows = await kv.get<ProviderTimeline>(batch.map(reportKey), 'json').catch(() => undefined);
        for (const g of batch) {
          const report = rows?.get(reportKey(g));
          if (report) this.reports.set(g.id, report);
        }
      }
    }
    const missing = needed.filter((g) => !this.reports.has(g.id));
    if (missing.length <= 4) {
      await Promise.all(
        missing.map(async (g) => {
          const answer = await this.read(g).catch(() => null);
          if (answer && kv)
            this.api.ctx.waitUntil(
              kv.put(reportKey(g), JSON.stringify(answer.timeline)).catch(() => undefined),
            );
        }),
      );
    }
    if (ids.some((id) => !this.reports.has(id)))
      throw new HttpError(503, 'Match reports are updating. Try again shortly.');
    return this.reports;
  }
}
