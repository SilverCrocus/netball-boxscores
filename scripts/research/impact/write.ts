import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { historyDir, type SeasonArchive } from '../history';
import { hash, type Fixture } from '../sample';
import type { ReportIndex } from '../../../src/lib/sport/provider';
import { counts, evidence, type assess } from './assessment';
import { recognition, selections } from './recognition';
import type { Profile } from './profiles';
import type { Trial } from './trials';

const output = '.artifacts/impact-evidence';
function save(file: string, rows: string) {
  writeFileSync(join(output, file), rows, { mode: 0o600 });
}
export function stringify(value: unknown) {
  return JSON.stringify(value, (_, x) => {
    if (typeof x === 'number') assert(Number.isFinite(x), 'Cannot export missing or infinite values');
    return x;
  });
}
export function asCsv(rows: Record<string, unknown>[]) {
  if (rows.length === 0) return '';
  const columns = Object.keys(rows[0]);
  function cell(n: unknown) {
    if (n == null) return '';
    if (typeof n === 'number') {
      assert(Number.isFinite(n));
      return String(n);
    }
    if (typeof n === 'boolean') return String(n);
    // Do not let a provider-supplied display name run as a spreadsheet formula.
    const value = String(n)
      .replace(/^(\s*[=+@-])/, "'$1")
      .replaceAll('"', '""');
    return '"' + value + '"';
  }
  return (
    [columns.join(','), ...rows.map((row) => columns.map((c) => cell(row[c])).join(','))].join('\n') + '\n'
  );
}

function csv(name: string, rows: Record<string, unknown>[]) {
  if (rows.length) save(name + '.csv', asCsv(rows));
}

export function labels() {
  const file = join(historyDir, 'labels.json');
  const historical: Record<number, Record<number, [string, number, number]>> = existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : {};
  const names: Record<number, Record<number, string>> = {};
  for (const [year, people] of Object.entries(historical)) {
    names[Number(year)] = Object.fromEntries(Object.entries(people).map(([id, entry]) => [id, entry[0]]));
  }
  const index: ReportIndex[] = JSON.parse(readFileSync('data/results/index.json', 'utf8'));
  for (const p of index)
    if (p.series === 'suncorp-super-netball' && [2025, 2026].includes(p.year)) {
      names[p.year] = Object.fromEntries(p.athletes.map(([id, , name]) => [id, name]));
    }
  const clubs: Record<number, string> = {};
  for (let year = 2020; year <= 2024; year++) {
    const archive: SeasonArchive = JSON.parse(
      readFileSync(join(historyDir, 'season-' + year + '.json'), 'utf8'),
    );
    Object.assign(clubs, archive.names);
  }
  return { names, clubs };
}

type Study = ReturnType<typeof assess>;
function ledger(ssn: Fixture[], anz: Fixture[], study: Study) {
  const entries = (games: Fixture[], league: string) =>
    games.map((row) => {
      const g = row.game;
      const recovery = study.recovery.get(g.id);
      return {
        league,
        season: row.year,
        match: g.id,
        competition: g.feed,
        round: g.round,
        finals: !row.regular,
        start: g.start,
        home: g.home,
        away: g.away,
        verified: !!row.verified,
        excluded: row.reason,
        regulation: row.margin,
        periodSeconds: row.periods.join(' '),
        sha256: row.digest,
        participationOnly: !!recovery?.usable,
        participationFailure: recovery?.reason,
        source: 'https://mc.championdata.com/data/' + g.feed + '/' + g.id + '.json',
      };
    });
  return [...entries(ssn, 'SSN'), ...entries(anz, 'ANZ')];
}

function absence(row: Trial, names: Record<number, Record<number, string>>) {
  const m = row.minutes[0];
  const one = row.people.length === 1 && m;
  return {
    season: row.year,
    block: row.round,
    match: row.id,
    set: row.stage,
    home: row.home,
    away: row.away,
    last_training_start: row.before,
    count: row.people.length,
    people: row.people.map((p) => p.club + '/' + p.id).join(' '),
    names: row.stage === 'external' ? '' : row.people.map((p) => names[row.year]?.[p.id] ?? p.id).join(' | '),
    off_list: row.unlisted,
    first_in_set: row.first,
    minutes_needed: row.required * 60,
    prior_plan: row.direct * 60,
    role_plan: row.inferred * 60,
    unassigned: row.reference * 60,
    original_error: one ? m.original : null,
    spare_error: one ? m.spare : null,
    new_error: one ? m.revised : null,
    matched: one ? m.matched : null,
    masked_spare: row.masked?.spare,
    masked_revised: row.masked?.revised,
  };
}

export function saveStudy(ssn: Fixture[], anz: Fixture[], data: Profile[], study: Study) {
  mkdirSync(output, { recursive: true, mode: 0o700 });
  const { report, tests, external } = study;
  const { names, clubs } = labels();
  const archive = ledger(ssn, anz, study);
  const name = (year: number, id: number) => names[year]?.[id] ?? 'Player ' + id;
  const years = [...new Set(data.map((d) => d.year))].sort((a, b) => b - a);
  const profile = data.map((p) => ({ ...p, name: name(p.year, p.id), ...evidence(p) }));
  if (profile.some((p) => p.name.startsWith('Player ')))
    console.warn('Some historical names unavailable. Run npm run impact:labels.');
  const yearly = years.map((year) => ({ year, ...counts(data.filter((x) => x.year === year)) }));
  const coverage = (fixtures: Fixture[]) => ({
    total: fixtures.length,
    verified: fixtures.filter((f) => f.verified).length,
    digest: hash(fixtures.map((f) => f.digest)),
  });
  const summary = {
    version: 2,
    ssn: coverage(ssn),
    anz: coverage(anz),
    recovered: archive.filter((x) => x.participationOnly).length,
    validation: report,
    years: yearly,
    counts: counts(data),
    recognition: recognition(data),
  };
  const trialLedger = tests.map((t) => ({
    ...absence(t, names),
    actual_home_margin: t.actual,
    ...t.prediction,
    error_change: Math.abs(t.actual - t.prediction.revised) - Math.abs(t.actual - t.base),
  }));
  csv('archive', archive);
  csv('absences', trialLedger);
  csv(
    'rotation-check',
    [...tests.filter((x) => x.stage === 'recent'), ...external]
      .filter((x) => x.people.length === 1)
      .map((x) => absence(x, names)),
  );
  if (report.lateShots)
    csv(
      'extra-minutes',
      report.lateShots.cases.map((x) => ({
        season: x.year,
        match: x.id,
        round: x.round,
        club: x.errors.club,
        absent: x.p,
        usual_share: x.required,
        direct_minutes: x.direct * 60,
        inferred_minutes: x.inferred * 60,
        spare_error: x.errors.spare,
        revised_error: x.errors.revised,
      })),
    );
  csv(
    'realised-minutes',
    [...tests, ...external]
      .filter((x) => x.people.length === 1 && x.minutes.length)
      .flatMap((x) =>
        x.minutes[0].perPlayer.map((p) => ({
          season: x.year,
          match: x.id,
          stage: x.stage,
          club: x.people[0].club,
          missing: x.people[0].id,
          player: p.id,
          name: x.stage === 'external' ? '' : name(x.year, p.id),
          usual: p.prior * 60,
          spare: p.spare * 60,
          earlier: p.original * 60,
          projected: p.revised * 60,
          played: p.actual * 60,
        })),
      ),
  );
  csv(
    'players',
    profile.map((x) => ({
      season: x.year,
      club: x.club,
      id: x.id,
      name: x.name,
      bib: x.role,
      appearance: x.games,
      club_verified: x.verified,
      on: x.seconds,
      off: x.checks.off,
      close_off: x.checks.closeOff,
      close_both_games: x.checks.withAndWithout,
      minutes: x.share * 60,
      direct_plan: x.observed * 60,
      additional: x.inferred * 60,
      anonymous: x.checks.gap * 60,
      identifiable: x.checks.full,
      close_identifiable: x.checks.close,
      critical_matches: x.checks.critical.join(' '),
      status: x.level,
      reasons: x.status.join(' '),
      refits: x.checks.draws,
      low: x.checks.stress?.[0],
      high: x.checks.stress?.[1],
      impact: x.publishedImpact,
    })),
  );
  csv(
    'match-ledger',
    profile.flatMap((x) =>
      x.details.map((g) => ({
        season: x.year,
        club: x.club,
        id: x.id,
        name: x.name,
        round: g.round,
        match: g.id,
        opponent: g.opponent,
        unusable: g.error,
        personal_full_match: !!g.continuous,
        margin: g.margin,
        on: g.clock?.on,
        off: g.clock?.off,
        on_close: g.clock?.onClose,
        off_close: g.clock?.offClose,
        off_ahead16: g.clock?.ahead,
        off_behind16: g.clock?.behind,
      })),
    ),
  );
  csv(
    'replacements',
    profile.flatMap((x) =>
      x.incoming.map((r) => ({
        season: x.year,
        club: x.club,
        id: x.id,
        name: x.name,
        incoming: r.id,
        reserve: name(x.year, r.id),
        primary: r.role,
        prior_minutes: 60 * r.prior,
        planned_minutes: 60 * r.share,
        from_used_sevens: r.observed * 60,
        from_role_history: (r.share - r.observed) * 60,
        peak: r.peak * 60,
        historical_peak: r.earlierPeak == null ? null : r.earlierPeak * 60,
      })),
    ),
  );
  save('assessment.json', stringify(summary));
  save('profiles.json', stringify(profile));
  save('tests.json', stringify({ tests, external, selections }));
  const html = readFileSync('scripts/research/impact/report.html', 'utf8');
  const absorption = Object.fromEntries(
    tests
      .filter((t) => t.stage === 'recent' && t.people.length === 1)
      .map((t) => [t.id, t.minutes[0].perPlayer]),
  );
  // The full-precision audit files hold all scenarios and deletion refits.
  // The standalone reader needs only the displayed scenario and components.
  const view = profile.map((p) => ({
    ...p,
    scenarios: p.scenarios.slice(0, 1),
    computed: { ...p.computed, deletions: undefined },
    allTime: { ...p.allTime, firstLoss: undefined },
    competitive: { ...p.competitive, firstLoss: undefined },
    incoming: p.incoming.map(({ id, role, share, observed, prior, rate, earlierPeak, peak }) => ({
      id,
      role,
      share,
      observed,
      prior,
      rate,
      earlierPeak,
      peak,
    })),
  }));
  const sources = archive
    .filter((x) => x.league === 'SSN' || report.lateShots?.cases.some((c) => c.id === x.match))
    .map(({ match, home, away, source, round }) => ({ match, home, away, source, round }));
  const payload = stringify({
    summary,
    clubs,
    names,
    profile: view,
    archive: sources,
    tests: trialLedger,
    absorption,
  }).replaceAll('<', '\\u003c');
  assert(html.split('<!--EVIDENCE-->').length === 2);
  save(
    'CentrePass-Impact-evidence.html',
    html.replace('<!--EVIDENCE-->', () => payload),
  );
  console.log(
    summary.counts.regular,
    'regulars.',
    report.main.games,
    'single absences. Error change',
    report.main.comparison.clubs.delta.toFixed(3),
  );
  console.log('Private evidence written to', output);
}
