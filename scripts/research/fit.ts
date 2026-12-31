import assert from 'node:assert/strict';
import { bibs, sumTimes } from '../../src/lib/sport/court';
import { dot, solve, square } from '../../src/lib/sport/fit';
import { exposureFactor } from '../edge/lineup-model';
import { rotations, type Difference, type Rotation } from './rotations';
import { sides, type Checked } from './sample';

export const clubGrid = [0.5, 1, 2, 3, 6, 10];
export const shiftGrid = [3, 10, 30, 100];
export const signals = ['within3', 'within10', 'within30', 'within100', 'net', 'share'] as const;
export type Signal = (typeof signals)[number];
export type Vector = Record<Signal, number>;
export const vector = (value: (s: Signal) => number) =>
  Object.fromEntries(signals.map((s) => [s, value(s)])) as Vector;

// The reference knows only the home and away clubs and earlier regulation scores.
export function clubsOnly(games: Checked[], penalty: number) {
  const index = new Map<number, number>();
  for (const { game } of games)
    for (const side of sides) if (!index.has(game[side])) index.set(game[side], index.size + 1);
  const size = 1 + index.size;
  const matrix = square(size, penalty);
  matrix[0][0] = 1;
  const rhs = Array<number>(size).fill(0);
  for (const { game, replay } of games) {
    const features = [
      [0, 1],
      [index.get(game.home)!, 1],
      [index.get(game.away)!, -1],
    ];
    const margin = replay.stints.reduce((n, s) => n + s.homePoints - s.awayPoints, 0);
    for (const [i, a] of features) {
      rhs[i] += a * margin;
      for (const [j, b] of features) matrix[i][j] += a * b;
    }
  }
  const coefficients = solve(matrix, rhs);
  const team = (id: number) => (index.has(id) ? coefficients[index.get(id)!] : 0);
  return (home: number, away: number) => coefficients[0] + team(home) - team(away);
}

// A club/player pair is local to one season. A transfer cannot give two
// different clubs credit for the same observed minutes.
const key = (club: number, p: number) => club + '/' + p;
function roleRates(teams: Map<number, Rotation>) {
  const matrix = square(bibs.length, 1e-6),
    rhs = Array<number>(bibs.length).fill(0);
  for (const team of teams.values())
    for (const u of team.players.values()) {
      for (const [i, a] of u.roles.entries()) {
        const fraction = a / u.seconds;
        rhs[i] += fraction * u.net;
        for (const [j, b] of u.roles.entries()) matrix[i][j] += (fraction * b) / 3600;
      }
    }
  return solve(matrix, rhs);
}

export function fitPlayers(training: Checked[]) {
  const teams = rotations(training);
  const index = new Map<string, number>();
  // The first two terms account for the lead at the start of each spell,
  // with a separate lead adjustment in the final regulation period.
  for (const [club, team] of teams)
    for (const p of team.players.keys()) index.set(key(club, p), index.size + 2);
  const size = index.size + 2;
  const matrix = square(size),
    rhs = Array<number>(size).fill(0);
  for (const { game, replay, shifts } of training) {
    const weighted = new Map<number, number>();
    let hours = 0,
      margin = 0;
    for (const s of shifts) {
      if (s.period > 4) continue;
      const w = s.seconds / 3600;
      const y = s.homePoints - s.awayPoints;
      const x: [number, number][] = [
        [0, s.lead / 10],
        [1, s.period === 4 ? s.lead / 10 : 0],
      ];
      for (const side of sides)
        for (const id of s[side]) {
          const seconds = sumTimes(replay.players[id].slice(1));
          const value = (side === 'home' ? 1 : -1) * exposureFactor(seconds);
          x.push([index.get(key(game[side], id))!, value]);
        }
      for (const [i, a] of x) {
        weighted.set(i, (weighted.get(i) ?? 0) + w * a);
        // Duration-weighted least squares on the scoring rate. The duration
        // divides out of the right side, avoiding a per-60 extrapolation.
        rhs[i] += a * y;
        for (const [j, b] of x) matrix[i][j] += w * a * b;
      }
      hours += w;
      margin += y;
    }
    assert(hours > 0);
    // Remove the duration-weighted mean separately for every match. This
    // cancels the match intercept and every player who never leaves court.
    for (const [i, a] of weighted) {
      rhs[i] -= (a * margin) / hours;
      for (const [j, b] of weighted) matrix[i][j] -= (a * b) / hours;
    }
  }
  const fits = shiftGrid.map((penalty) => {
    const penalized = matrix.map((row, i) => row.map((a, j) => a + (i === j ? (i < 2 ? 1 : penalty) : 0)));
    return solve(penalized, rhs);
  });
  const rates = roleRates(teams);
  const scores = new Map<string, Vector>();
  for (const [club, team] of teams)
    for (const [id, u] of team.players) {
      const k = key(club, id),
        i = index.get(k)!;
      const expected = dot(u.roles, rates) / 3600;
      scores.set(k, {
        within3: fits[0][i],
        within10: fits[1][i],
        within30: fits[2][i],
        within100: fits[3][i],
        net: (u.net - expected) / (4 + u.seconds / 3600),
        share: u.seconds / team.seconds,
      });
    }
  function change(team: Rotation, weights: Difference) {
    const result = vector(() => 0);
    for (const [p, w] of weights) {
      const score = scores.get(key(team.club, p));
      if (!score) continue; // An opening debutant has no evidence above the prior.
      for (const name of signals) result[name] += w * score[name];
    }
    return result;
  }
  return { teams, change };
}
