import assert from 'node:assert/strict';
import type { Fixture } from '../sample';
import { rotations } from '../rotations';
import type { Profile } from '../impact/profiles';
import { comparisons } from '../impact/identification';
import { previous } from '../impact/trials';
import { quality } from '../impact/quality';
import { type Rates, price } from './prices';
import { identity } from './refit';
import { grade, type Facts, type Grade } from './coverage';

// Secondary diagnostic. A small projected contribution can prevent
// identification of an entire mixture. Ask which pairings stay separable
// on their own. Never inflate the covered part to fill missing minutes.
export function peerCalculator(
  full: ReturnType<typeof comparisons>,
  close: ReturnType<typeof comparisons>,
  fit: ReturnType<typeof quality>,
  rates: Rates,
) {
  return (
    club: number,
    id: number,
    share: number,
    incoming: Pick<Profile['incoming'][number], 'id' | 'share' | 'observed'>[],
  ) => {
    const own = fit.player(club, id);
    const pairs = incoming.map((q) => {
      const weights = new Map([
        [id, 1],
        [q.id, -1],
      ]);
      const f = full.check(club, id, weights, true),
        c = close.check(club, id, weights, true);
      const leaveOut = [...new Set([...f.critical, ...c.critical])];
      const stable = f.identifiable && c.identifiable && !leaveOut.length;
      const backup = fit.player(club, q.id);
      const signal = own.signal - backup.signal;
      const piece = price(
        rates,
        q.share * (own.offset - backup.offset),
        q.observed * signal,
        q.share * signal,
      );
      const bench = price(
        rates,
        q.share * backup.offset,
        q.observed * backup.signal,
        q.share * backup.signal,
      );
      assert(q.share > 0 && q.share >= q.observed - 1e-8);
      return {
        id: q.id,
        demand: q.share,
        seen: q.observed,
        stable,
        full: f.identifiable,
        close: c.identifiable,
        leaveOut,
        piece,
        bench,
      };
    });
    const covered = pairs.filter((q) => q.stable);
    const fraction = covered.reduce((s, x) => s + x.demand, 0) / share;
    const direct = covered.reduce((s, x) => s + x.seen, 0) / share;
    const portion = covered.length ? covered.reduce((s, x) => s + x.piece, 0) : null;
    const supportedBench = covered.length ? covered.reduce((s, x) => s + x.bench, 0) : null;
    assert(fraction <= 1 + 1e-8 && direct <= fraction + 1e-8);
    return { fraction, direct, portion, supportedBench, pairs };
  };
}
export type Support = ReturnType<ReturnType<typeof peerCalculator>>;
export function extended(f: Facts, fraction: number): Grade {
  const initial = grade(f);
  if (initial === 'outside' || initial === 'A' || initial === 'B') return initial;
  if (fraction >= 0.9 - 1e-8 && f.switches >= 2) return 'B';
  return fraction > 1e-8 ? 'C' : initial;
}
export function supportedPeers(all: Fixture[], profiles: Profile[], rates: Rates) {
  const results = new Map<string, Support>();
  for (const year of [...new Set(profiles.map((p) => p.year))]) {
    const games = all.flatMap((f) => (f.year === year && f.regular && f.verified ? [f.verified] : []));
    const teams = rotations(games),
      fit = quality(games, teams, previous(all, year).prior);
    const compare = peerCalculator(
      comparisons(games, teams, false),
      comparisons(games, teams, true),
      fit,
      rates,
    );
    for (const p of profiles.filter((x) => x.year === year && x.checks.regular))
      results.set(identity(year, p.club, p.id), compare(p.club, p.id, p.share, p.incoming));
  }
  return results;
}
