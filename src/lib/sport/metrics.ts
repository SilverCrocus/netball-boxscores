import {
  byDate,
  courtTimes,
  fields,
  isResult,
  type Directory,
  type Fixture,
  type Field,
  type WireLine,
} from './data';
import { bibIndex, bibs, sumTimes } from './court';
import { elapsed } from './game';
import { winnerOf } from './leagues';

export const courtRateMinimum = 30;
export const needsCourt = (key: Metric) => key === 'plusMinus' || key === 'courtTime';

export const labels = {
  goals: 'Goals',
  points: 'Points',
  attempts: 'Goal attempts',
  accuracy: 'Shooting accuracy',
  twos: 'Super Shots',
  twoAttempts: 'Super Shot attempts',
  twoAccuracy: 'Super Shot accuracy',
  singles: 'One-point goals',
  oneAccuracy: 'One-point accuracy',
  assists: 'Goal assists',
  netPoints: 'Net Points',
  plusMinus: 'Plus-minus',
  intercepts: 'Intercepts',
  gains: 'Gains',
  deflections: 'Deflections',
  rebounds: 'Rebounds',
  feeds: 'Feeds',
  receives: 'Centre pass receives',
  pickups: 'Pickups',
  blocks: 'Blocks',
  turnovers: 'Turnovers',
  penalties: 'Penalties',
  minutes: 'Minutes',
  courtTime: 'Verified court time',
  games: 'Matches',
  wins: 'Wins',
  losses: 'Losses',
  draws: 'Draws',
  winRate: 'Win rate',
  turnoverGap: 'Turnover differential',
  shootingGap: 'Shooting percentage differential',
  margin: 'Score differential',
  against: 'Points conceded',
  goalsAgainst: 'Goals conceded',
  misses: 'Missed shots',
  contacts: 'Contact penalties',
  obstructions: 'Obstructions',
  feedAttempts: 'Feeds with an attempt',
  possession: 'Possession',
  quarters: 'Quarters played',
  changes: 'Possession changes',
  unforced: 'Unforced turnovers',
  secondPhase: 'Second phase receives',
  interceptsThrown: 'Intercept passes thrown',
  fromCentre: 'Goals from centre pass',
  fromGains: 'Goals from gains',
  timeouts: 'Timeouts',
  tossUps: 'Toss-ups won',
  badHands: 'Bad hands',
  badPasses: 'Bad passes',
  held: 'Held balls',
  breaks: 'Breaks',
  deflectionsWithGain: 'Deflections with a gain',
  offsides: 'Offsides',
  gainRatio: 'Gains per turnover',
  attack: 'Attacking involvement',
  defence: 'Defensive activity',
} as const;
export type Metric = keyof typeof labels;
export type Mode = 'total' | 'average' | 'per60' | 'perMinute' | 'best';
export type Subject = 'player' | 'team';
export type StatRow = {
  match: Fixture;
  quarter?: number;
  id: string;
  team: string;
  player: string | null;
  opponent: string;
  values: Partial<Record<Metric, number | null>>;
  bibSeconds?: number[];
  outcome: 'W' | 'D' | 'L';
};
export const rates: Metric[] = [
  'accuracy',
  'twoAccuracy',
  'oneAccuracy',
  'winRate',
  'possession',
  'shootingGap',
];
export const teamOnly: Metric[] = [
  'possession',
  'fromCentre',
  'fromGains',
  'timeouts',
  'against',
  'goalsAgainst',
  'margin',
  'turnoverGap',
  'shootingGap',
];
export const playerOnly: Metric[] = ['minutes', 'quarters', 'plusMinus', 'courtTime'];
export const doubles: Metric[] = ['twos', 'twoAttempts', 'twoAccuracy', 'oneAccuracy', 'singles'];
export const resultMetrics: Metric[] = [
  'goals',
  'points',
  'wins',
  'losses',
  'draws',
  'margin',
  'against',
  'goalsAgainst',
  'games',
  'winRate',
];
export const lowerBetter: Metric[] = [
  'losses',
  'turnovers',
  'penalties',
  'against',
  'goalsAgainst',
  'misses',
  'contacts',
  'obstructions',
  'unforced',
  'interceptsThrown',
  'badHands',
  'badPasses',
  'held',
  'breaks',
  'offsides',
];
export function selectableMetrics(kind: Subject, hasDoubles: boolean, hasStats: boolean) {
  return (Object.keys(labels) as Metric[]).filter(
    (k) =>
      (kind === 'team' ? !playerOnly.includes(k) : !teamOnly.includes(k)) &&
      (hasDoubles || !doubles.includes(k)) &&
      (hasStats || (kind === 'team' && resultMetrics.includes(k))),
  );
}
export function description(k: Metric, mode: Mode = 'total') {
  if (mode === 'best') return 'Single-match ' + labels[k].toLowerCase();
  return (
    labels[k] +
    (rates.includes(k) || k === 'gainRatio' || k === 'games'
      ? ''
      : mode === 'average'
        ? ' per match'
        : mode === 'per60'
          ? ' per 60 minutes'
          : mode === 'perMinute'
            ? ' per minute'
            : '')
  );
}
export function show(n: number | null | undefined, k?: Metric, precision = 1) {
  if (n == null || !Number.isFinite(n)) return '–';
  if (k === 'courtTime') return elapsed(Math.round(n));
  return (
    (k === 'plusMinus' && n > 0 ? '+' : '') +
    (Math.round(n * 10 ** precision) / 10 ** precision).toLocaleString('en-AU', {
      maximumFractionDigits: precision,
    }) +
    (k && rates.includes(k) ? '%' : '')
  );
}
const ratio = (a: number | null, b: number | null, scale = 100) =>
  a !== null && b && b > 0 ? (a / b) * scale : null;
const sum = (a: (number | null)[]) =>
  a.every((x) => x !== null) ? (a as number[]).reduce((x, y) => x + y, 0) : null;

const wireColumns = fields.map((key, index) => ({ key, offset: index + 3 }));
const minuteColumn = 3 + fields.indexOf('minutes');
const dependencies: Partial<Record<Metric, Field[]>> = {
  courtTime: ['plusMinus'],
  singles: ['goals', 'twos'],
  accuracy: ['goals', 'attempts'],
  twoAccuracy: ['twos', 'twoAttempts'],
  oneAccuracy: ['goals', 'twos', 'attempts', 'twoAttempts'],
  gainRatio: ['gains', 'turnovers'],
  attack: ['assists', 'feeds', 'receives'],
  defence: ['gains', 'intercepts', 'deflections', 'rebounds', 'pickups'],
};
export type RowSelection = {
  matches: ReadonlySet<string>;
  players: string[];
  metrics: Metric[];
};

export function buildRows(
  d: Directory,
  editionIds: string[],
  wire: WireLine[],
  kind: Subject,
  period = false,
  shootingOnly = false,
  selection?: RowSelection,
): StatRow[] {
  const selected = new Set(editionIds);
  const matches = d.matches
    .filter((m) => selected.has(m.edition) && (!selection || selection.matches.has(m.id)))
    .filter(isResult)
    .sort(byDate);
  const order = new Map<Fixture, number>(matches.map((m, i) => [m, i]));
  // Question responses select only the measurements they actually use.
  // Team derivations still need the opponent's line, even for one team.
  const wanted =
    selection && kind === 'player'
      ? new Set<Metric>([
          'minutes',
          'attempts',
          'twoAttempts',
          ...selection.metrics.flatMap((k) => [k, ...(dependencies[k] ?? [])]),
        ])
      : undefined;
  const columns = wanted ? wireColumns.filter((c) => wanted.has(c.key)) : wireColumns;
  const byId = new Map(matches.map((m) => [m.id, m]));
  const rows: StatRow[] = [];
  const seen = new Set<string>();
  function append(m: (typeof matches)[number], team: string, player: string | null, line?: WireLine) {
    if (team !== m.home && team !== m.away) return;
    const key = m.id + ':' + (player ?? team);
    if (seen.has(key)) return;
    seen.add(key);
    const home = m.home === team;
    const f = home ? m.hs : m.aws,
      a = home ? m.aws : m.hs;
    const winner = winnerOf(m);
    const values: StatRow['values'] = { games: 1 };
    if (!period) {
      values.wins = Number(winner === team);
      values.draws = Number(!winner);
      values.losses = Number(!!winner && winner !== team);
      values.winRate = winner === team ? 100 : 0;
      if (!player) {
        values.margin = f - a;
        values.against = a;
        values.points = f;
        if (!d.editions.find((e) => e.id === m.edition)?.doubles) values.goals = f;
      }
    }
    if (line) {
      for (const { key, offset } of columns) {
        const v = line[offset];
        if (typeof v === 'number' && values[key] === undefined) values[key] = v;
      }
      if (values.goals != null && values.twos != null) values.singles = values.goals - values.twos;
      if (!wanted || wanted.has('attack'))
        values.attack = sum([values.assists ?? null, values.feeds ?? null, values.receives ?? null]);
      if (!wanted || wanted.has('defence'))
        values.defence = sum([
          values.gains ?? null,
          values.intercepts ?? null,
          values.deflections ?? null,
          values.rebounds ?? null,
          values.pickups ?? null,
        ]);
    }
    const bibSeconds = !period && line && values.plusMinus != null ? courtTimes(line) : undefined;
    if (bibSeconds && (!wanted || wanted.has('courtTime'))) values.courtTime = sumTimes(bibSeconds);
    rows.push({
      match: m,
      team,
      player,
      id: player ?? team,
      opponent: home ? m.away : m.home,
      values,
      bibSeconds,
      outcome: winner === team ? 'W' : !winner ? 'D' : 'L',
    });
  }
  for (const raw of wire) {
    if ((kind === 'player') !== Boolean(raw[2])) continue;
    const match = byId.get(raw[0]);
    if (!match) continue;
    if (selection?.players.length && (!raw[2] || !selection.players.includes(raw[2]))) continue;
    // A team list can include reserves who never took court.
    const minutes = raw[minuteColumn];
    if (raw[2] && !shootingOnly && (typeof minutes !== 'number' || minutes <= 0)) continue;
    append(match, raw[1], raw[2], raw);
  }
  if (kind === 'team' && !period)
    for (const match of matches) {
      append(match, match.home, null);
      append(match, match.away, null);
    }
  if (kind === 'team') {
    const pairs = new Map(rows.map((r) => [r.match.id + '|' + r.team, r]));
    for (const r of rows) {
      const opp = pairs.get(r.match.id + '|' + r.opponent);
      if (!opp) continue;
      if (opp.values.goals != null) r.values.goalsAgainst = opp.values.goals;
      const f = r.values.turnovers,
        a = opp.values.turnovers;
      if (f != null && a != null) r.values.turnoverGap = a - f;
      const ourPct = total([r], 'accuracy'),
        theirPct = total([opp], 'accuracy');
      if (ourPct !== null && theirPct !== null) r.values.shootingGap = ourPct - theirPct;
    }
  }
  return rows.sort((a, b) => order.get(a.match)! - order.get(b.match)!);
}
export function total(rows: Pick<StatRow, 'values'>[], key: Metric): number | null {
  if (!rows.length) return null;
  switch (key) {
    case 'courtTime':
    case 'plusMinus': {
      const covered = rows.filter((r) => r.values[key] != null);
      return covered.length ? covered.reduce((n, r) => n + r.values[key]!, 0) : null;
    }
    case 'accuracy':
      return ratio(total(rows, 'goals'), total(rows, 'attempts'));
    case 'twoAccuracy':
      return ratio(total(rows, 'twos'), total(rows, 'twoAttempts'));
    case 'oneAccuracy': {
      const all = total(rows, 'attempts'),
        two = total(rows, 'twoAttempts');
      return ratio(total(rows, 'singles'), all !== null && two !== null ? all - two : null);
    }
    case 'winRate':
      return ratio(total(rows, 'wins'), rows.length);
    case 'gainRatio':
      return ratio(total(rows, 'gains'), total(rows, 'turnovers'), 1);
    case 'shootingGap':
    case 'possession': {
      const vals = rows.map((r) => r.values[key]);
      if (vals.some((v) => v == null)) return null;
      return (vals as number[]).reduce((a, b) => a + b, 0) / vals.length;
    }
    default: {
      let n = 0;
      for (const r of rows) {
        const v = r.values[key];
        if (v == null) return null;
        n += v;
      }
      return n;
    }
  }
}
// Keep genuine zeroes in the appearance window, even when a player
// spent a full match at another position. Missing intervals stay null.
export function atPosition(rows: StatRow[], role: string) {
  const i = bibIndex(role);
  return rows.map((row) => ({ ...row, values: { ...row.values, courtTime: row.bibSeconds?.[i] ?? null } }));
}
export function byPosition(rows: StatRow[]) {
  return bibs.map((_, i) => rows.reduce((n, r) => n + (r.bibSeconds?.[i] ?? 0), 0));
}
export function verifiedSeconds(rows: StatRow[]) {
  return rows.reduce((n, r) => n + (r.bibSeconds ? sumTimes(r.bibSeconds) : 0), 0);
}
function exposure(rows: StatRow[], key: Metric) {
  if (key === 'courtTime') return (total(rows, 'courtTime') ?? 0) / 60;
  return key === 'plusMinus' ? verifiedSeconds(rows) / 60 : total(rows, 'minutes');
}
export function value(rows: StatRow[], key: Metric, mode: Mode = 'total'): number | null {
  if (needsCourt(key)) rows = rows.filter((r) => r.values[key] != null);
  if (mode === 'per60' || mode === 'perMinute') {
    if (key === 'courtTime' || (key === 'plusMinus' && verifiedSeconds(rows) < courtRateMinimum * 60))
      return null;
  }
  if (mode === 'best') {
    const vals = rows.map((r) => total([r], key)).filter((v) => v !== null);
    return vals.length ? Math.max(...vals) : null;
  }
  const sum = total(rows, key);
  if (sum === null || rates.includes(key) || key === 'gainRatio' || key === 'games') return sum;
  if (mode === 'average') return sum / rows.length;
  if (mode === 'per60' || mode === 'perMinute')
    return ratio(sum, exposure(rows, key), mode === 'per60' ? 60 : 1);
  return sum;
}
export type Group = { id: string; rows: StatRow[]; result: number; rank: number };
export type ScoreOptions = {
  mode?: Mode;
  ascending?: boolean;
  minimumAttempts?: number;
  minimumGames?: number;
  minimumMinutes?: number;
  last?: number;
  single?: boolean;
  first?: boolean;
};
export function rankRows(rows: StatRow[], key: Metric, options: ScoreOptions = {}): Group[] {
  const groups = new Map<string, StatRow[]>();
  // A single-match leaderboard still needs to honour a first/last window
  // per participant before splitting their rows into individual games.
  if (options.single && options.last) {
    const counts = new Map<string, number>();
    const ordered = options.first ? [...rows].reverse() : rows;
    rows = ordered.filter((r) => {
      const played = (counts.get(r.id) ?? 0) + 1;
      counts.set(r.id, played);
      return played <= options.last!;
    });
  }
  // buildRows already emits one observation per appearance and split.
  // Individual performances need no additional grouping or composite key.
  if (!options.single)
    for (const r of rows) {
      if (!groups.has(r.id)) groups.set(r.id, []);
      groups.get(r.id)!.push(r);
    }
  const scores: Group[] = [];
  const samples = options.single ? rows.map((r) => [r]) : groups.values();
  for (const all of samples) {
    // Missing court coverage never moves the requested last-N window.
    const window = options.last
      ? options.first
        ? all.slice(-options.last)
        : all.slice(0, options.last)
      : all;
    const slice = needsCourt(key) ? window.filter((r) => r.values[key] != null) : window;
    if (slice.length < (options.minimumGames ?? 1)) continue;
    if (options.minimumMinutes && (exposure(slice, key) ?? 0) < options.minimumMinutes) continue;
    if (options.minimumAttempts) {
      const attempts =
        key === 'twoAccuracy'
          ? total(slice, 'twoAttempts')
          : key === 'oneAccuracy'
            ? (total(slice, 'attempts') ?? 0) - (total(slice, 'twoAttempts') ?? 0)
            : total(slice, 'attempts');
      if ((attempts ?? 0) < options.minimumAttempts) continue;
    }
    const result = value(slice, key, options.mode);
    if (result !== null) scores.push({ id: slice[0].id, rows: slice, result, rank: 0 });
  }
  const order = new Map([...new Set(scores.map((g) => g.rows[0].match))].sort(byDate).map((m, i) => [m, i]));
  scores.sort(
    (a, b) =>
      (options.ascending ? a.result - b.result : b.result - a.result) ||
      b.rows.length - a.rows.length ||
      order.get(a.rows[0].match)! - order.get(b.rows[0].match)! ||
      a.id.localeCompare(b.id),
  );
  for (let i = 0; i < scores.length; i++) {
    scores[i].rank = i && scores[i - 1].result === scores[i].result ? scores[i - 1].rank : i + 1;
  }
  return scores;
}
export const metricNotes: Partial<Record<Metric, string>> = {
  goals: 'Each successful shot counts once, including Super Shots.',
  points: 'The scoreboard value of the shots made. A Super Shot adds two points.',
  accuracy: 'Goals divided by attempts across the selected matches.',
  twoAccuracy: 'Super Shots made divided by Super Shots attempted.',
  netPoints: 'Champion Data’s Net Points rating. Negative scores are possible.',
  courtTime:
    'Minutes and seconds reconstructed from each verified appearance. Official box scores round playing time.',
  plusMinus:
    'Team points scored minus points conceded while on court. Only verified match intervals count. Per-minute and per-60 rates need 30 verified minutes.',
  attack: 'Goal assists, feeds and centre pass receives added together.',
  defence: 'Gains, intercepts, deflections, rebounds and pickups added together.',
  margin: 'Points scored minus points conceded.',
  turnoverGap: 'Opponent turnovers minus team turnovers.',
  shootingGap: 'Mean difference in shooting accuracy between a team and its opponents in percentage points.',
  winRate: 'Matches won divided by matches played.',
};
