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
export type CalculatedFigure =
  'singles' | 'twos' | 'rebounds' | 'feeds' | 'intercepts' | 'oneAttempts' | 'twoAttempts';
// Team sheets alone cannot establish a player's court time. Calculated
// fields have to be reproducible from the published match and running totals.
export type MatchDetails = {
  selection?: 'GK' | 'GD' | 'WD' | 'C' | 'WA' | 'GA' | 'GS' | 'Bench';
  playerOfMatch?: boolean;
  calculated?: CalculatedFigure[];
  twos?: number;
  // Some broadcasts report the total without splitting misses by range.
  attempts?: number;
  oneAttempts?: number;
  twoAttempts?: number;
  twoMisses?: number;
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

// Times are seconds into the public video, not game-clock times. A broadcast
// from another round can establish a figure without showing that match.
export type NSLVideo = {
  id: string;
  title?: string;
  fromRound?: number;
  note?: string;
  sheets?: number[];
  breaks?: number[];
  checks?: { at: number; label: string }[];
  figures?: { at: number; player: string; stats: Omit<MatchDetails, 'calculated' | 'selection'> }[];
  shots?: Record<string, { singles?: number[]; twos?: number[]; twoMisses?: number[] }>;
};

export function attributedPoints(rows: Pick<MatchPlayer, 'singles' | 'details'>[]) {
  return rows.reduce((sum, r) => sum + (r.singles ?? 0) + 2 * (r.details?.twos ?? 0), 0);
}

// Metrics computed from two ranges also depend on the source of each component.
export function usesCalculatedValue(metric: Metric, details?: MatchDetails) {
  const fields = details?.calculated;
  if (!fields?.length) return false;
  const scores = fields.includes('singles') || fields.includes('twos');
  const attempts =
    details?.attempts == null && (fields.includes('oneAttempts') || fields.includes('twoAttempts'));
  if (metric === 'goals' || metric === 'points') return scores;
  if (metric === 'attempts') return attempts;
  if (metric === 'misses' || metric === 'accuracy') return scores || attempts;
  if (metric === 'oneAccuracy') return fields.includes('oneAttempts') || fields.includes('singles');
  if (metric === 'twoAccuracy') return fields.includes('twoAttempts') || fields.includes('twos');
  return fields.some((k) => k === metric);
}

// Keep missing fields unknown, including points if only one range was published.
export function reportedValues(
  singles: number | null,
  rebounds: number | null,
  details?: MatchDetails,
): StatRow['values'] {
  const { twos, oneAttempts, twoAttempts, feeds, receives, gains, deflections, intercepts, pickups } =
    details ?? {};
  const known = singles !== null && twos !== undefined;
  const attempts =
    details?.attempts ?? (oneAttempts != null && twoAttempts != null ? oneAttempts + twoAttempts : null);
  const goals = known ? singles + twos : null;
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
    goals,
    points: known ? singles + 2 * twos : null,
    twoAttempts,
    attempts,
    misses: goals !== null && attempts !== null ? attempts - goals : null,
    oneAccuracy: singles !== null && oneAttempts ? (singles / oneAttempts) * 100 : null,
    twoAccuracy: twos !== undefined && twoAttempts ? (twos / twoAttempts) * 100 : null,
    accuracy: goals !== null && attempts ? (goals / attempts) * 100 : null,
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
