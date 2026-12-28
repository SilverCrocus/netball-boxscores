import { solve, square } from '../../src/lib/sport/fit';
import { sumTimes, type Replay } from '../../src/lib/sport/court';
import { teamMinimum, teamGames } from '../../src/lib/sport/performance';
import type { ProviderMatch } from '../../src/lib/sport/provider';

export type Game = { game: ProviderMatch; replay: Replay };
export const exposureFactor = (seconds: number) => Math.min(1, seconds / 900);

// Regularised adjusted plus-minus. Fit goal-margin increments, in points,
// against the two clubs and all 14 players. Penalise club and player
// coefficients separately. Team and home terms never enter a player's
// published result. Short substitute appearances have less leverage.
export function trainLineups(games: Game[], clubPenalty: number, playerPenalty: number) {
  const clubs = new Map<number, number>();
  const players = new Map<number, number>();
  const samples = new Map<number, { games: number; seconds: number }>();
  for (const { game } of games)
    for (const t of [game.home, game.away]) if (!clubs.has(t)) clubs.set(t, clubs.size + 1);
  for (const { replay } of games)
    for (const [id, row] of Object.entries(replay.players)) {
      if (!players.has(+id)) players.set(+id, 1 + clubs.size + players.size);
      const sample = samples.get(+id) ?? { games: 0, seconds: 0 };
      sample.games++;
      sample.seconds += sumTimes(row.slice(1));
      samples.set(+id, sample);
    }
  const n = 1 + clubs.size + players.size;
  const matrix = square(n);
  const rhs = Array<number>(n).fill(0);
  matrix[0][0] = 1;
  for (const i of clubs.values()) matrix[i][i] = clubPenalty;
  for (const i of players.values()) matrix[i][i] = playerPenalty;
  for (const { game, replay } of games) {
    const entry = (p: number, sign: number): [number, number] => [
      players.get(p)!,
      sign * exposureFactor(sumTimes(replay.players[p].slice(1))),
    ];
    for (const stint of replay.stints) {
      const x: [number, number][] = [
        [0, 1],
        [clubs.get(game.home)!, 1],
        [clubs.get(game.away)!, -1],
        ...stint.home.filter(Boolean).map((p) => entry(p, 1)),
        ...stint.away.filter(Boolean).map((p) => entry(p, -1)),
      ];
      // WLS on margin per 60 with weight duration/3600. Multiplication
      // cancels the rate denominator. Never extrapolate a raw short stint.
      const hours = stint.seconds / 3600;
      for (const [i, a] of x) {
        rhs[i] += a * (stint.homePoints - stint.awayPoints);
        for (const [j, b] of x) matrix[i][j] += hours * a * b;
      }
    }
  }
  const fit = solve(matrix, rhs);
  const adjusted: Record<number, number> = {};
  for (const [p, i] of players) {
    const sample = samples.get(p)!;
    if (sample.seconds >= teamMinimum * 60 && sample.games >= teamGames)
      adjusted[p] = Math.round(fit[i] * 100) / 100 || 0;
  }
  return {
    adjusted,
    forecast: (game: Pick<ProviderMatch, 'home' | 'away'>, home: number[], away: number[]) => {
      const team = (n: number) => fit[clubs.get(n)!] ?? 0;
      const lineup = (ids: number[]) => ids.reduce((s, p) => s + (fit[players.get(p)!] ?? 0), 0);
      return fit[0] + team(game.home) - team(game.away) + lineup(home) - lineup(away);
    },
  };
}
export function seasonEstimate(games: Game[]) {
  if (games.length < 20 || new Set(games.flatMap(({ game: g }) => [g.home, g.away])).size < 4) return;
  return trainLineups(games, 3, 30).adjusted;
}
