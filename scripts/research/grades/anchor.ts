import assert from 'node:assert/strict';
import type { Trial } from '../impact/trials';
import { development, rates, type Example, type Rates } from './prices';

// Secondary sensitivity prompted by nearly zero estimates for full-timers.
// Hold the old player price fixed. Constrain 0 <= projected <= seen <= 1.
// An optimum is inside or on an edge of this triangle.
export function discounts(rows: Example[]): Rates {
  function edge(a: number, b: number, c: number, d: number) {
    let sum = 0,
      squares = 0;
    for (const { x, z, y } of rows) {
      const value = x * c + z * d;
      sum += (y - x * a - z * b) * value;
      squares += value * value;
    }
    const t = squares ? Math.max(0, Math.min(1, sum / squares)) : 0;
    return { seen: a + t * c, projected: b + t * d };
  }
  const candidates = [edge(0, 0, 1, 0), edge(1, 0, 0, 1), edge(0, 0, 1, 1)];
  const interior = rates(rows, 0);
  if (interior.seen <= 1 && interior.projected <= interior.seen) candidates.push(interior);
  const loss = (w: Rates) => rows.reduce((s, t) => s + (t.y - w.seen * t.x - w.projected * t.z) ** 2, 0);
  return candidates.reduce((a, b) => (loss(a) <= loss(b) ? a : b));
}
export function anchoredTerms(
  scale: number,
  offset: number,
  own: number,
  seenOwn: number,
  total: number,
  seen: number,
) {
  const x = scale * (seen - seenOwn);
  return { start: offset + scale * own, x, z: scale * (total - own) - x };
}
export function anchorStudy(rows: Trial[], scale: number, seenPlayers: Map<number, number>) {
  const terms = (t: Trial) => {
    const v = t.values,
      d = seenPlayers.get(t.id);
    assert(d != null);
    return anchoredTerms(scale, v.revised.offset, v.player.signal, d, v.revised.signal, v.observed.signal);
  };
  const factors = discounts(
    development(rows).map((t) => {
      const { start, x, z } = terms(t);
      return { x, z, y: t.actual - t.base - start };
    }),
  );
  return {
    factors,
    forecast: (t: Trial) => {
      const d = terms(t);
      return {
        anchor: t.base + d.start + d.x * factors.seen + d.z * factors.projected,
        anchorPlayer: t.base + t.values.player.offset + t.values.player.signal * scale,
      };
    },
  };
}
