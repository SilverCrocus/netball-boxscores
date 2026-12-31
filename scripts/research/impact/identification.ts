import assert from 'node:assert/strict';
import { dot, square } from '../../../src/lib/sport/fit';
import { sides, type Checked } from '../sample';
import type { Rotation } from '../rotations';
import { key } from './quality';

// These are deliberately UNPENALISED diagnostics. Shrinking two indistinguishable
// players toward different histories should never be presented as lineup proof.
export type Contrast = {
  identifiable: boolean;
  effectiveMinutes: number;
  direct: number | null;
  witness: null | { change: number; maxError: number; terms: [string, number][] };
};
type Row = { game: number; weight: number; x: number[]; margin: number };
function forward(L: number[][], pivots: number[], rhs: number[]) {
  const v: number[] = [];
  for (const [i, row] of pivots.entries()) {
    let q = rhs[row];
    for (let j = 0; j < i; j++) q -= v[j] * L[row][j];
    v.push(q / L[row][i]);
  }
  return v;
}

// Pivoted Cholesky on a positive semidefinite matrix G = X'WX. The pivot rows
// provide a basis for every comparison the observed lineup changes can identify.
// A null direction is checked again against EACH actual centred lineup.
export function factor(rows: Row[], labels: string[]) {
  const size = labels.length;
  const G = square(size),
    rhs = Array<number>(size).fill(0);
  for (const { x, weight, margin } of rows) {
    const active = x.flatMap((v, i) => (v === 0 ? [] : [i]));
    for (const i of active) {
      rhs[i] += x[i] * margin;
      for (const j of active) G[i][j] += x[i] * x[j] * weight;
    }
  }
  const pivots: number[] = [],
    L = square(size);
  const diagonal = G.map((r, i) => r[i]);
  const threshold = Math.max(1, ...diagonal) * 1e-11;
  for (let j = 0; j < size; j++) {
    const max = Math.max(...diagonal);
    if (max <= threshold) break;
    const k = diagonal.indexOf(max);
    pivots.push(k);
    L[k][j] = Math.sqrt(max);
    diagonal[k] = 0;
    for (let i = 0; i < size; i++)
      if (diagonal[i] > 0) {
        let g = G[i][k];
        for (let p = 0; p < j; p++) g -= L[i][p] * L[k][p];
        L[i][j] = g / L[k][j];
        diagonal[i] = Math.max(0, diagonal[i] - L[i][j] ** 2);
      }
  }
  const fit = forward(L, pivots, rhs);
  return (target: number[], proof = true): Contrast => {
    assert(target.length === size && dot(target, target) > 0 && target.every(Number.isFinite));
    const z = forward(L, pivots, target);
    const rem = target.map((t, i) => t - dot(z, L[i]));
    const largest = Math.max(...rem.map(Math.abs));
    if (largest <= 1e-7) {
      // z'z is target' G^- target. Time has the same information as this many
      // minutes of isolated full-rate comparison in the weighted design.
      return { identifiable: true, effectiveMinutes: 60 / dot(z, z), direct: dot(z, fit), witness: null };
    }
    const result: Contrast = { identifiable: false, effectiveMinutes: 0, direct: null, witness: null };
    if (!proof) return result;
    const constant = target.findIndex((v, i) => v !== 0 && rows.every((r) => Math.abs(r.x[i]) < 1e-12));
    const k = constant >= 0 ? constant : rem.findIndex((r) => Math.abs(r) === largest);
    const v = Array<number>(size).fill(0);
    v[k] = 1;
    for (let i = pivots.length - 1; constant < 0 && i >= 0; i--) {
      let n = -L[k][i];
      for (let j = i + 1; j < pivots.length; j++) n -= v[pivots[j]] * L[pivots[j]][i];
      v[pivots[i]] = n / L[pivots[i]][i];
    }
    const value = dot(v, target);
    const delta = v.map((d) => (Math.abs(d / value) < 1e-10 ? 0 : d / value));
    const change = dot(delta, target);
    const maxError = rows.reduce((v, r) => Math.max(v, Math.abs(dot(r.x, delta))), 0);
    assert(Math.abs(change - 1) < 1e-6 && maxError < 1e-6, 'Invalid non-identification witness');
    result.witness = {
      change,
      maxError,
      terms: delta.flatMap((v, i) => (v === 0 ? [] : [[labels[i], v] as [string, number]])),
    };
    return result;
  };
}

export function comparisons(
  games: Checked[],
  teams: Map<number, Rotation>,
  closeOnly: boolean,
  stableAcrossTeams = false,
) {
  const column = (club: number, p: number) => key(stableAcrossTeams ? 0 : club, p);
  const labels = ['lead', 'final-period lead'];
  for (const [club, t] of teams)
    for (const p of t.players.keys()) if (!labels.includes(column(club, p))) labels.push(column(club, p));
  const columns = new Map(labels.map((k, i) => [k, i]));
  const rows: Row[] = [];
  for (const { game, shifts } of games) {
    const usable = shifts.filter((s) => s.period <= 4 && (!closeOnly || s.close > 0));
    if (!usable.length) continue;
    const weights = usable.map((s) => (closeOnly ? s.close : s.seconds));
    const total = weights.reduce((s, x) => s + x, 0);
    const design = usable.map((s, i) => {
      const x = Array<number>(labels.length).fill(0);
      x[0] = s.lead / 10;
      x[1] = s.period === 4 ? s.lead / 10 : 0;
      for (const side of sides)
        for (const id of s[side]) x[columns.get(column(game[side], id))!] = side === 'home' ? 1 : -1;
      // Use close intervals for support only. Conditioning score changes on
      // still being close can bias an effect, so never fit the score to this subset.
      return {
        game: game.id,
        weight: weights[i] / 3600,
        x,
        margin: closeOnly ? 0 : s.homePoints - s.awayPoints,
      };
    });
    const means = labels.map((_, i) => design.reduce((v, r, j) => v + r.x[i] * weights[j], 0) / total);
    for (const r of design) {
      r.x = r.x.map((x, i) => x - means[i]);
      rows.push(r);
    }
  }
  const full = factor(rows, labels);
  const omit = new Map<number, ReturnType<typeof factor>>();
  function check(club: number, absent: number, incoming: Map<number, number>, deletions: boolean) {
    const share = incoming.get(absent) ?? 0;
    // Explicitly compare a full hour against a normalized named mix.
    // With no eligible backup this direction compares against a fixed reference.
    const target = Array<number>(labels.length).fill(0);
    target[columns.get(column(club, absent))!] = 1;
    if (share > 1e-10)
      for (const [p, w] of incoming) if (w < 0) target[columns.get(column(club, p))!] = w / share;
    const main = full(target);
    if (closeOnly) main.direct = null;
    const critical: number[] = [],
      values: number[] = [];
    let firstLoss: { id: number; witness: Contrast['witness'] } | null = null;
    if (main.identifiable && deletions)
      for (const match of games) {
        const id = match.game.id;
        if (!omit.has(id))
          omit.set(
            id,
            factor(
              rows.filter((x) => x.game !== id),
              labels,
            ),
          );
        const left = omit.get(id)!(target, false);
        if (!left.identifiable) {
          critical.push(id);
          firstLoss ??= { id, witness: omit.get(id)!(target).witness };
        } else if (!closeOnly && left.direct != null) values.push(left.direct);
      }
    return {
      ...main,
      critical,
      firstLoss,
      omitted: main.identifiable && deletions ? games.length : 0,
      sensitivity: values.length ? [Math.min(...values), Math.max(...values)] : null,
    };
  }
  return { check, intervals: rows.length, labels, rows };
}
