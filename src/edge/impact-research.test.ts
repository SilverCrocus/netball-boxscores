import { describe, expect, it } from 'vitest';
import { bibs, blankTimes, type CourtGame, type Stint } from '../lib/sport/court';
import type { ProviderMatch, ProviderTimeline } from '../lib/sport/provider';
import { pairedRange, predicted } from '../../scripts/research/evaluate';
import {
  chooseSpec,
  earlierGames,
  trainRound,
  type Forecast,
  type Spec,
} from '../../scripts/research/forecasts';
import { fitPlayers } from '../../scripts/research/fit';
import { contextualize, type Checked, type Fixture, type Shift } from '../../scripts/research/sample';
import { missing, opening, rotations, substitutes, supported } from '../../scripts/research/rotations';
import { leadAt } from '../../scripts/research/substitutions';

const home = [1, 2, 3, 4, 5, 6, 7];
const away = [11, 12, 13, 14, 15, 16, 17];
const swap = [8, 2, 3, 4, 5, 6, 7];
const reshuffle = [2, 8, 3, 4, 5, 6, 7];

function example(id: number, bench = swap, duration = 1800): Checked {
  const game: ProviderMatch = {
    id,
    home: 101,
    away: 102,
    start: '2020-01-01T00:00:00Z',
    round: id,
    status: 'COMPLETED',
    hs: 2,
    aws: 1,
    clock: 900,
    period: 4,
    feed: 1,
    venue: 'A',
    final: null,
  };
  const shifts: Shift[] = [
    {
      home,
      away,
      homePoints: 2,
      awayPoints: 0,
      period: 1,
      start: 0,
      seconds: 3600 - duration,
      lead: 0,
      close: 3600 - duration,
      states: [{ lead: 0, seconds: 3600 - duration }],
    },
    {
      home: bench,
      away,
      homePoints: 0,
      awayPoints: 1,
      period: 3,
      start: 0,
      seconds: duration,
      lead: 2,
      close: duration,
      states: [{ lead: 2, seconds: duration }],
    },
  ];
  const players: CourtGame = {};
  const net = new Map<number, number>();
  for (const shift of shifts)
    for (const side of [shift.home, shift.away])
      for (const [i, p] of side.entries()) {
        const row = players[p] ?? (players[p] = [0, ...blankTimes()]);
        row[i + 1] += shift.seconds;
        net.set(p, p === 1 ? 30 : p === 8 ? -10 : 0);
      }
  return {
    game,
    shifts,
    replay: { players, stints: shifts },
    net,
    named: new Set(net.keys()),
    netAvailable: true,
  };
}
function team(bench = swap, duration = 1800) {
  return rotations([
    example(1, bench, duration),
    example(2, bench, duration),
    example(3, bench, duration),
  ]).get(101)!;
}

describe('Feasible replacement sevens', () => {
  it('requires both coverage and independent close-game evidence', () => {
    const r = substitutes(team(), [1]);
    expect(supported(r)).toBe(true);
    expect(supported({ ...r, coverage: 0.69 })).toBe(false);
    expect(supported({ ...r, close: 3599 })).toBe(false);
    expect(supported({ ...r, closeGames: 2 })).toBe(false);
    expect(supported({ ...r, coverage: 0.7, close: 3600, closeGames: 3 })).toBe(true);
  });
  it('takes only the minutes the missing player would have played', () => {
    const t = team();
    const r = substitutes(t, [1]);
    expect(r).toMatchObject({ required: 5400, covered: 5400, coverage: 1, close: 5400, closeGames: 3 });
    expect(r.weights).toEqual(
      new Map([
        [1, 0.5],
        [8, -0.5],
      ]),
    );
    expect(opening(t, home).get(1)).toBe(0.5);
  });
  it('requires the remaining six bibs unless switches are explicitly allowed', () => {
    const t = team(reshuffle);
    expect(substitutes(t, [1]).covered).toBe(0);
    expect(substitutes(t, [1], true).weights).toEqual(
      new Map([
        [1, 0.5],
        [8, -0.5],
      ]),
    );
  });
  it('does not combine incompatible sevens, promote an incumbent twice or borrow an opponent', () => {
    const t = team();
    for (const out of [[1, 8], [1, 2], [2]]) {
      expect(substitutes(t, out, true)).toMatchObject({ covered: 0, coverage: 0, weights: new Map() });
    }
    expect(substitutes(t, []).coverage).toBeNull();
  });
  it('covers two simultaneous absences with one observed seven', () => {
    const t = team([8, 9, 3, 4, 5, 6, 7]);
    const pair = substitutes(t, [1, 2]);
    expect(pair.weights).toEqual(
      new Map([
        [1, 0.5],
        [2, 0.5],
        [8, -0.5],
        [9, -0.5],
      ]),
    );
    expect(pair.coverage).toBe(1);
    expect(substitutes(t, [1, 2, 8]).coverage).toBe(0);
  });
  it('keeps workload at the prior maximum and preserves total minutes', () => {
    const partial = rotations([example(1, swap, 900), example(2, swap, 1800)]).get(101)!;
    const result = substitutes(partial, [1], true, false, true);
    expect(result.coverage).toBeCloseTo(0.2);
    expect(result.weights.get(8)).toBeCloseTo(-0.125);
    expect(result.weights.get(1)).toBeCloseTo(0.125);
    expect(substitutes(team(), [1], true, false, true).covered).toBe(0);
  });
  it('never uses an opponent change as an extra observation of the same substitution', () => {
    const match = example(1);
    const cover = match.shifts[1];
    const split = { ...cover, seconds: 900, close: 900 };
    const other = { ...split, start: 900, away: [18, ...away.slice(1)] };
    match.shifts = [match.shifts[0], split, other];
    match.replay.stints = match.shifts;
    match.replay.players[11][1] = 2700;
    match.replay.players[18] = [0, 900, 0, 0, 0, 0, 0, 0];
    match.net.set(18, 0);
    const r = substitutes(rotations([match]).get(101)!, [1]);
    expect(r.games).toBe(1);
    expect(r.seconds).toBe(1800);
    expect(r.weights.get(8)).toBe(-0.5);
  });
  it('separates ordinary minutes from evidence within five points', () => {
    const t = team();
    for (const lineup of t.lineups) {
      lineup.close = 0;
      lineup.closeGames.clear();
    }
    expect(substitutes(t, [1]).coverage).toBe(1);
    expect(substitutes(t, [1], false, true).coverage).toBe(0);
  });
  it('requires three previous appearances and the selected minimum share', () => {
    expect(missing(team(), new Set(swap), 0.5)).toEqual([1]);
    expect(missing(team(), new Set(swap), 0.6)).toEqual([]);
    expect(missing(team(swap, 300), new Set(home), 0.5)).toEqual([]);
    expect(missing(rotations([example(1), example(2)]).get(101)!, new Set(swap), 0.5)).toEqual([]);
  });
});

describe('Chronological and scoring controls', () => {
  it('rejects the same round, unfinished, later, unverified and cross-season games', () => {
    function row(id: number, start: string, year = 2020, regular = true): Fixture {
      const match = example(id);
      match.game.start = start;
      return {
        game: match.game,
        year,
        regular,
        periods: [900, 900, 900, 900],
        reason: null,
        digest: '',
        verified: match,
      };
    }
    const valid = row(1, '2020-04-01T00:00:00Z');
    const candidates = [
      valid,
      { ...valid, verified: undefined },
      row(2, '2020-05-01T08:30:00Z'),
      row(3, '2020-05-03T01:00:00Z'),
      row(4, '2020-04-20T00:00:00Z', 2020, false),
      row(5, '2020-04-02T00:00:00Z'),
      row(1, '2019-01-01T00:00:00Z', 2019),
    ];
    expect(earlierGames(candidates, 2020, 5, '2020-05-01T10:00:00Z')).toEqual([valid.verified]);
    expect(() => chooseSpec([{ year: 2024 } as Forecast])).toThrow(/2020/);
  });
  it('cancels a full-match starter under match fixed effects', () => {
    const model = fitPlayers([example(1), example(2), example(3)]);
    const scores = model.change(model.teams.get(101)!, new Map([[7, 1]]));
    expect(scores.within3).toBeCloseTo(0, 10);
    expect(scores.within100).toBeCloseTo(0, 10);
  });
  it('reduces the home forecast when the better home player is absent and flips the sign away', () => {
    const round = trainRound([example(1), example(2), example(3)]);
    const lost = round.replace(101, 102, { home: [1], away: [] }, 'exact');
    const flipped = round.replace(102, 101, { home: [], away: [1] }, 'exact');
    expect(lost.delta.net).toBeLessThan(0);
    expect(lost.delta.net).toBeCloseTo(-flipped.delta.net);
    expect(round.replace(101, 102, { home: [1, 8], away: [] }, 'exact').delta.net).toBe(0);
  });
  it('refuses an invented Net Points result on an unavailable feed', () => {
    expect(() =>
      predicted(
        { baselines: { 3: 0 }, netAvailable: false } as unknown as Forecast,
        { clubPenalty: 3 } as Spec,
        'opening',
        'net',
      ),
    ).toThrow(/Net Points/);
  });
  it('counts seconds before a scoring timestamp, including a switch with a new shooter', () => {
    const m = example(1);
    const first: Stint = { home, away, seconds: 30, start: 0, period: 1, homePoints: 5, awayPoints: 0 };
    const second: Stint = { ...first, home: swap, start: 30, homePoints: 1, awayPoints: 1 };
    const shots: ProviderTimeline['shots'] = [
      [1, 1, 101, 1, 2, 0, 0, 0],
      [1, 4, 101, 1, 2, 0, 0, 0],
      [1, 30, 101, 1, 1, 0, 0, 0],
      [1, 30, 101, 8, 1, 0, 0, 0],
      [1, 40, 102, 11, 1, 0, 0, 0],
    ];
    const [a, b] = contextualize(
      { game: { ...m.game, hs: 6 }, replay: { players: {}, stints: [first, second] } },
      { shots } as ProviderTimeline,
    );
    expect(a.close).toBe(30);
    expect(b.close).toBe(20);
    expect(leadAt(a, 29)).toBe(4);
    expect(leadAt(a, 30)).toBe(5);
    expect(leadAt(b, 0)).toBe(6);
    expect(leadAt(b, 10)).toBe(5);
  });
  it('resamples common rounds together with a reproducible seed', () => {
    const data = [5, 6, 7].flatMap((round) => [1, -1].map((delta) => ({ year: 2024, round, delta })));
    expect(pairedRange(data, 500)).toEqual([0, 0]);
    expect(pairedRange(data.slice(1), 500)).toEqual(pairedRange(data.slice(1), 500));
    expect(pairedRange([])).toBeNull();
  });
  it('keeps seven different people in each seven', () => {
    const invalid = example(1, [8, 2, 2, 4, 5, 6, 7]);
    expect(bibs).toHaveLength(7);
    expect(() => rotations([invalid])).toThrow();
  });
});
