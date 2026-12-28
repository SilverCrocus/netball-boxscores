import assert from 'node:assert/strict';
import { primaryBib, sumTimes } from '../../../src/lib/sport/court';
import type { Fixture, Checked } from '../sample';
import { rotations } from '../rotations';
import { cover } from './cover';
import { quality, contributions, atScale, key, type Past } from './quality';
import { comparisons } from './identification';
import { central, generator } from './resample';
import { previous } from './trials';
import { alternatives } from './sensitivity';
import type { fullAppearances } from './outcomes';

const spansZero = (r: number[] | null) => !r || (r[0] <= 0 && r[1] >= 0);
export type Diagnosis = {
  regular: boolean;
  off: number;
  closeOff: number;
  withAndWithout: number;
  gap: number;
  full: boolean;
  close: boolean;
  critical: number[];
  omittedBounds: number[] | null;
  directBounds: number[] | null;
  stress: number[] | null;
  draws: number;
  requested: number;
  priorReversal: boolean;
  directDisagrees: boolean;
};
export function reasons(x: Diagnosis) {
  const r: string[] = [];
  if (!x.regular) r.push('outside_cohort');
  if (x.off === 0) r.push('never_off');
  else if (x.closeOff === 0) r.push('never_off_close');
  else if (!x.withAndWithout) r.push('no_switch_close');
  if (x.gap > 1e-8) r.push('anonymous_minutes');
  if (!x.full && x.off) r.push('confounded');
  else if (!x.close && x.withAndWithout) r.push('confounded_close');
  if (x.critical.length) r.push('depends_on_fixture');
  if (x.full && x.directBounds && spansZero(x.directBounds)) r.push('direct_reversal');
  if (x.directDisagrees) r.push('direct_disagrees');
  if (x.omittedBounds && spansZero(x.omittedBounds)) r.push('omission_reversal');
  if (x.priorReversal) r.push('history_reversal');
  if (x.draws < x.requested * 0.975) r.push('missing_draws');
  if (spansZero(x.stress)) r.push('range_crosses_zero');
  return r;
}

export function logFor(rows: Fixture[], club: number, p: number) {
  return rows
    .filter((r) => [r.game.home, r.game.away].includes(club))
    .map((f) => {
      const g = f.game,
        side = g.home === club ? 'home' : 'away';
      const game = {
        id: g.id,
        round: g.round,
        date: g.start.slice(0, 10),
        opponent: side === 'home' ? g.away : g.home,
        home: side === 'home',
        margin: f.margin == null ? null : side === 'home' ? f.margin : -f.margin,
      };
      if (!f.verified) return { ...game, error: f.reason, clock: null };
      let on = 0,
        off = 0,
        onClose = 0,
        offClose = 0,
        ahead = 0,
        behind = 0;
      const spells: {
        period: number;
        start: number;
        end: number;
        min: number;
        max: number;
        close: number;
      }[] = [];
      for (const s of f.verified.shifts) {
        if (s.period > 4) continue;
        if (s[side].includes(p)) {
          on += s.seconds;
          onClose += s.close;
        } else {
          off += s.seconds;
          offClose += s.close;
          const prev = spells[spells.length - 1];
          const score = s.states.map((t) => (side === 'home' ? 1 : -1) * t.lead);
          if (prev && prev.period === s.period && prev.end === s.start) {
            prev.min = Math.min(prev.min, ...score);
            prev.max = Math.max(prev.max, ...score);
            prev.end += s.seconds;
            prev.close += s.close;
          } else
            spells.push({
              period: s.period,
              start: s.start,
              end: s.start + s.seconds,
              min: Math.min(...score),
              max: Math.max(...score),
              close: s.close,
            });
          for (const t of s.states) {
            const lead = (side === 'home' ? 1 : -1) * t.lead;
            if (lead >= 16) ahead += t.seconds;
            if (lead <= -16) behind += t.seconds;
          }
        }
      }
      assert(on + off === sumTimes(f.periods.slice(0, 4)));
      assert(sumTimes(spells.map((s) => s.end - s.start)) === off);
      return { ...game, error: null, clock: { on, off, onClose, offClose, ahead, behind }, spells };
    });
}

function range(items: number[]) {
  return items.length ? [Math.min(...items), Math.max(...items)] : null;
}

function scores(games: Checked[], past: Past, scale: number) {
  const teams = rotations(games),
    fit = quality(games, teams, past.prior);
  const values = new Map<string, number>();
  for (const team of teams.values())
    for (const id of team.players.keys()) {
      const c = contributions(fit, team, [id], cover(team, [id], past.memory), past);
      if (c.unpriced < 1e-8) values.set(key(team.club, id), atScale(c.total, scale));
    }
  return values;
}

export function seasonProfiles(
  all: Fixture[],
  year: number,
  scale: number,
  sampledScales: number[],
  draws: number,
  personal: ReturnType<typeof fullAppearances> = new Map(),
) {
  const records = all.filter((f) => f.year === year && f.regular);
  const games = records.flatMap((f) => (f.verified ? [f.verified] : []));
  const teams = rotations(games),
    past = previous(all, year),
    fit = quality(games, teams, past.prior);
  const unadjusted = quality(games, teams, past.prior, false);
  const full = comparisons(games, teams, false),
    close = comparisons(games, teams, true);
  const sensitivity = alternatives(all, year);
  const historyFree = scores(games, { ...past, prior: new Map(), memory: new Map() }, scale);
  const omitted = games.map((g) => ({
    id: g.game.id,
    values: scores(
      games.filter((m) => m !== g),
      past,
      scale,
    ),
  }));
  const pick = generator(20261228 + year);
  const samples = new Map<string, number[]>();
  assert(draws > 0 && draws <= sampledScales.length);
  for (let i = 0; i < draws; i++) {
    const resampled = games.map(() => games[pick(games.length)]);
    const values = scores(resampled, past, sampledScales[i]);
    for (const [k, v] of values) {
      const s = samples.get(k) ?? [];
      s.push(v);
      samples.set(k, s);
    }
  }
  const result = [];
  for (const [club, t] of teams)
    for (const [id, u] of t.players) {
      const k = key(club, id),
        one = fit.player(club, id);
      const plan = cover(t, [id], past.memory);
      const c = contributions(fit, t, [id], plan, past);
      const regular = u.games >= 3 && u.seconds * 2 >= t.seconds;
      const details = logFor(records, club, id).map((d) => ({
        ...d,
        continuous: personal.get([d.id, club, id].join('/')) ?? null,
      }));
      const off = t.seconds - u.seconds,
        closeOff = t.close - u.close;
      const switchGames = details.filter(
        (row) => row.clock && row.clock.offClose > 0 && row.clock.onClose > 0,
      );
      assert(sumTimes(details.map((d) => d.clock?.offClose ?? 0)) === closeOff);
      const allTime = full.check(club, id, plan.weights, regular);
      const competitive = close.check(club, id, plan.weights, regular);
      // Is a rare reserve responsible for the rank failure? Hold all design
      // rows fixed and drop projected entrants below one minute, renormalising
      // the rest. This changes the question and never rescues the main estimate.
      const core = new Map([...plan.weights].filter(([, w]) => w <= -1 / 60));
      const retained = -sumTimes([...core.values()]);
      let simplified = null;
      if (regular && retained > 0) {
        core.set(id, retained);
        const a = full.check(club, id, core, true),
          b = close.check(club, id, core, true);
        simplified = {
          retained,
          full: a.identifiable,
          close: b.identifiable,
          critical: [...new Set([...a.critical, ...b.critical])],
        };
      }
      const broader = sensitivity(club, id, plan.weights);
      assert(c.unpriced < 1e-8, 'Missing role-specific reserve reference');
      const mean = atScale(c.total, scale);
      const replicates = samples.get(k) ?? [];
      const stress = central(replicates);
      const deletes = omitted.flatMap((x) =>
        x.values.has(k) ? [{ id: x.id, value: x.values.get(k)! }] : [],
      );
      const bounds = range([mean, ...deletes.map((x) => x.value)]);
      const noPrior = historyFree.get(k) ?? null;
      const critical = [...new Set([...allTime.critical, ...competitive.critical])];
      const checks: Diagnosis = {
        regular,
        off,
        closeOff,
        withAndWithout: switchGames.length,
        gap: plan.fallback,
        full: allTime.identifiable,
        close: competitive.identifiable,
        critical,
        omittedBounds: bounds,
        directBounds:
          allTime.direct == null || !allTime.sensitivity
            ? null
            : range([allTime.direct, ...allTime.sensitivity]),
        stress,
        draws: replicates.length,
        requested: draws,
        priorReversal: noPrior != null && mean * noPrior < 0,
        directDisagrees: allTime.direct != null && allTime.direct * mean < 0,
      };
      const incoming = [...plan.weights]
        .filter(([, w]) => w < -1e-10)
        .map(([p, w]) => {
          const usage = t.players.get(p)!;
          return {
            id: p,
            observed: -(plan.direct.weights.get(p) ?? 0),
            share: -w,
            role: primaryBib(usage.roles),
            prior: usage.seconds / t.seconds,
            peak: usage.peak,
            earlierPeak: past.memory.get(p)?.peak ?? null,
            seconds: usage.seconds,
            roles: usage.roles,
            earlierRoles: past.memory.get(p)?.roles ?? null,
            rate: atScale(fit.player(club, p), scale),
          };
        })
        .sort((a, b) => b.share - a.share);
      const status = reasons(checks);
      const scenarios = plan.inferred
        .map((r) => ({ seven: r.seven, original: r.original, share: r.fraction }))
        .sort((a, b) => b.share - a.share);
      const computed = {
        rate: atScale(one, scale),
        event: one.event * scale,
        prior: past.prior.get(id) ?? null,
        playerFromScore: one.offset * plan.required,
        playerFromEvents: one.signal * scale * plan.required,
        noClubTerms: atScale(contributions(unadjusted, t, [id], plan, past).total, scale),
        player: atScale(c.individual, scale),
        bench: atScale(c.bench, scale),
        reference: c.reference * scale,
        raw: mean,
        observedOnly: atScale(c.direct, scale),
        withoutHistory: noPrior,
        deletions: deletes,
        unknown: plan.unknown,
        reserveCounts: c.counts,
      };
      assert(Math.abs(computed.player - computed.bench - computed.reference - computed.raw) < 1e-8);
      result.push({
        year,
        club,
        id,
        role: primaryBib(u.roles),
        games: u.games,
        verified: t.games,
        seconds: u.seconds,
        secondsPossible: t.seconds,
        share: plan.required,
        observed: plan.observed,
        inferred: plan.additional,
        comparable: plan.direct.close,
        comparableGames: plan.direct.closeGames,
        details,
        incoming,
        computed,
        checks,
        status,
        allTime,
        competitive,
        broader,
        simplified,
        scenarios,
        intervals: { all: full.intervals, close: close.intervals },
      });
    }
  return result;
}
export type Profile = ReturnType<typeof seasonProfiles>[number];
