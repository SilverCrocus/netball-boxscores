import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mean } from '../forecasts';
import { hash, loadSample } from '../sample';
import { central, generator } from '../impact/resample';
import { previous, trials } from '../impact/trials';
import { rejectedOutcomes } from '../impact/outcomes';
import { atScale, key } from '../impact/quality';
import type { Profile } from '../impact/profiles';
import { facts } from './coverage';
import { fit, price, pairedRates } from './prices';
import { components } from './refit';

const folder = '.artifacts/impact-grades';
const records = loadSample(),
  digest = hash(records.map((g) => g.digest));
const input = JSON.parse(readFileSync('.artifacts/impact-evidence/assessment.json', 'utf8'));
assert.equal(input.ssn.digest, digest);
const original: Profile[] = JSON.parse(readFileSync('.artifacts/impact-evidence/profiles.json', 'utf8'));
const focus = original.filter((p) => p.checks.regular && facts(p).exactStable);
const data = trials(records, rejectedOutcomes(records));
// Follow-up after seeing marginal intervals. The group stays fixed, while
// draws keep rates common across all years and fixtures common within a year.
const seed = 27182818,
  n = 5000;
const prices = fit(data);
const conversions = pairedRates(data, n, seed);
const series = [];
for (const year of [...new Set(focus.map((p) => p.year))]) {
  const group = focus.filter((x) => x.year === year);
  const keys = new Set(group.map((p) => key(p.club, p.id)));
  const games = records.flatMap((f) => (f.regular && f.year === year && f.verified ? [f.verified] : []));
  const history = previous(records, year);
  const fixed = components(games, history, keys);
  const resampled = generator(seed + year);
  const excluded = year <= 2022 ? pairedRates(data, n, seed, year) : conversions;
  const reference = year <= 2022 ? fit(data.filter((d) => d.year !== year)) : prices;
  console.log(year, 'Checking', group.length, 'cases across', n, 'matched draws');
  const sample = group.map((p) => {
    const value = fixed.get(key(p.club, p.id))!;
    return {
      year,
      id: p.id,
      club: p.club,
      split: price(prices, value.offset, value.seen, value.signal),
      current: p.computed.raw,
      excluded: price(reference, value.offset, value.seen, value.signal),
      draws: [] as ({ split: number; current: number; excluded: number } | null)[],
    };
  });
  for (let i = 0; i < n; i++) {
    const terms = components(
      games.map(() => games[resampled(games.length)]),
      history,
      keys,
    );
    for (const p of sample) {
      const v = terms.get(key(p.club, p.id));
      p.draws.push(
        v
          ? {
              split: price(conversions[i].split, v.offset, v.seen, v.signal),
              current: atScale(v, conversions[i].current),
              excluded: price(excluded[i].split, v.offset, v.seen, v.signal),
            }
          : null,
      );
    }
  }
  series.push(...sample);
}
type Series = typeof series;
function joint(group: Series, method: 'split' | 'current') {
  const spread = group.map((p) => {
    const values = p.draws.flatMap((d) => (d ? [d[method]] : []));
    const avg = mean(values);
    return Math.sqrt(mean(values.map((v) => (v - avg) ** 2)));
  });
  assert(spread.every((x) => Number.isFinite(x) && x > 0));
  const maxima = Array.from({ length: n }, (_, i) => {
    if (group.some((p) => p.draws[i] == null)) return null;
    return Math.max(...group.map((p, j) => Math.abs(p.draws[i]![method] - p[method]) / spread[j]));
  })
    .filter((x): x is number => x !== null)
    .sort((a, b) => a - b);
  assert(maxima.length >= 0.975 * n, 'Too few complete draws to compare simultaneous coverage');
  const critical = maxima[Math.ceil(0.95 * maxima.length) - 1];
  const rows = group.map((p, j) => {
    const value = p[method],
      radius = critical * spread[j];
    const available = p.draws.flatMap((d) => (d ? [d[method]] : []));
    return {
      value,
      spread: spread[j],
      individual: central(available),
      joint: [value - radius, value + radius],
      available: available.length,
    };
  });
  return { draws: maxima.length, critical, rows };
}
const split = joint(series, 'split'),
  current = joint(series, 'current');
const rows = series.map((s, i) => ({
  year: s.year,
  club: s.club,
  id: s.id,
  current: current.rows[i],
  split: split.rows[i],
  excluded:
    s.year <= 2022
      ? { estimate: s.excluded, range: central(s.draws.flatMap((d) => (d ? [d.excluded] : []))) }
      : null,
}));
const summary = {
  seed,
  n,
  digest,
  draws: split.draws,
  critical: { split: split.critical, current: current.critical },
  rows,
};
mkdirSync(folder, { recursive: true, mode: 0o700 });
writeFileSync(folder + '/joint-draws.json', JSON.stringify(series) + '\n', { mode: 0o600 });
writeFileSync(folder + '/joint.json', JSON.stringify(summary) + '\n', { mode: 0o600 });
console.log(
  'Joint draws',
  summary.draws,
  'positive joint minima',
  rows.filter((x) => x.split.joint[0] > 0).length,
);

export type Matched = typeof summary;
