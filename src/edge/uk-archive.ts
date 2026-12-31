import results from '../../data/results/nsl-2026.json';
import footage from '../../data/results/nsl-2026-video.json';
import {
  byDate,
  sourceFields,
  type Directory,
  type Edition,
  type Fixture,
  type Player,
  type Timeline,
  type Quarter,
  type Selection,
  type WireLine,
} from '../lib/sport/data';
import { UK_SUPER_LEAGUE, uk2026 } from '../lib/sport/leagues';
import {
  nslValues,
  type NSLCounts,
  type ClubSeason,
  type MatchDetails,
  type NSLVideo,
} from '../lib/sport/nsl';
import { calculateStandings } from '../lib/sport/standings';
import { registerClubs, type Club } from './super-league';

const edition: Edition = {
  id: 'nsl-2026',
  series: UK_SUPER_LEAGUE,
  slug: '2026',
  season: 2026,
  label: '2026',
  name: 'Netball Super League',
  kind: 'LEAGUE',
  zone: 'Europe/London',
  doubles: true,
  source: 'https://www.netballsl.com/fixtures-and-results/?round=2026-round-1&season=2026',
};
const finals = {
  major: [1, 'SEMI', 'Major semi-final'],
  minor: [1, 'SEMI', 'Minor semi-final'],
  prelim: [2, 'PRELIM', 'Preliminary final'],
  grand: [3, 'GRAND', 'Grand Final'],
} as const;
type Registration = [Club] | [Club, number, ...NSLCounts];
export type Participant = [slug: string, name: string, positions: string, ...stints: Registration[]];
export type Game = {
  round: number | null;
  final?: keyof typeof finals;
  start: string;
  home: Club;
  away: Club;
  venue: string;
  hs: number;
  aws: number;
  extraTime?: boolean;
  report: string;
  homeStats: NSLCounts;
  awayStats: NSLCounts;
  players: [
    player: string,
    club: Club,
    singles: number | null,
    rebounds: number | null,
    details?: MatchDetails,
  ][];
  breaks?: Quarter[];
  sources?: string[];
};

// Static tuples are widened by JSON imports. uk-archive.test.ts checks all
// registrations, scores, sources and leaders against the published table.
const participants = results.players as Participant[];
const videos: Record<string, NSLVideo[]> = footage;
const games = new Map(
  (results.games as unknown as Game[]).map((g) => {
    // A UK final can repeat the same pairing twice, including the home side.
    const key = g.final ? g.final + '-final' : (g.home + '-' + g.away).toLowerCase();
    return [edition.id + '-' + key, g];
  }),
);

// Reviewed NSL player slug → specific 2026 international roster membership
// or existing provider ID. Never join rosters by surname or closest spelling.
const links: Record<string, string | number> = {
  'olivia-tchine': 'england/Olivia Tchine',
  'funmi-fadoju': 'england/Funmi Fadoju',
  'halimat-adio': 'england/Halimat Adio',
  'ella-clark': 'england/Ella Clark',
  'lois-pearson': 'england/Lois Pearson',
  'jayda-pechova': 'england/Jayda Pechová',
  'eleanor-cardwell': 'england/Eleanor Cardwell',
  'jessica-shaw': 'england/Jess Shaw',
  'natalie-metcalf': 'england/Natalie Metcalf',
  'amy-carter': 'england/Amy Carter',
  'iona-christian': 'scotland/Iona Christian',
  'cerys-finn': 'scotland/Cerys Finn',
  'niamh-mccall': 'scotland/Niamh McCall',
  'hannah-leighton': 'scotland/Hannah Leighton',
  'bethan-dyke': 'wales/Bethan Dyke',
  'leah-middleton': 'wales/Leah Middleton',
  'victoria-booth': 'wales/Vicky Booth',
  'georgia-rowe': 'wales/Georgia Rowe',
  'zoe-matthewman': 'wales/Zoe Matthewman',
  'phillipa-paige-yarranton': 'wales/Phillipa Yarranton',
  'alex-johnson': 'wales/Alex Johnson',
  'brie-grierson': 'jamaica/Brie Grierson',
  'rhea-dixon': 'jamaica/Rhea Dixon',
  'niamh-cooper': 'northern-ireland/Niamh Cooper',
  'shelly-magee': 'northern-ireland/Michelle Magee',
  'sophie-fawns': 1025018,
  'simone-gordon': 1039155,
  'jamie-golob': 1035059,
  'kamogelo-maseko': 1030817,
  'khanysia-chawane': 1013703,
  'nicola-smith': 1025206,
  'shadine-van-der-merwe': 1009731,
  'rolene-streutker': 1030821,
  'sanmarie-visser': 1039161,
  'sammy-ngubane': 1043975,
};

function roster(d: Directory) {
  const glasgow = d.editions.find((e) => e.series === 'commonwealth-games-netball' && e.season === 2026);
  const teams = new Map(d.teams.map((t) => [t.id, t.slug]));
  const index = new Map<string | number, Player | null>();
  const add = (key: string | number, p: Player) => {
    if (index.has(key) && index.get(key)?.id !== p.id) index.set(key, null);
    else index.set(key, p);
  };
  for (const p of d.players) {
    if (p.providerId) add(p.providerId, p);
    if (p.edition === glasgow?.id) add(teams.get(p.team) + '/' + p.name, p);
  }
  return index;
}

export function attachUKArchive(d: Directory) {
  if (d.editions.some(uk2026)) return d;
  const e = { ...edition };
  d.editions.push(e);
  const teams = registerClubs(d, e.id);
  const teamId = (club: Club) => teams.get(club)!;
  const previous = roster(d);
  const players = new Map<string, Player>();
  for (const [slug, name, positions, ...clubs] of participants) {
    const prior = previous.get(links[slug]);
    const local = 'nsl-' + slug;
    const aliases = new Set(prior ? [prior.name, ...prior.aliases] : []);
    if (slug === 'olivia-tchine') aliases.add('Olivia Tchine');
    if (slug === 'bethan-dyke') aliases.add('Bethan Dyke');
    if (slug === 'paige-alleyne-holden') aliases.add('Paige Reed');
    if (slug === 'georgina-fisher') aliases.add('George Fisher');
    if (slug === 'beth-durant') aliases.add('Beth Cobden');
    aliases.delete(name);
    const teamIds = clubs.map(([club]) => teamId(club));
    const totals: ClubSeason[] = [];
    for (const row of clubs) {
      if (row.length === 1) continue;
      const [club, ...stats] = row;
      totals.push([teamId(club), ...stats]);
    }
    const p: Player = {
      id: prior?.id ?? local,
      edition: e.id,
      name,
      aliases: [...aliases],
      position: positions.split('/')[0],
      team: teamIds.at(-1)!,
      ...(teamIds.length > 1 ? { otherTeams: teamIds.slice(0, -1) } : {}),
      ...(prior ? { legacyIds: [local] } : {}),
      nsl: { slug, totals, reports: [] },
    };
    players.set(slug, p);
    d.players.push(p);
  }
  for (const [id, game] of games) {
    const [round, final, label] = game.final ? finals[game.final] : [game.round, null, null];
    d.matches.push({
      id,
      edition: e.id,
      round,
      final,
      label,
      start: game.start,
      venue: game.venue,
      home: teamId(game.home),
      away: teamId(game.away),
      hs: game.hs,
      aws: game.aws,
      quality: 'OFFICIAL_FINAL',
      status: 'COMPLETED',
      verified: true,
      stage: final ? 'Finals' : 'Regular Season',
      phase: final ? 'FINALS' : 'REGULAR_SEASON',
      pool: null,
      period: null,
      clock: null,
      ...(game.extraTime ? { extraTime: true } : {}),
      source: 'https://www.netballsl.com/fixtures/' + game.report + '/',
      caps: {
        FINAL_SCORE: 'AVAILABLE',
        TEAM_BOX_SCORE: 'AVAILABLE',
        PLAYER_BOX_SCORE: 'PARTIAL',
        ...(game.players.some((p) => p[4]?.selection) ? { LINEUPS: 'PARTIAL' } : {}),
        ...(game.breaks ? { PERIOD_SCORES: game.breaks.length === 3 ? 'AVAILABLE' : 'PARTIAL' } : {}),
      },
    });
    for (const [slug, club, ...figures] of game.players)
      players.get(slug)!.nsl!.reports.push([id, teamId(club), ...figures]);
  }
  d.matches.sort(byDate);
  d.standings.push(...calculateStandings(d, e));
  return d;
}

// Only certified team lines go into the appearance-based metrics engine.
// A leaderboard entry cannot establish anyone else's minutes, appearances,
// shot attempts or even whether they scored zero.
export function ukLines(m: Fixture): WireLine[] {
  const g = games.get(m.id);
  if (!g || !m.home || !m.away) return [];
  const line = (team: string, stats: NSLCounts): WireLine => {
    const values = nslValues(stats);
    return [m.id, team, null, ...sourceFields.map((key) => values[key] ?? null)];
  };
  return [line(m.home, g.homeStats), line(m.away, g.awayStats)];
}

export function ukReport(d: Directory, m: Fixture): Timeline {
  const game = games.get(m.id)!;
  const ids = new Map(
    d.players.filter((p) => p.edition === m.edition && p.nsl).map((p) => [p.nsl!.slug, p.id]),
  );
  const starters: Selection[] = [];
  const nslPlayers = game.players.map(([slug, club, singles, rebounds, details]) => {
    const player = ids.get(slug)!;
    const team = (game.home === club ? m.home : m.away)!;
    if (details?.selection && details.selection !== 'Bench') starters.push([team, player, details.selection]);
    return { player, team, singles, rebounds, details };
  });
  let quarters: Quarter[] | null = null;
  if (game.breaks?.length === 3 && !game.extraTime) {
    const scores: Quarter[] = [...game.breaks, [4, game.hs, game.aws]];
    quarters = scores.map(([q, h, a], i) => [
      q,
      h - (scores[i - 1]?.[1] ?? 0),
      a - (scores[i - 1]?.[2] ?? 0),
    ]);
  }
  return {
    lines: ukLines(m),
    nslPlayers,
    ...(videos[game.report] ? { nslVideos: videos[game.report] } : {}),
    quarters,
    flow: null,
    events: null,
    ...(starters.length ? { starters } : {}),
    ...(game.breaks && !quarters ? { intervals: game.breaks } : {}),
    ...(game.sources ? { sources: game.sources } : {}),
  };
}
