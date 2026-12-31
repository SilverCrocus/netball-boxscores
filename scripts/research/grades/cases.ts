import assert from 'node:assert/strict';
import type { Fixture } from '../sample';
import { evidence } from '../impact/assessment';
import { recognition } from '../impact/recognition';
import type { Profile } from '../impact/profiles';
import { facts, grade, basis, letters, shortfalls, thresholds } from './coverage';
import type { Matched } from './joint';
import type { Rates } from './prices';
import { identity, type Refitted } from './refit';
import { extended, supportedPeers } from './support';
import { anchoredTerms } from './anchor';
import { scan } from './swaps';

export type Stored = Profile & ReturnType<typeof evidence> & { name: string };
const key = (p: { year: number; club: number; id: number }) => identity(p.year, p.club, p.id);
export const consistent = (v: number, r: number[] | null) =>
  !!r && r.length === 2 && r.every((n) => v * n > 0);
function directions(p: Stored, x: Refitted) {
  const s = x.split,
    c = p.checks;
  const old = x.current;
  assert(
    Math.abs(old.estimate - p.computed.raw) < 1e-7 && old.usable === c.draws && x.requested === c.requested,
  );
  assert.deepEqual(old.range, c.stress);
  assert.equal(evidence(p).established, p.established);
  assert.equal(p.publishedImpact, null);
  assert(Math.abs(s.own - s.bench - s.reference - s.estimate) < 1e-7);
  assert(Math.abs(s.scoreboard + s.seen + s.inferred - s.estimate) < 1e-7);
  const focus = c.regular && c.full && c.close && !c.critical.length;
  const rules = {
    named: c.gap < 1e-8,
    identified: focus,
    draws: s.usable >= x.requested * 0.975,
    interval: consistent(s.estimate, s.range),
    omission: s.removed === s.expected && consistent(s.estimate, s.omissions),
    history: s.withoutHistory != null && s.withoutHistory * s.estimate > 0,
    unshrunk: consistent(s.estimate, c.directBounds),
  };
  const clear = Object.values(rules).every(Boolean);
  return { focus, rules, clear };
}
export function profiles(
  all: Fixture[],
  original: Stored[],
  models: Refitted[],
  joint: Matched,
  rates: Rates,
  clubs: Record<number, string>,
  scale: number,
  discount: Rates,
) {
  const refit = new Map(models.map((p) => [key(p), p])),
    matched = new Map(joint.rows.map((p) => [key(p), p]));
  assert.equal(refit.size, original.length);
  assert.equal(new Set(original.map(key)).size, original.length);
  const swaps = scan(all),
    support = supportedPeers(all, original, rates);
  const rows = original.map((p) => {
    const id = key(p),
      v = refit.get(id)!,
      r = facts(p),
      direction = directions(p, v);
    const check = matched.get(id) ?? null;
    assert.equal(!!check, direction.focus);
    if (check) assert(Math.abs(check.split.value - v.split.estimate) < 1e-7);
    const peer = support.get(id) ?? null;
    assert.equal(!!peer, r.regular);
    const coverage = extended(r, peer?.fraction ?? 0);
    if (peer && peer.fraction >= 1 - 1e-8)
      assert(peer.portion != null && Math.abs(peer.portion - v.split.estimate) < 1e-6);
    assert(clubs[p.club]);
    const a = v.terms,
      coeff = anchoredTerms(scale, a.offset, a.own, a.ownSeen, a.signal, a.seen);
    const anchor = coeff.start + coeff.x * discount.seen + coeff.z * discount.projected;
    assert(Math.abs(coeff.start + coeff.x + coeff.z - p.computed.raw) < 1e-7);
    return {
      year: p.year,
      club: p.club,
      team: clubs[p.club],
      id: p.id,
      name: p.name,
      role: p.role,
      games: p.games,
      verified: p.verified,
      initial: grade(r),
      grade: coverage,
      basis: basis(r),
      shortfalls: shortfalls(r),
      facts: r,
      peer,
      swaps: swaps(p),
      minutes: 60 * p.share,
      seen: 60 * p.observed,
      inferred: 60 * p.inferred,
      unassigned: 60 * p.checks.gap,
      off: p.checks.off,
      effectiveCloseMinutes: p.competitive.effectiveMinutes,
      oldPass: p.established,
      oldFlags: p.status,
      oldIndividual: p.computed.player,
      oldBench: p.computed.bench,
      oldReference: p.computed.reference,
      directBounds: p.checks.directBounds,
      critical: p.checks.critical,
      ...direction,
      current: v.current,
      split: v.split,
      anchor,
      requested: v.requested,
      joint: check,
      publishedImpact: null,
    };
  });
  assert.equal(matched.size, rows.filter((p) => p.focus).length);
  const alternative = recognition(
    original.map((p) => {
      const s = refit.get(key(p))!.split;
      return { ...p, computed: { ...p.computed, raw: s.estimate, player: s.own } };
    }),
  );
  const anchored = recognition(
    original.map((p, i) => ({ ...p, computed: { ...p.computed, raw: rows[i].anchor } })),
  );
  const stable = rows.filter((p) => p.focus);
  const flags = [...new Set(stable.flatMap((p) => p.oldFlags))];
  const grades = (subset: typeof rows) =>
    Object.fromEntries(letters.map((l) => [l, subset.filter((r) => r.grade === l).length]));
  const successful = (subset: typeof rows) => ({
    cases: subset.length,
    positive: subset.filter((p) => p.rules.interval && p.split.estimate > 0).length,
    negative: subset.filter((p) => p.rules.interval && p.split.estimate < 0).length,
    strict: subset.filter((p) => p.clear).length,
    incumbent: subset.filter((p) => p.oldPass).length,
  });
  return {
    rows,
    grades: grades(rows),
    initial: thresholds(rows.map((p) => p.facts)),
    focal: {
      grades: grades(stable),
      ...successful(stable),
      sensitivity: thresholds(stable.map((p) => p.facts)),
      flags: Object.fromEntries(flags.map((k) => [k, stable.filter((p) => p.oldFlags.includes(k)).length])),
      closeSwaps: stable.filter((p) => p.swaps.close).length,
      cleanSwaps: stable.filter((p) => p.swaps.clean).length,
      joint: stable.filter((p) => consistent(p.split.estimate, p.joint!.split.joint)).length,
    },
    byYear: [...new Set(rows.map((p) => p.year))].map((year) => ({
      year,
      ...grades(rows.filter((p) => p.year === year)),
    })),
    byGrade: letters.map((grade) => ({ grade, ...successful(rows.filter((p) => p.grade === grade)) })),
    supported: [0.8, 0.9, 0.95, 0.99, 1].map((minimum) => ({
      minimum,
      eligible: rows.filter((p) => p.peer && p.peer.fraction >= minimum - 1e-8 && p.facts.switches >= 2)
        .length,
      seenHalf: rows.filter(
        (p) =>
          p.peer && p.peer.fraction >= minimum - 1e-8 && p.facts.switches >= 2 && p.peer.direct >= 0.5 - 1e-8,
      ).length,
    })),
    recognition: {
      historical: recognition(original),
      anchor: anchored.impact,
      split: alternative.impact,
      own: alternative.player,
    },
  };
}
export type Player = ReturnType<typeof profiles>['rows'][number];
