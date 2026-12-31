import assert from 'node:assert/strict';
import { sumTimes } from '../../src/lib/sport/court';
import { type Forecast, type Rule, type Spec, mean, phase, phases, rules } from './forecasts';
import { type Signal } from './fit';

export type Scenario = 'opening' | Rule;
export type Model = 'clubs' | 'reference' | Signal;

export function predicted(f: Forecast, spec: Spec, scenario: Scenario, model: Model) {
  const baseline = f.baselines[spec.clubPenalty];
  if (model === 'clubs') return baseline;
  if (model === 'net') assert(f.netAvailable, 'No Net Points in this season');
  if (model === 'reference') {
    assert.equal(scenario, 'opening');
    return f.reference;
  }
  const values = scenario === 'opening' ? f.opening : f.conditions?.[scenario]?.delta;
  assert(values, 'Conditional forecast requires a verified target');
  return baseline + values[model] * spec.scales[model];
}

// Pair each fixture with its own baseline. Resample complete rounds within
// season, keeping all games from the same round together, including doubleheaders.
export function pairedRange(rows: { year: number; round: number; delta: number }[], draws = 10000) {
  if (!rows.length) return null;
  const includeExtra = rows.some((r) => r.round === 4 || r.round === 15);
  const includeStandard = rows.some((r) => r.round >= 5 && r.round <= 14);
  const standard = Array.from({ length: 10 }, (_, i) => i + 5);
  const rounds = includeExtra ? (includeStandard ? [4, ...standard, 15] : [4, 15]) : standard;
  assert(rows.every((r) => rounds.includes(r.round)));
  const blocks = [...new Set(rows.map((r) => r.year))].map((year) =>
    rounds.map((round) => {
      const block = rows.filter((f) => f.year === year && f.round === round);
      return [sumTimes(block.map((f) => f.delta)), block.length];
    }),
  );
  let seed = 20261227;
  const pick = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed * rounds.length) / 4294967296);
  };
  const values: number[] = [];
  for (let k = 0; k < draws; k++) {
    let sum = 0,
      n = 0;
    for (const season of blocks)
      for (let i = 0; i < rounds.length; i++) {
        const [d, count] = season[pick()];
        sum += d;
        n += count;
      }
    if (n) values.push(sum / n);
  }
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  return [values[Math.floor(values.length * 0.025)], values[Math.ceil(values.length * 0.975) - 1]];
}

export function evaluate(group: Forecast[], spec: Spec, scenario: Scenario, model: Model, interval = true) {
  const applicable = group.filter((f) => model !== 'net' || f.netAvailable);
  const rows = applicable.filter((f) => scenario === 'opening' || f.conditions?.[scenario]?.required);
  const adjustments = scenario === 'opening' ? [] : rows.map((f) => f.conditions![scenario]);
  const required = sumTimes(adjustments.map((c) => c.required));
  const covered = sumTimes(adjustments.map((c) => c.covered));
  const changes = rows.map((f) => {
    const club = predicted(f, spec, scenario, 'clubs');
    const pred = predicted(f, spec, scenario, model);
    const baseError = Math.abs(club - f.actual);
    const error = Math.abs(pred - f.actual);
    assert(Number.isFinite(error));
    return {
      year: f.year,
      round: f.round,
      delta: error - baseError,
      error,
      baseError,
      size: Math.abs(pred - club),
    };
  });
  const mae = (key: 'error' | 'baseError') => mean(changes.map((c) => c[key]));
  const rmse = (key: 'error' | 'baseError') => Math.sqrt(mean(changes.map((c) => c[key] ** 2)));
  return {
    scenario,
    model,
    games: rows.length,
    eligible: applicable.filter((f) => f.conditions).length,
    absences: sumTimes(adjustments.map((c) => c.missing.home.length + c.missing.away.length)),
    supported: adjustments.filter((c) => c.covered > 0).length,
    complete: adjustments.filter((c) => c.required > 0 && c.required === c.covered).length,
    seconds: required,
    covered,
    coverage: required ? covered / required : null,
    baseline: mae('baseError'),
    mae: mae('error'),
    delta: mean(changes.map((c) => c.delta)),
    rmse: rmse('error'),
    clubRmse: rmse('baseError'),
    meanMove: mean(changes.map((c) => c.size)),
    range: interval ? pairedRange(changes) : null,
    better: changes.filter((c) => c.delta < -1e-9).length,
    worse: changes.filter((c) => c.delta > 1e-9).length,
  };
}
export function validation(rows: Forecast[], spec: Spec) {
  const candidates = [spec.within, 'net', 'share'] as const;
  const trials = phases.map((stage) => {
    const group = rows.filter((f) => phase(f.year) === stage);
    const forScenario = (scenario: Scenario) => evaluate(group, spec, scenario, spec.selected);
    return {
      stage,
      opening: [...candidates, 'reference' as const].map((m) => evaluate(group, spec, 'opening', m)),
      conditional: candidates.map((m) => evaluate(group, spec, 'exact', m)),
      main: forScenario('exact'),
      sensitivity: (Object.keys(rules) as Rule[]).filter((k) => k !== 'exact').map(forScenario),
    };
  });
  const annual = [...new Set(rows.map((f) => f.year))].map((year) => {
    const group = rows.filter((f) => f.year === year);
    const model = spec.selected === 'net' && !group[0].netAvailable ? spec.within : spec.selected;
    return {
      year,
      stage: phase(year),
      opening: evaluate(group, spec, 'opening', model, false),
      conditional: evaluate(group, spec, 'exact', model, false),
    };
  });
  const test = trials.find((t) => t.stage === 'test')!.main;
  const repeat = trials.find((t) => t.stage === 'recheck')!.main;
  const checks = {
    enoughFixtures: test.games >= 30,
    absoluteBenefit: test.delta <= -0.25,
    intervalBelowZero: !!test.range && test.range[1] < 0,
    rmse: test.rmse <= test.clubRmse,
    replication: repeat.delta < 0,
  };
  return { spec, trials, annual, checks, passed: Object.values(checks).every(Boolean) };
}
