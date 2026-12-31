// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { exposureFactor, seasonEstimate, trainLineups } from '../../scripts/edge/lineup-model';
import { bibs, blankTimes, replayCourt, sumTimes } from '../lib/sport/court';
import { actions, actionValues, performanceBoard, ratingWeight } from '../lib/sport/performance';
import { sourceFields, type Fixture, type Player } from '../lib/sport/data';
import { rankRows, value, type StatRow } from '../lib/sport/metrics';
import type { ProviderLine, ProviderMatch, ProviderTimeline } from '../lib/sport/provider';

const game: ProviderMatch = {
  id: 1,
  feed: 1,
  start: '2026-01-01',
  venue: '',
  home: 1,
  away: 2,
  round: 1,
  hs: 3,
  aws: 8,
  status: 'COMPLETED',
  clock: 0,
  period: 4,
  final: null,
};

// Reserve 8 replaces the home GS from 10:00 to the end of Q1. Their
// opponents go on an 8–0 run. Home WA/C swap bibs for the second half.
function example(): ProviderTimeline {
  const starters: NonNullable<ProviderTimeline['starters']> = [];
  for (const team of [1, 2])
    for (const [i, bib] of bibs.entries()) starters.push([team, (team - 1) * 10 + i + 1, bib]);
  const makeLines = (q: number): ProviderLine[] =>
    [...starters.map((s) => s[1]), 8, 9].map((p) => {
      const minutes = p === 9 ? 0 : p === 8 ? (q <= 1 ? 5 : 0) : (q ? 15 : 60) - (p === 1 && q <= 1 ? 5 : 0);
      return [p < 10 ? 1 : 2, p, ...sourceFields.map((f) => (f === 'minutes' ? minutes : 0))];
    });
  return {
    starters,
    lengths: [900, 900, 900, 900],
    changes: [
      [1, 600, 1, 8, 'S', 'GS'],
      [1, 600, 1, 1, 'GS', 'S'],
      [2, 0, 1, 1, 'S', 'GS'],
      [2, 0, 1, 8, 'GS', 'S'],
      [3, 0, 1, 3, 'WA', 'C'],
      [3, 0, 1, 4, 'C', 'WA'],
    ],
    shots: [
      [1, 600, 1, 1, 1, 0, 0, 0],
      [1, 601, 1, 8, 0, 0, 0, 0],
      [1, 625, 2, 11, 2, 0, 0, 0],
      [1, 700, 2, 12, 2, 0, 0, 0],
      [1, 825, 2, 11, 2, 0, 0, 0],
      [1, 900, 2, 11, 2, 0, 0, 0],
      [2, 875, 1, 1, 2, 0, 0, 0],
    ],
    quarters: [
      [1, 1, 8],
      [2, 2, 0],
      [3, 0, 0],
      [4, 0, 0],
    ],
    lines: makeLines(0),
    periods: [1, 2, 3, 4].map(makeLines),
  };
}
function replay() {
  const result = replayCourt(game, example());
  if (!result.ok) throw new Error(result.reason);
  return result.replay;
}
describe('Court time and on-court scoring', () => {
  it('charges the five-minute run only to the seven players actually on court', () => {
    const { players, stints } = replay();
    expect(players[8]).toEqual([-8, 300, 0, 0, 0, 0, 0, 0]);
    expect(players[1]).toEqual([3, 3300, 0, 0, 0, 0, 0, 0]);
    expect(players[3]).toEqual([-5, 0, 0, 1800, 1800, 0, 0, 0]);
    expect(players[11][0]).toBe(5);
    expect(players[9]).toBeUndefined();
    expect(stints.map((s) => s.seconds)).toEqual([600, 300, 900, 900, 900]);
    expect(Object.values(players).reduce((n, row) => n + row[0], 0)).toBe(0);
    expect(Object.values(players).reduce((n, row) => n + sumTimes(row.slice(1)), 0)).toBe(14 * 3600);
  });
  it('resolves simultaneous scoring by eligibility and the quarter start', () => {
    const t = example();
    t.shots[0][3] = 8;
    t.shots[t.shots.length - 1][1] = 0;
    const r = replayCourt(game, t);
    if (!r.ok) throw new Error(r.reason);
    expect(r.replay.players[8][0]).toBe(-7);
    expect(r.replay.players[1][0]).toBe(2);
  });
  it.each<[string, (r: ProviderTimeline) => void]>([
    ['coverage', (r) => delete r.starters],
    ['lineup', (r) => r.changes.shift()],
    ['lineup', (r) => (r.changes[0][4] = 'GA')],
    ['clock', (r) => (r.changes[0][1] = 901)],
    ['minutes', (r) => (r.periods[0] = r.periods[0].filter((l) => l[1] !== 8))],
    ['minutes', (r) => (r.lines[0][2 + sourceFields.indexOf('minutes')] = 60)],
    ['score', (r) => (r.shots[0][4] = 2)],
    ['shooter', (r) => (r.shots[0][3] = 7)],
  ])('rejects invalid %s without partially crediting anyone', (reason, change) => {
    const t = example();
    change(t);
    expect(replayCourt(game, t)).toEqual({ ok: false, reason });
  });
  it('discounts a short appearance, requires 120 minutes in three games and a substantial competition', () => {
    expect(exposureFactor(300)).toBeCloseTo(1 / 3);
    expect(exposureFactor(3600)).toBe(1);
    const rows = [1, 2, 3].map((id) => ({ game: { ...game, id }, replay: replay() }));
    expect(trainLineups(rows.slice(0, 2), 3, 30).adjusted).toEqual({});
    const { adjusted } = trainLineups(rows, 3, 30);
    expect(adjusted[8]).toBeUndefined();
    expect(adjusted[9]).toBeUndefined();
    expect(adjusted[2]).toBeLessThan(0);
    expect(adjusted[11]).toBeGreaterThan(0);
    expect(seasonEstimate(rows)).toBeUndefined();
  });
});

const fixture: Fixture = {
  ...game,
  id: 'm',
  home: 'h',
  away: 'a',
  edition: 'e',
  label: null,
  phase: null,
  stage: null,
  pool: null,
  quality: 'OFFICIAL_FINAL',
  verified: true,
  caps: { PLAYER_BOX_SCORE: 'AVAILABLE', PLUS_MINUS: 'AVAILABLE' },
};
const player = (id: string): Player => ({
  team: 'h',
  id,
  edition: 'e',
  name: id,
  position: 'C',
  aliases: [],
  adjusted: 1.25,
});
const roster = ['a', 'b', 'c', 'd'].map(player);
const sample = (id: string, time: number, assists = 0, pm = 0, match = '1'): StatRow => {
  const bibSeconds = blankTimes();
  bibSeconds[2] = time;
  return {
    match: { ...fixture, id: match },
    team: 'h',
    player: id,
    id,
    opponent: 'a',
    outcome: 'L',
    bibSeconds,
    values: {
      games: 1,
      minutes: Math.ceil(time / 60),
      points: 0,
      attempts: 0,
      goals: 0,
      assists,
      feeds: assists,
      receives: 0,
      turnovers: 0,
      gains: 0,
      penalties: 0,
      rebounds: 0,
      pickups: 0,
      plusMinus: pm,
    },
  };
};
describe('Minute-weighted individual performance', () => {
  it('separates score from shooting rate, assists from feeds and gains from intercepts', () => {
    const v = {
      ...sample('a', 3600, 3).values,
      gains: 2,
      intercepts: 2,
      feeds: 4,
      penalties: 2,
      rebounds: 3,
    };
    const x = actions(v)!;
    expect(x.map((n) => n || 0)).toEqual([0, 0, 3, 1, 0, 0, 2, -2, 3, 0]);
    const [attack, defence, overall] = actionValues(x, [0, 0, 3600, 0, 0, 0, 0]);
    expect(attack + defence).toBeCloseTo(overall);
    expect(actions({ ...v, goals: 1 })).toBeNull();
    expect(actions({ ...v, gains: null })).toBeNull();
    expect(actions({ ...v, points: 5, goals: 3, attempts: 5 })!.slice(0, 2)).toEqual([5, -2]);
  });
  it('keeps unranked minutes out of the benchmarks, even at 29:59', () => {
    const base = [sample('a', 1800, 4), sample('b', 1800, 0)];
    const expected = performanceBoard(roster, base);
    const board = performanceBoard(roster, [...base, sample('c', 1799, 1000), sample('d', 300, 0, -8)]);
    expect(board.get('c')?.rank).toBeNull();
    expect(board.get('a')).toEqual(expected.get('a'));
    expect(board.get('a')).toMatchObject({
      rank: 1,
      eligible: 2,
      position: 'WA',
      performance: 51.11,
      weight: 1 / 9,
    });
    expect(board.get('d')).toMatchObject({
      raw: -8,
      minutes: 5,
      performance: null,
      adjusted: null,
      attackRating: null,
      defenceRating: null,
    });
  });
  it('shrinks the gap toward 50, independently of the score run or model estimate', () => {
    expect([30, 60, 240, 960].map(ratingWeight)).toEqual([1 / 9, 0.2, 0.5, 0.8]);
    const rows = [sample('a', 3600, 9, -30), sample('b', 3600, 1, 30)];
    const board = performanceBoard(roster, rows);
    rows[0].values.plusMinus = 30;
    rows[1].values.plusMinus = -30;
    const updated = performanceBoard(roster, rows);
    expect(board.get('a')?.performance).toBeGreaterThan(50);
    expect(updated.get('a')?.performance).toBe(board.get('a')?.performance);
    expect(updated.get('a')?.attackRating).toBe(board.get('a')?.attackRating);
    expect(updated.get('a')?.defenceRating).toBe(50);
    expect(updated.get('a')?.raw).toBe(30);
  });
  it('requires accurate samples and suppresses the season estimate for a recent window', () => {
    const rows = [1, 2, 3].map((i) => sample('a', 2400, i, 0, String(i)));
    expect(performanceBoard(roster, rows).get('a')?.adjusted).toBe(1.25);
    expect(performanceBoard(roster, rows, 3).get('a')?.adjusted).toBeNull();
    rows[0].values.gains = null;
    rows[1].match.verified = false;
    rows[2].match.caps = { ...fixture.caps, PLUS_MINUS: 'PARTIAL' };
    expect(performanceBoard(roster, rows).size).toBe(0);
  });
  it('treats a real zero differently from unverified time and never substitutes an older game', () => {
    const missing = sample('a', 60);
    delete missing.values.plusMinus;
    delete missing.bibSeconds;
    const rows = [missing, sample('a', 185, 0, -3, '2'), sample('a', 600, 0, 0, '3')];
    expect(value([missing], 'plusMinus')).toBeNull();
    expect(value([rows[2]], 'plusMinus')).toBe(0);
    expect(value(rows, 'plusMinus', 'average')).toBe(-1.5);
    expect(value(rows, 'plusMinus', 'per60')).toBeNull();
    expect(value(rows, 'plusMinus', 'perMinute')).toBeNull();
    const longer = [...rows, sample('a', 1015, 0, 2, '4')];
    expect(value(longer, 'plusMinus', 'per60')).toBeCloseTo(-2);
    expect(rankRows(rows, 'plusMinus', { last: 1 })).toEqual([]);
    expect(rankRows(rows, 'plusMinus', { last: 1, single: true })).toEqual([]);
    expect(rankRows(rows, 'plusMinus', { minimumMinutes: 14 })).toEqual([]);
    expect(rankRows(rows, 'plusMinus', { last: 2 })[0].rows).toEqual([rows[1]]);
    expect(performanceBoard(roster, rows, 1).size).toBe(0);
  });
});
