import type { Player } from './data';
import { rates, total, type Metric, type StatRow } from './metrics';

// The league labels single-point goals G and two-point goals SS. A made
// Super Shot counts as one successful attempt and two scoreboard points.
export type NSLCounts = [
  singles: number,
  singleMisses: number,
  twos: number,
  twoMisses: number,
  feeds: number,
  receives: number,
  rebounds: number,
  penalties: number | null,
  intercepts: number,
  deflections: number,
  pickups: number,
  gains: number,
  unforced: number,
];
export type ClubSeason = [team: string, games: number, ...stats: NSLCounts];
// A team sheet establishes the starting bib or a place on the bench.
// Only an explicit figure from a match report belongs in these fields.
export type MatchDetails = {
  selection?: 'GK' | 'GD' | 'WD' | 'C' | 'WA' | 'GA' | 'GS' | 'Bench';
  playerOfMatch?: boolean;
  twos?: number;
  oneAttempts?: number;
  feeds?: number;
  receives?: number;
  gains?: number;
  deflections?: number;
  intercepts?: number;
  pickups?: number;
};
export type IndividualResult = [
  game: string,
  team: string,
  singles: number | null,
  rebounds: number | null,
  details?: MatchDetails,
];
export type LeaguePlayer = { slug: string; totals: ClubSeason[]; reports: IndividualResult[] };
export type MatchPlayer = {
  player: string;
  team: string;
  singles: number | null;
  rebounds: number | null;
  details?: MatchDetails;
};

// Keep missing fields unknown, including points if only one range was published.
export function reportedValues(
  singles: number | null,
  rebounds: number | null,
  details?: MatchDetails,
): StatRow['values'] {
  const { twos, feeds, receives, gains, deflections, intercepts, pickups } = details ?? {};
  const known = singles !== null && twos !== undefined;
  return {
    singles,
    rebounds,
    twos,
    feeds,
    receives,
    gains,
    deflections,
    intercepts,
    pickups,
    goals: known ? singles + twos : null,
    points: known ? singles + 2 * twos : null,
  };
}

export const nslStatistics = 'https://www.netballsl.com/statistics/?team=all&position=all&season=2026';
export const nslStandings = 'https://www.netballsl.com/standings/?season=2026';
export const nslMetrics: Metric[] = [
  'games',
  'points',
  'goals',
  'attempts',
  'accuracy',
  'singles',
  'oneAccuracy',
  'twos',
  'twoAttempts',
  'twoAccuracy',
  'misses',
  'feeds',
  'receives',
  'rebounds',
  'gains',
  'intercepts',
  'deflections',
  'pickups',
  'penalties',
  'unforced',
];

export function nslValues([
  singles,
  missed,
  twos,
  missedTwos,
  feeds,
  receives,
  rebounds,
  penalties,
  intercepts,
  deflections,
  pickups,
  gains,
  unforced,
]: NSLCounts): StatRow['values'] {
  const goals = singles + twos;
  const misses = missed + missedTwos;
  return {
    goals,
    misses,
    attempts: goals + misses,
    points: goals + twos,
    singles,
    twos,
    twoAttempts: twos + missedTwos,
    feeds,
    receives,
    rebounds,
    penalties,
    intercepts,
    deflections,
    pickups,
    gains,
    unforced,
    defence: gains + intercepts + deflections + rebounds + pickups,
  };
}

export function leagueTotals(p: Player, team = '') {
  return (p.nsl?.totals ?? [])
    .filter(([id]) => !team || team === id)
    .map(([id, games, ...stats]) => ({ team: id, values: { games, ...nslValues(stats) } }));
}
export type LeagueTotals = ReturnType<typeof leagueTotals>;
export function leagueValue(rows: LeagueTotals, metric: Metric, average = false) {
  const value = total(rows, metric);
  if (value === null || !average || metric === 'games' || rates.includes(metric)) return value;
  const games = total(rows, 'games');
  return games ? value / games : null;
}

// Aggregate club stints before ranking. Rates must be weighted by attempts,
// and per-game stats by appearances, never by the number of club stints.
export function leagueRanking(
  players: Player[],
  metric: Metric,
  { team = '', average = false, ascending = false, minimum = 0 } = {},
) {
  const sorted = players
    .flatMap((player) => {
      const rows = leagueTotals(player, team);
      const result = leagueValue(rows, metric, average);
      const games = total(rows, 'games');
      if (result === null || !games) return [];
      const attempts = total(rows, 'attempts') ?? 0;
      const twos = total(rows, 'twoAttempts') ?? 0;
      const denominator =
        metric === 'twoAccuracy' ? twos : metric === 'oneAccuracy' ? attempts - twos : attempts;
      if (rates.includes(metric) && denominator < minimum) return [];
      return [{ player, rows, result, games, rank: 0 }];
    })
    .sort(
      (a, b) =>
        (ascending ? a.result - b.result : b.result - a.result) ||
        b.games - a.games ||
        a.player.name.localeCompare(b.player.name, 'en'),
    );
  sorted.forEach((entry, i) => {
    const prev = sorted[i - 1];
    entry.rank = prev && prev.result === entry.result ? prev.rank : i + 1;
  });
  return sorted;
}
