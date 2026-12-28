// Independent minutes-only outcome check for missing New Zealand shot clocks.
// No score or stint from these records enters a model or a future rotation.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bibs, sumTimes } from '../../../src/lib/sport/court';
import type { ProviderData, ProviderMatch } from '../../../src/lib/sport/provider';
import { earlierGames } from '../forecasts';
import { rotations, missing } from '../rotations';
import { sides, type Fixture } from '../sample';
import { externalDir } from './external';
import { cover } from './cover';
import { previous, minuteErrorsFromShares } from './trials';

export function clockSource(g: ProviderMatch, { matchStats: d }: ProviderData) {
  const m = d.matchInfo;
  assert(
    m.matchId === g.id &&
      m.matchStatus === 'complete' &&
      m.homeSquadId === g.home &&
      m.awaySquadId === g.away,
  );
  const periods = d.periodInfo!.qtr;
  assert(periods.every((v, i) => v.period === i + 1));
  const lengths = periods.map((v) => v.periodSeconds);
  const outside = d.scoreFlow.score
    .filter((s) => s.periodSeconds > lengths[s.period - 1])
    .map((s) => [s.period, s.periodSeconds]);
  assert(outside.length > 0);
  return {
    id: g.id,
    lengths,
    outside,
    roster: d.playerStats.player.map((p) => ({
      club: p.squadId,
      id: p.playerId!,
      bib: p.startingPositionCode,
      minutes: Number(p.minutesPlayed ?? NaN),
    })),
    minutes: d.playerPeriodStats!.player.map((p) => ({
      q: p.period!,
      club: p.squadId,
      id: p.playerId!,
      minutes: Number(p.minutesPlayed ?? NaN),
    })),
    subs: (d.playerSubs?.player ?? []).map((p) => ({
      q: p.period,
      s: p.periodSeconds,
      id: p.playerId,
      club: p.squadId,
      from: p.fromPos,
      to: p.toPos,
    })),
  };
}
type Source = ReturnType<typeof clockSource>;

// Do not clamp late shots to the buzzer. Require complete four-quarter
// substitutions independent of those shots and cross-check every player's
// minutes using the same one-minute rounding tolerance as the main replay.
export function reconstruct(g: ProviderMatch, d: Source) {
  const fail = (reason: string) => ({ reason, shares: null });
  assert(d.id === g.id && d.outside.some(([q, s]) => s > d.lengths[q - 1]));
  if (d.lengths.length !== 4 || d.lengths.some((t) => !Number.isInteger(t) || t <= 0 || t > 3600))
    return fail('Not four quarters');
  const club = new Map<number, number>(),
    active = new Map<number, string>();
  const total = new Map<number, number>();
  const valid = (role: string) => bibs.some((b) => b === role);
  for (const p of d.roster) {
    if (club.has(p.id) || !Number.isSafeInteger(p.id) || p.id <= 0 || ![g.home, g.away].includes(p.club))
      return fail('Roster');
    club.set(p.id, p.club);
    if (p.bib && valid(p.bib)) active.set(p.id, p.bib);
  }
  const complete = () =>
    active.size === 14 &&
    sides.every((side) =>
      bibs.every((b) => [...active].some(([id, role]) => role === b && club.get(id) === g[side])),
    );
  if (!complete()) return fail('Starting bibs');
  if (
    d.subs.some(
      (s) =>
        !Number.isInteger(s.q) ||
        s.q < 1 ||
        s.q > 4 ||
        !Number.isInteger(s.s) ||
        s.s < 0 ||
        s.s > d.lengths[s.q - 1],
    )
  )
    return fail('Clock');
  for (let q = 1; q <= 4; q++) {
    const subs = d.subs.filter((s) => s.q === q);
    const marks = [...new Set([0, d.lengths[q - 1], ...subs.map((s) => s.s)])].sort((a, b) => a - b);
    const period = new Map<number, number>();
    for (const [i, mark] of marks.entries()) {
      for (const s of subs.filter((v) => v.s === mark)) {
        if (
          club.get(s.id) !== s.club ||
          (active.get(s.id) ?? 'S') !== s.from ||
          (!valid(s.to) && s.to !== 'S')
        )
          return fail('Substitution');
        if (s.to === 'S') active.delete(s.id);
        else active.set(s.id, s.to);
      }
      if (i === marks.length - 1) break;
      if (!complete()) return fail('Incomplete seven');
      for (const id of active.keys()) {
        period.set(id, (period.get(id) ?? 0) + marks[i + 1] - mark);
        total.set(id, (total.get(id) ?? 0) + marks[i + 1] - mark);
      }
    }
    const seen = new Set<number>();
    for (const p of d.minutes.filter((s) => s.q === q)) {
      if (
        club.get(p.id) !== p.club ||
        seen.has(p.id) ||
        !Number.isFinite(p.minutes) ||
        p.minutes < 0 ||
        Math.abs((period.get(p.id) ?? 0) - 60 * p.minutes) > 60
      )
        return fail('Quarter minutes');
      seen.add(p.id);
    }
    if ([...period.keys()].some((id) => !seen.has(id))) return fail('Incomplete minutes');
  }
  for (const p of d.roster) {
    const seconds = total.get(p.id) ?? 0;
    if (
      !Number.isFinite(p.minutes) ||
      p.minutes < 0 ||
      Math.abs(seconds - 60 * p.minutes) > 60 ||
      Boolean(seconds) !== Boolean(p.minutes)
    )
      return fail('Match minutes');
  }
  const duration = sumTimes(d.lengths);
  const shares = (team: number) =>
    new Map([...total].filter(([id]) => club.get(id) === team).map(([p, s]) => [p, s / duration]));
  return { reason: null, shares };
}

export function supplement(data: Fixture[]) {
  const rows = data.filter((f) => f.reason === 'Unusable shot');
  const file = (id: number) => join(externalDir, 'clock-' + id + '.json');
  if (!rows.length || !rows.some((f) => existsSync(file(f.game.id)))) return null;
  const cases = [],
    audit = [];
  for (const row of rows) {
    const { year, game: g } = row;
    const { reason, shares } = reconstruct(g, JSON.parse(readFileSync(file(g.id), 'utf8')));
    if (!shares || g.round < 5) {
      audit.push({ id: g.id, reason: reason ?? 'Before round five' });
      continue;
    }
    const start = data
      .filter((d) => d.year === year && d.game.round === g.round)
      .map((d) => d.game.start)
      .sort()[0];
    const training = earlierGames(data, year, g.round, start);
    const league = rotations(training);
    if (!league.has(g.home) || !league.has(g.away)) {
      audit.push({ id: g.id, reason: 'Missing history' });
      continue;
    }
    const missingPlayers = sides.flatMap((side) =>
      missing(league.get(g[side])!, new Set(shares(g[side]).keys()), 0.5).map((p) => ({ p, team: g[side] })),
    );
    if (missingPlayers.length !== 1) {
      audit.push({ id: g.id, reason: missingPlayers.length ? 'Several absences' : 'No absence' });
      continue;
    }
    const { p, team } = missingPlayers[0],
      t = league.get(team)!;
    const plan = cover(t, [p], previous(data, year, false).memory);
    const errors = minuteErrorsFromShares(t, [p], plan, shares(team));
    audit.push({ id: g.id, reason: 'One absence' });
    cases.push({
      year,
      round: g.round,
      id: g.id,
      p,
      required: plan.required,
      direct: plan.observed,
      inferred: plan.additional,
      errors,
    });
  }
  return { audit, cases };
}
