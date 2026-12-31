import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { explore, scenarios, variants, type Scenario } from './absence';
import { availability, seasonAudit } from './evidence';
import { validation, predicted } from './evaluate';
import { chooseSpec, forecasts, phase } from './forecasts';
import { hash, loadSample } from './sample';
import { substitutions } from './substitutions';

const out = '.artifacts/impact-study';
const write = (name: string, text: string) => writeFileSync(join(out, name), text, { mode: 0o600 });
function cell(value: unknown) {
  if (value == null) return '';
  if (typeof value === 'number') {
    assert(Number.isFinite(value));
    return String(value);
  }
  const text = String(value);
  return '"' + (/^[-=+@\t\r]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
}
function table(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return write(name + '.csv', '');
  const keys = Object.keys(rows[0]);
  write(
    name + '.csv',
    [keys.join(','), ...rows.map((row) => keys.map((k) => cell(row[k])).join(','))].join('\n') + '\n',
  );
}

function run() {
  const fixtures = loadSample();
  const audit = seasonAudit(fixtures);
  const development = forecasts(fixtures.filter((f) => phase(f.year) === 'development'));
  const spec = chooseSpec(development);
  const rows = forecasts(fixtures);
  const reserve = forecasts(
    fixtures.filter((f) => f.year >= 2023),
    true,
  );
  assert.equal(rows.length, 400);
  assert.equal(reserve.length, 32);
  assert.deepEqual(
    rows.filter((f) => phase(f.year) === 'development'),
    development,
  );
  assert(rows.every((f) => !reserve.some((r) => r.id === f.id)));
  const initial = validation(rows, spec);
  const cases = scenarios(fixtures, rows);
  const held = scenarios(fixtures, reserve);
  const exploratory = explore(cases, spec, held);
  const people = availability(fixtures);
  const switches = substitutions(fixtures);
  const after = cases.filter((s) => s.f.year >= 2023);
  const players = people.filter((p) => p.year === 2026);
  const fingerprint = hash(fixtures.map((d) => d.digest));
  const summary = {
    fingerprint,
    audit,
    initial,
    exploratory,
    substitutions: switches.summary,
    publishedImpact: false,
    eligible: rows.filter((r) => r.conditions).length,
    reserveEligible: reserve.filter((f) => f.conditions).length,
    after: after.length,
    regulars: players.filter((p) => p.regular).length,
    supported: players.filter((p) => p.regular && p.direct).length,
  };
  const details = (row: Scenario) => {
    const { f, features, evidence } = row;
    const a = f.conditions!.exact;
    const club = f.baselines[spec.clubPenalty];
    const candidate = exploratory.fixed.development.find((s) => s.model === 'cap')!;
    return {
      year: f.year,
      block: f.round,
      game: f.id,
      stage: f.round === 4 || f.round === 15 ? 'reserve' : phase(f.year),
      home: f.home,
      away: f.away,
      missingHome: a.missing.home.join(' '),
      missingAway: a.missing.away.join(' '),
      regulars: row.count,
      supportedSingle: row.soloSupport,
      allUnlisted: row.allUnlisted,
      firstObserved: row.first,
      actual: f.actual,
      club,
      original: predicted(f, spec, 'exact', spec.selected),
      capped: club + features.cap * candidate.scale,
      seconds: evidence.required,
      coveredSameBibs: evidence.exact,
      coveredSwitch: evidence.switch,
      coveredCap: evidence.cap,
      ...Object.fromEntries(variants.map((k) => ['input_' + k, features[k]])),
    };
  };
  mkdirSync(out, { recursive: true, mode: 0o700 });
  write('validation.json', JSON.stringify(summary, null, 2) + '\n');
  table('coverage', audit);
  table(
    'archive',
    fixtures.map((d) => ({
      season: d.year,
      match: d.game.id,
      competition: d.game.feed,
      round: d.game.round,
      finals: !d.regular,
      start: d.game.start,
      home: d.game.home,
      away: d.game.away,
      verified: !!d.verified,
      excluded: d.reason,
      periodSeconds: d.periods.join(' '),
      sha256: d.digest,
    })),
  );
  table(
    'forecasts',
    [...rows, ...reserve].map((f) => ({
      year: f.year,
      block: f.round,
      id: f.id,
      home: f.home,
      away: f.away,
      start: f.start,
      lastTrainingStart: f.latest,
      trainingMatches: f.train,
      verified: !!f.conditions,
      actual: f.actual,
      baseline: f.baselines[spec.clubPenalty],
      lineup: f.reference,
      within: predicted(f, spec, 'opening', spec.within),
      net: f.netAvailable ? predicted(f, spec, 'opening', 'net') : null,
      share: predicted(f, spec, 'opening', 'share'),
    })),
  );
  table('absences', [...cases, ...held].map(details));
  table('substitutions', switches.events);
  table(
    'player-evidence',
    people.map(({ options, ...p }) => ({
      ...p,
      standIns: p.year === 2026 ? options.map((o) => o.name + ' ' + o.minutes.toFixed(2)).join(' | ') : null,
    })),
  );
  const data = JSON.stringify({ summary, people }).replaceAll('<', '\\u003c');
  const template = readFileSync('scripts/research/report.html', 'utf8');
  assert(template.includes('<!--STUDY-->'));
  write(
    'CentrePass-Impact.html',
    template.replace('<!--STUDY-->', () => data),
  );
  console.log(
    'Archive',
    fingerprint,
    fixtures.length,
    'fixtures,',
    fixtures.filter((d) => d.verified).length,
    'verified.',
  );
  console.table(
    audit.map(({ year, verified, regular, finals, shifts, netPoints }) => ({
      year,
      verified,
      regular,
      finals,
      shifts,
      netPoints,
    })),
  );
  console.log('Selected on 2020–22', spec.selected, 'with club penalty', spec.clubPenalty);
  for (const item of initial.trials)
    console.log(
      item.stage,
      'absence games',
      item.main.games,
      'club MAE',
      item.main.baseline.toFixed(4),
      'model MAE',
      item.main.mae.toFixed(4),
    );
  console.log('Primary criteria', initial.checks);
  for (const [name, s] of [
    ['Exactly one', exploratory.oneMissing],
    ['Multiple', exploratory.manyMissing],
    ['Round four and finals', exploratory.reserve],
  ] as const)
    console.log(
      name,
      s.games,
      'games, exploratory MAE change',
      s.delta.toFixed(4),
      'interval',
      s.range?.map((n) => n.toFixed(4)),
    );
  console.log('No publication changes. Research outputs in', out);
}
run();
