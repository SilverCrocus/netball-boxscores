import assert from 'node:assert/strict';
import { earlierGames } from '../forecasts';
import { rotations } from '../rotations';
import type { Fixture } from '../sample';
import { cover } from '../impact/cover';
import { comparisons } from '../impact/identification';
import { quality } from '../impact/quality';
import { logFor } from '../impact/profiles';
import { previous, type Trial } from '../impact/trials';
import { basis, facts, grade } from './coverage';
import { extended, peerCalculator } from './support';
import { estimates, type Rates, single } from './prices';

export function atRound(all: Fixture[], year: number, round: number, rates: Rates) {
  const season = all.filter((f) => f.year === year);
  const kickoff = season
    .filter((f) => (round === 15 ? !f.regular : f.regular && f.game.round === round))
    .map((f) => f.game.start)
    .sort()[0];
  const training = earlierGames(season, year, round, kickoff);
  const before = training
    .map((t) => t.game.start)
    .sort()
    .at(-1);
  assert(before && Date.parse(before) + 3 * 3600000 < Date.parse(kickoff));
  const ids = new Set(training.map((t) => t.game.id));
  const records = season.filter((f) => ids.has(f.game.id));
  const past = previous(all, year);
  const teams = rotations(training);
  const model = quality(training, teams, past.prior);
  const full = comparisons(training, teams, false),
    close = comparisons(training, teams, true);
  const compare = peerCalculator(full, close, model, rates);
  function assess(club: number, id: number) {
    const t = teams.get(club)!,
      u = t.players.get(id)!;
    const plan = cover(t, [id], past.memory);
    const regular = u.games >= 3 && u.seconds * 2 >= t.seconds;
    assert(regular);
    const check = (weights: Map<number, number>) => {
      const a = full.check(club, id, weights, true);
      const b = close.check(club, id, weights, true);
      return {
        full: a.identifiable,
        close: b.identifiable,
        critical: [...new Set([...a.critical, ...b.critical])],
      };
    };
    const core = new Map([...plan.weights].filter(([, w]) => w <= -1 / 60));
    const retained = -[...core.values()].reduce((s, n) => s + n, 0);
    const simplified = retained > 0 ? { retained, ...check(core.set(id, retained)) } : null;
    const withAndWithout = logFor(records, club, id).filter(
      (x) => x.clock && x.clock.onClose > 0 && x.clock.offClose > 0,
    ).length;
    const evidence = facts({
      share: plan.required,
      observed: plan.observed,
      simplified,
      checks: {
        ...check(plan.weights),
        regular,
        gap: plan.fallback,
        closeOff: t.close - u.close,
        withAndWithout,
      },
    });
    const peers = compare(
      club,
      id,
      plan.required,
      [...plan.weights].flatMap(([p, w]) =>
        w < -1e-10 ? [{ id: p, share: -w, observed: -(plan.direct.weights.get(p) ?? 0) }] : [],
      ),
    );
    return {
      plan,
      evidence,
      grade: grade(evidence),
      basis: basis(evidence),
      games: t.games,
      before,
      peers,
      extended: extended(evidence, peers.fraction),
    };
  }
  return { assess, teams, training, before, model };
}

// Only pass the season, block and missing identity to the estimator. The
// observed margin and minutes are not inputs to the grade.
export function pregame(all: Fixture[], data: Trial[]) {
  const rates = estimates(data).split;
  const entries = new Map<number, Omit<ReturnType<ReturnType<typeof atRound>['assess']>, 'plan'>>();
  const seenPlayer = new Map<number, number>();
  const groups = new Map<string, Trial[]>();
  for (const t of data) {
    const key = [t.year, t.round].join('/');
    const group = groups.get(key) ?? [];
    group.push(t);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    const { year, round } = group[0],
      { assess, model } = atRound(all, year, round, rates);
    for (const row of group) {
      // Remove just the replacement value, holding the split, signed
      // workload and both prices constant, also for multiple absences.
      let term = 0;
      for (const plan of row.plans)
        for (const [id, w] of plan.earlier)
          if (w > 0) term += (plan.club === row.home ? -1 : 1) * w * model.player(plan.club, id).signal;
      seenPlayer.set(row.id, term);
      if (!single(row)) continue;
      const { club, id } = row.people[0];
      const { plan, ...result } = assess(club, id);
      assert.equal(result.before, row.before);
      assert.deepEqual([...plan.weights], row.plans[0].weights);
      assert.deepEqual([...plan.direct.weights], row.plans[0].earlier);
      assert.deepEqual(plan.unknown, row.plans[0].unknown);
      assert(!entries.has(row.id));
      entries.set(row.id, result);
    }
  }
  return { entries, seenPlayer };
}
