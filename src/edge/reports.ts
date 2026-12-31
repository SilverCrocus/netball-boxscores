import { blankTimes, primaryBib, type CourtGame } from '../lib/sport/court';
import { australianVenue, resolveShootout } from './australia';
import { NZ_PREMIERSHIP, nz2026, SUPER_NETBALL } from '../lib/sport/leagues';
import { glasgowSquads } from './glasgow';
import { connectRosters } from './rosters';
import reportIndex from '../../data/results/index.json';
import type {
  ProviderLine,
  ProviderMatch,
  ProviderSummary,
  ProviderTimeline,
  ReportIndex,
} from '../lib/sport/provider';
import {
  byDate,
  fields,
  sourceFields,
  isResult,
  type Directory,
  type Edition,
  type Fixture,
  type Player,
  type Team,
  type Timeline,
  type WireLine,
} from '../lib/sport/data';
import { calculateStandings } from '../lib/sport/standings';

// The no-time-series aggregates travel with this request's verified fixtures.
// A symbol keeps them out of directory JSON, SSR and public match listings.
const court = Symbol('court');
type CourtFixture = Fixture & { [court]?: CourtGame };
// Static JSON widens tuples to arrays and infers absent game keys as
// undefined. The release validator replays every report and checks exact
// equality before publication. Keep the type assertion at this boundary.
const archive: unknown = reportIndex;
export const publications = archive as ReportIndex[];
const participants: Record<number, [string, string, string, string, string[]]> = {
  802: ['Mainland Tactix', 'mainland-tactix', 'TAC', '#bc2439', ['Tactix', 'Canterbury Tactix']],
  803: ['Central Pulse', 'central-pulse', 'PUL', '#9a6408', ['Pulse', 'Te Wānanga o Raukawa Pulse']],
  805: ['Northern Mystics', 'northern-mystics', 'MYS', '#1265ae', ['Mystics']],
  808: ['Southern Steel', 'southern-steel', 'STE', '#0083a8', ['Steel']],
  809: ['WBOP Magic', 'wbop-magic', 'MAG', '#ad222b', ['Magic', 'Waikato Bay of Plenty Magic']],
  8120: ['Stars', 'stars', 'STA', '#6d4398', ['Northern Stars']],
  801: [
    'Adelaide Thunderbirds',
    'adelaide-thunderbirds',
    'THU',
    '#ce2567',
    ['Thunderbirds', 'Tbirds', 'T birds'],
  ],
  804: ['Melbourne Vixens', 'melbourne-vixens', 'VIX', '#008478', ['Vixens']],
  806: ['NSW Swifts', 'nsw-swifts', 'SWI', '#d1243a', ['Swifts', 'New South Wales Swifts', 'NSW']],
  807: [
    'Queensland Firebirds',
    'queensland-firebirds',
    'FIR',
    '#572383',
    ['Firebirds', 'QLD Firebirds', 'QLD'],
  ],
  810: ['West Coast Fever', 'west-coast-fever', 'FEV', '#10833a', ['Fever', 'WCF', 'West Coast']],
  8117: [
    'Sunshine Coast Lightning',
    'sunshine-coast-lightning',
    'LIG',
    '#eeab00',
    ['Lightning', 'SCL', 'Sunshine Coast'],
  ],
  8118: ['GIANTS Netball', 'giants-netball', 'GIA', '#ec6c20', ['Giants']],
  9698: ['Melbourne Mavericks', 'melbourne-mavericks', 'MAV', '#3378b9', ['Mavericks', 'Mavs']],
  10216: ['Sydney Sirens', 'sydney-sirens', 'SS', '#1c3276', ['Sirens', 'Sydney']],
  811: [
    'Australia',
    'australia',
    'AUS',
    '#006648',
    ['Diamonds', 'Aussies', 'Australian Diamonds', 'Origin Diamonds', 'Australian'],
  ],
  813: ['New Zealand', 'new-zealand', 'NZL', '#151820', ['Silver Ferns', 'Ferns', 'NZ', 'Kiwis']],
  815: ['Jamaica', 'jamaica', 'JAM', '#118350', ['Sunshine Girls', 'Jamaican']],
  833: ['South Africa', 'south-africa', 'RSA', '#096b43', ['Proteas', 'South African']],
};
function resolveTeam(d: Directory, id: number) {
  const [name, slug, abbreviation, color, aliases] = participants[id] ?? [];
  if (!name) throw new Error('Unmapped team');
  let team = d.teams.find((t) => t.slug === slug);
  if (!team) {
    team = { name, slug, abbreviation, color, aliases: [], id: 'squad-' + id };
    if ([802, 803, 805, 808, 809, 8120].includes(id)) team.initialsOnly = true;
    d.teams.push(team);
  }
  team.providerId = id;
  team.color = team.color || color;
  team.aliases = [...new Set([...team.aliases, ...aliases])];
  return team;
}
function newMatch(m: ProviderMatch, e: Edition, home: Team, away: Team): Fixture {
  const result = m.status === 'COMPLETED';
  const test = e.kind === 'SERIES';
  const shootout = resolveShootout(m);
  const unknownFormat = shootout === 'pending' && (m.period ?? 0) > 4;
  return {
    id: 'cd-' + m.id,
    game: m.id,
    feed: m.feed,
    edition: e.id,
    home: home.id,
    away: away.id,
    start: m.start,
    venue: australianVenue(m),
    ...(shootout ? { shootout } : {}),
    zone: home.abbreviation === 'NZL' ? 'Pacific/Auckland' : undefined,
    status: m.status,
    quality:
      shootout === 'pending' || m.status === 'LIVE' ? 'PROVISIONAL' : result ? 'OFFICIAL_FINAL' : 'UNKNOWN',
    hs: unknownFormat ? null : m.hs,
    aws: unknownFormat ? null : m.aws,
    period: unknownFormat ? null : m.period,
    clock: unknownFormat ? null : m.clock,
    round: m.round,
    final: m.final,
    label: test ? 'Test ' + m.round : null,
    pool: null,
    phase: m.final ? 'FINALS' : test ? 'SERIES' : 'REGULAR_SEASON',
    stage: m.final ? 'Finals' : test ? 'Series' : 'Regular Season',
    caps: { FINAL_SCORE: shootout === 'pending' ? 'PROVISIONAL' : 'AVAILABLE' },
  };
}
const reportFields = [
  'PLAYER_BOX_SCORE',
  'TEAM_BOX_SCORE',
  'PERIOD_SCORES',
  'SCORE_FLOW',
  'NET_POINTS',
] as const;
function canSupplement(m: Fixture, doubles: boolean) {
  // The legacy edition-wide PARTIAL flag describes historical import gaps.
  // A reconciled report can fill them. A specific match override always wins.
  const allowed = (field: string) =>
    m.caps[field] === 'AVAILABLE' || (m.caps[field] === 'PARTIAL' && m.editionPartial?.includes(field));
  return (
    m.caps.FINAL_SCORE === 'AVAILABLE' &&
    (!m.caps.PLUS_MINUS || m.caps.PLUS_MINUS === 'AVAILABLE') &&
    reportFields.every(allowed) &&
    (!doubles || allowed('SUPER_SHOTS'))
  );
}
export function markVerified(m: Fixture, doubles: boolean) {
  m.verified = true;
  for (const field of reportFields) {
    m.caps[field] = 'AVAILABLE';
  }
  if (doubles) m.caps.SUPER_SHOTS = 'AVAILABLE';
}
export function attachReports(d: Directory, indexes = publications): Directory {
  const clubs = new Map(d.teams.filter((t) => t.providerId).map((t) => [t.providerId, t]));
  const people = new Map(d.players.filter((p) => p.providerId).map((p) => [p.providerId, p]));
  for (const e of d.editions) {
    if (e.series === 'commonwealth-games-netball')
      e.source = 'https://netball.sport/events-and-results/commonwealth-games/';
  }
  for (const pack of indexes) {
    let e = d.editions.find((x) => x.series === pack.series && x.slug === String(pack.year));
    if (pack.linked && !e) continue;
    // The provider may only supplement a published edition. Prefer an existing
    // competition over adding a second copy of the same season.
    if (!e) {
      e = {
        id: 'feed-' + pack.feeds[0],
        series: pack.series,
        slug: String(pack.year),
        season: pack.year,
        label: String(pack.year),
        name: pack.name,
        kind: pack.kind,
        doubles: pack.kind === 'LEAGUE',
        zone: pack.series === NZ_PREMIERSHIP ? 'Pacific/Auckland' : 'Australia/Sydney',
      };
      d.editions.push(e);
    }
    const linked = !e.id.startsWith('feed-');
    e.source = pack.source;
    e.provider = pack.feeds;
    // A reused directory may lose a match, coverage permission or full
    // season eligibility. Never carry derived figures through that change.
    if (linked) {
      for (const p of d.players) if (p.edition === e.id) delete p.adjusted;
      for (const m of d.matches)
        if (m.edition === e.id) {
          delete m.caps.PLUS_MINUS;
          delete (m as CourtFixture)[court];
          delete m.verified;
        }
    }
    const squads = new Map<number, Team>();
    const usable = new Set<number>();
    const seconds = new Map<number, number[]>();
    let completeFit = true;
    for (const game of pack.games) {
      let m: Fixture;
      if (linked) {
        const found = d.matches.find(
          (item) => item.edition === e.id && item.game === game.id && item.feed === game.feed,
        );
        if (
          !found ||
          !isResult(found) ||
          found.quality !== 'OFFICIAL_FINAL' ||
          found.hs !== game.hs ||
          found.aws !== game.aws ||
          found.home !== clubs.get(game.home)?.id ||
          found.away !== clubs.get(game.away)?.id ||
          !canSupplement(found, e.doubles)
        )
          continue;
        m = found;
      } else {
        m = newMatch(game, e, resolveTeam(d, game.home), resolveTeam(d, game.away));
        d.matches.push(m);
      }
      for (const id of [game.home, game.away]) {
        if (!squads.has(id)) squads.set(id, resolveTeam(d, id));
      }
      if (game.status === 'COMPLETED' && m.shootout !== 'pending') {
        markVerified(m, e.doubles);
        if (nz2026(e)) delete m.caps.NET_POINTS;
        if (!linked && (!nz2026(e) || pack.court?.[game.id])) {
          m.caps.LINEUPS = 'AVAILABLE';
          m.caps.MATCH_EVENTS = 'AVAILABLE';
          m.caps.SUBSTITUTIONS = 'AVAILABLE';
        }
        usable.add(game.id);
        const performance = pack.court?.[game.id];
        if (performance) {
          // Derive player box-score figures only. Keep the raw starters and
          // substitution feed subject to the separate match coverage policy.
          const allowed =
            m.caps.MATCH_EVENTS === 'AVAILABLE' ||
            (m.caps.MATCH_EVENTS === 'PARTIAL' && m.editionPartial?.includes('MATCH_EVENTS'));
          if (!allowed) completeFit = false;
          else {
            (m as CourtFixture)[court] = performance;
            m.caps.PLUS_MINUS = 'AVAILABLE';
            for (const [id, line] of Object.entries(performance)) {
              const total = seconds.get(+id) ?? blankTimes();
              for (let i = 0; i < total.length; i++) total[i] += line[i + 1];
              seconds.set(+id, total);
            }
          }
        }
      }
    }
    const allowEstimate =
      e.series === SUPER_NETBALL &&
      completeFit &&
      usable.size === pack.games.length &&
      !pack.games.some((g) => g.status !== 'COMPLETED');
    if (!linked) {
      for (const team of squads.values()) d.entries.push({ edition: e.id, team: team.id });
      d.standings.push(...calculateStandings(d, e));
    }
    const members = new Map(
      d.players.filter((p) => p.edition === e.id && p.providerId).map((p) => [p.providerId, p]),
    );
    for (const [id, squad, name, position] of pack.athletes) {
      const team = squads.get(squad);
      if (!team) continue;
      const role = primaryBib(seconds.get(id) ?? []);
      const adjusted = allowEstimate ? pack.adjusted?.[id] : undefined;
      const existing = members.get(id);
      if (existing) {
        if (!linked && existing.team !== team.id) {
          existing.otherTeams = [...new Set([...(existing.otherTeams ?? []), existing.team])].filter(
            (id) => id !== team.id,
          );
          existing.team = team.id;
        }
        if (role) existing.position = role;
        if (adjusted != null) existing.adjusted = adjusted;
        else delete existing.adjusted;
        if (existing.name !== name && !existing.aliases.includes(name)) existing.aliases.push(name);
        continue;
      }
      // No accidental disclosure of a participant if a linked game is removed.
      if (linked && usable.size !== pack.games.length) continue;
      const prior = people.get(id);
      const p: Player = {
        id: prior?.id ?? 'athlete-' + id,
        providerId: id,
        team: team.id,
        edition: e.id,
        name,
        aliases: prior && prior.name !== name ? [prior.name] : [],
        position: role || position || prior?.position || '',
        adjusted,
        photoUrl: prior?.photoUrl,
        photoCredit: prior?.photoCredit,
        photoLicense: prior?.photoLicense,
        photoSourceUrl: prior?.photoSourceUrl,
        nationality: prior?.nationality,
        height: prior?.height,
      };
      d.players.push(p);
      members.set(id, p);
      if (!prior) people.set(id, p);
    }
  }
  // The 2026 West Coast Fever roster includes an older spelling as a
  // second, unlinked squad entry. Keep deep links without double-counting.
  // https://westcoastfever.com.au/player/romelda-aiken-george
  const ssn = d.editions.find((e) => e.series === 'suncorp-super-netball' && e.season === 2026);
  const player = d.players.find((p) => p.edition === ssn?.id && p.providerId === 80078);
  if (player && d.teams.some((t) => t.id === player.team && t.slug === 'west-coast-fever')) {
    const alias = d.players.find(
      (p) => p.edition === ssn?.id && p.team === player.team && !p.providerId && p.name === 'Romelda Aiken',
    );
    if (alias) {
      player.legacyIds = [alias.id];
      player.aliases = [...new Set([...player.aliases, alias.name])];
      d.players = d.players.filter((p) => p !== alias);
    }
  }
  for (const m of d.matches) delete m.editionPartial;
  glasgowSquads(d);
  connectRosters(d);
  d.matches.sort(byDate);
  return d;
}
export function idMap(d: Directory, e: Edition) {
  const teams = new Map(d.teams.map((t) => [t.providerId, t.id]));
  const players = new Map(d.players.filter((p) => p.edition === e.id).map((p) => [p.providerId, p.id]));
  const team = (id: number) => teams.get(id);
  const person = (id: number) => players.get(id) ?? null;
  function convert(m: CourtFixture, rows: ProviderLine[], fullMatch = false): WireLine[] {
    const lines: WireLine[] = [];
    for (const raw of rows) {
      const s = raw[0],
        p = raw[1];
      const t = team(s);
      const player = p === null ? null : person(p);
      if (!t || (p !== null && !player) || (m.home !== t && m.away !== t)) continue;
      if ((player && !m.caps.PLAYER_BOX_SCORE) || (!player && !m.caps.TEAM_BOX_SCORE)) continue;
      // Create a fresh wire record so capability masking never edits the
      // provider's original match report.
      const line: WireLine = [m.id, t, player];
      for (let i = 2; i < sourceFields.length + 2; i++) line.push(raw[i] ?? null);
      const extra =
        fullMatch &&
        p !== null &&
        m.verified &&
        isResult(m) &&
        m.caps.PLUS_MINUS === 'AVAILABLE' &&
        m.caps.SCORE_FLOW === 'AVAILABLE' &&
        m.caps.PERIOD_SCORES === 'AVAILABLE' &&
        m.caps.PLAYER_BOX_SCORE === 'AVAILABLE'
          ? (m as CourtFixture)[court]?.[p]
          : undefined;
      if (extra) line.push(...extra);
      else line.push(null);
      if (!m.caps.NET_POINTS) line[3 + fields.indexOf('netPoints')] = null;
      if (!m.caps.SUPER_SHOTS) {
        line[3 + fields.indexOf('twos')] = null;
        line[3 + fields.indexOf('twoAttempts')] = null;
      }
      lines.push(line);
    }
    return lines;
  }
  return { team, person, convert };
}

export function reportLines(
  d: Directory,
  e: Edition,
  reports: ProviderSummary,
  fullMatch = true,
): WireLine[] {
  const { convert } = idMap(d, e);
  const matches = d.matches.filter((m) => m.edition === e.id && m.verified && isResult(m));
  return matches.flatMap((m) => convert(m, reports[m.game!] ?? [], fullMatch));
}

export function timeline(d: Directory, e: Edition, m: Fixture, detail: ProviderTimeline): Timeline {
  const ids = idMap(d, e);
  let home = 0,
    away = 0;
  return {
    ...(m.caps.LINEUPS === 'AVAILABLE' && detail.lineupReview ? { lineupReview: detail.lineupReview } : {}),
    quarters: m.caps.PERIOD_SCORES ? detail.quarters : null,
    flow: m.caps.SCORE_FLOW
      ? detail.shots.map(([q, sec, side, id, pts, zone, dist, attempt]) => {
          const scoring = ids.team(side)!;
          if (scoring === m.home) home += pts;
          if (scoring === m.away) away += pts;
          return [q, sec, home, away, pts, ids.person(id), scoring, zone, dist, attempt];
        })
      : null,
    events:
      m.caps.MATCH_EVENTS && m.caps.SUBSTITUTIONS
        ? detail.changes.map(([q, sec, s, p, from, to]) => [
            q,
            sec,
            (from === 'S' ? 'Bench' : from) + ' → ' + (to === 'S' ? 'Bench' : to),
            ids.person(p),
            ids.team(s) ?? null,
          ])
        : null,
    periods: m.caps.PERIOD_SCORES ? detail.periods.map((rows) => ids.convert(m, rows)) : undefined,
    lengths: m.caps.PERIOD_SCORES ? detail.lengths : undefined,
    lines: ids.convert(m, detail.lines, true),
    starters:
      (m.caps.LINEUPS === 'AVAILABLE' ||
        (m.liveSource && m.status === 'LIVE' && m.caps.LINEUPS === 'PROVISIONAL')) &&
      m.caps.PLAYER_BOX_SCORE
        ? detail.starters?.flatMap(([s, p, bib]) => {
            const t = ids.team(s),
              player = ids.person(p);
            return t && player && (t === m.home || t === m.away)
              ? [[t, player, bib] as [string, string, string]]
              : [];
          })
        : undefined,
  };
}
