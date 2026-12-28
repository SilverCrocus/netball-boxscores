import assert from 'node:assert/strict';
import { blankTimes, sumTimes } from '../../../src/lib/sport/court';
import { dot, solve, square } from '../../../src/lib/sport/fit';
import type { Rotation } from '../rotations';
import { rotations } from '../rotations';
import { sides, type Checked } from '../sample';
import { remember, type Plan } from './cover';

type Clubs = Map<number, Rotation>;
export const key = (club: number, p: number) => club + '/' + p;
type Sparse = [number, number][];
const indexFor = (teams: Clubs, offset: number) => {
  const index = new Map<string, number>();
  for (const t of teams.values())
    for (const p of t.players.keys()) index.set(key(t.club, p), index.size + offset);
  return index;
};

// One observation per player/appearance. The outcome is Net Points per hour
// and the weight is hours played. The duration cancels from X'Wy, so a
// 30-second appearance is never first extrapolated into a full-game total.
export function eventRates(games: Checked[], teams: Clubs, prior: Map<number, number>, adjustClubs = true) {
  const clubs = [...teams.keys()];
  const first = 7 + 2 * clubs.length;
  const index = indexFor(teams, first);
  const size = first + index.size;
  const matrix = square(size),
    rhs = Array<number>(size).fill(0);
  for (let i = 0; i < first; i++) matrix[i][i] = i < 7 ? 1e-6 : 7;
  for (const t of teams.values())
    for (const p of t.players.keys()) {
      const i = index.get(key(t.club, p))!;
      matrix[i][i] = 4;
      rhs[i] = 4 * (prior.get(p) ?? 0);
    }
  for (const { game, net, netAvailable, replay } of games) {
    assert(netAvailable, 'Net Points are required for the SSN event model');
    for (const side of sides) {
      const club = game[side],
        opp = game[side === 'home' ? 'away' : 'home'];
      const players = new Set(replay.stints.flatMap((s) => s[side]));
      for (const id of players) {
        const duration = replay.players[id].slice(1);
        const seconds = sumTimes(duration);
        const x: Sparse = [[index.get(key(club, id))!, 1]];
        if (adjustClubs) x.push([7 + clubs.indexOf(club), 1], [7 + clubs.length + clubs.indexOf(opp), 1]);
        for (const [i, n] of duration.entries()) if (n > 0) x.push([i, n / seconds]);
        const total = net.get(id)!;
        assert(seconds > 0 && Number.isFinite(total));
        for (const [i, a] of x) {
          rhs[i] += a * total;
          for (const [j, b] of x) matrix[i][j] += (seconds / 3600) * a * b;
        }
      }
    }
  }
  const fit = solve(matrix, rhs);
  return new Map([...index].map(([k, i]) => [k, fit[i]]));
}

type Reserve = { p: number; value: number; weight: number };
export function pastSeasons(history: Checked[][], score = true) {
  const old = history.slice(0, 2).map((games) => ({ games, teams: rotations(games) }));
  const memory = remember(old.map((y) => y.teams));
  const reserves = blankTimes().map(() => [] as Reserve[]);
  const prior = new Map<number, number>();
  const mass = new Map<number, number>();
  if (score)
    for (const [age, { games, teams }] of old.entries()) {
      if (!games.length || games.some((g) => !g.netAvailable)) continue;
      const rates = eventRates(games, teams, new Map());
      for (const t of teams.values())
        for (const [p, u] of t.players) {
          const value = rates.get(key(t.club, p))!,
            weight = u.seconds / 2 ** age;
          prior.set(p, (prior.get(p) ?? 0) + value * weight);
          mass.set(p, (mass.get(p) ?? 0) + weight);
          if (u.seconds < t.seconds * 0.5)
            for (const [i, s] of u.roles.entries())
              if (s) reserves[i].push({ p, value, weight: s / 2 ** age });
        }
    }
  for (const [p, v] of prior) prior.set(p, v / mass.get(p)!);
  return { memory, prior, reserves };
}
export type Past = ReturnType<typeof pastSeasons>;

// Within-game regression on BOTH sevens with a free intercept in each game.
// Fit the scoreboard correction once and the response to a unit prior once.
// Their sum at scale b solves the penalised system with prior b * eventRate.
export function quality(games: Checked[], teams: Clubs, prior: Map<number, number>, adjustClubs = true) {
  const rates = eventRates(games, teams, prior, adjustClubs);
  const index = indexFor(teams, 2);
  const size = index.size + 2;
  const matrix = square(size, 30),
    goals = Array<number>(size).fill(0),
    events = Array<number>(size).fill(0);
  matrix[0][0] = 1;
  matrix[1][1] = 1;
  for (const [k, i] of index) events[i] = 30 * rates.get(k)!;
  for (const { game, shifts } of games) {
    const sum = new Map<number, number>();
    let duration = 0,
      diff = 0;
    for (const s of shifts) {
      if (s.period > 4) continue;
      const x: Sparse = [
        [0, s.lead / 10],
        [1, s.period === 4 ? s.lead / 10 : 0],
      ];
      for (const side of sides)
        for (const p of s[side]) x.push([index.get(key(game[side], p))!, side === 'home' ? 1 : -1]);
      const hours = s.seconds / 3600;
      const points = s.homePoints - s.awayPoints;
      diff += points;
      duration += hours;
      for (const [i, a] of x) {
        sum.set(i, (sum.get(i) ?? 0) + hours * a);
        goals[i] += a * points;
        for (const [j, b] of x) matrix[i][j] += hours * a * b;
      }
    }
    for (const [i, a] of sum) {
      goals[i] -= (diff * a) / duration;
      for (const [j, b] of sum) matrix[i][j] -= (a * b) / duration;
    }
  }
  const intercept = solve(matrix, goals),
    coefficient = solve(matrix, events);
  const player = (club: number, id: number) => {
    const k = key(club, id),
      i = index.get(k);
    assert(i != null, 'No player observations');
    return { offset: intercept[i], signal: coefficient[i], event: rates.get(k)! };
  };
  return { player };
}

type Fit = ReturnType<typeof quality>;
export type Terms = { offset: number; signal: number };
export const atScale = (x: Terms, scale: number) => x.offset + x.signal * scale;
export function contributions(fit: Fit, team: Rotation, absent: number[], plan: Plan, past: Past) {
  const individual = { offset: 0, signal: 0 },
    bench = { offset: 0, signal: 0 },
    direct = { offset: 0, signal: 0 };
  let eventOnly = 0;
  for (const p of absent) {
    const u = team.players.get(p)!,
      rate = fit.player(team.club, p),
      f = u.seconds / team.seconds;
    individual.offset += f * rate.offset;
    individual.signal += f * rate.signal;
    eventOnly += f * rate.event;
  }
  for (const [p, w] of plan.weights)
    if (w < 0) {
      const rate = fit.player(team.club, p);
      bench.offset -= w * rate.offset;
      bench.signal -= w * rate.signal;
      eventOnly += w * rate.event;
    }
  for (const [p, w] of plan.direct.weights) {
    const rate = fit.player(team.club, p);
    direct.offset += w * rate.offset;
    direct.signal += w * rate.signal;
  }
  const counts: number[] = [];
  const reserveRates = past.reserves.map((pool, i) => {
    if (!plan.unknown[i]) {
      counts.push(0);
      return 0;
    }
    // Exclude the missing players themselves from the fallback for their roles.
    const eligible = pool.filter((x) => !absent.includes(x.p));
    counts.push(new Set(eligible.map((x) => x.p)).size);
    const weight = sumTimes(eligible.map((x) => x.weight));
    return weight ? sumTimes(eligible.map((x) => x.value * x.weight)) / weight : 0;
  });
  const reference = dot(plan.unknown, reserveRates);
  const unpriced = sumTimes(plan.unknown.filter((_, i) => counts[i] === 0));
  const total = {
    offset: individual.offset - bench.offset,
    signal: individual.signal - bench.signal - reference,
  };
  return { individual, bench, reference, direct, total, eventOnly: eventOnly - reference, counts, unpriced };
}
