import assert from 'node:assert/strict';
import { blankTimes, sumTimes } from '../../../src/lib/sport/court';
import { substitutes, type Rotation, type Seven } from '../rotations';

export type Memory = Map<number, { roles: number[]; peak: number }>;
export function remember(seasons: Map<number, Rotation>[]): Memory {
  const memory: Memory = new Map();
  for (const [age, league] of seasons.slice(0, 2).entries())
    for (const team of league.values())
      for (const [id, u] of team.players) {
        const info = memory.get(id) ?? { roles: blankTimes(), peak: 0 };
        for (const [i, t] of u.roles.entries()) info.roles[i] += t / 2 ** (age + 1);
        info.peak = Math.max(info.peak, u.peak);
        memory.set(id, info);
      }
  return memory;
}
const add = (a: Map<number, number>, p: number, f: number) => a.set(p, (a.get(p) ?? 0) + f);
const eps = 1e-10;
function combinations(ids: number[], n: number) {
  const result: number[][] = [];
  function choose(i: number, chosen: number[]) {
    if (chosen.length === n) {
      result.push(chosen);
      return;
    }
    for (let j = i; j <= ids.length - n + chosen.length; j++) choose(j + 1, [...chosen, ids[j]]);
  }
  choose(0, []);
  return result;
}

type Option = { incoming: number[]; seven: number[]; switches: number; weight: number };
type Request = { original: Seven; missing: number[]; fraction: number; choices: Option[] };
// Find a complete bib assignment. A role at an earlier club is evidence of
// experience, never evidence that the athlete is still on that team's bench.
function assign(
  original: number[],
  kept: number[],
  incoming: number[],
  roles: Map<number, number[]>,
): Option | undefined {
  const people = [...incoming, ...kept];
  const choices = people
    .map((p) => {
      const prior = original.indexOf(p);
      return {
        p,
        prior,
        possible: roles
          .get(p)!
          .flatMap((time, i) => (time > 0 ? [i] : []))
          .sort((a, b) => Number(b === prior) - Number(a === prior) || a - b),
      };
    })
    .sort((a, b) => a.possible.length - b.possible.length || a.p - b.p);
  const seven = blankTimes();
  let best: Option | undefined;
  function visit(j: number, switches: number, logWeight: number) {
    if (best && best.switches < switches) return;
    if (j === 7) {
      const weight = Math.exp(logWeight / (incoming.length + switches));
      if (!best || switches < best.switches || weight > best.weight)
        best = { incoming, seven: [...seven], switches, weight };
      return;
    }
    const { p, prior, possible } = choices[j];
    for (const i of possible)
      if (!seven[i]) {
        seven[i] = p;
        visit(
          j + 1,
          switches + Number(prior >= 0 && i !== prior),
          logWeight + (prior === i ? 0 : Math.log1p(roles.get(p)![i] / 60)),
        );
        seven[i] = 0;
      }
  }
  visit(0, 0, 0);
  return best;
}

export function cover(team: Rotation, out: number[], memory: Memory) {
  assert(new Set(out).size === out.length && out.every((id) => team.players.has(id)));
  const direct = substitutes(team, out, true, false, true);
  const weights = new Map(direct.weights);
  const capacity = new Map<number, number>(),
    roles = new Map<number, number[]>();
  for (const [p, u] of team.players) {
    if (out.includes(p)) continue;
    const earlier = memory.get(p);
    roles.set(
      p,
      u.roles.map((v, i) => v + (earlier?.roles[i] ?? 0)),
    );
    capacity.set(
      p,
      Math.max(0, Math.max(u.peak, earlier?.peak ?? 0) - u.seconds / team.seconds + (weights.get(p) ?? 0)),
    );
  }
  const requests: Request[] = [];
  for (const seven of team.lineups) {
    const missing = seven.ids.filter((p) => out.includes(p));
    if (!missing.length) continue;
    const remaining = seven.seconds / team.seconds - (direct.allocated.get(seven) ?? 0);
    assert(remaining >= -eps);
    if (remaining <= eps) continue;
    const bench = [...capacity]
      .filter(([p, x]) => x > eps && !seven.ids.includes(p))
      .map(([p]) => p)
      .sort((a, b) => a - b);
    const kept = seven.ids.filter((p) => !out.includes(p));
    const choices = combinations(bench, missing.length).flatMap((ids) => {
      const best = assign(seven.ids, kept, ids, roles);
      return best ? [best] : [];
    });
    requests.push({ original: seven, missing, fraction: remaining, choices });
  }
  const inferred: { original: number[]; seven: number[]; fraction: number }[] = [];
  // Scale simultaneous demands together. No order advantage for the first
  // lineup and no extra court time from using the same reserve for two roles.
  for (let round = 0; round <= team.players.size + 1; round++) {
    const batch: { request: Request; option: Option; want: number }[] = [],
      need = new Map<number, number>();
    for (const request of requests)
      if (request.fraction > eps) {
        const feasible = request.choices.filter((o) => o.incoming.every((p) => capacity.get(p)! > eps));
        if (!feasible.length) continue;
        const cost = Math.min(...feasible.map((o) => o.switches));
        const best = feasible.filter((o) => o.switches === cost);
        const total = sumTimes(best.map((o) => o.weight));
        for (const option of best) {
          const want = (request.fraction * option.weight) / total;
          batch.push({ request, option, want });
          for (const p of option.incoming) add(need, p, want);
        }
      }
    if (!batch.length) break;
    assert(round <= team.players.size, 'Allocation did not converge');
    const factor = new Map([...need].map(([p, f]) => [p, Math.min(1, capacity.get(p)! / f)]));
    for (const { request: r, option: o, want } of batch) {
      const f = want * Math.min(...o.incoming.map((p) => factor.get(p)!));
      r.fraction -= f;
      for (const p of r.missing) add(weights, p, f);
      for (const p of o.incoming) {
        add(weights, p, -f);
        add(capacity, p, -f);
      }
      inferred.push({ original: r.original.ids, seven: o.seven, fraction: f });
      assert(r.fraction >= -eps);
    }
  }
  const unknown = blankTimes(),
    unassigned = new Map<number, number>();
  for (const r of requests)
    if (r.fraction > eps)
      for (const p of r.missing) {
        unknown[r.original.ids.indexOf(p)] += r.fraction;
        add(unassigned, p, r.fraction);
      }
  const required = direct.required / team.seconds;
  const observed = direct.covered / team.seconds;
  const assigned = sumTimes(out.map((p) => weights.get(p) ?? 0));
  const additional = Math.max(0, assigned - observed);
  const fallback = sumTimes(unknown);
  for (const [p, w] of weights) {
    const u = team.players.get(p)!;
    const next = u.seconds / team.seconds - w;
    assert(next >= -eps && next <= Math.max(u.peak, memory.get(p)?.peak ?? 0) + eps);
    assert(out.includes(p) ? w >= 0 : w <= 0);
  }
  for (const id of out)
    assert(
      Math.abs(
        (weights.get(id) ?? 0) + (unassigned.get(id) ?? 0) - team.players.get(id)!.seconds / team.seconds,
      ) < 1e-8,
    );
  assert(Math.abs(sumTimes([...weights.values()])) < 1e-8);
  assert(Math.abs(observed + additional + fallback - required) < 1e-8);
  return { direct, weights, required, observed, additional, fallback, unassigned, unknown, inferred };
}
export type Plan = ReturnType<typeof cover>;
