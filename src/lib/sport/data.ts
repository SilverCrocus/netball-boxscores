import type { LineupReview } from './nz-lineups';
import type { Shootout } from './leagues';
import type { LeaguePlayer, MatchPlayer, NSLVideo } from './nsl';
import type { FixtureLifecycleStatus } from '../edition-capabilities';
import { formatMatchStage } from '../match-label';

export type Edition = {
  id: string;
  series: string;
  slug: string;
  season: number;
  name: string;
  label: string;
  zone: string;
  kind: 'LEAGUE' | 'TOURNAMENT' | 'SERIES';
  doubles: boolean;
  source?: string;
  provider?: number[];
};
export type Team = {
  id: string;
  slug: string;
  name: string;
  abbreviation: string;
  aliases: string[];
  logoUrl?: string | null;
  color?: string | null;
  providerId?: number;
  // Only clubs with Australian artwork can use the Netball Australia CDN.
  initialsOnly?: boolean;
};
export type Entry = { team: string; edition: string; pool?: string | null; label?: string | null };
export type Player = Entry & {
  id: string;
  name: string;
  position: string;
  // A single player can have more than one team in the same season.
  otherTeams?: string[];
  // Regular-season aggregates and individual match reports have different
  // scopes. Neither is a complete series of player appearances.
  nsl?: LeaguePlayer;
  // Season estimate in scoreboard points per 60. Available only after a
  // complete, reconciled model fit for this specific edition.
  adjusted?: number;
  aliases: string[];
  providerId?: number;
  nationality?: string;
  height?: string;
  captain?: boolean;
  legacyIds?: string[];
  withdrawn?: boolean;
  photoUrl?: string;
  photoLicense?: string;
  photoCredit?: string;
  photoSourceUrl?: string;
};
export type Standing = Entry & {
  played: number;
  rank: number;
  wins: number;
  losses: number;
  draws: number;
  bonus?: number;
  gf: number;
  ga: number;
  pct: number;
  points: number;
};
export type Fixture = {
  id: string;
  edition: string;
  home: string | null;
  away: string | null;
  start: string;
  zone?: string;
  status: FixtureLifecycleStatus | 'AWAITING_RESULT';
  quality: 'OFFICIAL_FINAL' | 'CORRECTED' | 'UNOFFICIAL_FINAL' | 'PROVISIONAL' | 'UNKNOWN';
  period: number | null;
  clock: number | null;
  venue: string;
  round: number | null;
  label: string | null;
  final: string | null;
  stage: string | null;
  phase: string | null;
  pool: string | null;
  hs: number | null;
  aws: number | null;
  caps: Record<string, 'AVAILABLE' | 'PARTIAL' | 'PROVISIONAL'>;
  feed?: number | null;
  game?: number | null;
  updated?: string;
  editionPartial?: string[] | null;
  verified?: boolean;
  liveSource?: boolean;
  shootout?: Shootout | 'pending';
  extraTime?: boolean;
  timeUnderReview?: boolean;
  source?: string;
};
export type Directory = {
  editions: Edition[];
  teams: Team[];
  entries: Entry[];
  players: Player[];
  matches: Fixture[];
  standings: Standing[];
};
export type Account = {
  googleLinked: boolean;
  id: string;
  email: string;
  name: string | null;
  favorites: string[];
  reminders: string[];
  teams: string[];
};

// The first three wire fields identify one match × team × player (null = team).
// The rest are nullable measures, also used by scripts/edge/sports.sql.
export const sourceFields = [
  'goals',
  'attempts',
  'points',
  'twos',
  'twoAttempts',
  'assists',
  'intercepts',
  'deflections',
  'rebounds',
  'penalties',
  'feeds',
  'receives',
  'turnovers',
  'gains',
  'pickups',
  'netPoints',
  'blocks',
  'misses',
  'feedAttempts',
  'contacts',
  'obstructions',
  'changes',
  'tossUps',
  'minutes',
  'quarters',
  'secondPhase',
  'unforced',
  'interceptsThrown',
  'possession',
  'fromCentre',
  'fromGains',
  'timeouts',
  'badHands',
  'badPasses',
  'breaks',
  'deflectionsWithGain',
  'offsides',
  'held',
] as const;
// Old wire records end after held. The optional derived field and seven
// following bib durations (seconds in GS..GK order) are full-match only.
export const fields = [...sourceFields, 'plusMinus'] as const;
export type Field = (typeof fields)[number];
export type Measures = (number | null)[];
export type WireLine = [game: string, team: string, player: string | null, ...values: Measures];
// Full player reports can append court seconds in GS → GK order after
// the plus-minus field. Old reports, team totals and periods have no tail.
export function courtTimes(line: WireLine): number[] | undefined {
  if (!line[2] || line.length !== fields.length + 10 || line[fields.length + 2] == null) return;
  const seconds = line.slice(3 + fields.length);
  if (
    seconds.every((v): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) &&
    seconds.some(Boolean)
  )
    return seconds;
}
export type Line = { game: string; team: string; player: string | null } & Record<Field, number | null>;
export function unpack([game, team, player, ...values]: WireLine): Line {
  const line = { game, team, player } as Line;
  for (let i = 0; i < fields.length; i++) line[fields[i]] = values[i] ?? null;
  return line;
}

export type Quarter = [period: number, home: number, away: number];
export type Shot = [
  period: number,
  second: number,
  home: number,
  away: number,
  points: number,
  scorer: string | null,
  team: string,
  zone?: number | null,
  distance?: number | null,
  attempted?: number,
];
export type MatchEvent = [
  period: number,
  second: number,
  label: string,
  player: string | null,
  team: string | null,
];
export type Selection = [team: string, player: string, position: string];
export type Timeline = {
  lineupReview?: LineupReview;
  nslPlayers?: MatchPlayer[];
  nslVideos?: NSLVideo[];
  // Cumulative scores at selected breaks when a complete period table is unavailable.
  intervals?: Quarter[];
  sources?: string[];
  lines?: WireLine[];
  starters?: Selection[];
  lengths?: number[];
  quarters: Quarter[] | null;
  flow: Shot[] | null;
  events: MatchEvent[] | null;
  periods?: WireLine[][];
};

export function isResult(m: Fixture): m is Fixture & { hs: number; aws: number; home: string; away: string } {
  return (
    m.status === 'COMPLETED' &&
    m.shootout !== 'pending' &&
    (m.quality === 'OFFICIAL_FINAL' || m.quality === 'CORRECTED') &&
    m.hs !== null &&
    m.aws !== null &&
    m.home !== null &&
    m.away !== null
  );
}
export function canSchedule(m: Fixture) {
  return m.status === 'SCHEDULED' && !m.timeUnderReview;
}
export function playerClubs(p: Player) {
  return [...(p.otherTeams ?? []), p.team];
}
export function memberOf(p: Player, team: string) {
  return p.team === team || Boolean(p.otherTeams?.includes(team));
}
export function involves(m: Fixture, id: string) {
  return m.home === id || m.away === id;
}
export function featureLabel(m: Fixture) {
  if (m.phase === 'POOL') return m.pool ?? m.label?.split(' — ')[0] ?? 'Pool stage';
  if (m.phase === 'CLASSIFICATION') return m.label?.split(' — ').pop() ?? 'Classification';
  return formatMatchStage(m.round, m.final, m.label, m.stage)
    .replace('Semi Finals', 'Semi-final')
    .replace('Preliminary Final', 'Preliminary final')
    .replace('Gold medal match', 'Gold medal')
    .replace('Bronze medal match', 'Bronze medal');
}
export function stageName(m: Fixture) {
  return m.final === 'GRAND' ? 'Grand Final' : featureLabel(m);
}
export function shortTeam(team: Team) {
  return team.abbreviation === 'GIA'
    ? 'GIANTS'
    : team.name.replace(
        /^(?:Adelaide|Melbourne|Queensland|NSW|Sunshine Coast|West Coast|Sydney|Northern|Mainland|Central|Southern|WBOP|LexisNexis|NIC Leeds|Birmingham|Loughborough|London|Nottingham) /,
        '',
      );
}
export function editionTitle(e: Edition) {
  return e.series === 'commonwealth-games-netball' ? e.label : e.name + ' ' + e.season;
}
export function venueZone(m: Fixture, e: Edition) {
  if (m.zone) return m.zone;
  if (e.zone === 'Australia/Sydney') {
    if (/RAC Arena|Perth/.test(m.venue)) return 'Australia/Perth';
    if (/Adelaide/.test(m.venue)) return 'Australia/Adelaide';
    if (/Brisbane|Sunshine Coast|Queensland|Nissan Arena|UniSC Arena/.test(m.venue))
      return 'Australia/Brisbane';
  }
  return e.zone || 'UTC';
}
export function venueZoneLabel(m: Fixture, e: Edition) {
  const timeZone = venueZone(m, e);
  // Short names vary between the Worker and browsers (GMT+0 vs GMT).
  // Use the offset at the match, including any daylight-saving change.
  const offset = new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(new Date(m.start))
    .find((part) => part.type === 'timeZoneName')?.value;
  if (timeZone === 'Europe/London' && offset === 'GMT+1') return 'BST';
  return offset === 'GMT+0' ? 'GMT' : offset;
}
export function byDate(a: Fixture, b: Fixture) {
  if (a === b) return 0;
  return Date.parse(b.start) - Date.parse(a.start) || a.id.localeCompare(b.id);
}
export const canonical = 'https://www.centrepass.io';
export function editionPath(e: Edition, page = '') {
  return '/competitions/' + e.series + '/' + e.slug + (page ? '/' + page : '');
}
export function sourceLink(m: Fixture, e: Edition) {
  if (m.source) return m.source;
  if (e.series === 'commonwealth-games-netball' && e.slug === 'glasgow-2026')
    return 'https://www.glasgow2026.com/';
  if (m.game && m.feed && m.status !== 'SCHEDULED')
    return 'https://mc.championdata.com/data/' + m.feed + '/' + m.game + '.json';
  return e.source ?? 'https://www.glasgow2026.com/';
}
