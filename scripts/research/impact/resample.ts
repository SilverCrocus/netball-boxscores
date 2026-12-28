import assert from 'node:assert/strict';
import { calibration, type Trial } from './trials';

// Repeatable draws for sensitivity analysis. Never resample players independently
// of the game in which they faced one another.
export function generator(seed: number) {
  let state = seed;
  return (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((n * state) / 4294967296);
  };
}
export function central(values: number[]) {
  if (!values.length) return null;
  const a = [...values].sort((x, y) => x - y);
  assert(a.every(Number.isFinite));
  return [a[Math.floor(0.025 * a.length)], a[Math.ceil(0.975 * a.length) - 1]] as [number, number];
}
export function refitSlopes(rows: Trial[], count: number) {
  const dev = rows.filter((x) => x.stage === 'development');
  const blocks = [2020, 2021, 2022].map((y) =>
    Array.from({ length: 10 }, (_, i) => dev.filter((x) => x.year === y && x.round === i + 5)),
  );
  const pick = generator(20261228);
  const scales: number[] = [];
  for (let i = 0; i < count; i++) {
    const draw: Trial[] = [];
    for (const season of blocks)
      for (let j = 0; j < season.length; j++) draw.push(...season[pick(season.length)]);
    if (draw.length) scales.push(calibration(draw).revised);
  }
  return scales;
}

// For the two independent leagues, sample entire scheduled rounds within the
// same season, including rounds without an absence. Never pool league outcomes.
export function minuteInterval(
  cases: Trial[],
  scheduled: { year: number; round: number }[],
  masked: boolean,
  vs: 'original' | 'spare',
) {
  const pick = generator(20261228);
  const years = [...new Set(scheduled.map((x) => x.year))].sort();
  const blocks = years.map((y) =>
    [...new Set(scheduled.filter((a) => a.year === y && a.round >= 5).map((a) => a.round))]
      .sort((a, b) => a - b)
      .map((r) => {
        const rows = cases.filter((x) => x.year === y && x.round === r);
        return rows.map((row) => {
          const test = masked ? row.masked! : row.minutes[0];
          return test.revised - test[vs];
        });
      }),
  );
  assert(blocks.flat(2).length === cases.length);
  const samples: number[] = [];
  for (let j = 0; j < 10000; j++) {
    let error = 0,
      n = 0;
    for (const season of blocks)
      for (let i = 0; i < season.length; i++)
        for (const v of season[pick(season.length)]) {
          error += v;
          n++;
        }
    if (n) samples.push(error / n);
  }
  return central(samples);
}
