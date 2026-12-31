import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hash, loadSample } from '../sample';
import { trials, calibration } from '../impact/trials';
import { rejectedOutcomes } from '../impact/outcomes';
import { estimates, pairedRates } from './prices';
import { refitYear } from './refit';

const folder = '.artifacts/impact-grades';
const sample = loadSample();
const source = JSON.parse(readFileSync('.artifacts/impact-evidence/assessment.json', 'utf8'));
const digest = hash(sample.map((x) => x.digest));
assert.equal(digest, source.ssn.digest);
const rows = trials(sample, rejectedOutcomes(sample));
const old = calibration(rows);
assert(Math.abs(old.revised - source.validation.scale.revised) < 1e-10);
const rates = estimates(rows);
const draws = pairedRates(rows, 2000);
mkdirSync(folder, { recursive: true, mode: 0o700 });
const seasons = [];
for (const year of [2026, 2025, 2024, 2023, 2022, 2021, 2020]) {
  console.log(year, 'Replaying matched whole-game draws for both formulas');
  const yearResults = refitYear(sample, year, rates.split, old.revised, draws);
  seasons.push(...yearResults);
}
const result = JSON.stringify({ digest, rates, old, seasons }, (_, v) => {
  if (typeof v === 'number') assert(Number.isFinite(v));
  return v;
});
writeFileSync(folder + '/refits.json', result + '\n', { mode: 0o600 });
console.log('Computed', seasons.length, 'paired player seasons.');
