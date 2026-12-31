// Secondary exploration. The first experiment calibrates on starters. This
// re-estimates the conversion to margin using only actual non-participation.
import assert from 'node:assert/strict';
import { sumTimes } from '../../src/lib/sport/court';
import { pairedRange } from './evaluate';
import { earlierGames, mean, phase, type Forecast, type Spec } from './forecasts';
import { fitPlayers } from './fit';
import { substitutes, supported, type Difference, type Rotation } from './rotations';
import { sides, type Checked, type Fixture, type Side } from './sample';

export const variants = ['exact', 'switch', 'cap', 'close', 'onlyAbsent', 'roleMean', 'minutes'] as const;
export type Variant = (typeof variants)[number];
export interface Scenario {
  f: Forecast;
  features: Record<Variant, number>;
  evidence: { required: number; exact: number; switch: number; cap: number; close: number };
  allUnlisted: boolean;
  first: boolean;
  count: number;
  soloSupport: boolean | null;
  sides: { club: number; original: number; exact: number; switch: number; cap: number }[];
}

function before(team: Rotation) {
  return new Map([...team.players].map(([p, u]) => [p, u.seconds / team.seconds]));
}
// A diagnostic measured after the forecast. Divide the absolute discrepancies
// by two since one minute transferred is a minute lost and a minute gained.
function minutesMoved(game: Checked, side: Side, prior: Difference, change: Difference) {
  const obs = new Map<number, number>();
  const duration = sumTimes(game.replay.stints.map((s) => s.seconds));
  for (const s of game.replay.stints)
    for (const p of s[side]) obs.set(p, (obs.get(p) ?? 0) + s.seconds / duration);
  let sum = 0;
  for (const p of new Set([...prior.keys(), ...obs.keys()]))
    sum += Math.abs((obs.get(p) ?? 0) - (prior.get(p) ?? 0) + (change.get(p) ?? 0));
  return 30 * sum;
}
export function scenarios(records: Fixture[], rows: Forecast[]) {
  const observed: Scenario[] = [];
  const absences = new Set<string>();
  const fits = new Map<string, ReturnType<typeof fitPlayers>>();
  for (const f of rows) {
    const scenario = f.conditions?.exact;
    if (!f.netAvailable || !scenario?.required) continue;
    const target = records.find((d) => d.game.id === f.id)!.verified!;
    const cohort = f.year + '-' + f.round;
    let model = fits.get(cohort);
    if (!model) {
      const start = rows
        .filter((r) => r.year === f.year && r.round === f.round)
        .map((x) => x.start)
        .sort()[0];
      const training = earlierGames(records, f.year, f.round, start);
      assert.equal(training.length, f.train);
      model = fitPlayers(training);
      fits.set(cohort, model);
    }
    const x: Scenario = {
      f,
      features: { exact: 0, switch: 0, cap: 0, close: 0, onlyAbsent: 0, roleMean: 0, minutes: 0 },
      evidence: { required: 0, exact: 0, switch: 0, cap: 0, close: 0 },
      allUnlisted: true,
      first: true,
      count: 0,
      soloSupport: null,
      sides: [],
    };
    for (const side of sides) {
      const out = scenario.missing[side];
      if (!out.length) continue;
      const club = f[side],
        team = model.teams.get(club)!;
      const sign = side === 'away' ? 1 : -1;
      const prior = before(team);
      const exact = substitutes(team, out);
      const flexible = substitutes(team, out, true);
      const cap = substitutes(team, out, true, false, true);
      if (scenario.missing.home.length + scenario.missing.away.length === 1) x.soloSupport = supported(cap);
      const close = substitutes(team, out, false, true);
      x.evidence.required += exact.required;
      for (const [name, result] of [
        ['exact', exact],
        ['switch', flexible],
        ['cap', cap],
        ['close', close],
      ] as const) {
        x.features[name] += sign * model.change(team, result.weights).net;
        x.evidence[name] += result.covered;
      }
      // Ablate backup quality while holding the same supported minutes fixed.
      const only = new Map([...cap.weights].filter(([, w]) => w > 0));
      x.features.onlyAbsent += sign * model.change(team, only).net;
      const unavailable = new Map(out.map((p) => [p, prior.get(p)!]));
      x.features.roleMean += sign * model.change(team, unavailable).net;
      x.features.minutes += sign * sumTimes([...unavailable.values()]);
      x.sides.push({
        club,
        original: minutesMoved(target, side, prior, new Map()),
        exact: minutesMoved(target, side, prior, exact.weights),
        switch: minutesMoved(target, side, prior, flexible.weights),
        cap: minutesMoved(target, side, prior, cap.weights),
      });
      for (const p of out) {
        x.count++;
        const id = [f.year, club, p].join('/');
        if (absences.has(id)) x.first = false;
        absences.add(id);
        if (target.named.has(p)) x.allUnlisted = false;
      }
    }
    assert(Math.abs(x.features.exact - scenario.delta.net) < 1e-7);
    assert(Math.abs(x.features.switch - f.conditions!.switch.delta.net) < 1e-7);
    observed.push(x);
  }
  return observed;
}

export function slope(rows: Scenario[], k: Variant, penalty: number) {
  let xx = 0,
    xy = 0;
  for (const x of rows) {
    const z = x.features[k];
    xy += z * (x.f.actual - x.f.baselines[penalty]);
    xx += z * z;
  }
  return xx > 0 ? Math.max(0, xy / xx) : 0;
}
const changed = (x: Scenario, k: Variant, scale: number, penalty: number) => {
  const base = x.f.baselines[penalty];
  const move = x.features[k] * scale;
  const baseline = Math.abs(x.f.actual - base);
  const error = Math.abs(x.f.actual - base - move);
  return { id: x.f.id, year: x.f.year, round: x.f.round, baseline, error, move, delta: error - baseline };
};
export function contrast(rows: Scenario[], k: Variant, scale: number, penalty: number) {
  const a = rows.map((x) => changed(x, k, scale, penalty));
  const diff = a.map((d) => d.delta);
  const total = sumTimes(diff);
  const omitOne =
    a.length > 1
      ? [(total - Math.max(...diff)) / (a.length - 1), (total - Math.min(...diff)) / (a.length - 1)]
      : null;
  const missing = sumTimes(rows.map((x) => x.evidence.required));
  const coverage = ['onlyAbsent', 'minutes', 'roleMean'].includes(k)
    ? null
    : sumTimes(rows.map((x) => x.evidence[k as keyof Scenario['evidence']])) / missing;
  return {
    model: k,
    scale,
    games: rows.length,
    coverage,
    baseline: mean(a.map((x) => x.baseline)),
    mae: mean(a.map((x) => x.error)),
    delta: mean(diff),
    range: pairedRange(a),
    rmse: Math.sqrt(mean(a.map((d) => d.error ** 2))),
    clubRmse: Math.sqrt(mean(a.map((d) => d.baseline ** 2))),
    better: diff.filter((n) => n < -1e-9).length,
    worse: diff.filter((n) => n > 1e-9).length,
    omitOne,
  };
}

export function explore(rows: Scenario[], spec: Spec, reserve: Scenario[]) {
  const dev = rows.filter((x) => phase(x.f.year) === 'development');
  const test = rows.filter((x) => phase(x.f.year) === 'test');
  const repeat = rows.filter((x) => phase(x.f.year) === 'recheck');
  const later = [...test, ...repeat];
  const penalty = spec.clubPenalty;
  const fit = (k: Variant) => slope(dev, k, penalty);
  const run = (sample: Scenario[]) => variants.map((k) => contrast(sample, k, fit(k), penalty));
  const fixed = { development: run(dev), test: run(test), recheck: run(repeat), combined: run(later) };
  const annual = [2023, 2024, 2025, 2026].map((year) => {
    const past = rows.filter((x) => x.f.year >= 2020 && x.f.year < year);
    const now = rows.filter((x) => x.f.year === year);
    const expanding = (k: Variant) => contrast(now, k, slope(past, k, penalty), penalty);
    return {
      year,
      exact: expanding('exact'),
      switch: expanding('switch'),
      cap: expanding('cap'),
      fixed: contrast(now, 'cap', fit('cap'), penalty),
    };
  });
  const capped = fit('cap');
  const samePlayers = fit('onlyAbsent');
  const namedValue = later.map((x) => {
    const full = changed(x, 'cap', capped, penalty),
      reduced = changed(x, 'onlyAbsent', samePlayers, penalty);
    return { year: x.f.year, round: x.f.round, delta: full.error - reduced.error };
  });
  const clubChecks = [...new Set(later.flatMap((x) => [x.f.home, x.f.away]))].sort().map((club) => {
    const others = (x: Scenario) => x.f.home !== club && x.f.away !== club;
    const scale = slope(dev.filter(others), 'cap', penalty);
    return { club, ...contrast(later.filter(others), 'cap', scale, penalty) };
  });
  const changingClubs = [1, 3, 6, 10].map((p) => ({
    penalty: p,
    ...contrast(later, 'cap', slope(dev, 'cap', p), p),
  }));
  const sides = later.flatMap((r) => r.sides);
  const workload = {
    teamGames: sides.length,
    original: mean(sides.map((s) => s.original)),
    exact: mean(sides.map((s) => s.exact)),
    switch: mean(sides.map((s) => s.switch)),
    cap: mean(sides.map((s) => s.cap)),
  };
  const check = (x: Scenario[]) => contrast(x, 'cap', capped, penalty);
  return {
    fixed,
    annual,
    workload,
    clubChecks,
    changingClubs,
    oneMissing: check(later.filter((x) => x.count === 1)),
    oneSupported: check(later.filter((x) => x.soloSupport)),
    manyMissing: check(later.filter((x) => x.count > 1)),
    firstSoloUnlisted: check(later.filter((x) => x.count === 1 && x.first && x.allUnlisted)),
    reserve: check(reserve),
    reserveSolo: check(reserve.filter((x) => x.count === 1)),
    first: check(later.filter((x) => x.first)),
    unlisted: check(later.filter((x) => x.allUnlisted)),
    namedValue: { delta: mean(namedValue.map((x) => x.delta)), range: pairedRange(namedValue) },
  };
}
