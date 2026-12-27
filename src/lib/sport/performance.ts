import { bibs, blankTimes, primaryBib, sumTimes, type Bib } from './court';
import { isResult, type Player } from './data';
import { dot, solve, square } from './fit';
import { courtRateMinimum, rankRows, type StatRow } from './metrics';

export const performanceVersion = 'centrepass-performance.v2';
export const ratingMinimum = courtRateMinimum;
// In the 2025 split-season check, 240 minutes gave the smallest
// future-minute-weighted RMSE among the tested whole-match priors.
export const priorMinutes = 240;
export const teamMinimum = 120;
export const teamGames = 3;
export const ratingWeight = (minutes: number) => minutes / (minutes + priorMinutes);
export type RatingKey = 'performance' | 'attackRating' | 'defenceRating' | 'adjusted';
export const ratingNames: Record<RatingKey, string> = {
  performance: 'CentrePass Performance',
  attackRating: 'Attack rating',
  defenceRating: 'Defence rating',
  adjusted: 'Adjusted plus-minus',
};
export const isRating = (k: string): k is RatingKey => Object.hasOwn(ratingNames, k);

// Signed event counts. The single gains measure already includes intercepts.
// A successful assist cannot also earn the ordinary feed coefficient.
export const actionFields = [
  'points',
  'attempts',
  'goals',
  'assists',
  'feeds',
  'receives',
  'turnovers',
  'gains',
  'penalties',
  'rebounds',
  'pickups',
] as const;
type ActionField = (typeof actionFields)[number];
export function actions(v: Partial<Record<ActionField, number | null>>) {
  if (actionFields.some((k) => v[k] == null || !Number.isFinite(v[k]) || v[k]! < 0)) return null;
  const {
    points,
    attempts,
    goals,
    assists,
    feeds,
    receives,
    turnovers,
    gains,
    penalties,
    rebounds,
    pickups,
  } = v as Record<ActionField, number>;
  if (goals > attempts || points < goals || points > 2 * goals) return null;
  return [
    points,
    -(attempts - goals),
    assists,
    Math.max(0, feeds - assists),
    receives,
    -turnovers,
    gains,
    -penalties,
    rebounds,
    pickups,
  ];
}

// Reproduce with npm run performance:validate. Fitted to on-court margins in
// regulation quarters in 2025 only. These coefficients are associations.
export const actionWeights = [
  0.66839, 0.327317, 0.775194, 0.059439, 0.020848, 0.709026, 0.803938, 0.275229, 0.533749, 0.355342,
];
export function actionValues(x: number[], seconds: number[]) {
  const attackingShare = (seconds[0] + seconds[1]) / sumTimes(seconds);
  // Attribute rebounds by shooting-bib time. This is a proxy when a
  // player played both ends in a match without rebound-level clocks.
  const attack =
    x.slice(0, 6).reduce((v, n, i) => v + n * actionWeights[i], 0) + attackingShare * x[8] * actionWeights[8];
  const overall = dot(x, actionWeights);
  return [attack, overall - attack, overall];
}
export type PerformanceResult = {
  id: string;
  position: Bib;
  seconds: number[];
  minutes: number;
  games: number;
  appearances: number;
  raw: number;
  weight: number;
  gap: number | null;
  performance: number | null;
  attackRating: number | null;
  defenceRating: number | null;
  adjusted: number | null;
  rank: number | null;
  eligible: number;
  rows: StatRow[];
};
type Sample = {
  result: PerformanceResult;
  values: number[];
  shares: number[];
};
function collect(player: Player, rows: StatRow[], last: number): Sample | undefined {
  const seconds = blankTimes();
  const values = [0, 0, 0];
  const selected: StatRow[] = [];
  let raw = 0;
  for (const row of rows) {
    const s = row.bibSeconds;
    const x = actions(row.values);
    if (
      !s ||
      s.length !== 7 ||
      !s.every((n) => Number.isSafeInteger(n) && n >= 0) ||
      !sumTimes(s) ||
      !x ||
      row.values.plusMinus == null ||
      !Number.isFinite(row.values.plusMinus) ||
      row.match.edition !== player.edition ||
      !row.match.verified ||
      !isResult(row.match) ||
      row.match.caps.PLAYER_BOX_SCORE !== 'AVAILABLE' ||
      row.match.caps.PLUS_MINUS !== 'AVAILABLE'
    )
      continue;
    const score = actionValues(x, s);
    for (let i = 0; i < 7; i++) seconds[i] += s[i];
    for (let i = 0; i < 3; i++) values[i] += score[i];
    raw += row.values.plusMinus;
    selected.push(row);
  }
  const position = primaryBib(seconds);
  if (!position) return;
  const duration = sumTimes(seconds),
    minutes = duration / 60;
  const adjusted =
    !last && minutes >= teamMinimum && selected.length >= teamGames && Number.isFinite(player.adjusted)
      ? player.adjusted!
      : null;
  return {
    result: {
      id: player.id,
      position,
      seconds,
      minutes,
      games: selected.length,
      appearances: rows.length,
      raw,
      weight: ratingWeight(minutes),
      gap: null,
      performance: null,
      attackRating: null,
      defenceRating: null,
      adjusted,
      rank: null,
      eligible: 0,
      rows: selected,
    },
    values: values.map((v) => (v * 3600) / duration),
    shares: seconds.map((n) => n / duration),
  };
}
const round = (n: number) => Math.round(n * 100) / 100;
const clamp = (z: number) => Math.max(-3, Math.min(3, z));

// Regress each player's per-60 rate on the fraction of time spent in
// each bib. Minutes weight both the baseline and the spread. Players
// below the publication floor do not set either benchmark.
export function performanceBoard(players: Player[], rows: StatRow[], last = 0) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const board = new Map<string, PerformanceResult>();
  const samples: Sample[] = [];
  for (const group of rankRows(rows, 'games', { last })) {
    const player = byId.get(group.id);
    if (!player) continue;
    const sample = collect(player, group.rows, last);
    if (!sample) continue;
    board.set(group.id, sample.result);
    if (sample.result.minutes >= ratingMinimum) samples.push(sample);
  }
  if (!samples.length) return board;
  const system = square(bibs.length);
  const exposure = blankTimes();
  for (const { shares, result } of samples)
    for (let i = 0; i < bibs.length; i++) {
      const w = shares[i] * result.minutes;
      exposure[i] += w;
      for (let j = 0; j < bibs.length; j++) system[i][j] += w * shares[j];
    }
  // One minute of the observed role mean keeps a singular fit finite
  // in short international series where two bibs may always rotate.
  for (let i = 0; i < bibs.length; i++) system[i][i] += 1;
  const keys = ['attackRating', 'defenceRating', 'performance'] as const;
  for (const [k, key] of keys.entries()) {
    const rhs = blankTimes();
    for (const { shares, result, values } of samples)
      for (let i = 0; i < bibs.length; i++) {
        rhs[i] += result.minutes * shares[i] * values[k];
      }
    const expected = solve(
      system,
      rhs.map((v, i) => v + v / Math.max(1, exposure[i])),
    );
    const variance = blankTimes();
    const deltas = samples.map(({ shares, values, result }) => {
      const delta = values[k] - dot(shares, expected);
      for (let i = 0; i < 7; i++) variance[i] += result.minutes * shares[i] * delta * delta;
      return delta;
    });
    // A near-constant feature (e.g. defence by shooters) should never
    // produce an extreme rating from a single recorded event.
    const spread = variance.map((v, i) => Math.max(1, v / Math.max(1, exposure[i])));
    for (const [i, { shares, result }] of samples.entries()) {
      const z = clamp(deltas[i] / Math.sqrt(dot(shares, spread)));
      if (key === 'performance') result.gap = 10 * z;
      result[key] = round(50 + 10 * result.weight * z);
    }
  }
  const order = samples.map((s) => s.result).sort((a, b) => b.performance! - a.performance!);
  for (const [i, result] of order.entries()) {
    result.rank = i && result.performance === order[i - 1].performance ? order[i - 1].rank : i + 1;
    result.eligible = order.length;
  }
  return board;
}

// Filters narrow the display after calculating the same edition-wide
// benchmarks used on player pages. Each competition has its own cohort.
export function performanceScores(
  board: Map<string, PerformanceResult>,
  key: RatingKey,
  team: string,
  role: string,
  min: number,
  ascending: boolean,
) {
  const result: { id: string; rows: StatRow[]; result: number; rank: number; rating: PerformanceResult }[] =
    [];
  for (const rating of board.values()) {
    const score = rating[key];
    if (
      score === null ||
      rating.minutes < min ||
      (role && rating.position !== role) ||
      (team && rating.rows[0].team !== team)
    )
      continue;
    result.push({ id: rating.id, rows: rating.rows, result: score, rank: 0, rating });
  }
  result.sort(
    (a, b) => (ascending ? a.result - b.result : b.result - a.result) || b.rating.minutes - a.rating.minutes,
  );
  result.forEach((g, i) => {
    g.rank = i && result[i - 1].result === g.result ? result[i - 1].rank : i + 1;
  });
  return result;
}
