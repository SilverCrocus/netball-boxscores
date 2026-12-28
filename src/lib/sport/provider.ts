import type { CDFixtureMatch, CDRawMatchInfo, CDRawScoreFlowEntry } from '../../types/champion-data';
import { reviewNZLineup, type LineupReview } from './nz-lineups';
import { sourceFields as fields, type Measures, type Quarter } from './data';
import type { CourtGame } from './court';

export type ProviderMatch = {
  id: number;
  feed: number;
  home: number;
  away: number;
  start: string;
  venue: string;
  round: number;
  final: string | null;
  hs: number | null;
  aws: number | null;
  status: 'COMPLETED' | 'LIVE' | 'SCHEDULED' | 'POSTPONED' | 'CANCELLED' | 'DELAYED' | 'ABANDONED';
  clock: number | null;
  period: number | null;
};
export type ProviderEdition = {
  series: string;
  year: number;
  name: string;
  feeds: number[];
  kind: 'LEAGUE' | 'SERIES';
  source: string;
  // Linked reports must match a currently published and eligible database fixture.
  linked?: boolean;
};
export type ProviderAthlete = [player: number, team: number, name: string, bib: string];
export type ProviderLine = [team: number, player: number | null, ...values: Measures];
export type ReportIndex = ProviderEdition & {
  games: ProviderMatch[];
  athletes: ProviderAthlete[];
  court?: Record<number, CourtGame>;
  adjusted?: Record<number, number>;
};
export type ProviderSummary = Record<string, ProviderLine[]>;
export type ProviderTimeline = {
  lineupReview?: LineupReview;
  shots: [number, number, number, number, number, number, number, number][];
  quarters: Quarter[];
  changes: [number, number, number, number, string, string][];
  periods: ProviderLine[][];
  starters?: [team: number, player: number, bib: string][];
  lines: ProviderLine[];
  lengths: number[];
};
type Stats = Record<string, number | string | undefined> & {
  squadId: number;
  playerId?: number;
  period?: number;
  startingPositionCode?: string;
  currentPositionCode?: string;
};
type Score = CDRawScoreFlowEntry & {
  playerId: number;
  distanceCode: number;
  positionCode: number;
  scoreName: string;
};
type Change = {
  period: number;
  periodSeconds: number;
  playerId: number;
  squadId: number;
  fromPos: string;
  toPos: string;
};
export type ProviderData = {
  matchStats: {
    matchInfo: CDRawMatchInfo;
    periodInfo?: { qtr: { period: number; periodSeconds: number }[] };
    teamStats: { team: Stats[] };
    playerStats: { player: Stats[] };
    teamPeriodStats?: { team: Stats[] };
    playerPeriodStats?: { player: Stats[] };
    playerInfo: { player: { playerId: number; firstname: string; surname: string }[] };
    scoreFlow: { score: Score[] };
    playerSubs?: { player: Change[] };
  };
};

const sourceFields: Record<(typeof fields)[number], string> = {
  goals: 'goals',
  attempts: 'goalAttempts',
  points: 'points',
  twos: 'goal2',
  twoAttempts: 'attempt2',
  assists: 'goalAssists',
  intercepts: 'intercepts',
  deflections: 'deflections',
  rebounds: 'rebounds',
  penalties: 'penalties',
  feeds: 'feeds',
  receives: 'centrePassReceives',
  turnovers: 'generalPlayTurnovers',
  gains: 'gain',
  pickups: 'pickups',
  netPoints: 'netPoints',
  blocks: 'blocks',
  misses: 'goalMisses',
  feedAttempts: 'feedWithAttempt',
  contacts: 'contactPenalties',
  obstructions: 'obstructionPenalties',
  changes: 'possessionChanges',
  tossUps: 'tossUpWin',
  minutes: 'minutesPlayed',
  quarters: 'quartersPlayed',
  secondPhase: 'secondPhaseReceive',
  unforced: 'unforcedTurnovers',
  interceptsThrown: 'interceptPassThrown',
  possession: 'timeInPossession',
  fromCentre: 'goalsFromCentrePass',
  fromGains: 'goalsFromGain',
  timeouts: 'timeout',
  badHands: 'badHands',
  badPasses: 'badPasses',
  breaks: 'breaks',
  deflectionsWithGain: 'deflectionWithGain',
  offsides: 'offsides',
  held: 'turnoverHeld',
};

const validId = (n: number) => Number.isSafeInteger(n) && n > 0;
const validScore = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < 500;
export function fixtureFromSource(feed: number, m: CDFixtureMatch, series = false): ProviderMatch {
  // Champion Data places all the Tests in one round for a bilateral series.
  const number = series ? m.matchNumber : m.roundNumber;
  if (
    !validId(m.matchId) ||
    !validId(m.homeSquadId) ||
    !validId(m.awaySquadId) ||
    m.homeSquadId === m.awaySquadId ||
    !Number.isFinite(Date.parse(m.utcStartTime)) ||
    !validId(number) ||
    typeof m.venueName !== 'string'
  )
    throw new Error('Malformed draw');
  const status = m.matchStatus.toLowerCase();
  const state = (
    {
      complete: 'COMPLETED',
      playing: 'LIVE',
      scheduled: 'SCHEDULED',
      postponed: 'POSTPONED',
      cancelled: 'CANCELLED',
      delayed: 'DELAYED',
      abandoned: 'ABANDONED',
    } as const
  )[status as 'complete' | 'playing' | 'scheduled'];
  if (typeof state !== 'string') throw new Error('Unknown fixture state');
  const scored = state === 'COMPLETED' || state === 'LIVE';
  if (scored && (!validScore(m.homeSquadScore) || !validScore(m.awaySquadScore)))
    throw new Error('Missing score');
  return {
    feed,
    id: m.matchId,
    home: m.homeSquadId,
    away: m.awaySquadId,
    start: m.utcStartTime,
    round: number,
    final: m.finalCode || null,
    venue: m.venueName,
    status: state,
    hs: scored ? m.homeSquadScore : null,
    aws: scored ? m.awaySquadScore : null,
    clock: m.periodSecs ?? null,
    period: m.period ?? null,
  };
}
function line(record: Stats): ProviderLine {
  return [
    record.squadId,
    record.playerId ?? null,
    ...fields.map((field) => {
      const n = record[sourceFields[field]];
      return typeof n === 'number' && Number.isFinite(n) ? n : null;
    }),
  ];
}

// No raw feed or personal metadata is published. Check scores against three
// independent parts of each completed match report before accepting the facts.
export function readReport(match: ProviderMatch, { matchStats: d }: ProviderData) {
  const info = d.matchInfo;
  if (
    info.matchId !== match.id ||
    info.homeSquadId !== match.home ||
    info.awaySquadId !== match.away ||
    (match.status === 'COMPLETED' && info.matchStatus !== 'complete')
  )
    throw new Error('Wrong report');
  const teams = d.teamStats.team;
  const players = d.playerStats.player;
  const changes = d.playerSubs?.player ?? [];
  const flow = [...d.scoreFlow.score].sort(
    (a, b) => a.period - b.period || a.periodSeconds - b.periodSeconds,
  );
  if (
    teams.length !== 2 ||
    new Set(players.map((p) => p.playerId)).size !== players.length ||
    players.some((p) => !validId(p.playerId!) || ![match.home, match.away].includes(p.squadId))
  )
    throw new Error('Invalid participants');
  const athletes: ProviderAthlete[] = players.map((row) => {
    const p = d.playerInfo.player.find((person) => person.playerId === row.playerId);
    if (!p?.firstname || !p.surname) throw new Error('Missing player identity');
    const bib = [
      row.startingPositionCode,
      row.currentPositionCode,
      ...changes.filter((s) => s.playerId === p.playerId).map((s) => s.toPos),
    ].find((value) => value && /^(?:GS|GA|WA|C|WD|GD|GK)$/.test(value));
    return [
      p.playerId,
      row.squadId,
      (p.firstname.trim() + ' ' + p.surname.trim()).normalize('NFC'),
      bib ?? '',
    ];
  });
  const durations = d.periodInfo?.qtr ?? [];
  if (match.feed === 13243 && !match.final && durations.length > 4)
    throw new Error('Shootout attempts cannot count as regular match statistics');
  if (match.status === 'COMPLETED' && (durations.length < 4 || durations.length > 6))
    throw new Error('Unexpected number of periods');
  const lengths = durations.map((p) => p.periodSeconds);
  const quarters: Quarter[] = durations.map((item, i) => {
    if (
      item.period !== i + 1 ||
      !Number.isSafeInteger(item.periodSeconds) ||
      item.periodSeconds < 0 ||
      item.periodSeconds > 7200
    )
      throw new Error('Unexpected period duration');
    return [item.period, 0, 0];
  });
  const shots: ProviderTimeline['shots'] = [];
  for (const s of flow) {
    if (
      ![0, 1, 2].includes(s.scorepoints) ||
      ![match.home, match.away].includes(s.squadId) ||
      !players.some((p) => p.playerId === s.playerId && p.squadId === s.squadId) ||
      !validId(s.period) ||
      s.period > 6 ||
      (match.status === 'COMPLETED' &&
        (s.period > lengths.length || s.periodSeconds > lengths[s.period - 1])) ||
      typeof s.scoreName !== 'string' ||
      !Number.isInteger(s.periodSeconds) ||
      s.periodSeconds < 0
    ) {
      throw new Error('Unusable shot');
    }
    const index = s.squadId === match.home ? 1 : 2;
    const q = (quarters[s.period - 1] ??= [s.period, 0, 0]);
    q[index] += s.scorepoints;
    shots.push([
      s.period,
      s.periodSeconds,
      s.squadId,
      s.playerId,
      s.scorepoints,
      s.positionCode,
      s.distanceCode,
      s.scoreName.toLowerCase().includes('2pt') || s.scorepoints === 2 ? 2 : 1,
    ]);
  }
  if (match.status === 'COMPLETED')
    for (const row of players) {
      const attempts = flow.filter((shot) => shot.playerId === row.playerId);
      if (
        attempts.length !== row.goalAttempts ||
        attempts.filter((s) => s.scorepoints > 0).length !== row.goals ||
        attempts.reduce((sum, shot) => sum + shot.scorepoints, 0) !== row.points
      )
        throw new Error('Player shot totals disagree');
    }
  const validBib = /^(?:S|GS|GA|WA|C|WD|GD|GK)$/;
  for (const change of changes) {
    if (
      !players.some((p) => p.playerId === change.playerId && p.squadId === change.squadId) ||
      !validId(change.period) ||
      change.period > 6 ||
      !Number.isInteger(change.periodSeconds) ||
      change.periodSeconds < 0 ||
      !validBib.test(change.fromPos) ||
      !validBib.test(change.toPos)
    ) {
      throw new Error('Invalid position change');
    }
  }
  for (const id of [match.home, match.away]) {
    const team = teams.find((row) => row.squadId === id);
    const sums = players.filter((p) => p.squadId === id);
    const score = match.home === id ? match.hs : match.aws;
    if (
      !team ||
      score !== team.points ||
      flow.reduce((n, s) => n + (s.squadId === id ? s.scorepoints : 0), 0) !== score ||
      (match.status === 'COMPLETED' &&
        (team.goals !== flow.filter((s) => s.squadId === id && s.scorepoints > 0).length ||
          sums.reduce((n, p) => n + Number(p.points), 0) !== score ||
          sums.reduce((n, p) => n + Number(p.goals), 0) !== team.goals ||
          flow.filter((s) => s.squadId === id).length !== team.goalAttempts ||
          flow.filter((s) => s.squadId === id && s.scoreName.toLowerCase().includes('2pt')).length !==
            (team.attempt2 ?? 0)))
    ) {
      throw new Error('The draw, scoreboard, player and shot totals disagree');
    }
  }
  const periods = quarters.map(([q]) =>
    [...(d.teamPeriodStats?.team ?? []), ...(d.playerPeriodStats?.player ?? [])]
      .filter((row) => row.period === q)
      .map((row) => {
        if (!teams.some((t) => typeof t.goal2 === 'number')) return line(row);
        const shots = flow.filter(
          (s) =>
            s.squadId === row.squadId &&
            s.period === q &&
            (row.playerId === undefined || s.playerId === row.playerId),
        );
        const twos = shots.filter((s) => s.scoreName.toLowerCase().includes('2pt'));
        return line({ ...row, goal2: twos.filter((s) => s.scorepoints === 2).length, attempt2: twos.length });
      }),
  );
  if (match.status === 'COMPLETED')
    for (const [i, rows] of periods.entries()) {
      for (const [index, id] of [match.home, match.away].entries()) {
        const expected = quarters[i][index + 1];
        const players = rows
          .filter((r) => r[0] === id && r[1] !== null)
          .reduce((n, r) => n + Number(r[4]), 0);
        if (rows.find((r) => r[0] === id && r[1] === null)?.[4] !== expected || players !== expected) {
          throw new Error('Period points disagree');
        }
      }
    }
  const starters: NonNullable<ProviderTimeline['starters']> = players
    .filter((p) => p.startingPositionCode && /^(?:GS|GA|WA|C|WD|GD|GK)$/.test(p.startingPositionCode))
    .map((p) => [p.squadId, p.playerId!, p.startingPositionCode!]);
  const complete = [match.home, match.away].every(
    (id) =>
      starters
        .filter((x) => x[0] === id)
        .map((x) => x[2])
        .sort()
        .join(',') === 'C,GA,GD,GK,GS,WA,WD',
  );
  const lines = [...teams, ...players].map(line);
  const timeline: ProviderTimeline = {
    shots,
    quarters,
    periods,
    lengths,
    lines,
    starters: complete ? starters : undefined,
    changes: changes.map((s) => [s.period, s.periodSeconds, s.squadId, s.playerId, s.fromPos, s.toPos]),
  };
  reviewNZLineup(match, timeline, players);
  return { athletes, lines, timeline };
}
