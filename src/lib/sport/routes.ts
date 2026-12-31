import {
  canonical,
  editionPath,
  editionTitle,
  playerClubs,
  type Directory,
  type Edition,
  type Fixture,
  type Player,
  type Team,
} from './data';
import { requestedLeagues, leagueCountry, shootoutLabel, NZ_PREMIERSHIP, UK_SUPER_LEAGUE } from './leagues';
import { normalizeStatQuestion } from '../stat-query/normalize';

const pages = {
  '': 'Home',
  matches: 'Matches',
  live: 'Live scores',
  standings: 'Standings',
  pools: 'Pools',
  bracket: 'Finals',
  players: 'Players',
  teams: 'Teams',
  rankings: 'Rankings',
  records: 'Records',
  'compare/players': 'Compare players',
  explore: 'Ask CentrePass',
  competitions: 'All competitions',
  calendar: 'League calendar',
  'auth/signup': 'Create an account',
  'auth/signin': 'Sign in',
  settings: 'My CentrePass',
  about: 'About CentrePass',
  player: 'Player',
  team: 'Team',
  match: 'Match centre',
  'not-found': 'Page not found',
} as const;
export type Page = keyof typeof pages;
export const editionPages: Page[] = [
  '',
  'matches',
  'live',
  'standings',
  'teams',
  'players',
  'pools',
  'bracket',
  'rankings',
  'records',
  'compare/players',
  'explore',
];
export interface View {
  page: Page;
  title: string;
  edition: Edition;
  player?: Player;
  team?: Team;
  match?: Fixture;
  tab?: string;
  params: URLSearchParams;
}
export const teamUrl = (team: Team, e: Edition) => '/team/' + team.slug + '?edition=' + e.id;
export const playerUrl = (p: Pick<Player, 'id' | 'edition'>) => '/player/' + p.id + '?edition=' + p.edition;
export const matchUrl = (m: Pick<Fixture, 'id'>) => '/match/' + m.id;
export function afterLogin(path: string | null) {
  if (!path || !/^\/(?![\/\\])/.test(path) || /[\x00-\x1F]/.test(path)) return '/settings';
  const url = new URL(path, canonical);
  if (
    url.origin !== canonical ||
    /^\/(?:auth|api|admin)(?:\/|$)/.test(url.pathname) ||
    url.pathname.startsWith('//')
  )
    return '/settings';
  return url.pathname + url.search + url.hash;
}

export function landing(d: Directory, now = Date.now()) {
  const active = d.editions.filter(
    (e) =>
      e.series === 'suncorp-super-netball' &&
      d.matches.some((m) => m.edition === e.id && Date.parse(m.start) <= now),
  );
  return active.sort((a, b) => b.season - a.season)[0] ?? d.editions[0];
}
export function route(d: Directory, url: URL): View {
  const path = url.pathname.replace(/^\/+|\/+$/g, '');
  const params = url.searchParams,
    key = params.get('edition');
  const primary = landing(d);
  const selected = d.editions.find((e) => e.id === key) ?? d.editions.find((e) => e.slug === key);
  const initial = selected ?? primary;
  let edition = initial;
  let page: Page = 'not-found',
    player: Player | undefined,
    team: Team | undefined,
    match: Fixture | undefined,
    tab: string | undefined;
  const [first, second, third, ...rest] = path.split('/');
  if (first === 'competitions' && second && third) {
    const target = d.editions.find((e) => e.series === second && e.slug === third);
    const candidate = rest.join('/') as Page;
    if (target && editionPages.includes(candidate)) {
      edition = target;
      page = candidate;
    }
  } else if (
    first === 'match' &&
    second &&
    !rest.length &&
    (!third || third === 'live' || third === 'court')
  ) {
    match = d.matches.find((m) => m.id === second);
    if (match) {
      edition = d.editions.find((e) => e.id === match!.edition)!;
      page = 'match';
      tab = third;
    }
  } else if (first === 'team' && second && !third) {
    team = d.teams.find((t) => t.slug === second || t.id === second);
    const editions = team && d.entries.filter((x) => x.team === team!.id).map((x) => x.edition);
    if (team && editions?.length) {
      edition = editions.includes(initial.id) ? initial : d.editions.find((e) => editions.includes(e.id))!;
      page = 'team';
    }
  } else if (first === 'player' && second && !third) {
    const matchesId = (p: Player) => p.id === second || p.legacyIds?.includes(second);
    player = d.players.find((p) => p.edition === initial.id && matchesId(p)) ?? d.players.find(matchesId);
    if (player) {
      page = 'player';
      edition = d.editions.find((e) => e.id === player!.edition)!;
    }
  } else if (path === 'ask') {
    page = 'explore';
  } else if (Object.hasOwn(pages, path) && !['player', 'team', 'match'].includes(path)) {
    page = path as Page;
    if (key && !selected && editionPages.includes(page)) page = 'not-found';
  }
  let heading: string = pages[page];
  if (match)
    heading = [match.home, match.away]
      .map((id) => d.teams.find((t) => t.id === id)?.name ?? 'TBC')
      .join(' v ');
  if (team) heading = team.name;
  if (player) heading = player.name;
  const title =
    (page === '' ? 'Netball scores and stats' : heading) +
    (editionPages.includes(page) || player || team || match ? ' · ' + editionTitle(edition) : '') +
    ' · CentrePass';
  return { page, title, edition, team, player, match, tab, params };
}
export function href(d: Directory, e: Edition, page: Page = '') {
  return landing(d).id === e.id || !editionPages.includes(page) ? '/' + page : editionPath(e, page);
}
export function profileInEdition(d: Directory, person: Player, editionId: string) {
  return d.players.find(
    (p) =>
      p.edition === editionId &&
      (p.id === person.id || (person.providerId && p.providerId === person.providerId)),
  );
}

export function switchEdition(d: Directory, v: View, target: Edition) {
  if (v.team && d.entries.some((x) => x.edition === target.id && x.team === v.team?.id))
    return teamUrl(v.team, target);
  if (v.player) {
    const next = profileInEdition(d, v.player, target.id);
    if (next) return playerUrl(next);
  }
  const destination =
    v.page === 'pools' && target.kind !== 'TOURNAMENT'
      ? 'standings'
      : v.page === 'bracket' && target.kind === 'SERIES'
        ? 'matches'
        : editionPages.includes(v.page)
          ? v.page
          : '';
  return href(d, target, destination);
}

export function directorySearch(d: Directory, query: string, active: Edition) {
  const clean = (s: string) => normalizeStatQuestion(s).replace(/[-\s]+/g, ' ');
  const q = clean(query);
  const has = (...names: string[]) => names.some((name) => clean(name).includes(q));
  const team = (id: string | null) => d.teams.find((t) => t.id === id);
  const edition = (id: string) => d.editions.find((e) => e.id === id)!;
  const first = <T extends { edition: string }>(a: T, b: T) =>
    Number(b.edition === active.id) - Number(a.edition === active.id);
  const requested = requestedLeagues(d.editions, q);
  const matching = d.editions.filter((e) =>
    has(
      e.name,
      editionTitle(e),
      e.label,
      leagueCountry(e) ?? '',
      e.series === NZ_PREMIERSHIP
        ? 'ANZP NZ'
        : e.series === UK_SUPER_LEAGUE
          ? 'UK NSL'
          : e.kind === 'LEAGUE'
            ? 'SSN'
            : '',
    ),
  );
  const editions = [...new Set([...(requested ?? []), ...matching])].map((e) => ({
    id: e.id,
    kind: 'competition',
    label: editionTitle(e),
    meta: e.name,
    href: editionPath(e),
  }));
  const players = d.players
    .filter((p) => has(p.name, ...p.aliases))
    .sort(first)
    .slice(0, 10)
    .map((p) => ({
      id: p.id,
      kind: 'player',
      label: p.name,
      meta: [
        p.withdrawn ? 'Withdrew' : p.position,
        ...playerClubs(p).map((id) => team(id)?.name),
        editionTitle(edition(p.edition)),
      ]
        .filter(Boolean)
        .join(' · '),
      href: playerUrl(p),
      edition: p.edition,
    }));
  const seasonFor = new Map<string, Edition>();
  for (const entry of d.entries) {
    const season = edition(entry.edition);
    const current = seasonFor.get(entry.team);
    if (
      season &&
      (!current || season.id === active.id || (current.id !== active.id && season.season > current.season))
    )
      seasonFor.set(entry.team, season);
  }
  const teams = d.teams
    .filter((t) => has(t.name, t.abbreviation, ...t.aliases))
    .slice(0, 6)
    .map((t) => ({
      id: t.id,
      kind: 'team',
      label: t.name,
      meta: t.abbreviation,
      href: teamUrl(t, seasonFor.get(t.id) ?? active),
    }));
  const matches = d.matches
    .filter((m) =>
      has([team(m.home)?.name, team(m.away)?.name].join(' v '), m.venue ?? '', m.label ?? '', m.final ?? ''),
    )
    .sort(first)
    .slice(0, 6)
    .map((m) => ({
      id: m.id,
      kind: 'match',
      label: [team(m.home)?.name, team(m.away)?.name].join(' v '),
      meta: [
        m.hs === null ? '' : m.hs + '–' + m.aws,
        shootoutLabel(m),
        m.timeUnderReview ? 'Time TBC' : '',
        editionTitle(edition(m.edition)),
      ]
        .filter(Boolean)
        .join(' · '),
      href: matchUrl(m),
    }));
  return { editions, players, teams, matches };
}

// The question is kept in the fragment so browsing a shared answer does not
// add its text to access logs. Avoid silently switching back to the old season.
export function changeCompetition(d: Directory, view: View, target: Edition, active: Edition, url: URL) {
  const base = switchEdition(d, view, target);
  if (view.page !== 'explore') return base;
  const q = new URLSearchParams(url.hash.slice(1)).get('q') ?? url.searchParams.get('q');
  if (!q) return base;
  const years = q.match(/\b(?:20|19)\d{2}\b/g) ?? [];
  const hasScope =
    /\b(?:cwg|gold|bronze|glasgow|commonwealth|con cup|constellation|ssn|super netball|suncorp|hcf|netball super league|nsl|anzp?|jamaica series|south africa series)\b/i.test(
      q,
    );
  if (
    years.length > 1 ||
    (target.series !== active.series && hasScope) ||
    /\b(?:next|last|previous) (?:season|year)\b/i.test(q)
  )
    return base;
  const updated = q.replace(/\b(?:20|19)\d{2}\b/, String(target.season));
  return base + '#q=' + encodeURIComponent(updated);
}
