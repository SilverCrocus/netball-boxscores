// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { attachReports, publications, reportLines } from './reports';
import { australianVenue, resolveShootout } from './australia';
import { attachSuperLeague, type UKGame } from './super-league';
import ukDraw from '../../data/results/nsl-2027.json';
import clocks from '../../data/results/impact-clocks.json';
import { buildRows } from '../lib/sport/metrics';
import { planQuestion } from '../lib/sport/questions';
import { champion, calculateStandings } from '../lib/sport/standings';
import {
  canSchedule,
  isResult,
  memberOf,
  unpack,
  venueZoneLabel,
  type Directory,
  type Fixture,
} from '../lib/sport/data';
import { featuredLeagues, winnerOf, shootoutLabel } from '../lib/sport/leagues';
import { eventCalendar } from '../lib/sport/game';
import { directorySearch, route } from '../lib/sport/routes';
import { replayCourt } from '../lib/sport/court';
import { reviewNZLineup } from '../lib/sport/nz-lineups';
import { teamRatings } from '../lib/sport/ratings';
import { leagueWeeks } from '../lib/sport/calendar';
import type { ProviderSummary, ProviderMatch, ProviderTimeline } from '../lib/sport/provider';

const empty = (): Directory => ({
  matches: [],
  editions: [],
  entries: [],
  teams: [],
  players: [],
  standings: [],
});
const data = attachSuperLeague(
  attachReports(
    empty(),
    publications.map((p) => ({ ...p, linked: false })),
  ),
  ukDraw as UKGame[],
  Date.UTC(2026, 11, 28),
);
const nz = data.editions.find((e) => e.id === 'feed-13022')!;
const au = data.editions.find((e) => e.id === 'feed-13243')!;
const uk = data.editions.find((e) => e.id === 'nsl-2027')!;
const ssn = data.editions.find((e) => e.id === 'feed-12949')!;

describe('ANZ Premiership 2026', () => {
  const matches = data.matches.filter((m) => m.edition === nz.id).filter(isResult);
  const summary: ProviderSummary = JSON.parse(readFileSync('public/_reports/s-13022.json', 'utf8'));
  const lines = reportLines(data, nz, summary);
  it('reconciles every regular round, both finals and the official ladder', () => {
    expect(nz.zone).toBe('Pacific/Auckland');
    expect(matches).toHaveLength(32);
    expect(matches.filter((m) => !m.final)).toHaveLength(30);
    expect(matches.filter((m) => m.final).map((m) => [m.final, m.hs, m.aws])).toEqual([
      ['GRAND', 56, 46],
      ['ELIM', 60, 54],
    ]);
    expect(champion(data, nz)).toBe('squad-805');
    const table = data.standings.filter((s) => s.edition === nz.id);
    // https://anzpremiership.co.nz/premiership/fixtures-results/ladder.html
    expect(table.map((s) => [s.team, s.played, s.wins, s.gf, s.ga, s.bonus, s.points])).toEqual([
      ['squad-805', 10, 8, 551, 491, 1, 25],
      ['squad-808', 10, 8, 571, 526, 0, 24],
      ['squad-802', 10, 6, 516, 480, 3, 21],
      ['squad-8120', 10, 4, 554, 554, 3, 15],
      ['squad-803', 10, 2, 477, 530, 2, 8],
      ['squad-809', 10, 2, 448, 536, 1, 7],
    ]);
  });
  it('keeps real scoring and missing metrics distinct', () => {
    expect(lines.filter((x) => x[2])).toHaveLength(680);
    expect(lines.filter((x) => !x[2])).toHaveLength(64);
    expect(lines.filter((x) => x[2]).reduce((n, x) => n + (unpack(x).twos ?? 0), 0)).toBe(85);
    expect(matches.every((m) => m.verified && !m.caps.NET_POINTS)).toBe(true);
    expect(lines.every((x) => unpack(x).netPoints == null)).toBe(true);
    expect(matches.filter((m) => m.caps.PLUS_MINUS && m.caps.LINEUPS)).toHaveLength(32);
  });
  const game = (id: number) =>
    publications.find((p) => p.feeds[0] === 13022)!.games.find((g) => g.id === id)!;
  const detail = (id: number): ProviderTimeline =>
    JSON.parse(readFileSync('public/_reports/m-' + id + '.json', 'utf8'));
  it.each([
    [130220201, 118],
    [130220202, 132],
  ])('verifies an exact documented vacancy in %i', (id, seconds) => {
    const record = detail(id);
    const answer = replayCourt(game(id), record);
    if (!answer.ok) throw new Error(answer.reason);
    const short = answer.replay.stints.filter((s) => [...s.home, ...s.away].includes(0));
    expect(short).toHaveLength(1);
    expect(short[0].seconds).toBe(seconds);
    expect(answer.replay.players[0]).toBeUndefined();
    const vacancy = record.lineupReview?.shortHanded;
    expect(vacancy).toMatchObject(
      id === 130220201
        ? { home: false, bib: 'WD', q: 3, start: 709, end: 827 }
        : { home: true, bib: 'GD', q: 4, start: 756, end: 888 },
    );
    expect(replayCourt({ ...game(id), id: 991 }, record).ok).toBe(false);
    expect(replayCourt({ ...game(id), feed: 12949 }, record).ok).toBe(false);
    expect(replayCourt(game(id), { ...record, changes: record.changes.slice(0, -1) }).ok).toBe(false);
  });
  it('requires independent evidence before adding the missing last GK and defers to corrected changes', () => {
    const g = game(130220403),
      record = detail(g.id);
    expect(record.lineupReview?.detail).toMatch(/inferred/);
    expect(record.changes.at(-1)).toEqual([4, 607, 8120, 80440, 'S', 'GK']);
    expect(replayCourt(g, record).ok).toBe(true);
    record.changes.pop();
    delete record.lineupReview;
    expect(replayCourt(g, record).ok).toBe(false);
    const walsh = {
      squadId: 8120,
      playerId: 80440,
      startingPositionCode: '-',
      minutesPlayed: 5,
      currentPositionCode: 'GK',
    };
    reviewNZLineup(g, record, [{ ...walsh, currentPositionCode: 'GD' }]);
    expect(record.lineupReview).toBeUndefined();
    record.changes.push([4, 608, 8120, 80440, 'S', 'GK']);
    reviewNZLineup(g, record, [walsh]);
    expect(record.lineupReview).toBeUndefined();
    expect(record.changes.at(-1)?.[1]).toBe(608);
  });
  it('shows one shared athlete on both rosters without counting non-playing reserves', () => {
    const members = data.players.filter((p) => p.edition === nz.id);
    expect(members).toHaveLength(83);
    const both = members.filter((p) => p.providerId === 1042635);
    expect(both).toHaveLength(1);
    expect(planQuestion('Who did Skylah Tainui-Takerei play for?', data, nz)).toMatchObject({
      type: 'games',
      title: 'Central Pulse · Southern Steel',
    });
    expect(memberOf(both[0], 'squad-803')).toBe(true);
    expect(memberOf(both[0], 'squad-808')).toBe(true);
    const rows = buildRows(data, [nz.id], lines, 'player').filter((r) => r.id === both[0].id);
    expect(rows.filter((r) => r.team === 'squad-803')).toHaveLength(2);
    expect(rows.filter((r) => r.team === 'squad-808')).toHaveLength(3);
  });
});

describe('Netball Super League fixtures', () => {
  const games = data.matches.filter((g) => g.edition === uk.id);
  it('has eight clubs, unique stable match IDs and seven home and away dates per side', () => {
    expect(games).toHaveLength(56);
    expect(new Set(games.map((g) => g.id)).size).toBe(56);
    expect(games.every((g) => !g.game && g.hs === null && g.aws === null && !isResult(g))).toBe(true);
    const clubs = data.entries.filter((x) => x.edition === uk.id);
    expect(clubs).toHaveLength(8);
    for (const { team } of clubs) {
      expect(games.filter((g) => g.home === team)).toHaveLength(7);
      expect(games.filter((g) => g.away === team)).toHaveLength(7);
    }
    expect(calculateStandings(data, uk)).toEqual([]);
    expect(attachSuperLeague(structuredClone(data), ukDraw as UKGame[]).matches).toHaveLength(
      data.matches.length,
    );
  });
  it('renders the same venue labels through the UK clock change and preserves half-hour offsets', () => {
    const opener = games.find((g) => g.id === 'nsl-2027-aot-lbl')!;
    expect(venueZoneLabel(opener, uk)).toBe('GMT');
    expect(venueZoneLabel({ ...opener, start: '2027-03-28T00:59:00Z' }, uk)).toBe('GMT');
    expect(venueZoneLabel({ ...opener, start: '2027-03-28T01:00:00Z' }, uk)).toBe('BST');
    const adelaide = data.matches.find((g) => g.edition === au.id && g.venue.includes('Adelaide'))!;
    expect(venueZoneLabel(adelaide, au)).toBe('GMT+9:30');
  });
  it('uses GMT and BST and leaves all four disputed fixtures out of calendars', () => {
    expect(
      games
        .filter((g) => !canSchedule(g))
        .map((g) => g.id)
        .sort(),
    ).toEqual(['nsl-2027-aot-nfo', 'nsl-2027-bir-aot', 'nsl-2027-cdr-lbl', 'nsl-2027-cdr-lma']);
    expect(eventCalendar(data, games.find((g) => g.id === 'nsl-2027-aot-lbl')!)).toContain(
      'DTSTART:20270305T190000Z',
    );
    const game = games.find((g) => g.id === 'nsl-2027-aot-lpu')!;
    expect(game.venue).toBe('National Cycling Centre');
    expect(eventCalendar(data, game)).toContain('DTSTART:20270515T160000Z');
    expect(games.find((g) => g.id === 'nsl-2027-cdr-lpu')?.venue).toBe('Utilita Arena Cardiff');
  });
});

describe('HCF Super Netball 2027', () => {
  const pack = publications.find((p) => p.feeds[0] === 13243)!;
  const tied: ProviderMatch = { ...pack.games[0], hs: 57, aws: 57, period: 4, status: 'COMPLETED' };
  const review = {
    homeId: tied.home,
    awayId: tied.away,
    tiedAt: 57,
    home: 4,
    away: 5,
    homePoints: 1,
    awayPoints: 3,
    source: 'https://example.com/test-result',
  };
  const one = attachReports(empty(), [{ ...pack, games: [tied] }]);
  const match = one.matches[0];
  it('keeps historic names and links, corrects three exact venues and respects rescheduling', () => {
    expect(au.name).toBe('HCF Super Netball');
    expect(ssn.name).toBe('Suncorp Super Netball');
    expect(ssn.series).toBe(au.series);
    expect(pack.games).toHaveLength(56);
    const game = pack.games.find((g) => g.id === 132430301)!;
    expect(australianVenue(game)).toBe('Quaycentre');
    expect(australianVenue({ ...game, venue: 'Another venue' })).toBe('Another venue');
    expect(australianVenue({ ...game, start: '2027-04-25T05:00:00Z' })).toBe(game.venue);
    expect(
      [132430601, 132430704, 132430903].map((id) => data.matches.find((g) => g.game === id)?.venue),
    ).toEqual(['To Be Confirmed', 'WIN Entertainment Centre', 'UniSC Arena']);
  });
  it('does not award a draw or report stats before the decider is confirmed', () => {
    expect(match.shootout).toBe('pending');
    expect(isResult(match)).toBe(false);
    expect(match.verified).toBeFalsy();
    expect(one.standings).toEqual([]);
    expect(resolveShootout(tied, { ...review, homeId: 99 })).toBe('pending');
    expect(resolveShootout(tied, { ...review, tiedAt: 58 })).toBe('pending');
    expect(resolveShootout(tied, { ...review, away: 4 })).toBe('pending');
    expect(resolveShootout({ ...tied, status: 'LIVE' })).toBeUndefined();
    expect(resolveShootout({ ...tied, period: 5, hs: 59 })).toBe('pending');
    expect(resolveShootout({ ...tied, final: 'GRAND' })).toBeUndefined();
    expect(resolveShootout({ ...tied, feed: 12949 })).toBeUndefined();
  });
  it('keeps a reviewed shootout separate from goals and applies its supplied points', () => {
    const result: Fixture = { ...match, quality: 'OFFICIAL_FINAL', shootout: resolveShootout(tied, review) };
    const d = { ...one, matches: [result] };
    expect(winnerOf(result)).toBe(result.away);
    expect(shootoutLabel(result)).toBe('Shootout 4–5');
    expect(calculateStandings(d, au).map((s) => [s.team, s.points, s.wins, s.draws, s.gf, s.ga])).toEqual([
      [result.away, 3, 1, 0, 57, 57],
      [result.home, 1, 0, 0, 57, 57],
    ]);
    expect(teamRatings(d, au).map((entry) => [entry.wins, entry.losses, entry.draws])).toEqual([
      [1, 0, 0],
      [0, 1, 0],
    ]);
    const rows = buildRows(d, [au.id], [], 'team');
    expect(rows.find((r) => r.team === result.away)?.outcome).toBe('W');
    expect(rows.find((r) => r.team === result.home)?.outcome).toBe('L');
  });
});

describe('Discovering a competition from another league', () => {
  it('groups the same fixture into the correct day and week in London and Auckland', () => {
    const london = leagueWeeks(data, 'Europe/London');
    const nzWeeks = leagueWeeks(data, 'Pacific/Auckland');
    const dates = (w: typeof london, id: string) =>
      w.list.flatMap((week) =>
        [...week.days]
          .filter(([, rows]) => rows.some(({ fixture }) => fixture.id === id))
          .map(([day]) => [week.monday, day]),
      );
    expect(dates(london, 'nsl-2027-nfo-lbl')).toEqual([['2027-04-05', '2027-04-11']]);
    expect(dates(nzWeeks, 'nsl-2027-nfo-lbl')).toEqual([['2027-04-12', '2027-04-12']]);
    expect(dates(nzWeeks, 'nsl-2027-aot-lbl')).toEqual([['2027-03-01', '2027-03-06']]);
    const ukOnly = leagueWeeks(data, 'Europe/London', uk.series);
    expect(ukOnly.list.flatMap((week) => [...week.days.values()].flat())).toHaveLength(56);
  });
  it('leads with one edition per country and keeps the team search in its own competition', () => {
    expect(featuredLeagues(data.editions)).toEqual([au, nz, uk]);
    const result = directorySearch(data, 'london pulse', ssn).teams[0];
    expect(route(data, new URL(result.href, 'https://www.centrepass.io')).edition.id).toBe(uk.id);
    expect(directorySearch(data, 'NSL', ssn).editions[0]?.id).toBe(uk.id);
  });
  it('distinguishes Jamie-Lee Price from the Leeds club code across competitions', () => {
    for (const name of ['Jamie-Lee Price', 'Jamie Lee Price', 'Jamie-Lee']) {
      expect(planQuestion(name + ' CentrePass Impact in SSN 2026', data, uk)).toMatchObject({
        type: 'help',
        message: expect.stringContaining('every regulation second in 13 verified SSN 2026'),
      });
    }
    expect(planQuestion('Mavericks Jamie-Lee Price Impact 2026', data, ssn)).toMatchObject({
      message: expect.stringContaining('every regulation second'),
    });
    expect(planQuestion('Jamie-Lee Price CentrePass Performance in 2026', data, ssn)).toMatchObject({
      type: 'rating-plan',
      edition: { id: ssn.id },
      people: [data.players.find((p) => p.edition === ssn.id && p.providerId === 80701)!.id],
    });
    expect(planQuestion('Jamie-Lee Price LEE Impact in SSN 2026', data, ssn)).toMatchObject({
      message: expect.stringContaining('51 Super Netball games'),
    });
  });
  it('resolves every verified SSN clock by full name with the other leagues present', () => {
    for (const season of [2025, 2026] as const) {
      const edition = data.editions.find((e) => e.series === ssn.series && e.season === season)!;
      const roster = data.players.filter((p) => p.edition === edition.id);
      for (const [id, { off }] of Object.entries(clocks[season].players)) {
        const person = roster.find((p) => p.providerId === Number(id))!;
        const q = person.name + ' Impact in SSN ' + season;
        const answer = planQuestion(q, data, ssn);
        const time = Math.floor(off / 60) + ':' + String(off % 60).padStart(2, '0');
        expect(answer, q).toMatchObject({
          type: 'help',
          message: expect.stringContaining(
            person.name + (off ? ' was off court for ' + time + ' ' : ' played every regulation second'),
          ),
        });
      }
    }
  });
  it.each([
    ['Who won ANZ Premiership 2026?', ssn, 'Northern Mystics won', nz.id],
    ['Who won the elimination final?', nz, 'Southern Steel won', nz.id],
    ['NZ premiership standings', ssn, 'Standings', nz.id],
    ['UK Netball Super League fixtures', ssn, 'AO Thunder v Loughborough Lightning', uk.id],
    ['UK Super League fixtures', ssn, 'AO Thunder v Loughborough Lightning', uk.id],
    ['2027 Australian Super Netball fixtures', nz, 'Melbourne Vixens v Melbourne Mavericks', au.id],
    ['Australian league fixtures', uk, 'Melbourne Vixens v Melbourne Mavericks', au.id],
    ['How many rounds in the UK league?', nz, '14 regular-season rounds', uk.id],
    ['ANZ Premiership 2026 finals', au, 'Northern Mystics 56–46 Southern Steel', nz.id],
    ['How many matches are in the NSL?', ssn, '56 regular-season matches', uk.id],
    ['HCF Super Netball round 1', ssn, 'Melbourne Vixens v Melbourne Mavericks', au.id],
    ['Pulse results', nz, 'Central Pulse', nz.id],
    ['Pulse fixtures', uk, 'London Pulse', uk.id],
    ['LEE fixtures', uk, 'Leeds Rhinos', uk.id],
    ['NSL Mavericks fixtures', ssn, 'London Mavericks', uk.id],
    ['Mavericks fixtures', ssn, 'Melbourne Mavericks', au.id],
    ['Lightning fixtures', uk, 'Loughborough Lightning', uk.id],
    ['Lightning fixtures', au, 'Sunshine Coast Lightning', au.id],
  ] as const)('answers %s in context', (question, active, title, id) => {
    expect(planQuestion(question, data, active)).toMatchObject({
      type: 'games',
      editionIds: [id],
      title: expect.stringContaining(title),
    });
  });
  it.each([
    ['NZ league', nz],
    ['UK leagues', uk],
    ['Australian leagues', au],
    ['SSN 2026', ssn],
  ] as const)('finds %s via both search inputs', (q, edition) => {
    expect(directorySearch(data, q, ssn).editions[0].id).toBe(edition.id);
    expect(planQuestion(q, data, ssn)).toMatchObject({
      type: 'games',
      leagues: true,
      editionIds: [edition.id],
    });
  });
  it('shows all three major leagues and retains the existing Australian archive', () => {
    expect(planQuestion('All leagues', data, ssn)).toMatchObject({
      type: 'games',
      leagues: true,
      editionIds: [au.id, nz.id, uk.id],
    });
    expect(directorySearch(data, 'SSN', nz).editions.map((r) => r.id)).toContain(ssn.id);
    expect(planQuestion('ANZ Premiership 2026 finals', data, ssn)).toMatchObject({
      matchIds: ['cd-130230201', 'cd-130230101'],
    });
  });
  it('keeps unannounced seasons and unsupplied stats out of answers', () => {
    expect(planQuestion('When is the next NZ league match?', data, uk)).toMatchObject({
      type: 'help',
      code: 'coverage',
      title: expect.stringContaining('2027 Netball Premiership'),
      message: expect.stringContaining('May to July'),
    });
    expect(planQuestion('ANZ Premiership 2027 fixtures', data, ssn)).toMatchObject({
      type: 'help',
      code: 'coverage',
    });
    expect(planQuestion('Most Net Points', data, nz)).toMatchObject({ type: 'help', code: 'coverage' });
    expect(planQuestion('Most goals in ANZ Premiership 2026', data, ssn)).toMatchObject({
      type: 'plan',
      editionIds: [nz.id],
      metrics: ['goals'],
    });
  });
});
