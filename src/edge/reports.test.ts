// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { attachReports, publications, reportLines, timeline } from './reports';
import type { Directory } from '../lib/sport/data';
import { courtTimes, fields, isResult, unpack } from '../lib/sport/data';
import { eventCalendar, lineupAt } from '../lib/sport/game';
import type { ProviderSummary, ProviderTimeline } from '../lib/sport/provider';
import { type ShotIndex, shotsInWindow } from '../lib/sport/segments';

const blank = (): Directory => ({
  matches: [],
  editions: [],
  entries: [],
  teams: [],
  players: [],
  standings: [],
});
const read = <T>(id: string) => JSON.parse(readFileSync('public/_reports/' + id + '.json', 'utf8')) as T;
const league = publications.find((x) => x.linked && x.year === 2026)!;
const full = attachReports(
  blank(),
  publications.map((x) => ({ ...x, linked: false })),
);

describe('Released match data', () => {
  it('every final reconciles to the player report, periods and score flow including extra time', () => {
    const dates = new Set<string>();
    const errors: string[] = [];
    let extra = 0,
      finished = 0,
      verifiedCourts = 0;
    for (const e of full.editions) {
      const games = full.matches.filter((m) => m.edition === e.id).filter(isResult);
      if (!games.length) continue;
      const id = 's-' + e.provider![0];
      const summary = read<ProviderSummary>(id);
      const attempts = read<ShotIndex>(id + '-shots');
      const quarters = Array.from({ length: 6 }, (_, i) => read<ProviderSummary>(id + '-q' + (i + 1)));
      const rows = reportLines(full, e, summary);
      const sums = new Map<string, number>();
      for (const wire of rows) {
        const { game, player, team, points, twos } = unpack(wire);
        if (!e.doubles && twos !== null) errors.push(game + ' has doubles');
        if (player) sums.set(game + team, (sums.get(game + team) ?? 0) + (points ?? 0));
      }
      for (const match of games) {
        const data = read<ProviderTimeline>('m-' + match.game);
        const output = timeline(full, e, match, data);
        const check = (condition: unknown, which: string) => {
          if (!condition) errors.push(match.id + ' ' + which);
        };
        check(!dates.has(match.id), 'duplicate fixture');
        dates.add(match.id);
        finished++;
        check(JSON.stringify(data.shots) === JSON.stringify(attempts[match.game!]), 'clock index');
        check(JSON.stringify(data.lines) === JSON.stringify(summary[match.game!]), 'match summary');
        check(
          output.lines?.every(
            (wire) => wire.length === fields.length + 3 + (unpack(wire).plusMinus === null ? 0 : 7),
          ),
          'stat width',
        );
        check(
          output.periods?.flat().every((row) => unpack(row).plusMinus === null && !courtTimes(row)) === true,
          'no period extrapolation',
        );
        if (match.caps.PLUS_MINUS) {
          verifiedCourts++;
          for (const side of [match.home, match.away]) {
            const playing = output.lines!.filter(
              (row) => row[1] === side && row[2] && (unpack(row).minutes ?? 0) > 0,
            );
            const sign = side === match.home ? 1 : -1;
            // The Stars and Magic each conceded two more points than
            // they scored during a documented six-player spell.
            const vacant =
              match.game === 130220201 && side === match.away
                ? { bib: 4, seconds: 118 }
                : match.game === 130220202 && side === match.home
                  ? { bib: 5, seconds: 132 }
                  : undefined;
            check(
              playing.every((row) => courtTimes(row) && unpack(row).plusMinus !== null),
              'every appearance has time and a result',
            );
            check(
              playing.reduce((n, row) => n + unpack(row).plusMinus!, 0) ===
                sign * 7 * (match.hs - match.aws) + (vacant ? 2 : 0),
              'plus-minus conservation',
            );
            for (let i = 0; i < 7; i++) {
              check(
                playing.reduce((n, row) => n + courtTimes(row)![i], 0) ===
                  data.lengths.reduce((s, v) => s + v, 0) - (vacant?.bib === i ? vacant.seconds : 0),
                'bib time conservation',
              );
            }
          }
        } else
          check(
            output.lines!.every((row) => unpack(row).plusMinus === null && !courtTimes(row)),
            'withheld ambiguous score',
          );
        check(
          output.flow?.every(([, , , , , p, t]) => p && t),
          'scorer identity',
        );
        check(
          sums.get(match.id + match.home) === match.hs && sums.get(match.id + match.away) === match.aws,
          'individual scores',
        );
        check(output.quarters?.reduce((n, q) => n + q[1], 0) === match.hs, 'home points');
        check(output.quarters?.reduce((n, q) => n + q[2], 0) === match.aws, 'away points');
        const last = output.flow?.at(-1);
        check(last?.[2] === match.hs && last?.[3] === match.aws, 'end score');
        check(
          data.periods.every((rows, i) => JSON.stringify(rows) === JSON.stringify(quarters[i][match.game!])),
          'period summary',
        );
        if (data.periods.length === 6) extra++;
      }
    }
    expect(errors).toEqual([]);
    expect(verifiedCourts).toBeGreaterThanOrEqual(160);
    expect(extra).toBeGreaterThanOrEqual(2);
    expect(finished).toBeGreaterThanOrEqual(166);
  });
  it('uses scoreboard points for the grand final even when a team made fewer goals', () => {
    const game = full.matches.find((m) => m.game === 129500301)!;
    const e = full.editions.find((x) => x.id === game.edition)!;
    const report = timeline(full, e, game, read('m-' + game.game));
    expect(report.quarters).toEqual([
      [1, 11, 12],
      [2, 21, 8],
      [3, 13, 9],
      [4, 16, 11],
    ]);
    const team = report.lines!.map(unpack).find((r) => r.team === game.home && !r.player);
    expect(team).toMatchObject({ goals: 60, twos: 1, points: 61 });
    expect(report.starters).toBeUndefined();
  });
  it('uses actual starters and resolves substitutions without duplicating a position', () => {
    const match = full.matches.find((m) => m.game === 131790104)!;
    const e = full.editions.find((x) => x.id === match.edition)!;
    const report = timeline(full, e, match, read('m-' + match.game));
    expect(report.starters).toHaveLength(14);
    const side = lineupAt(report.starters!, report.events!, 4, 900);
    expect(new Set(side.map(([team, , pos]) => team + '/' + pos)).size).toBe(side.length);
    expect(new Set(side.map(([, person]) => person)).size).toBe(side.length);
    expect(side.length).toBe(14);
  });
  it('counts the ten-minute boundary only once and excludes extra time from the Power Five', () => {
    const shots: ProviderTimeline['shots'] = [
      [1, 599, 1, 1, 1, 0, 0, 1],
      [1, 600, 1, 1, 2, 0, 0, 2],
      [5, 1, 1, 1, 2, 0, 0, 2],
    ];
    const rows = shotsInWindow(
      shots,
      { periods: [1, 2, 3, 4], label: '', interval: { first: false, minutes: 5 } },
      true,
    );
    expect(rows[0].slice(2, 7)).toEqual([1, 1, 2, 1, 1]);
    const start = shotsInWindow(
      shots,
      { periods: [1], label: '', interval: { first: true, minutes: 10 } },
      true,
    );
    expect(start[0].slice(2, 7)).toEqual([1, 1, 1, 0, 0]);
  });
  it('exports a UTC calendar event with a timed alert and safely folded text', () => {
    const match = full.matches.find((m) => m.game === 132430101)!;
    const ics = eventCalendar(full, { ...match, venue: 'Court, South; Street\n' + 'é'.repeat(68) });
    expect(ics).toContain('DTSTART:20270410T050000Z');
    expect(ics).toContain('TRIGGER:-PT30M');
    expect(ics).toContain('LOCATION:Court\\, South\\; Street\\n');
    expect(ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
  });
});

describe('Visibility gates', () => {
  function linked() {
    const d = attachReports(blank(), [{ ...league, linked: false }]);
    const ed = d.editions[0];
    ed.id = 'published';
    for (const x of [...d.entries, ...d.players, ...d.matches, ...d.standings]) x.edition = ed.id;
    for (const m of d.matches) {
      delete m.verified;
      delete m.caps.LINEUPS;
      delete m.caps.SUBSTITUTIONS;
      delete m.caps.MATCH_EVENTS;
      delete m.caps.PLUS_MINUS;
    }
    return d;
  }
  it('a missing publication blocks all supplementary reports and rosters', () => {
    const d = attachReports(blank(), [league]);
    expect(d.editions).toEqual([]);
    expect(d.matches).toEqual([]);
    expect(d.players).toEqual([]);
  });
  it('withdraws the season estimate and the affected time without publishing raw lineup changes', () => {
    const d = linked();
    for (const m of d.matches) m.caps.MATCH_EVENTS = 'AVAILABLE';
    attachReports(d, [league]);
    const game = d.matches.find((m) => m.caps.PLUS_MINUS)!;
    expect(d.players.some((p) => p.adjusted != null)).toBe(true);
    const detail = read<ProviderTimeline>('m-' + game.game);
    const initial = timeline(d, d.editions[0], game, detail);
    expect(initial.lines?.some(courtTimes)).toBe(true);
    expect(initial.starters).toBeUndefined();
    expect(initial.events).toBeNull();
    game.caps.MATCH_EVENTS = 'PARTIAL';
    attachReports(d, [league]);
    expect(game.caps.PLUS_MINUS).toBeUndefined();
    expect(timeline(d, d.editions[0], game, detail).lines?.some(courtTimes)).toBe(false);
    expect(d.players.some((p) => p.adjusted != null)).toBe(false);
  });
  it('rejects a stale, corrected, mismatched or unavailable database result', () => {
    const d = linked();
    const [a, b, c, e, f] = d.matches;
    delete a.caps.SCORE_FLOW;
    b.quality = 'CORRECTED';
    c.hs = 0;
    e.home = e.away;
    delete f.caps.PLAYER_BOX_SCORE;
    const removed = d.players.pop()!;
    attachReports(d, [league]);
    expect([a, b, c, e, f].every((m) => !m.verified)).toBe(true);
    expect(d.players.some((p) => p.id === removed.id)).toBe(false);
    expect(d.matches.filter((m) => m.verified)).toHaveLength(league.games.length - 5);
    const allowed = reportLines(d, d.editions[0], read('s-12949'));
    expect(allowed.some((r) => [a, b, c, e, f].some((m) => m.id === r[0]))).toBe(false);
  });
  it('supplements a verified result with season-wide gaps while preserving match-level limits', () => {
    const d = linked();
    const [a, b, c] = d.matches;
    for (const m of [a, b, c]) {
      m.caps.PLAYER_BOX_SCORE = 'PARTIAL';
      m.caps.MATCH_EVENTS = 'PARTIAL';
      m.editionPartial = ['PLAYER_BOX_SCORE', 'MATCH_EVENTS'];
    }
    b.editionPartial = ['MATCH_EVENTS'];
    delete c.caps.PLAYER_BOX_SCORE;
    attachReports(d, [league]);
    expect(a.verified).toBe(true);
    expect(a.caps.PLAYER_BOX_SCORE).toBe('AVAILABLE');
    expect(a.caps.MATCH_EVENTS).toBe('PARTIAL');
    expect(timeline(d, d.editions[0], a, read('m-' + a.game)).events).toBeNull();
    expect(b.verified).toBeFalsy();
    expect(c.verified).toBeFalsy();
  });
  it('does not upgrade partial or provisional publications to full reports', () => {
    const d = linked();
    const capabilities = Object.keys(d.matches[0].caps);
    for (const [i, k] of capabilities.entries()) d.matches[i].caps[k] = i % 2 ? 'PARTIAL' : 'PROVISIONAL';
    const extra = d.matches[capabilities.length];
    extra.caps.LINEUPS = 'PARTIAL';
    attachReports(d, [league]);
    for (const [i, k] of capabilities.entries()) {
      expect(d.matches[i].verified).toBeFalsy();
      expect(d.matches[i].caps[k]).toBe(i % 2 ? 'PARTIAL' : 'PROVISIONAL');
    }
    expect(timeline(d, d.editions[0], extra, read('m-' + extra.game)).starters).toBeUndefined();
    expect(d.matches.filter((m) => m.verified)).toHaveLength(league.games.length - capabilities.length);
  });
  it('cannot re-enable lineups on a linked match; respects withheld fields', () => {
    const d = attachReports(linked(), [league]);
    const m = d.matches[0];
    const data = read<ProviderTimeline>('m-' + m.game);
    expect(m.caps.LINEUPS).toBeUndefined();
    delete m.caps.SUPER_SHOTS;
    delete m.caps.NET_POINTS;
    delete m.caps.MATCH_EVENTS;
    const report = timeline(d, d.editions[0], m, { ...data, starters: [[801, 1, 'GS']] });
    expect(report.starters).toBeUndefined();
    expect(report.events).toBeNull();
    expect(report.lines!.map(unpack).every((line) => line.netPoints === null && line.twos === null)).toBe(
      true,
    );
  });
});
