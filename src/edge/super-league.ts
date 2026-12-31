import { byDate, type Directory, type Edition, type Fixture } from '../lib/sport/data';
import { UK_SUPER_LEAGUE } from '../lib/sport/leagues';

// There are two Mavericks, two Pulses and two Lightnings across the three
// competitions. No team, player or provider ID is joined by display name.
export const clubs = {
  AOT: ['AO Thunder', 'ao-thunder', '#403327', 'Manchester Thunder', 'AO Manchester Thunder', 'Thunder'],
  LBL: ['Loughborough Lightning', 'loughborough-lightning', '#553298', 'Lightning', 'Loughborough'],
  NFO: ['Nottingham Forest', 'nottingham-forest', '#c72035', 'Forest', 'Nottingham Forest Netball'],
  BIR: ['Birmingham Panthers', 'birmingham-panthers', '#542490', 'Panthers'],
  LPU: ['London Pulse', 'london-pulse', '#bd2866', 'Pulse'],
  CDR: ['LexisNexis Dragons', 'lexisnexis-dragons', '#b82036', 'Dragons', 'Cardiff Dragons'],
  LMA: ['London Mavericks', 'london-mavericks', '#2d518c', 'Mavericks'],
  LEE: ['NIC Leeds Rhinos', 'leeds-rhinos', '#16538d', 'Leeds Rhinos', 'NIC Rhinos', 'Rhinos'],
} as const;
export type Club = keyof typeof clubs;

export function registerClubs(d: Directory, edition: string) {
  const teams = new Map<Club, string>();
  for (const code of Object.keys(clubs) as Club[]) {
    const [name, slug, color, ...aliases] = clubs[code];
    const prior = d.teams.find((t) => t.slug === slug);
    const id = prior?.id ?? 'nsl-' + slug;
    if (!prior) d.teams.push({ id, slug, name, abbreviation: code, color, aliases });
    d.entries.push({ team: id, edition });
    teams.set(code, id);
  }
  return teams;
}

export const drawSource =
  'https://www.skysports.com/netball/news/13594826/netball-super-league-fixtures-set-for-2027-season-with-netball-super-cup-heading-to-nottinghams-motorpoint-arena';

export type UKGame = {
  home: Club;
  away: Club;
  round: number;
  start: string;
  venue: string;
  // Keep each disputed time tied to a public listing for fans to check.
  checkTime?: string;
  result?: { home: number; away: number; source: string };
};

export function attachSuperLeague(d: Directory, games: UKGame[], now = Date.now()) {
  if (!games.length || d.editions.some((e) => e.series === UK_SUPER_LEAGUE && e.season === 2027)) return d;
  const e: Edition = {
    id: 'nsl-2027',
    series: UK_SUPER_LEAGUE,
    slug: '2027',
    season: 2027,
    label: '2027',
    name: 'Netball Super League',
    kind: 'LEAGUE',
    zone: 'Europe/London',
    doubles: true,
    source: drawSource,
  };
  d.editions.push(e);
  const teams = registerClubs(d, e.id);
  for (const g of games) {
    // An ordered pairing occurs once per regular season. Date changes and
    // venue corrections must preserve bookmarks and match URLs.
    const awaiting = !g.result && Date.parse(g.start) <= now;
    const match: Fixture = {
      id: [e.id, g.home, g.away].join('-').toLowerCase(),
      edition: e.id,
      home: teams.get(g.home)!,
      away: teams.get(g.away)!,
      start: g.start,
      venue: g.venue,
      ...(g.checkTime && !g.result && !awaiting ? { timeUnderReview: true, source: g.checkTime } : {}),
      ...(g.result ? { source: g.result.source } : {}),
      status: g.result ? 'COMPLETED' : awaiting ? 'AWAITING_RESULT' : 'SCHEDULED',
      // A broadcaster score is helpful to fans but cannot drive official
      // tables, records or player data.
      quality: g.result ? 'UNOFFICIAL_FINAL' : 'UNKNOWN',
      hs: g.result?.home ?? null,
      aws: g.result?.away ?? null,
      period: null,
      clock: null,
      round: g.round,
      final: null,
      label: null,
      phase: 'REGULAR_SEASON',
      stage: 'Regular Season',
      pool: null,
      caps: g.result ? { FINAL_SCORE: 'PROVISIONAL' } : {},
    };
    d.matches.push(match);
  }
  d.matches.sort(byDate);
  return d;
}
