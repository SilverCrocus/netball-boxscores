import assert from 'node:assert/strict';
import type { Trial } from '../impact/trials';
import { generator } from '../impact/resample';
import { sumTimes } from '../../../src/lib/sport/court';

// Two rates, never a coefficient for an individual athlete. Earlier SSN rounds
// provide the rotation and skill inputs. Only development years set the rates.
export type Rates = { seen: number; projected: number };
export type Example = { x: number; z: number; y: number };
export function rates(training: Example[], penalty: number): Rates {
  assert(training.length && Number.isFinite(penalty) && penalty >= 0);
  let xx = 0,
    zz = 0,
    xz = 0,
    xy = 0,
    zy = 0;
  for (const { x, z, y } of training) {
    assert([x, z, y].every(Number.isFinite));
    xx += x * x;
    zz += z * z;
    xz += x * z;
    xy += x * y;
    zy += z * y;
  }
  xx *= 1 + penalty;
  zz *= 1 + penalty;
  // Minimise the convex quadratic on the nonnegative quadrant. At a
  // boundary refit the remaining feature instead of clipping two OLS slopes.
  const candidates = [
    { seen: xx ? Math.max(0, xy / xx) : 0, projected: 0 },
    { seen: 0, projected: zz ? Math.max(0, zy / zz) : 0 },
  ];
  const det = xx * zz - xz * xz;
  if (det > 1e-12 * xx * zz) {
    const seen = (xy * zz - zy * xz) / det,
      projected = (zy * xx - xy * xz) / det;
    if (seen >= 0 && projected >= 0) candidates.push({ seen, projected });
  }
  const objective = ({ seen: a, projected: b }: Rates) =>
    xx * a * a + zz * b * b + 2 * (a * b * xz - xy * a - zy * b);
  return candidates.reduce((a, b) => (objective(a) <= objective(b) ? a : b));
}

export const single = (x: Trial) => x.people.length === 1;
export const primary = (x: Trial) => x.stage === 'recent' && single(x);
export function development(data: Trial[]) {
  const dev = data.filter((x) => x.stage === 'development');
  assert(dev.length && dev.every((x) => x.year >= 2020 && x.year <= 2022 && x.round >= 5 && x.round <= 14));
  return dev;
}
export function signedLoad(x: Pick<Trial, 'home' | 'required' | 'plans'>) {
  // Missing home regulars lower home margin for a positive contribution.
  const load = x.plans.map(
    (p) => sumTimes(p.weights.filter(([, w]) => w > 0).map(([, w]) => w)) + sumTimes(p.unknown),
  );
  assert(Math.abs(sumTimes(load) - x.required) < 1e-8);
  return sumTimes(load.map((s, i) => (x.plans[i].club === x.home ? -s : s)));
}
export type Approach = 'split' | 'together' | 'separate' | 'time' | 'player';
export function inputs(t: Trial, method: Approach) {
  const { revised: r, observed: d, player: p } = t.values;
  switch (method) {
    case 'split':
      return { offset: r.offset, x: d.signal, z: r.signal - d.signal };
    case 'together':
      return { offset: r.offset, x: r.signal, z: 0 };
    case 'separate':
      return { offset: r.offset, x: p.signal, z: r.signal - p.signal };
    case 'time':
      return { offset: 0, x: signedLoad(t), z: 0 };
    case 'player':
      return { offset: p.offset, x: p.signal, z: 0 };
  }
}
export function fit(data: Trial[], method: Approach = 'split', penalty = 1) {
  return rates(
    development(data).map((t) => {
      const { offset, x, z } = inputs(t, method);
      return { x, z, y: t.actual - t.base - offset };
    }),
    penalty,
  );
}
export function estimates(data: Trial[]) {
  return {
    split: fit(data),
    common: fit(data, 'together'),
    separate: fit(data, 'separate'),
    time: fit(data, 'time', 0),
    player: fit(data, 'player'),
    single: fit(data.filter(single)),
    noPenalty: fit(data, 'split', 0),
    half: fit(data, 'split', 0.5),
    double: fit(data, 'split', 2),
  };
}

export function price(a: Rates, offset: number, seen: number, total: number) {
  return offset + a.seen * seen + a.projected * (total - seen);
}
export function predictions(
  t: Trial,
  model: ReturnType<typeof estimates>,
  incumbent: { revised: number; original: number; player: number; oldPlayer: number },
) {
  const estimate = (r: Rates, m: Approach = 'split') => {
    const { offset, x, z } = inputs(t, m);
    return t.base + offset + r.seen * x + r.projected * z;
  };
  const old = (k: keyof typeof incumbent) => t.base + t.values[k].offset + incumbent[k] * t.values[k].signal;
  return {
    clubs: t.base,
    first: old('original'),
    current: old('revised'),
    currentPlayer: old('player'),
    firstPlayer: old('oldPlayer'),
    time: estimate(model.time, 'time'),
    player: estimate(model.player, 'player'),
    split: estimate(model.split),
    common: estimate(model.common, 'together'),
    separate: estimate(model.separate, 'separate'),
    single: estimate(model.single),
    noPenalty: estimate(model.noPenalty),
    half: estimate(model.half),
    double: estimate(model.double),
  };
}
export type Prediction = ReturnType<typeof predictions>;
export type Model = keyof Prediction;

// Use exactly the historical whole-round development draws for paired
// comparisons. No results from 2023 onwards may set either rate.
export function pairedRates(data: Trial[], n: number, seed = 20261228, excludeYear?: number) {
  const dev = development(data);
  const blocks = [2020, 2021, 2022]
    .filter((y) => y !== excludeYear)
    .map((y) => Array.from({ length: 10 }, (_, i) => dev.filter((d) => d.year === y && d.round === i + 5)));
  const next = generator(seed);
  return Array.from({ length: n }, () => {
    const sample = blocks.flatMap((year) => year.flatMap(() => year[next(year.length)]));
    return { split: fit(sample), current: fit(sample, 'together', 0).seen };
  });
}
