import { reviewedVacancy } from './nz-lineups';
import { fields } from './data';
import type { ProviderMatch, ProviderTimeline } from './provider';

export const bibs = ['GS', 'GA', 'WA', 'C', 'WD', 'GD', 'GK'] as const;
export type Bib = (typeof bibs)[number];
export function bibIndex(bib: string) {
  return bibs.findIndex((b) => b === bib);
}
export function primaryBib(seconds: readonly number[]) {
  const most = Math.max(...seconds);
  return most > 0 ? bibs[seconds.indexOf(most)] : undefined;
}
export const blankTimes = () => bibs.map(() => 0 as number);
export const sumTimes = (seconds: readonly number[]) => seconds.reduce((sum, n) => sum + n, 0);

// Only per-player aggregates enter the performance archive. A lineup is not
// itself a published statistic. Keep it local to the validated replay.
export type CourtLine = [plusMinus: number, ...seconds: number[]];
export type CourtGame = Record<number, CourtLine>;
export type Stint = {
  // A zero marks a reviewed vacancy. It is never a player ID.
  home: number[];
  away: number[];
  seconds: number;
  homePoints: number;
  awayPoints: number;
  period: number;
  start: number;
};
export type Replay = { players: CourtGame; stints: Stint[] };
type Failure = 'coverage' | 'lineup' | 'clock' | 'score' | 'minutes' | 'shooter';
export type ReplayResult = { ok: true; replay: Replay } | { ok: false; reason: Failure };

const minute = 2 + fields.indexOf('minutes');
const fail = (reason: Failure): ReplayResult => ({ ok: false, reason });

// Build each stint from simultaneous bib changes, including breaks and extra
// time. A bench appearance never earns the score of its entire quarter.
export function replayCourt(
  game: Pick<ProviderMatch, 'home' | 'away' | 'hs' | 'aws' | 'status'> &
    Partial<Pick<ProviderMatch, 'feed' | 'id'>>,
  report: ProviderTimeline,
): ReplayResult {
  const { home, away, hs, aws } = game;
  const { lengths, periods, quarters, lines, starters, changes, shots } = report;
  if (
    game.status !== 'COMPLETED' ||
    !starters ||
    starters.length !== 14 ||
    lengths.length < 4 ||
    lengths.length > 6 ||
    periods.length !== lengths.length ||
    quarters.length !== lengths.length ||
    home === away ||
    hs == null ||
    aws == null
  )
    return fail('coverage');
  const teams = new Map<number, number>();
  const playing = new Map<number, string>();
  const players: CourtGame = {};
  for (const row of lines) {
    const [team, p] = row;
    if (p === null) continue;
    if (teams.has(p) || (team !== home && team !== away) || !Number.isSafeInteger(p) || p <= 0)
      return fail('lineup');
    teams.set(p, team);
    playing.set(p, 'S');
    players[p] = [0, ...blankTimes()];
  }
  for (const [team, p, bib] of starters) {
    if (teams.get(p) !== team || bibIndex(bib) < 0 || playing.get(p) !== 'S') return fail('lineup');
    playing.set(p, bib);
  }
  const vacancy = reviewedVacancy(game, changes);
  function lineup(q = 0, start = 0, end = 0) {
    const sides: [number[], number[]] = [blankTimes(), blankTimes()];
    for (const [p, bib] of playing) {
      if (bib === 'S') continue;
      const index = bibIndex(bib);
      const side = sides[teams.get(p) === home ? 0 : 1];
      if (index < 0 || side[index]) return null;
      side[index] = p;
    }
    for (const [i, side] of sides.entries()) {
      for (const [slot, id] of side.entries()) {
        if (id) continue;
        if (
          !vacancy ||
          vacancy.side !== (i ? away : home) ||
          vacancy.bib !== bibs[slot] ||
          vacancy.q !== q ||
          vacancy.start !== start ||
          vacancy.end !== end
        )
          return null;
      }
    }
    return sides;
  }
  if (!lineup()) return fail('lineup');
  const validTime = ([q, t]: [number, number, ...unknown[]]) =>
    Number.isInteger(q) &&
    q >= 1 &&
    q <= lengths.length &&
    Number.isInteger(t) &&
    t >= 0 &&
    t <= lengths[q - 1];
  if (
    !lengths.every((n) => Number.isInteger(n) && n > 0 && n <= 3600) ||
    !changes.every(validTime) ||
    !shots.every(validTime)
  )
    return fail('clock');

  const stints: Stint[] = [];
  let h = 0,
    a = 0;
  for (let i = 0; i < lengths.length; i++) {
    const q = i + 1;
    const duration = lengths[i];
    const byTime = new Map<number, ProviderTimeline['changes']>();
    for (const change of changes) {
      if (change[0] !== q) continue;
      const group = byTime.get(change[1]) ?? [];
      group.push(change);
      byTime.set(change[1], group);
    }
    const times = [...new Set([0, duration, ...byTime.keys()])].sort((x, y) => x - y);
    const quarter: Stint[] = [];
    const seconds = new Map<number, number>();
    for (let j = 0; j < times.length; j++) {
      const start = times[j];
      for (const [, , team, p, from, to] of byTime.get(start) ?? []) {
        if (teams.get(p) !== team || playing.get(p) !== from || (to !== 'S' && bibIndex(to) < 0))
          return fail('lineup');
        playing.set(p, to);
      }
      if (start === duration) break;
      const current = lineup(q, start, times[j + 1]);
      if (!current) return fail('lineup');
      const span = times[j + 1] - start;
      const stint: Stint = {
        home: current[0],
        away: current[1],
        homePoints: 0,
        awayPoints: 0,
        period: q,
        start,
        seconds: span,
      };
      quarter.push(stint);
      for (const side of current)
        for (const [bib, p] of side.entries()) {
          if (!p) continue;
          players[p][bib + 1] += span;
          seconds.set(p, (seconds.get(p) ?? 0) + span);
        }
    }
    const checked = new Set<number>();
    for (const row of periods[i]) {
      const [team, p] = row;
      if (p === null) continue;
      const mins = row[minute];
      if (
        teams.get(p) !== team ||
        checked.has(p) ||
        mins == null ||
        !Number.isFinite(mins) ||
        mins < 0 ||
        Math.abs((seconds.get(p) ?? 0) - 60 * mins) > 60
      )
        return fail('minutes');
      checked.add(p);
    }
    if ([...seconds.keys()].some((p) => !checked.has(p))) return fail('minutes');
    let qh = 0,
      qa = 0;
    for (const [period, t, team, p, pts] of shots) {
      if (period !== q) continue;
      if (teams.get(p) !== team || ![0, 1, 2].includes(pts)) return fail('score');
      // Score first on a shared timestamp, unless only the new lineup
      // contains the shooter. At t=0 the new quarter's lineup applies.
      const stint = quarter.find((s) => {
        if (s.start > t || t > s.start + s.seconds) return false;
        const side = team === home ? s.home : s.away;
        return side[0] === p || side[1] === p;
      });
      if (!stint) return fail('shooter');
      if (team === home) {
        qh += pts;
        stint.homePoints += pts;
      } else {
        qa += pts;
        stint.awayPoints += pts;
      }
    }
    if (quarters[i][0] !== q || qh !== quarters[i][1] || qa !== quarters[i][2]) return fail('score');
    h += qh;
    a += qa;
    for (const s of quarter) {
      const difference = s.homePoints - s.awayPoints;
      for (const p of s.home) if (p) players[p][0] += difference;
      for (const p of s.away) if (p) players[p][0] -= difference;
      stints.push(s);
    }
  }
  if (h !== hs || a !== aws) return fail('score');
  for (const row of lines) {
    const p = row[1];
    if (p === null) continue;
    const secs = sumTimes(players[p].slice(1));
    const mins = row[minute];
    if (
      mins == null ||
      !Number.isFinite(mins) ||
      mins < 0 ||
      Math.abs(secs - 60 * mins) > 60 ||
      mins > 0 !== secs > 0
    )
      return fail('minutes');
    if (!secs) delete players[p];
  }
  return { ok: true, replay: { players, stints } };
}
