import type { Directory, Edition, Fixture, Timeline, WireLine } from '../lib/sport/data';
import { isResult } from '../lib/sport/data';
import type { ProviderSummary, ProviderTimeline } from '../lib/sport/provider';
import { attachReports, publications, reportLines, timeline, markVerified } from './reports';
import { Backend, HttpError } from './runtime';
import { combinePeriods, shotsInWindow, type Segment, type ShotIndex } from '../lib/sport/segments';
import { catalogue, type CatalogueState } from './catalogue';
import { attachSuperLeague, type UKGame } from './super-league';
import ukDraw from '../../data/results/nsl-2027.json';
import { ukResults } from './uk-results';
import { attachUKArchive, ukLines, ukReport } from './uk-archive';
import { UK_SUPER_LEAGUE } from '../lib/sport/leagues';
import { SeasonReports } from './season';

export class Sports extends Backend {
  private directory?: Promise<Directory>;
  private recent = new SeasonReports(this);
  catalogueState?: CatalogueState;
  catalogueTag?: string;
  renderState?: 'hit' | 'miss';
  reusableUntil = 0;
  private refreshed?: { directory: Directory; tag: string };
  prime(data: { directory: Directory; tag: string }) {
    if (this.directory) throw new Error('Directory already loaded');
    this.refreshed = data;
  }
  catalogueMs?: number;
  private async load(): Promise<Directory> {
    const start = Date.now();
    const data = this.refreshed ? { ...this.refreshed, state: 'changed' as const } : await catalogue(this);
    this.catalogueTag = data.tag;
    this.catalogueMs = Date.now() - start;
    this.catalogueState = data.state;
    const indexes = await this.recent.refresh(publications);
    const d = attachReports(data.directory, indexes);
    if (!d.editions.some((e) => e.series === UK_SUPER_LEAGUE && e.season === 2027)) {
      const games = await ukResults(this, ukDraw as UKGame[], start);
      attachSuperLeague(d, games, start);
    }
    attachUKArchive(d);
    // Only a fixed, reconciled draw is determined completely by the database
    // snapshot and Worker version. Near match day, refresh must run every time.
    if (
      indexes.every((index, i) => index === publications[i]) &&
      !d.matches.some(
        (m) =>
          m.status === 'LIVE' ||
          m.status === 'DELAYED' ||
          (m.status === 'SCHEDULED' &&
            Date.parse(m.start) < start + (m.edition === 'nsl-2027' ? 0 : 7 * 86400000) + 600000) ||
          (m.status === 'AWAITING_RESULT' && Date.parse(m.start) > start - 6 * 3600000) ||
          (isResult(m) && !m.verified && (m.caps.PLAYER_BOX_SCORE || m.caps.TEAM_BOX_SCORE)),
      )
    ) {
      this.reusableUntil = start + 600000;
    }
    for (const m of d.matches) {
      if (!m.game || !m.edition.startsWith('feed-')) continue;
      const feed = publications.find((p) => p.feeds.includes(m.feed!));
      if (
        !feed?.games.some((r) => r.id === m.game && r.status !== 'COMPLETED') ||
        (m.status !== 'COMPLETED' && m.status !== 'LIVE')
      )
        continue;
      if (m.shootout === 'pending') continue;
      m.liveSource = true;
      const report = this.recent.facts.get(m.game);
      m.caps = { FINAL_SCORE: m.status === 'LIVE' ? 'PROVISIONAL' : 'AVAILABLE' };
      m.verified = false;
      if (report) {
        markVerified(m, feed.kind === 'LEAGUE');
        m.caps.MATCH_EVENTS = 'AVAILABLE';
        m.caps.SUBSTITUTIONS = 'AVAILABLE';
        if (report.court && m.status === 'COMPLETED') m.caps.PLUS_MINUS = 'AVAILABLE';
        if (report.lineups) m.caps.LINEUPS = 'AVAILABLE';
        if (m.status === 'LIVE') for (const key of Object.keys(m.caps)) m.caps[key] = 'PROVISIONAL';
      }
    }
    return d;
  }
  data() {
    return (this.directory ??= this.load());
  }
  async lines(e: Edition, quarter?: number): Promise<WireLine[]> {
    const d = await this.data();
    const games = d.matches.filter((m) => m.edition === e.id && isResult(m));
    if (e.id === 'nsl-2026') return quarter ? [] : games.flatMap(ukLines);
    if (quarter && ![1, 2, 3, 4, 5, 6].includes(quarter)) return [];
    const checked = games.filter((m) => m.verified);
    let result: WireLine[] = [];
    if (e.provider && checked.length) {
      const path = '/_reports/s-' + e.provider[0] + (quarter ? '-q' + quarter : '') + '.json';
      const reports: ProviderSummary = checked.some((m) => !m.liveSource) ? await this.read(path) : {};
      const updated = checked.filter((m) => m.liveSource && m.game).map((m) => m.game!);
      const details = quarter ? await this.recent.timelines(updated) : undefined;
      for (const id of updated) {
        const fact = this.recent.facts.get(id);
        if (fact) reports[id] = quarter ? (details?.get(id)?.periods[quarter - 1] ?? []) : fact.lines;
      }
      result = reportLines(d, e, reports, !quarter);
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
  async segment(e: Edition, segment?: Segment): Promise<WireLine[]> {
    if (!segment) return this.lines(e);
    if (!segment.interval) {
      if (segment.periods.length === 1) return this.lines(e, segment.periods[0]);
      const rows = await Promise.all(segment.periods.map((q) => this.lines(e, q)));
      return combinePeriods(rows.flat());
    }
    if (!e.provider) return [];
    const d = await this.data();
    const games = d.matches.filter(
      (m) => m.edition === e.id && m.verified && isResult(m) && m.caps.SCORE_FLOW && m.game,
    );
    const shots: ShotIndex = games.some((m) => !m.liveSource)
      ? await this.read('/_reports/s-' + e.provider[0] + '-shots.json')
      : {};
    const live = await this.recent.timelines(games.filter((m) => m.liveSource).map((m) => m.game!));
    const data: ProviderSummary = {};
    for (const game of games) {
      const id = game.game!;
      const source = game.liveSource ? live.get(id)?.shots : shots[id];
      if (source) data[id] = shotsInWindow(source, segment, e.doubles);
    }
    return reportLines(d, e, data, false);
  }
  async detail(m: Fixture): Promise<Timeline> {
    const d = await this.data();
    if (m.edition === 'nsl-2026') return ukReport(d, m);
    const e = d.editions.find((e) => e.id === m.edition)!;
    if (m.game && m.verified) {
      const info = m.liveSource
        ? (await this.recent.timelines([m.game])).get(m.game)!
        : await this.read<ProviderTimeline>('/_reports/m-' + m.game + '.json');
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
