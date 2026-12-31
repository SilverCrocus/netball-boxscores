import assert from 'node:assert/strict';
import type { Profile } from '../impact/profiles';

// Coverage answers whether the lineups allow a comparison. This type
// deliberately contains no estimate, sign, award, or result from a later game.
type Source = Pick<Profile, 'share' | 'observed' | 'simplified'> & {
  checks: Pick<
    Profile['checks'],
    'regular' | 'gap' | 'closeOff' | 'withAndWithout' | 'full' | 'close' | 'critical'
  >;
};
const epsilon = 1e-8;
export function facts(p: Source) {
  const c = p.checks,
    s = p.simplified;
  const both = c.full && c.close;
  const core = !!s?.full && !!s.close;
  const named = 1 - c.gap / p.share,
    retained = (s?.retained ?? 0) / p.share,
    seen = p.observed / p.share;
  assert(p.share > 0 && p.share <= 1 + epsilon && p.observed >= -epsilon && seen <= named + epsilon);
  assert(retained >= 0 && retained <= named + epsilon && named <= 1 + epsilon);
  return {
    regular: c.regular,
    closeSeconds: c.closeOff,
    switches: c.withAndWithout,
    complete: c.gap < epsilon,
    named,
    seen,
    retained,
    both,
    core,
    exactStable: both && !c.critical.length,
    coreStable: core && !s!.critical.length,
  };
}
export type Facts = ReturnType<typeof facts>;
export const letters = ['A', 'B', 'C', 'D', 'outside'] as const;
export type Grade = (typeof letters)[number];
export type Standard = { minutes?: number; minimum?: number; trim?: boolean; seen?: number };
export function grade(
  f: Facts,
  { minutes = 15, minimum = 0.9, trim = true, seen = 0.5 }: Standard = {},
): Grade {
  if (!f.regular) return 'outside';
  if (
    f.exactStable &&
    f.complete &&
    f.switches >= 3 &&
    f.closeSeconds >= 60 * minutes &&
    f.seen + epsilon >= seen
  )
    return 'A';
  if (
    f.switches >= 2 &&
    ((f.exactStable && f.named + epsilon >= minimum) ||
      (trim && f.coreStable && f.retained + epsilon >= minimum))
  )
    return 'B';
  if (f.both || (trim && f.core)) return 'C';
  return 'D';
}
export function basis(f: Facts) {
  if (!f.regular) return 'outside';
  if (f.exactStable && f.named + epsilon >= 0.9) return f.complete ? 'full' : 'partial';
  if (f.coreStable && f.retained + epsilon >= 0.9) return 'trimmed';
  if (f.both) return 'limited';
  if (f.core) return 'limited_trimmed';
  return 'none';
}
export function shortfalls(f: Facts) {
  if (!f.regular) return ['outside_cohort'];
  return [
    !f.both ? 'not_separable' : !f.exactStable ? 'depends_on_one_game' : null,
    f.complete ? null : 'unassigned_minutes',
    f.switches >= 3 ? null : 'under_three_switch_games',
    f.closeSeconds >= 900 ? null : 'under_fifteen_close_minutes',
    f.seen + epsilon >= 0.5 ? null : 'under_half_seen',
  ].filter((x): x is string => x != null);
}
export const variations = {
  standard: {},
  tenMinutes: { minutes: 10 },
  twentyMinutes: { minutes: 20 },
  retain80: { minimum: 0.8 },
  retain100: { minimum: 1 },
  exactOnly: { trim: false },
  seen70: { seen: 0.7 },
} satisfies Record<string, Standard>;
export function totals(rows: Facts[], rules: Standard = {}) {
  const result = { A: 0, B: 0, C: 0, D: 0, outside: 0 };
  for (const r of rows) result[grade(r, rules)]++;
  return result;
}
export function thresholds(rows: Facts[]) {
  return Object.fromEntries(Object.entries(variations).map(([policy, rule]) => [policy, totals(rows, rule)]));
}
