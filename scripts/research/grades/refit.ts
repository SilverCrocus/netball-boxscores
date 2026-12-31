import assert from 'node:assert/strict';
import type { Fixture, Checked } from '../sample';
import { rotations } from '../rotations';
import { quality, contributions, key, atScale, type Past } from '../impact/quality';
import { cover } from '../impact/cover';
import { central, generator } from '../impact/resample';
import { previous } from '../impact/trials';
import { price, type Rates, type pairedRates } from './prices';

type Draws = ReturnType<typeof pairedRates>;
export const identity = (year: number, club: number, id: number) => [year, club, id].join('/');
export function components(games: Checked[], past: Past, only?: Set<string>) {
  const teams = rotations(games);
  const model = quality(games, teams, past.prior);
  const values = new Map<
    string,
    {
      offset: number;
      seen: number;
      signal: number;
      own: number;
      ownOffset: number;
      ownSeen: number;
      fallback: number;
    }
  >();
  for (const [club, t] of teams)
    for (const id of t.players.keys()) {
      if (only && !only.has(key(club, id))) continue;
      const plan = cover(t, [id], past.memory);
      const c = contributions(model, t, [id], plan, past);
      if (c.unpriced >= 1e-8) continue;
      const direct = (plan.direct.weights.get(id) ?? 0) * model.player(club, id).signal;
      values.set(key(club, id), {
        ...c.total,
        seen: c.direct.signal,
        own: c.individual.signal,
        ownOffset: c.individual.offset,
        ownSeen: direct,
        fallback: c.reference,
      });
    }
  return values;
}
type Values = ReturnType<typeof components> extends Map<string, infer V> ? V : never;
const score = (v: Values, r: Rates) => price(r, v.offset, v.seen, v.signal);
function limits(a: number[]) {
  return a.length ? [Math.min(...a), Math.max(...a)] : null;
}
function summary(series: number[], estimate: number) {
  const aligned = series.filter((x) => x * estimate > 0).length;
  return {
    usable: series.length,
    positive: series.filter((x) => x > 0).length,
    negative: series.filter((x) => x < 0).length,
    aligned,
    range: central(series),
  };
}
export function refitYear(records: Fixture[], year: number, r: Rates, old: number, draws: Draws) {
  const games = records.flatMap((f) => (f.regular && f.year === year && f.verified ? [f.verified] : []));
  assert(games.length && draws.length);
  const past = previous(records, year);
  const original = components(games, past);
  const without = components(games, { ...past, prior: new Map(), memory: new Map() });
  const deletes = games.map((g) => ({
    id: g.game.id,
    values: components(
      games.filter((x) => x !== g),
      past,
    ),
  }));
  const pick = generator(20261228 + year);
  const groups = new Map(
    [...original.keys()].map((k) => [k, { split: [] as number[], current: [] as number[] }]),
  );
  for (const draw of draws) {
    const sample = games.map(() => games[pick(games.length)]);
    for (const [k, parts] of components(sample, past)) {
      const entry = groups.get(k)!;
      entry.current.push(atScale(parts, draw.current));
      entry.split.push(score(parts, draw.split));
    }
  }
  return [...original].map(([k, v]) => {
    const g = groups.get(k)!;
    const raw = score(v, r),
      incumbent = atScale(v, old);
    const own = price(r, v.ownOffset, v.ownSeen, v.own);
    const reference = r.projected * v.fallback;
    const removed = deletes.flatMap((x) =>
      x.values.has(k) ? [{ id: x.id, value: score(x.values.get(k)!, r) }] : [],
    );
    const dropped = without.get(k);
    const [club, id] = k.split('/').map(Number);
    return {
      year,
      club,
      id,
      terms: v,
      requested: draws.length,
      current: { estimate: incumbent, ...summary(g.current, incumbent) },
      split: {
        estimate: raw,
        own,
        bench: own - reference - raw,
        reference,
        scoreboard: v.offset,
        seen: r.seen * v.seen,
        inferred: r.projected * (v.signal - v.seen),
        withoutHistory: dropped ? score(dropped, r) : null,
        removed: removed.length,
        expected: games.length,
        omissions: limits(removed.map((x) => x.value)),
        ...summary(g.split, raw),
      },
    };
  });
}
export type Refitted = ReturnType<typeof refitYear>[number];
