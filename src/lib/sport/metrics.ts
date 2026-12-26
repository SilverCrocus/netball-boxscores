import {
  byDate,
  fields,
  isResult,
  unpack,
  type Directory,
  type Fixture,
  type Line,
  type WireLine,
} from './data';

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
  id: string;
  team: string;
  player: string | null;
  opponent: string;
  values: Partial<Record<Metric, number | null>>;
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
export const playerOnly: Metric[] = ['minutes', 'quarters'];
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
  return (
    (Math.round(n * 10 ** precision) / 10 ** precision).toLocaleString('en-AU', {
      maximumFractionDigits: precision,
    }) + (k && rates.includes(k) ? '%' : '')
  );
}
const ratio = (a: number | null, b: number | null, scale = 100) =>
  a !== null && b && b > 0 ? (a / b) * scale : null;
const sum = (a: (number | null)[]) =>
  a.every((x) => x !== null) ? (a as number[]).reduce((x, y) => x + y, 0) : null;

export function buildRows(
  d: Directory,
  editionIds: string[],
  wire: WireLine[],
  kind: Subject,
  period = false,
  shootingOnly = false,
): StatRow[] {
  const selected = new Set(editionIds);
  const matches = d.matches.filter((m) => selected.has(m.edition)).filter(isResult);
  const byId = new Map(matches.map((m) => [m.id, m]));
  const rows: StatRow[] = [];
  const seen = new Set<string>();
  function append(m: (typeof matches)[number], team: string, player: string | null, line?: Line) {
    if (team !== m.home && team !== m.away) return;
    const key = m.id + ':' + (player ?? team);
    if (seen.has(key)) return;
    seen.add(key);
    const home = m.home === team;
    const f = home ? m.hs : m.aws,
      a = home ? m.aws : m.hs;
    const values: StatRow['values'] = { games: 1 };
    if (!period) {
      values.wins = Number(f > a);
      values.draws = Number(f === a);
      values.losses = Number(f < a);
      values.winRate = f > a ? 100 : 0;
      if (!player) {
        values.margin = f - a;
        values.against = a;
        values.points = f;
        if (!d.editions.find((e) => e.id === m.edition)?.doubles) values.goals = f;
      }
    }
    if (line) {
      for (const k of fields) if (line[k] !== null && values[k] === undefined) values[k] = line[k];
      if (line.goals !== null && line.twos !== null) values.singles = line.goals - line.twos;
      values.attack = sum([line.assists, line.feeds, line.receives]);
      values.defence = sum([line.gains, line.intercepts, line.deflections, line.rebounds, line.pickups]);
    }
    rows.push({
      match: m,
      team,
      player,
      id: player ?? team,
      opponent: home ? m.away : m.home,
      values,
      outcome: f > a ? 'W' : f === a ? 'D' : 'L',
    });
  }
  for (const raw of wire) {
    if ((kind === 'player') !== Boolean(raw[2])) continue;
    const match = byId.get(raw[0]);
    if (!match) continue;
    const line = unpack(raw);
    // A team list can include reserves who never took court.
    if (line.player && !shootingOnly && (line.minutes == null || line.minutes <= 0)) continue;
    append(match, line.team, line.player, line);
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
  return rows.sort((a, b) => byDate(a.match, b.match));
}
export function total(rows: StatRow[], key: Metric): number | null {
  if (!rows.length) return null;
  switch (key) {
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
export function value(rows: StatRow[], key: Metric, mode: Mode = 'total'): number | null {
  if (mode === 'best') {
    const vals = rows.map((r) => total([r], key)).filter((v) => v !== null);
    return vals.length ? Math.max(...vals) : null;
  }
  const sum = total(rows, key);
  if (sum === null || rates.includes(key) || key === 'gainRatio' || key === 'games') return sum;
  if (mode === 'average') return sum / rows.length;
  if (mode === 'per60' || mode === 'perMinute')
    return ratio(sum, total(rows, 'minutes'), mode === 'per60' ? 60 : 1);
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
  for (const r of rows) {
    const k = options.single ? r.id + ':' + r.match.id : r.id;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  const scores: Group[] = [];
  for (const all of groups.values()) {
    const slice = options.last ? (options.first ? all.slice(-options.last) : all.slice(0, options.last)) : all;
    if (slice.length < (options.minimumGames ?? 1)) continue;
    if (options.minimumMinutes && (total(slice, 'minutes') ?? 0) < options.minimumMinutes) continue;
    const attempts =
      key === 'twoAccuracy'
        ? total(slice, 'twoAttempts')
        : key === 'oneAccuracy'
          ? (total(slice, 'attempts') ?? 0) - (total(slice, 'twoAttempts') ?? 0)
          : total(slice, 'attempts');
    if (options.minimumAttempts && (attempts ?? 0) < options.minimumAttempts) continue;
    const result = value(slice, key, options.mode);
    if (result !== null) scores.push({ id: slice[0].id, rows: slice, result, rank: 0 });
  }
  scores.sort(
    (a, b) =>
      (options.ascending ? a.result - b.result : b.result - a.result) ||
      b.rows.length - a.rows.length ||
      byDate(a.rows[0].match, b.rows[0].match) ||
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
  netPoints: 'Champion Data’s player impact rating. It can be negative.',
  attack: 'Goal assists, feeds and centre pass receives added together.',
  defence: 'Gains, intercepts, deflections, rebounds and pickups added together.',
  margin: 'Points scored minus points conceded.',
  turnoverGap: 'Opponent turnovers minus team turnovers.',
  shootingGap: 'Mean difference in shooting accuracy between a team and its opponents in percentage points.',
  winRate: 'Matches won divided by matches played.',
};
