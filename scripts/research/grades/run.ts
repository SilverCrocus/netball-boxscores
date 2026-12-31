import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hash, loadSample } from '../sample';
import { calibration, trials } from '../impact/trials';
import { rejectedOutcomes } from '../impact/outcomes';
import { labels, stringify } from '../impact/write';
import { anchorStudy } from './anchor';
import { audit, forecast } from './audit';
import { pregame } from './before';
import { profiles, type Stored } from './cases';
import type { Matched } from './joint';
import { estimates } from './prices';
import type { Refitted } from './refit';
import { repeat } from './repeat';
import { compareChanges } from './swaps';
import { save, render, writeTables } from './report';

const read = (file: string) => JSON.parse(readFileSync('.artifacts/impact-' + file + '.json', 'utf8'));
const sample = loadSample();
const digest = hash(sample.map((f) => f.digest));
const original: Stored[] = read('evidence/profiles');
const study = read('evidence/assessment');
const fitted: {
  digest: string;
  seasons: Refitted[];
  rates: ReturnType<typeof estimates>;
  old: ReturnType<typeof calibration>;
} = read('grades/refits');
const joint: Matched = read('grades/joint');
for (const source of [study.ssn, fitted, joint])
  assert.equal(source.digest, digest, 'Rerun the evidence and grades on the same archive');
const data = trials(sample, rejectedOutcomes(sample));
assert.deepEqual(fitted.old, calibration(data));
assert.deepEqual(fitted.rates, estimates(data));
const { clubs } = labels();
console.log('Reconstructing earlier rotations, without using end-of-season grades');
const before = pregame(sample, data);
const anchor = anchorStudy(data, fitted.old.revised, before.seenPlayer);
console.log('Comparing every player to each named replacement');
const { rows, ...coverage } = profiles(
  sample,
  original,
  fitted.seasons,
  joint,
  fitted.rates.split,
  clubs,
  fitted.old.revised,
  anchor.factors,
);
assert.equal(coverage.focal.cases, study.counts.stable);
const scores = forecast(data, before),
  validation = audit(scores);
const mid = repeat(sample, fitted.rates.split);
const changes = compareChanges(sample, fitted.old.revised, fitted.rates.split.seen);
const index = {
  version: 3,
  digest,
  publication: false,
  coverage,
  validation,
  mid,
  changes,
  rates: fitted.rates,
  previous: fitted.old,
  joint: { n: joint.n, used: joint.draws, critical: joint.critical },
};
save('summary.json', stringify(index) + '\n');
save('players.json', stringify(rows) + '\n');
save('games.json', stringify(scores) + '\n');
writeTables(rows, scores, mid);
render(rows, validation, clubs);
console.log(
  coverage.grades,
  coverage.focal.cases,
  'original cases,',
  coverage.focal.strict,
  'historical checks,',
  coverage.focal.joint,
  'joint signs',
);
console.log(
  'Mean error',
  validation.test.models.split.mae,
  'against clubs',
  validation.test.models.clubs.mae,
);
