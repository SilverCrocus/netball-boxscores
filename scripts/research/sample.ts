// Research-only. This reader has no database connection and cannot publish a season.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bibs, blankTimes, replayCourt, type Stint } from '../../src/lib/sport/court';
import { fields } from '../../src/lib/sport/data';
import { reviewedVacancy } from '../../src/lib/sport/nz-lineups';
import type { ProviderMatch, ProviderTimeline, ReportIndex } from '../../src/lib/sport/provider';
import type { StartingBibs } from '../edge/court-archive';
import type { Game } from '../edge/lineup-model';
import { editions, historyDir, type History, type SeasonArchive } from './history';

export type Side = 'home' | 'away';
export const sides = ['home', 'away'] as const;
export type Pair = Record<Side, number[]>;
export interface Shift extends Stint {
  lead: number;
  close: number;
  // Consecutive seconds with the same score, used to audit the values independently.
  states: { seconds: number; lead: number }[];
}
export type Checked = Game & {
  shifts: Shift[];
  net: Map<number, number>;
  named: Set<number>;
  netAvailable: boolean;
};
export interface Fixture {
  year: number;
  regular: boolean;
  game: ProviderMatch;
  starters?: Pair;
  margin?: number;
  verified?: Checked;
  reason: string | null;
  periods: number[];
  digest: string;
}

const netIndex = 2 + fields.indexOf('netPoints');
const json = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8'));
export const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// The rotation distance assumes 420 actual player-minutes on each side.
// Do not count an empty bib as a player or an inferred change as ground truth.
// Older cached reports predate the site's lineupReview annotation.
export function sevenThroughout(game: ProviderMatch, report: ProviderTimeline) {
  if (report.lineupReview || reviewedVacancy(game, report.changes))
    return { ok: false, reason: 'lineup' } as const;
  return replayCourt(game, report);
}

function starters(game: ProviderMatch, report: ProviderTimeline): Pair | undefined {
  if (report.starters?.length !== 14) return;
  const pair = { home: [] as number[], away: [] as number[] };
  for (const side of sides) {
    for (const role of bibs) {
      const entry = report.starters.find(([club, , bib]) => club === game[side] && bib === role);
      if (!entry || !report.lines.some(([club, p]) => club === entry[0] && p === entry[1])) return;
      pair[side].push(entry[1]);
    }
  }
  if (new Set([...pair.home, ...pair.away]).size === 14) return pair;
}

// Assign a score on a substitution timestamp to the outgoing seven if possible,
// just as replayCourt does. Count competitive time *before* updating the score.
export function contextualize({ game, replay }: Game, report: ProviderTimeline): Shift[] {
  const marks = replay.stints.map(() => [] as [number, number, number][]);
  for (const [q, clock, club, shooter, points] of report.shots) {
    if (!points) continue;
    const side = club === game.home ? 'home' : 'away';
    const index = replay.stints.findIndex(
      (s) =>
        s.period === q &&
        clock >= s.start &&
        clock <= s.start + s.seconds &&
        s[side].slice(0, 2).includes(shooter),
    );
    assert(index >= 0, 'Score outside verified interval');
    marks[index].push([clock, side === 'home' ? points : 0, side === 'away' ? points : 0]);
  }
  let lead = 0;
  const result = replay.stints.map((s, i) => {
    const startLead = lead;
    let last = s.start,
      h = 0,
      a = 0,
      close = 0;
    const states: Shift['states'] = [];
    const until = (time: number) => {
      assert(time >= last);
      const seconds = time - last;
      if (seconds) states.push({ lead, seconds });
      if (Math.abs(lead) <= 5) close += seconds;
      last = time;
    };
    for (const [t, hp, ap] of marks[i].sort((a, b) => a[0] - b[0])) {
      until(t);
      h += hp;
      a += ap;
      lead += hp - ap;
    }
    until(s.start + s.seconds);
    assert(h === s.homePoints && a === s.awayPoints, 'Different score attribution');
    return { ...s, lead: startLead, close, states };
  });
  assert(lead === game.hs! - game.aws!);
  return result;
}

export function inspect(
  year: number,
  regular: boolean,
  { game, timeline: t, reason }: History,
  mode: 'ssn' | 'rotations' = 'ssn',
): Fixture {
  assert(
    game.status === 'COMPLETED' && new Date(game.start).getUTCFullYear() === year && game.home !== game.away,
  );
  const record: Fixture = { year, regular, game, reason, periods: t?.lengths ?? [], digest: hash([game, t]) };
  if (!t) {
    if (mode === 'rotations' && reason) return record;
    assert(
      reason === 'Unexpected number of periods' && game.period != null && game.period < 4,
      'Incomplete archive',
    );
    return record;
  }
  assert(t.quarters.length >= 4 && t.quarters.length === t.lengths.length);
  for (const side of sides) {
    const totals: number = t.quarters.reduce((n, row, i) => {
      assert.equal(row[0], i + 1);
      return n + row[side === 'home' ? 1 : 2];
    }, 0);
    assert.equal(totals, side === 'home' ? game.hs : game.aws);
  }
  record.margin = t.quarters.slice(0, 4).reduce((s, [, h, a]) => s + h - a, 0);
  record.starters = starters(game, t);
  const result = mode === 'rotations' ? sevenThroughout(game, t) : replayCourt(game, t);
  if (!result.ok) return { ...record, reason: result.reason };
  assert(record.starters);
  const checked = { game, replay: result.replay };
  const shifts = contextualize(checked, t);
  const net = new Map<number, number>();
  const named = new Set<number>();
  for (const row of t.lines) {
    const p = row[1];
    if (p == null) continue;
    named.add(p);
    if (mode === 'rotations') continue;
    const total = t.periods.flatMap((q) => q.filter((line) => line[1] === p).map((line) => line[netIndex]));
    assert(row[netIndex] != null && total.every((n) => n != null));
    assert(
      Math.abs(total.reduce<number>((a, b) => a + b!, 0) - row[netIndex]!) < 1e-6,
      'Quarter Net Points do not reconcile',
    );
  }
  if (mode === 'ssn')
    for (const q of t.periods.slice(0, 4))
      for (const row of q) {
        const p = row[1];
        if (p == null) continue;
        const x = row[netIndex];
        assert(x != null && Number.isFinite(x), 'Missing regulation Net Points');
        net.set(p, (net.get(p) ?? 0) + x);
      }
  const players: Game['replay']['players'] = {};
  const stints = result.replay.stints.filter((s) => s.period <= 4);
  for (const s of stints) {
    for (const side of sides)
      for (const [i, p] of s[side].entries()) {
        const row = players[p] ?? (players[p] = [0, ...blankTimes()]);
        row[0] += (side === 'home' ? 1 : -1) * (s.homePoints - s.awayPoints);
        row[i + 1] += s.seconds;
        if (mode === 'ssn') assert(net.has(p), 'On-court player missing from period stats');
      }
  }
  assert.equal(
    stints.reduce((n, s) => n + s.homePoints - s.awayPoints, 0),
    record.margin,
  );
  // The replay in a fit is regulation only. Retain contextualized overtime separately for profile evidence.
  // The 2017 feed has a zero placeholder for every player in every quarter.
  const netAvailable = [...net.values()].some((n) => n !== 0);
  assert.equal(netAvailable, mode === 'ssn' && year >= 2018, 'Recheck Net Points availability');
  return {
    ...record,
    reason: null,
    verified: { game, shifts, net, named, netAvailable, replay: { players, stints } },
  };
}

export function loadSample() {
  if (!existsSync(join(historyDir, 'season-2017.json')))
    throw Error('Fetch the research archive first with npm run impact:history.');
  const packs = json<ReportIndex[]>('data/results/index.json');
  const bibs = json<StartingBibs>('data/results/starting-bibs.json');
  const records: Fixture[] = [];
  for (const [year, regular, finals] of [...editions, [2025, 12715, 12716], [2026, 12949, 12950]]) {
    const old = year <= 2024;
    const pack = old
      ? json<SeasonArchive>(join(historyDir, 'season-' + year + '.json'))
      : packs.find((p) => p.series === 'suncorp-super-netball' && p.year === year);
    assert(pack && pack.year === year);
    assert.deepEqual(pack.feeds, [regular, finals]);
    assert.equal(pack.games.length, 60);
    assert.equal(pack.games.filter((g) => g.feed === regular).length, 56);
    assert.equal(pack.games.filter((g) => g.feed === regular && g.round >= 5 && g.round <= 14).length, 40);
    assert.equal(new Set(pack.games.flatMap((g) => [g.home, g.away])).size, 8);
    for (const game of pack.games) {
      assert(pack.feeds.includes(game.feed) && String(game.id).startsWith(String(game.feed)));
      let input: History;
      if (old) {
        const file = join(historyDir, 'match-' + game.id + '.json');
        assert(existsSync(file), 'Incomplete research archive. Resume with npm run impact:history.');
        input = json<History>(file);
        assert.deepEqual(input.game, game);
      } else {
        const timeline = json<ProviderTimeline>('public/_reports/m-' + game.id + '.json');
        timeline.starters ??= bibs[game.id];
        input = { game, timeline, reason: null };
      }
      const record = inspect(year, game.feed === regular, input);
      if (old)
        assert.equal(
          record.reason,
          input.reason,
          'Replay or archive changed for ' + game.id + '. Recheck with npm run impact:history.',
        );
      records.push(record);
    }
  }
  assert.equal(new Set(records.map((d) => d.game.id)).size, 600);
  return records.sort((a, b) => Date.parse(a.game.start) - Date.parse(b.game.start) || a.game.id - b.game.id);
}
