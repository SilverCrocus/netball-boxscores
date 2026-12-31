// @vitest-environment node
import { describe, expect, it } from 'vitest';
import archive from '../../data/results/nsl-2026.json';
import footage from '../../data/results/nsl-2026-video.json';
import draw from '../../data/results/nsl-2027.json';
import { reconcileUKArchive } from '../../scripts/edge/uk-reconcile';
import { isResult, memberOf, unpack, type Directory } from '../lib/sport/data';
import { buildRows, total } from '../lib/sport/metrics';
import { leagueRanking, leagueTotals, leagueValue, nslMetrics, reportedValues } from '../lib/sport/nsl';
import { answerQuestion, planQuestion } from '../lib/sport/questions';
import { directorySearch, playerUrl, route } from '../lib/sport/routes';
import { calculateStandings, champion } from '../lib/sport/standings';
import { attachSuperLeague, clubs, type UKGame } from './super-league';
import { attachUKArchive, ukLines, ukReport, type Game, type Participant } from './uk-archive';

function load() {
  const d: Directory = { matches: [], editions: [], entries: [], standings: [], players: [], teams: [] };
  attachSuperLeague(d, draw as UKGame[], Date.UTC(2026, 11, 28));
  return attachUKArchive(d);
}
const d = load();
const e = d.editions.find((e) => e.id === 'nsl-2026')!;
const future = d.editions.find((e) => e.id === 'nsl-2027')!;
const games = d.matches.filter((m) => m.edition === e.id);
const rounds = games.filter((m) => !m.final);
const lines = games.flatMap(ukLines);
const players = d.players.filter((p) => p.edition === e.id);
const player = (slug: string) => players.find((p) => p.nsl?.slug === slug)!;
const code = (id: string) => d.teams.find((t) => t.id === id)!.abbreviation;

describe('2026 Netball Super League archive', () => {
  it('is idempotent, shares only the eight UK clubs and keeps dated match URLs distinct', () => {
    const again = attachUKArchive(load());
    expect(again.editions).toHaveLength(2);
    expect(again.teams).toHaveLength(8);
    expect(again.entries).toHaveLength(16);
    expect(again.players).toHaveLength(97);
    expect(again.matches).toHaveLength(116);
    expect(new Set(again.matches.map((m) => m.id)).size).toBe(116);
    expect(new Set(games.map((m) => m.source)).size).toBe(60);
    expect(rounds).toHaveLength(56);
    expect(new Set(rounds.map((m) => m.home + '|' + m.away)).size).toBe(56);
    for (let r = 1; r <= 14; r++) {
      const set = rounds.filter((g) => g.round === r).flatMap((m) => [code(m.home!), code(m.away!)]);
      expect(set.sort()).toEqual(Object.keys(clubs).sort());
    }
    expect(games.find((g) => g.id === 'nsl-2026-lee-lbl')).toMatchObject({ hs: 43, aws: 70 });
    expect(games.find((g) => g.id === 'nsl-2026-lee-nfo')).toMatchObject({
      start: '2026-04-24T18:00:00.000Z',
      venue: 'Canon Medical Arena',
    });
    expect(games.filter((g) => g.extraTime).map((g) => g.id)).toEqual([
      'nsl-2026-lpu-cdr',
      'nsl-2026-lpu-lbl',
      'nsl-2026-lpu-nfo',
    ]);
    expect(calculateStandings(again, future)).toEqual([]);
    expect(directorySearch(d, 'UK league 2026', future).editions[0].id).toBe(e.id);
    expect(directorySearch(d, 'UK league', future).editions[0].id).toBe(future.id);
  });

  it('recomputes the entire NSL ladder and excludes four finals and both rematches', () => {
    const table = calculateStandings(d, e);
    expect(
      table.map((s) => [
        code(s.team),
        s.played,
        s.wins,
        s.losses,
        s.gf,
        s.ga,
        s.gf - s.ga,
        s.bonus,
        s.points,
      ]),
    ).toEqual(archive.ladder);
    expect(table).toEqual(d.standings);
    expect(champion(d, e)).toBe('nsl-ao-thunder');
    expect(games.filter((g) => g.final).map((g) => [g.final, g.hs, g.aws])).toEqual([
      ['GRAND', 54, 51],
      ['PRELIM', 60, 56],
      ['SEMI', 60, 56],
      ['SEMI', 77, 57],
    ]);
  });

  it('checks each team score, every published leader and the official report links', () => {
    let singles = 0,
      rebounds = 0,
      points = 0;
    for (const m of games) {
      expect(isResult(m)).toBe(true);
      expect(m.caps.PLAYER_BOX_SCORE).toBe('PARTIAL');
      expect(m.source).toMatch(/^https:\/\/www\.netballsl\.com\/fixtures\/[a-z0-9-]+\/$/);
      expect(new Date(m.start).toISOString()).toBe(m.start);
      const report = ukReport(d, m);
      expect(report.lines).toHaveLength(2);
      expect(report).toMatchObject({ flow: null, events: null });
      expect(new Set(report.nslPlayers!.map((l) => l.player)).size).toBe(report.nslPlayers!.length);
      for (const row of report.lines!.map(unpack)) {
        expect(row.player).toBeNull();
        expect(row.points).toBe(row.team === m.home ? m.hs : m.aws);
        expect(row.points).toBe(row.goals! + row.twos!);
        expect(row.attempts).toBe(row.goals! + row.misses!);
        expect(row.twoAttempts!).toBeGreaterThanOrEqual(row.twos!);
        expect(row.assists).toBeNull();
        points += row.points!;
        const people = report.nslPlayers!.filter((l) => l.team === row.team);
        expect(people.reduce((n, l) => n + (l.singles ?? 0), 0)).toBeLessThanOrEqual(row.goals! - row.twos!);
        expect(people.reduce((n, l) => n + (l.rebounds ?? 0), 0)).toBeLessThanOrEqual(row.rebounds!);
      }
      for (const leader of report.nslPlayers!) {
        expect([m.home, m.away]).toContain(leader.team);
        expect(
          memberOf(
            players.find((p) => p.id === leader.player)!,
            leader.team,
          ),
        ).toBe(true);
        if (leader.singles !== null) singles++;
        if (leader.rebounds !== null) rebounds++;
      }
    }
    expect([points, singles, rebounds]).toEqual([7225, 296, 248]);
    expect(buildRows(d, [e.id], lines, 'player')).toEqual([]);
    const teams = buildRows(d, [e.id], lines, 'team');
    expect(teams).toHaveLength(120);
    expect(total(teams, 'twos')).toBe(1096);
    expect(total(teams, 'singles')).toBe(5033);
    expect(total(teams, 'rebounds')).toBe(685);
  });

  it('links secondary sources without mistaking a substitute for a starter or an appearance', () => {
    let awards = 0,
      selection = 0,
      records = 0,
      full = 0,
      partial = 0,
      fields = 0;
    const metrics = ['twos', 'feeds', 'receives', 'gains', 'intercepts', 'deflections', 'pickups'] as const;
    for (const m of games) {
      const { nslPlayers: rows, starters, quarters, intervals, sources, lines, nslVideos } = ukReport(d, m);
      records += rows!.length;
      if (rows!.some((r) => r.details) || intervals || quarters)
        expect(
          sources?.length || nslVideos?.some((v) => v.figures?.length || v.shots || v.checks?.length),
        ).toBeTruthy();
      for (const source of sources ?? [])
        expect(source).toMatch(
          /^https:\/\/(netball\.sport|www\.lboro\.ac\.uk|netball\.therhinos\.co\.uk|londonmavericks\.co\.uk|centrepassmedia\.com|www\.netballjunkie\.com|www\.netballsl\.com|www\.guardian\.co\.tt|www\.premierleague\.com|www\.thundernetball\.co\.uk|netball\.teambath\.com|sportsgazette\.co\.uk|sportin\.wales|podscan\.fm)\//,
        );
      if (m.final || starters) {
        expect(m.caps.LINEUPS).toBe('PARTIAL');
        expect(starters).toHaveLength(14);
        expect(rows).toHaveLength(20);
        for (const side of [m.home, m.away]) {
          const people = rows!.filter((r) => r.team === side);
          expect(people.map((r) => r.details!.selection)).toEqual([
            'GK',
            'GD',
            'WD',
            'C',
            'WA',
            'GA',
            'GS',
            'Bench',
            'Bench',
            'Bench',
          ]);
          expect(starters!.filter(([id]) => id === side).map(([, id]) => id)).toEqual(
            people.slice(0, 7).map((r) => r.player),
          );
        }
      } else expect(m.caps.LINEUPS).toBeUndefined();
      if (quarters) {
        full++;
        expect(m.caps.PERIOD_SCORES).toBe('AVAILABLE');
        expect(quarters.map((q) => q[0])).toEqual([1, 2, 3, 4]);
        expect(quarters.every(([, h, a]) => h > 0 && a > 0)).toBe(true);
        expect(quarters.reduce((n, [, h]) => n + h, 0)).toBe(m.hs);
        expect(quarters.reduce((n, [, , a]) => n + a, 0)).toBe(m.aws);
      }
      if (intervals) {
        partial++;
        expect(quarters).toBeNull();
        expect(m.caps.PERIOD_SCORES).toBe('PARTIAL');
        expect(intervals.length).toBeLessThan(3);
        intervals.forEach(([q, h, a], i) => {
          const [n, x, y] = intervals[i - 1] ?? [0, 0, 0];
          expect(
            q > n &&
              (q < 4 || (q === 4 && m.extraTime && h === a)) &&
              h > x &&
              a > y &&
              h < m.hs! &&
              a < m.aws!,
          ).toBe(true);
        });
      }
      for (const row of lines!.map(unpack)) {
        const people = rows!.filter((p) => p.team === row.team);
        for (const k of metrics)
          expect(people.reduce((n, r) => n + (r.details?.[k] ?? 0), 0)).toBeLessThanOrEqual(row[k]!);
        let missedOnes = 0,
          missedTwos = 0,
          unclassifiedMisses = 0;
        for (const p of people) {
          const info = p.details;
          if (info?.selection) selection++;
          if (info?.playerOfMatch) awards++;
          if (info?.attempts !== undefined) {
            expect(p.singles).not.toBeNull();
            expect(info.twos).toBeDefined();
            expect(info.oneAttempts ?? info.twoAttempts ?? info.twoMisses).toBeUndefined();
            const misses = info.attempts - p.singles! - info.twos!;
            expect(misses).toBeGreaterThanOrEqual(0);
            unclassifiedMisses += misses;
          }
          if (info?.oneAttempts !== undefined) {
            expect(p.singles).not.toBeNull();
            expect(info.oneAttempts).toBeGreaterThanOrEqual(p.singles!);
            missedOnes += info.oneAttempts - p.singles!;
          }
          if (info?.twoAttempts !== undefined) {
            expect(info.twos).toBeDefined();
            expect(info.twoAttempts).toBeGreaterThanOrEqual(info.twos!);
            if (info.twoMisses != null) {
              expect(info.calculated).toContain('twoAttempts');
              expect(info.twoMisses).toBe(info.twoAttempts - info.twos!);
            }
            missedTwos += info.twoAttempts - info.twos!;
          } else missedTwos += info?.twoMisses ?? 0;
          for (const figure of Object.values(info ?? {}))
            if (typeof figure === 'number') {
              expect(Number.isSafeInteger(figure) && figure >= 0).toBe(true);
              fields++;
            }
        }
        expect(missedOnes).toBeLessThanOrEqual(row.misses! - row.twoAttempts! + row.twos!);
        expect(missedTwos).toBeLessThanOrEqual(row.twoAttempts! - row.twos!);
        expect(missedOnes + missedTwos + unclassifiedMisses).toBeLessThanOrEqual(row.misses!);
      }
    }
    expect([records, awards, selection, full, partial, fields]).toEqual([594, 48, 160, 30, 14, 363]);
    const finn = player('cerys-finn');
    expect(finn.nsl?.reports.filter(([, side]) => code(side) === 'AOT')).toEqual([
      ['nsl-2026-major-final', 'nsl-ao-thunder', null, null, { selection: 'Bench' }],
      ['nsl-2026-grand-final', 'nsl-ao-thunder', null, null, { selection: 'Bench' }],
    ]);
    expect(leagueTotals(finn, 'nsl-ao-thunder')).toEqual([]);
    expect(leagueValue(leagueTotals(finn), 'games')).toBe(6);
  });

  it('ties broadcast figures and shot counts to the right match, player and video', () => {
    const seen = new Set<string>();
    const replays = new Map<string, number>();
    const references: [string, number][] = [];
    const highlights = new Set<string>();
    const reviewed = new Set<string>();
    const timed = new Set<string>();
    for (const m of games) {
      const { nslPlayers, nslVideos, starters, quarters } = ukReport(d, m);
      if (!nslVideos) continue;
      seen.add(m.source!.split('/').at(-2)!);
      const line = (slug: string) => nslPlayers!.find((r) => r.player === player(slug).id)!;
      expect(new Set(nslVideos.map((v) => v.id)).size).toEqual(nslVideos.length);
      for (const video of nslVideos) {
        expect(video.id).toMatch(/^[a-zA-Z0-9_-]{11}$/);
        if (video.title) {
          expect(video.title).toMatch(/^(NSL · Match highlights|Sky Sports · Off the Court)$/);
          expect(video.fromRound ?? video.shots ?? video.sheets).toBeUndefined();
          if (video.title.startsWith('NSL')) {
            expect(m.round).toBeLessThanOrEqual(3);
            highlights.add(video.id);
          }
        } else if (video.fromRound) references.push([video.id, video.fromRound]);
        else {
          expect(replays.has(video.id)).toBe(false);
          replays.set(video.id, m.round!);
          if (video.shots) {
            reviewed.add(video.id);
            expect(
              nslPlayers!.reduce((v, row) => v + (row.singles ?? 0) + 2 * (row.details?.twos ?? 0), 0),
            ).toBe(m.hs! + m.aws!);
          }
        }
        if (video.sheets) {
          expect(video.sheets).toHaveLength(2);
          expect(starters).toHaveLength(14);
        }
        if (video.breaks) {
          expect(video.breaks).toHaveLength(3);
          expect(quarters).toHaveLength(4);
        }
        const times = [...(video.sheets ?? []), ...(video.breaks ?? [])];
        for (const { at, player: slug, stats } of video.figures ?? []) {
          expect(line(slug).details).toMatchObject(stats);
          times.push(at);
        }
        for (const check of video.checks ?? []) times.push(check.at);
        const shots = new Set<number>();
        for (const [slug, marks] of Object.entries(video.shots ?? {})) {
          const row = line(slug);
          if (marks.singles) expect(row.singles).toBe(marks.singles.length);
          if (marks.twos) expect(row.details?.twos).toBe(marks.twos.length);
          if (marks.twoMisses)
            expect(row.details!.twoAttempts! - row.details!.twos!).toBe(marks.twoMisses.length);
          for (const series of Object.values(marks)) {
            expect(series).toEqual([...series].sort((a, b) => a - b));
            for (const t of series) {
              expect(shots.has(t)).toBe(false);
              shots.add(t);
              times.push(t);
            }
          }
        }
        if (times.length) timed.add(m.id);
        if (video.fromRound || video.title?.startsWith('Sky') || video.shots)
          expect(times.length).toBeGreaterThan(0);
        expect(times.every((t) => Number.isSafeInteger(t) && t > 0 && t < 3 * 3600)).toBe(true);
      }
    }
    expect([...seen].sort()).toEqual(Object.keys(footage).sort());
    expect(seen.size).toBe(50);
    expect(replays.size).toBe(46);
    expect(highlights.size).toBe(12);
    expect(reviewed.size).toBe(6);
    expect(timed.size).toBe(22);
    for (const [id, round] of references) expect(replays.get(id)).toBe(round);
    const game = (id: string) =>
      ukReport(
        d,
        games.find((m) => m.id === 'nsl-2026-' + id)!,
      );
    expect(game('bir-lma').quarters).toEqual([
      [1, 11, 20],
      [2, 12, 15],
      [3, 10, 15],
      [4, 16, 26],
    ]);
    expect(game('lma-lpu').nslVideos![0].note).toContain('Egbaran');
    expect(game('lma-lpu').nslVideos![0].shots!['sophie-egbaran'].twos).toHaveLength(5);
  });

  it('reproduces each calculated field and leaves incomplete scores and attempts unknown', () => {
    const raw = archive as unknown as { games: Game[]; players: Participant[] };
    const snapshot = structuredClone(raw);
    const rows = snapshot.games.flatMap((g) => g.players);
    expect(rows.flatMap((r) => r[4]?.calculated ?? [])).toHaveLength(130);
    const kelly = snapshot.games
      .find((g) => g.report === 'london-pulse-v-nottingham-forest-netball-2026')!
      .players.find((r) => r[0] === 'sophie-kelly')!;
    expect(kelly[2]).toBe(2);
    expect(kelly[4]).toMatchObject({ twos: 8, calculated: ['singles'] });
    kelly[2] = 999;
    expect(reconcileUKArchive(snapshot)).toEqual(raw.games);
    expect(kelly[2]).toBe(999);
    const match = (slug: string, game: string) => {
      const [, , one, reb, details] = player(slug).nsl!.reports.find(([id]) => id === 'nsl-2026-' + game)!;
      return reportedValues(one, reb, details);
    };
    expect(match('olivia-tchine', 'lpu-nfo')).toMatchObject({ singles: 46, twos: 0, points: 46 });
    expect(match('niamh-mccall', 'cdr-lpu')).toMatchObject({ singles: 15, twos: 6, points: 27 });
    expect(match('niamh-mccall', 'cdr-aot')).toMatchObject({ singles: 16, twos: 9, points: 34 });
    expect(match('phillipa-paige-yarranton', 'cdr-lbl')).toMatchObject({ singles: 5, twos: 1, points: 7 });
    expect(match('phillipa-paige-yarranton', 'cdr-lpu')).toMatchObject({ singles: 0, twos: 1, points: 2 });
    expect(match('georgia-rowe', 'cdr-lma')).toMatchObject({ singles: 32, twos: 1, points: 34 });
    expect(match('niamh-mccall', 'nfo-cdr')).toMatchObject({
      singles: 16,
      twos: 11,
      twoAttempts: 14,
      points: 38,
    });
    expect(match('ella-clark', 'lee-lbl')).toMatchObject({ singles: 8, oneAccuracy: (8 / 9) * 100 });
    expect(match('jayda-pechova', 'nfo-bir')).toMatchObject({ rebounds: 2 });
    expect(match('zara-everitt', 'grand-final')).toMatchObject({ gains: 4, deflections: 5 });
    expect(match('olivia-tchine', 'grand-final')).toMatchObject({
      singles: 35,
      twos: 0,
      points: 35,
      attempts: null,
    });
    expect(match('sophie-kelly', 'grand-final')).toMatchObject({ singles: 8, twos: 4, points: 16 });
    expect(match('sophie-fawns', 'grand-final')).toMatchObject({
      singles: 8,
      twos: 5,
      points: 18,
      attempts: 18,
      goals: 13,
      misses: 5,
      oneAccuracy: 80,
      twoAccuracy: 62.5,
    });
    expect(match('eleanor-cardwell', 'grand-final')).toMatchObject({ singles: 20, points: null });
    expect(match('sophie-kelly', 'prelim-final')).toMatchObject({
      singles: 22,
      twos: 3,
      goals: 25,
      points: 28,
      attempts: 27,
      misses: 2,
      oneAccuracy: null,
      twoAccuracy: null,
    });
    expect(match('samantha-wallace-joseph', 'minor-final')).toMatchObject({
      singles: 38,
      twos: 11,
      twoAttempts: 15,
      goals: 49,
      points: 60,
      attempts: 53,
      misses: 4,
      oneAccuracy: 100,
    });
    expect(match('anya-williams', 'minor-final')).toMatchObject({
      singles: 5,
      twos: 3,
      points: 11,
      attempts: null,
      misses: null,
      accuracy: null,
    });
    const complete: string[] = [];
    let attributed = 0;
    for (const game of games) {
      const people = ukReport(d, game).nslPlayers!;
      const points = people.reduce((n, r) => n + (r.singles ?? 0) + 2 * (r.details?.twos ?? 0), 0);
      attributed += points;
      if (points === game.hs! + game.aws!) complete.push(game.id);
    }
    expect(attributed).toBe(6131);
    expect(complete.sort()).toEqual([
      'nsl-2026-bir-cdr',
      'nsl-2026-bir-lbl',
      'nsl-2026-bir-lma',
      'nsl-2026-cdr-aot',
      'nsl-2026-lbl-lpu',
      'nsl-2026-lee-aot',
      'nsl-2026-lma-lpu',
      'nsl-2026-minor-final',
    ]);
  });

  it('keeps every registration and leader scoped to its team and season', () => {
    const stints = players.flatMap((p) => leagueTotals(p));
    expect(stints.length).toBe(90);
    expect(total(stints, 'games')).toBe(1005);
    expect(total(stints, 'twos')).toBe(1002);
    expect(total(stints, 'feeds')).toBe(7367);
    expect(
      players
        .filter((p) => !p.nsl!.totals.length)
        .map((p) => p.name)
        .sort(),
    ).toEqual([
      'Anna Fairclough',
      'Faith Evbenaye',
      'Hannah Gibson',
      'Jo Noel',
      'Lily Smith',
      'Millie Carter',
      'Sarie Watkins',
      'Sasha Howard',
      'Zoe Matthewman',
    ]);
    expect(new Set(players.map((p) => p.id)).size).toBe(97);
    for (const p of players) {
      expect(route(d, new URL(playerUrl(p), 'https://www.centrepass.io')).player).toEqual(p);
      for (const [id, count, ...stats] of p.nsl!.totals) {
        expect(memberOf(p, id)).toBe(true);
        expect(stats.length).toBe(13);
        expect(stats.every((x) => x === null || (Number.isSafeInteger(x) && x >= 0))).toBe(true);
        expect(count).toBeGreaterThan(0);
        expect(count).toBeLessThanOrEqual(14);
        const credited = p.nsl!.reports.filter(
          ([game, team]) => team === id && rounds.some((m) => m.id === game),
        );
        const played = credited.filter(
          ([, , singles, rebounds, detail]) =>
            singles || rebounds || Object.values(detail ?? {}).some((n) => typeof n === 'number' && n > 0),
        );
        expect(played.length).toBeLessThanOrEqual(count);
        expect(credited.reduce((s, l) => s + (l[2] ?? 0), 0)).toBeLessThanOrEqual(stats[0]);
        expect(credited.reduce((s, l) => s + (l[3] ?? 0), 0)).toBeLessThanOrEqual(stats[6]);
        const map = {
          twos: 2,
          feeds: 4,
          receives: 5,
          intercepts: 8,
          deflections: 9,
          pickups: 10,
          gains: 11,
        } as const;
        for (const k of Object.keys(map) as (keyof typeof map)[]) {
          const observed = credited.reduce((sum, l) => sum + (l[4]?.[k] ?? 0), 0);
          expect(observed, p.name + ' ' + k).toBeLessThanOrEqual(stats[map[k]]);
        }
      }
    }
    const rows = leagueTotals(player('sophie-egbaran'));
    expect(leagueValue(rows, 'games')).toBe(6);
    expect(leagueValue(rows, 'accuracy')).toBeCloseTo(13000 / 156);
    expect(leagueValue(rows, 'points', true)).toBeCloseTo(140 / 6);
    expect(leagueValue(rows.slice(0, 1), 'goals')).toBe(43);
    expect(leagueValue(rows.slice(1), 'goals')).toBe(87);
    expect(leagueValue(leagueTotals(player('bethan-dyke')), 'penalties')).toBeNull();
    expect(leagueValue(leagueTotals(player('bethan-dyke')), 'feeds')).toBe(450);
    expect(leagueValue(leagueTotals(player('bethan-dyke')), 'accuracy')).toBeNull();
    expect(leagueRanking(players, 'goals')).toHaveLength(88);
    expect(leagueRanking(players, 'penalties')).toHaveLength(87);
    for (const metric of nslMetrics)
      expect(leagueRanking(players, metric).every((x) => Number.isFinite(x.result))).toBe(true);
  });
});

async function ask(q: string, active = e) {
  const plan = planQuestion(q, d, active);
  return plan.type === 'plan' ? answerQuestion(d, plan, async () => lines) : plan;
}
describe('NSL questions', () => {
  it('returns season figures without manufacturing match samples', async () => {
    expect(await ask('Most goals')).toMatchObject({ type: 'stats', regularTotals: true, count: 88 });
    expect(await ask('Liv Tchine stats')).toMatchObject({
      type: 'stats',
      groups: [
        {
          games: 12,
          score: 411,
          series: [],
          values: { goals: 411, twos: 43, points: 454, attempts: 486 },
        },
      ],
    });
    expect(await ask('How many games did Liv Tchine play?')).toMatchObject({ groups: [{ score: 12 }] });
    expect(await ask('How many goals did Sophie Egbaran score for Birmingham Panthers?')).toMatchObject({
      groups: [{ games: 2, score: 43 }],
    });
    expect(await ask('Most goals in the UK league', future)).toMatchObject({ editionIds: [e.id] });
    expect(await ask('UK league fixtures', e)).toMatchObject({ editionIds: [future.id] });
    expect(await ask('UK league results', future)).toMatchObject({ editionIds: [e.id] });
    expect(await ask('Who won the Netball Super League in 2026?', future)).toMatchObject({
      type: 'games',
      winner: 'nsl-ao-thunder',
    });
  });
  it('answers specific leader questions and declines unsupported player splits', async () => {
    const single = await ask('How many one-point goals did Liv Tchine score in the Grand Final?');
    expect(single).toMatchObject({
      type: 'stats',
      single: true,
      groups: [{ score: 35, series: [{ game: 'nsl-2026-grand-final' }] }],
    });
    expect(await ask('Liv Tchine points in the Grand Final')).toMatchObject({
      type: 'stats',
      groups: [{ score: 35 }],
      note: expect.stringMatching(/calculated/i),
    });
    expect(await ask('Liv Tchine stats in the Grand Final')).toMatchObject({
      type: 'stats',
      metrics: ['points', 'goals', 'singles', 'twos', 'rebounds'],
      groups: [{ values: { singles: 35, rebounds: 1, points: 35 } }],
    });
    expect(await ask('UK 2026 player stats', future)).toMatchObject({
      type: 'stats',
      count: 88,
      regularTotals: true,
    });
    expect(await ask('UK league table', future)).toMatchObject({ type: 'games', standings: true });
    expect(await ask('Liv Tchine points in round 10')).toMatchObject({
      type: 'stats',
      groups: [{ score: 52 }],
    });
    expect(await ask('How many intercepts did Funmi Fadoju have in round 7?')).toMatchObject({
      type: 'stats',
      groups: [{ score: 6 }],
    });
    expect(await ask('Sophie Kelly super shots in the preliminary final')).toMatchObject({
      type: 'stats',
      groups: [{ score: 3 }],
    });
    expect(await ask('Samantha Wallace-Joseph points in round 11')).toMatchObject({
      type: 'stats',
      groups: [{ score: 43 }],
    });
    expect(await ask('Sophie Kelly points in round 4')).toMatchObject({
      type: 'stats',
      groups: [{ score: 18 }],
      note: expect.stringMatching(/calculated/i),
    });
    const minor = await ask('Who scored the most points in the minor semi-final?');
    expect(minor).toMatchObject({ type: 'stats', count: 6 });
    if (minor.type === 'stats')
      expect(minor.groups[0]).toMatchObject({
        id: player('samantha-wallace-joseph').id,
        score: 60,
        series: [{ game: 'nsl-2026-minor-final' }],
      });
    expect(await ask('Most Super Shots in the minor semi-final')).toMatchObject({ type: 'stats', count: 4 });
    for (const q of [
      'Most points in the major semi-final',
      'Most goals in the semi-finals',
      'Most Super Shots in the Grand Final',
      'Most Super Shots in round 10',
      'Eleanor Cardwell points in the Grand Final',
      'Most intercepts in the Grand Final',
      'Tchine stats in the last five games',
      'Most assists',
      'Sarie Watkins stats',
      'Most goals in round 5',
      'Most goals in Q2',
    ])
      expect(await ask(q), q).toMatchObject({ type: 'help', code: 'coverage' });
  });
});
