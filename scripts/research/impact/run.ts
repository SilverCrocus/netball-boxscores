// Research builds have no database, Worker or deployment imports.
import { existsSync } from 'node:fs';
import { loadSample } from '../sample';
import { loadExternal, fullAppearances } from './outcomes';
import { externalDir } from './external';
import { assess } from './assessment';
import { seasonProfiles } from './profiles';
import { saveStudy } from './write';

const sample = loadSample();
const external = existsSync(externalDir) ? loadExternal() : [];
if (!external.length)
  console.warn('No external data. Run npm run impact:rotations to include the New Zealand minutes check.');
const study = assess(sample, external);
const personal = fullAppearances(sample);
const profiles = [2026, 2025, 2024, 2023, 2022, 2021, 2020].flatMap((year) => {
  console.log(year, 'refitting full regulation matches');
  return seasonProfiles(sample, year, study.report.scale.revised, study.slopes, 2000, personal);
});
saveStudy(sample, external, profiles, study);
