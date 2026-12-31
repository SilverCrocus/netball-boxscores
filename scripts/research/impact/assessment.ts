import assert from 'node:assert/strict';
import { mean } from '../forecasts';
import type { Fixture } from '../sample';
import { auditMinutes, calibration, evaluate, score, trials, type Trial } from './trials';
import { refitSlopes, central, minuteInterval } from './resample';
import { rejectedOutcomes } from './outcomes';
import { supplement } from './supplement';
import type { Profile } from './profiles';

const onlyOne = (g: Trial) => g.people.length === 1;
const recent = (g: Trial) => g.stage === 'recent';
const single = (g: Trial) => recent(g) && onlyOne(g);

export function rotationCheck(rows: Trial[], fixtures: Fixture[]) {
  const scheduled = fixtures.filter((d) => d.regular).map((d) => ({ year: d.year, round: d.game.round }));
  const stats = auditMinutes(rows);
  if (!stats) return null;
  const comparison = (cases: Trial[], masked: boolean, variant: 'original' | 'spare') => {
    if (!cases.length) return null;
    const rotations = cases.map((c) => (masked ? c.masked! : c.minutes[0]));
    const diffs = rotations.map((c) => c.revised - c[variant]);
    return {
      games: cases.length,
      reference: mean(rotations.map((x) => x[variant])),
      revised: mean(rotations.map((x) => x.revised)),
      improved: diffs.filter((x) => x < -1e-8).length,
      worse: diffs.filter((x) => x > 1e-8).length,
      delta: mean(diffs),
      interval: minuteInterval(cases, scheduled, masked, variant),
    };
  };
  const rare = rows.filter((x) => x.masked!.share >= 0.9);
  return {
    stats,
    primary: comparison(rows, false, 'original'),
    spare: comparison(rows, false, 'spare'),
    rare: comparison(rare, false, 'spare'),
    zero: comparison(
      rows.filter((x) => x.direct === 0),
      false,
      'spare',
    ),
    masked: comparison(rows, true, 'spare'),
    maskedRare: comparison(rare, true, 'spare'),
  };
}

type Test = NonNullable<ReturnType<typeof evaluate>>;

// Keep publication separate from numerical estimability. The currently
// examined seasons can never retroactively become a prospective test.
export function criteria(result: Test, future: Test | null) {
  const passes = (x: Test) => ({
    practical: x.comparison.clubs.delta <= -0.25,
    betterThanClub: (x.comparison.clubs.range?.[1] ?? Infinity) < 0,
    betterThanPlayer: (x.comparison.player.range?.[1] ?? Infinity) < 0,
  });
  const past = passes(result),
    prospective = future ? passes(future) : null;
  return {
    past,
    prospective,
    eligible:
      !!prospective && Object.values(past).every(Boolean) && Object.values(prospective).every(Boolean),
  };
}

export function assess(ssn: Fixture[], anz: Fixture[]) {
  const recovery = rejectedOutcomes(ssn);
  const rows = trials(ssn, recovery);
  const external = anz.length ? trials(anz, new Map(), true) : [];
  const scale = calibration(rows);
  const main = rows.filter(single),
    multi = rows.filter((g) => recent(g) && !onlyOne(g));
  const original = evaluate(main, scale)!;
  const years = [2023, 2024, 2025, 2026].map((year) => ({
    year,
    result: evaluate(
      main.filter((row) => row.year === year),
      scale,
    ),
  }));
  const selection = (stage: Trial['stage']) =>
    evaluate(
      rows.filter((x) => x.stage === stage && onlyOne(x)),
      scale,
    );
  const slopes = refitSlopes(rows, 10000);
  assert(slopes.length === 10000);
  const training = rows.filter((r) => r.stage === 'development');
  const report = {
    training: training.length,
    scale,
    draws: slopes.length,
    coefficient: central(slopes),
    zero: slopes.filter((x) => x === 0).length,
    main: original,
    years,
    multi: evaluate(multi, scale),
    unlisted: evaluate(
      main.filter((x) => x.first && x.unlisted),
      scale,
    ),
    extra: selection('extra'),
    recovered: selection('recovered'),
    all: evaluate([...main, ...multi], scale),
    // These subgroups are exploratory and never pooled with the primary test.
    highShare: evaluate(
      main.filter((x) => x.required >= 0.9),
      scale,
    ),
    pooledSingles: evaluate(
      rows.filter((x) => onlyOne(x) && x.stage !== 'development'),
      scale,
    ),
    ssn: rotationCheck(main, ssn),
    anz: rotationCheck(external.filter(onlyOne), anz),
    lateShots: supplement(anz),
    gates: criteria(original, null),
  };
  return {
    report,
    slopes,
    recovery,
    tests: rows.map((x) => ({ ...x, prediction: score(x, scale) })),
    external,
  };
}

export function evidence(x: Profile) {
  // Each type of finding has a different interpretation. Do not turn the
  // absence of a certified effect into a zero. Keep population failures apart.
  const c = x.checks;
  const missingPlayer = !c.regular;
  const unknown = c.gap > 1e-8;
  const noContrast = !c.full;
  const noClose = !c.close;
  const fragile = !!c.critical.length;
  const uncertain = x.status.some((r) =>
    [
      'missing_draws',
      'range_crosses_zero',
      'history_reversal',
      'direct_reversal',
      'direct_disagrees',
      'omission_reversal',
    ].includes(r),
  );
  const level = missingPlayer
    ? 'outside'
    : noContrast
      ? 'unidentified'
      : unknown
        ? 'incomplete'
        : noClose
          ? 'close_missing'
          : fragile
            ? 'fragile'
            : uncertain
              ? 'unstable'
              : 'supported';
  return { level, structural: c.full && c.close, established: level === 'supported', publishedImpact: null };
}

export function counts(data: Profile[]) {
  const regular = data.filter((d) => d.checks.regular);
  const of = (f: (p: Profile) => boolean) => regular.filter(f).length;
  return {
    profiles: data.length,
    regular: regular.length,
    never: of((p) => !p.checks.off),
    neverClose: of((p) => !p.checks.closeOff),
    identifiable: of((p) => p.checks.full),
    close: of((p) => p.checks.close),
    critical: of((p) => p.checks.critical.length > 0),
    directBoth: of((p) => evidence(p).structural),
    stable: of((p) => evidence(p).structural && !p.checks.critical.length),
    noDirection: of((p) => p.status.includes('range_crosses_zero')),
    passes: of((p) => evidence(p).established),
    stableCore: of((p) => !!p.simplified?.full && p.simplified.close && !p.simplified.critical.length),
    widerRecovery: of((p) => !p.checks.close && p.broader.ten.identifiable),
    historyRecovery: of((p) => !p.checks.close && p.broader.three.identifiable),
  };
}
