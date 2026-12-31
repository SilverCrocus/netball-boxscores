import assert from 'node:assert/strict';
import { trainLineups } from '../edge/lineup-model';
import { clubGrid, clubsOnly, fitPlayers, signals, vector, type Signal, type Vector } from './fit';
import { missing, opening, substitutes } from './rotations';
import { sides, type Checked, type Fixture, type Pair } from './sample';

export const phases = ['earlier', 'development', 'test', 'recheck'] as const;
export type Phase = (typeof phases)[number];
export function phase(year: number): Phase {
  return year < 2020 ? 'earlier' : year <= 2022 ? 'development' : year <= 2024 ? 'test' : 'recheck';
}
export const rules = {
  exact: { share: 0.5, switches: false, close: false },
  switch: { share: 0.5, switches: true, close: false },
  close: { share: 0.5, switches: false, close: true },
  low: { share: 0.4, switches: false, close: false },
  high: { share: 0.6, switches: false, close: false },
};
export type Rule = keyof typeof rules;
export type Adjustment = {
  delta: Vector;
  missing: Pair;
  required: number;
  covered: number;
};
export interface Forecast {
  year: number;
  netAvailable: boolean;
  round: number;
  id: number;
  home: number;
  away: number;
  start: string;
  latest: string;
  train: number;
  actual: number;
  reference: number;
  baselines: Record<number, number>;
  opening: Vector;
  conditions?: Record<Rule, Adjustment>;
}

// A round has one cutoff, even if some of its fixtures were postponed.
// A three-hour buffer also prevents a simultaneous game's final score leaking in.
export function earlierGames(all: Fixture[], year: number, round: number, firstKickoff: string) {
  return all.flatMap((d) =>
    d.year === year &&
    d.regular &&
    d.game.round < round &&
    d.verified &&
    Date.parse(d.game.start) + 3 * 3600000 < Date.parse(firstKickoff)
      ? [d.verified]
      : [],
  );
}
function combine(home: Vector, away: Vector) {
  return vector((k) => home[k] - away[k]);
}

export function trainRound(training: Checked[]) {
  const model = fitPlayers(training);
  const baselines = clubGrid.map((p) => clubsOnly(training, p));
  const reference = trainLineups(training, 3, 30);
  // The opening forecast receives no scores or final player minutes.
  function predict(home: number, away: number, starters: Pair) {
    const h = model.teams.get(home),
      a = model.teams.get(away);
    assert(h && a, 'Club with no prior verified match');
    return {
      baselines: Object.fromEntries(clubGrid.map((penalty, i) => [penalty, baselines[i](home, away)])),
      opening: combine(
        model.change(h, opening(h, starters.home)),
        model.change(a, opening(a, starters.away)),
      ),
      reference: reference.forecast({ home, away }, starters.home, starters.away),
    };
  }
  // This second experiment conditions on a known list of unavailable regulars.
  // It cannot see the replacement used, their minutes or the match outcome.
  function replace(home: number, away: number, absent: Pair, rule: Rule): Adjustment {
    const { switches, close } = rules[rule];
    const h = model.teams.get(home)!,
      a = model.teams.get(away)!;
    const ah = substitutes(h, absent.home, switches, close);
    const aa = substitutes(a, absent.away, switches, close);
    // Losing a home player lowers the home margin. An away loss raises it.
    return {
      missing: absent,
      delta: combine(model.change(a, aa.weights), model.change(h, ah.weights)),
      required: ah.required + aa.required,
      covered: ah.covered + aa.covered,
    };
  }
  return { predict, replace, teams: model.teams, change: model.change };
}

export function forecasts(records: Fixture[], reserve = false) {
  const predictions: Forecast[] = [];
  const rounds = reserve ? [4, 15] : Array.from({ length: 10 }, (_, i) => 5 + i);
  for (const year of new Set(records.map((x) => x.year)))
    for (const round of rounds) {
      // Block 15 holds all finals together, with the fit frozen after round 14.
      const targets = records.filter(
        (x) => x.year === year && (round === 15 ? !x.regular : x.regular && x.game.round === round),
      );
      assert(targets.length > 0);
      const kickoff = targets.map((x) => x.game.start).sort()[0];
      const training = earlierGames(records, year, round, kickoff);
      const fitted = trainRound(training);
      const latest = training
        .map((d) => d.game.start)
        .sort()
        .at(-1)!;
      for (const { game, margin, starters, verified } of targets) {
        if (margin == null || !starters) continue;
        const { id, home, away, start } = game;
        assert(Date.parse(latest) < Date.parse(start));
        const forecast: Forecast = {
          id,
          home,
          away,
          year,
          round,
          start,
          latest,
          train: training.length,
          netAvailable: training.every((g) => g.netAvailable),
          ...fitted.predict(home, away, starters),
          actual: margin,
        };
        if (verified) {
          const byRule = {} as Record<Rule, Adjustment>;
          for (const name of Object.keys(rules) as Rule[]) {
            const absent: Pair = { home: [], away: [] };
            for (const side of sides) {
              const appeared = new Set(verified.replay.stints.flatMap((s) => s[side]));
              const team = fitted.teams.get(game[side])!;
              absent[side] = missing(team, appeared, rules[name].share);
            }
            byRule[name] = fitted.replace(home, away, absent, name);
          }
          forecast.conditions = byRule;
        }
        predictions.push(forecast);
      }
    }
  return predictions;
}

export const mean = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN;
const lowest = <T>(candidates: readonly T[], loss: (choice: T) => number) =>
  candidates.reduce((a, b) => (loss(b) < loss(a) ? b : a));
export type Spec = {
  clubPenalty: number;
  scales: Vector;
  selected: Signal;
  within: Signal;
  development: Vector;
  clubError: number;
  clubErrors: Record<number, number>;
};
export function chooseSpec(rows: Forecast[]): Spec {
  assert(
    rows.length && rows.every((f) => phase(f.year) === 'development'),
    'Only 2020–22 can set model parameters',
  );
  const clubLoss = (p: number) => mean(rows.map((f) => Math.abs(f.actual - f.baselines[p])));
  const clubPenalty = lowest(clubGrid, clubLoss);
  const clubErrors = Object.fromEntries(clubGrid.map((p) => [p, clubLoss(p)]));
  const scales = vector((k) => {
    if (k.startsWith('within')) return 1;
    let xy = 0,
      xx = 0;
    for (const f of rows) {
      xy += f.opening[k] * (f.actual - f.baselines[clubPenalty]);
      xx += f.opening[k] ** 2;
    }
    return xx > 0 ? Math.max(0, xy / xx) : 0;
  });
  const development = vector((k) =>
    mean(rows.map((f) => Math.abs(f.actual - f.baselines[clubPenalty] - f.opening[k] * scales[k]))),
  );
  const selected = lowest(signals, (k) => development[k]);
  const within = lowest(
    signals.filter((s) => s.startsWith('within')),
    (k) => development[k],
  );
  return { clubPenalty, scales, selected, within, development, clubError: clubLoss(clubPenalty), clubErrors };
}
