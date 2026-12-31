// @vitest-environment node
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ask, maskQuestion, validateHint } from './ask';
import { Sports } from './store';
import { attachReports, publications } from './reports';
import { impactEvidence } from '../lib/sport/impact-evidence';
import type { Bindings } from './runtime';
import { type Directory, type Edition, type Fixture } from '../lib/sport/data';
import { buildRows, rankRows, selectableMetrics } from '../lib/sport/metrics';
import type { Answer, StatAnswer } from '../lib/sport/questions';
import { landing, route, changeCompetition } from '../lib/sport/routes';

const empty = (): Directory => ({
  editions: [],
  matches: [],
  players: [],
  teams: [],
  entries: [],
  standings: [],
});
// Use the published match assets without requiring a Postgres connection, live
// AI or the tournament database. The linkage rules get their own tests.
const d = attachReports(
  empty(),
  publications.map((row) => ({ ...row, linked: false })),
);
const ssn = d.editions.find((e) => e.season === 2026 && e.kind === 'LEAGUE')!;
const validators = { limit: async () => ({ success: true }) };
const site = 'https://www.centrepass.io';
class Offline extends Sports {
  override async data() {
    return d;
  }
  override async read<T>(path: string) {
    if (!/^\/_reports\/[ms]-\d+(?:-q\d|-shots)?\.json$/.test(path)) throw new Error('Unexpected asset');
    return JSON.parse(readFileSync('public' + path, 'utf8')) as T;
  }
  override async query<T>(): Promise<T> {
    throw new Error('Unexpected database call');
  }
}
function service(body: unknown, overrides: Partial<Bindings> = {}) {
  const request = new Request(site + '/api/stats/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: site },
    body: JSON.stringify(body),
  });
  return new Offline(request, { QUERY_LIMIT: validators, AI_LIMIT: validators, ...overrides } as Bindings, {
    waitUntil: () => {},
  });
}
async function query(question: string, editionId = ssn.id) {
  const response = await ask(service({ question, editionId }));
  return (await response.json()) as { text: string; answer: Answer; status: string; source: string };
}
async function stat(q: string): Promise<StatAnswer> {
  const { answer } = await query(q);
  if (answer.type !== 'stats')
    throw new Error(q + ' → ' + (answer.type === 'ratings' ? answer.metric : answer.title));
  return answer;
}
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime('2026-12-26T00:00:00Z');
});
afterAll(() => vi.useRealTimers());

describe('Court time, performance and team scoring', () => {
  it.each([
    'How does CentrePass Performance work?',
    'How is Centre Pass Performance calculated?',
    'What is CentrePass Performance?',
    'What is adjusted plus minus?',
  ])('explains the method for %s', async (q) => {
    const r = await query(q);
    expect(r.answer.type).toBe('method');
    expect(r.text).toContain('240');
  });
  it.each([
    'Who has the highest CentrePass Impact in 2026?',
    'How does Impact work?',
    'Latanya Wilson wins above replacement',
    'How many games would the Thunderbirds win without Latanya Wilson?',
    'What is Grace Nweke’s replacement value?',
  ])('keeps unvalidated replacement estimates out of %s', async (question) => {
    const { answer, source } = await query(question);
    expect(source).toBe('rules');
    expect(answer).toMatchObject({
      type: 'help',
      title: 'CentrePass Impact is in testing',
      message: expect.stringContaining('CentrePass Performance'),
    });
  });
  it('offers the same player and season when following a shared question with the old name', async () => {
    const { answer } = await query('Alice Teague-Neeld CentrePass Impact in 2026');
    if (answer.type !== 'help') throw Error(answer.type);
    expect(answer.options[0]).toBe('Alice Teague-Neeld CentrePass Performance in 2026');
    expect((await query(answer.options[0])).answer).toMatchObject({ type: 'ratings', metric: 'performance' });
  });
  it('withholds stored clocks when a verified game or its coverage is withdrawn', () => {
    const q = 'latanya wilson impact 2026';
    const m = d.matches.find((x) => x.edition === ssn.id && x.game === 129491101)!;
    expect(impactEvidence(d, ssn, q)).toContain('41:05');
    const without = d.matches.filter((x) => x !== m);
    expect(impactEvidence({ ...d, matches: without }, ssn, q)).toBeUndefined();
    expect(
      impactEvidence(
        { ...d, matches: [...without, { ...m, caps: { ...m.caps, SCORE_FLOW: 'PARTIAL' } }] },
        ssn,
        q,
      ),
    ).toBeUndefined();
  });
  it.each([
    ['Latanya Wilson Impact in SSN 2026', '41:05', '40:53', 'None of that time'],
    ['Latanya Wilson Impact in SSN 2025', '2:58', '0:44', 'one game'],
    ['Jamie-Lee Price’s Impact in 2026', 'every regulation second', '13 verified', 'no time off court'],
    [
      'How much would the team lose if Jamie-Lee Price was out?',
      'every regulation second',
      '13 verified',
      'no time off court',
    ],
    ['Grace Nweke replacement value 2026', '5:57', '3:16', '8.59 points'],
  ])('gives only the time and forecast evidence for %s', async (question, ...parts) => {
    const { answer, source } = await query(question);
    expect(source).toBe('rules');
    if (answer.type !== 'help') throw Error(answer.type);
    expect(answer.message).toContain('Insufficient evidence');
    for (const part of parts) expect(answer.message).toContain(part);
    expect(answer.message).not.toMatch(/estimated loss|projected loss|estimated impact|\+\d/iu);
  });
  it.each([
    'Latanya Wilson Impact in the 2026 grand final',
    'Latanya Wilson impact at the 2026 Commonwealth Games',
    'Latanya Wilson career impact',
    'Latanya Wilson and Jamie-Lee Price impact in 2026',
    'Latanya Wilson Impact in 2026 international tests',
    'Latanya Wilson Impact in 2027',
    'Latanya Wilson impact against the Swifts in 2026',
    'Latanya Wilson impact in 2025 and 2026',
  ])('keeps SSN regular-season clocks out of %s', async (question) => {
    const { answer } = await query(question);
    if (answer.type !== 'help') throw Error(answer.type);
    expect(answer.message).toContain('51 Super Netball games');
    expect(answer.message).not.toMatch(/verified SSN|41:05|2:58/);
  });
  it('keeps a single scoring performance separate from the season rating', async () => {
    const answer = await stat('Highest scoring performance in 2026');
    expect(answer.groups[0].score).toBe(67);
  });
  it('distinguishes verified clock time from official whole minutes', async () => {
    const exact = await stat('How long was Mia Lavis on court?');
    expect(exact.metrics).toEqual(['courtTime']);
    expect(exact.groups[0].score).toBe(185);
    expect((await stat('Mia Lavis official minutes')).groups[0].score).toBe(4);
    const together = await stat('Mia Lavis time on court and plus-minus');
    expect(together.groups[0].values).toMatchObject({ courtTime: 185, plusMinus: -3 });
  });
  it('splits player time by actual position and honours zeroes, totals and windows', async () => {
    const history = await stat('Alice Teague-Neeld time by position');
    expect(history.groups[0]).toMatchObject({
      games: 12,
      sampledGames: 13,
      score: 34626,
      bibSeconds: [0, 308, 34318, 0, 0, 0, 0],
    });
    expect((await query('Alice Teague-Neeld time at WA')).text).toContain('571:58');
    expect((await query('How many minutes did Alice Teague-Neeld play at GA?')).text).toContain('5:08');
    expect((await stat('Grace Nweke time at GK')).groups[0].score).toBe(0);
    expect((await stat('Alice Teague-Neeld court time in the last 2 games')).groups[0].score).toBe(7200);
    const leader = await query('Who played the most minutes at WA in SSN 2026?');
    expect(leader.text).toContain('Maddie Hay · 752:31');
    expect((await query('Mia Lavis court time in Q4')).answer.type).toBe('help');
  });
  it('protects short plus-minus rates in search while still publishing raw margins', async () => {
    for (const mode of ['per 60', 'per minute']) {
      const r = await query('Mia Lavis plus minus ' + mode);
      expect(r.answer.type).toBe('help');
      expect(r.text).toContain('-3 in 3:05');
      expect(r.text).toContain('30 minutes');
    }
    expect((await stat('Mia Lavis plus minus')).groups[0].score).toBe(-3);
    expect((await stat('Alice Teague-Neeld plus minus per 60')).groups[0].score).toBeCloseTo(
      (-2 * 3600) / 34626,
      6,
    );
  });
  it.each(['plus-minus', '+/-', '±', 'plus minus'])(
    'returns raw %s for the verified appearances only',
    async (term) => {
      const r = await stat('Alice Teague-Neeld ' + term + ' in 2026');
      expect(r.metrics[0]).toBe('plusMinus');
      expect(r.groups[0]).toMatchObject({ score: -2, games: 12, sampledGames: 13, courtSeconds: 34626 });
      expect(r.note).toContain('verified court time');
    },
  );
  it.each([
    ['What is Alice Teague-Neeld’s CentrePass Performance?', 'performance', 58.4],
    ['Alice Teague-Neeld attack rating in SSN 2026', 'attackRating', 58.15],
    ['Alice Teague-Neeld defence rating in 2026', 'defenceRating', 51.36],
    ['Alice Teague-Neeld adjusted +/-', 'adjusted', -0.17],
    ['Who has the highest CentrePass Performance in 2026?', 'performance', 69.21],
    ['Top CP performance in 2026', 'performance', 69.21],
    ['Latanya Wilson performance rating in SSN 2026', 'performance', 69.21],
    ['best adjusted plus minus in ssn 2026', 'adjusted', 1.61],
  ])('uses the rankings for %s', async (question, metric, score) => {
    const { answer, source } = await query(question);
    expect(source).toBe('rules');
    if (answer.type !== 'ratings') throw new Error(JSON.stringify(answer).slice(0, 195));
    expect(answer.metric).toBe(metric);
    expect(answer.rows[0].score).toBe(score);
    if (question.includes('Alice'))
      expect(answer.rows).toMatchObject([{ seconds: 34626, games: 12, appearances: 13 }]);
  });
  it('keeps player and position filters out of the benchmark cohort', async () => {
    const { answer } = await query('Top 3 wing attacks by CentrePass Performance in SSN 2026');
    if (answer.type !== 'ratings') throw new Error(JSON.stringify(answer).slice(0, 195));
    expect(answer.rows).toHaveLength(3);
    expect(answer.rows.every((r) => r.position === 'WA')).toBe(true);
    expect(answer.rows.find((r) => r.id === 'athlete-994215')?.score).toBe(58.4);
  });
  it('explains a short sample without giving the player a rating', async () => {
    const { answer } = await query('Mia Lavis CentrePass Performance');
    expect(answer).toMatchObject({ type: 'help', message: expect.stringContaining('3:05') });
    expect((await stat('Mia Lavis plus minus')).groups[0].score).toBe(-3);
  });
  it.each([
    'Grace Nweke adjusted plus minus last 3 games',
    'Alice Teague-Neeld plus minus in Q1',
    'CentrePass Performance in the grand final',
    'adjusted plus minus Constellation Cup 2026',
  ])('does not substitute another statistic for %s', async (q) => {
    expect((await query(q)).answer.type).toBe('help');
  });
});

describe('Natural questions about matches, quarters and seasons', () => {
  it.each([
    ['Who scored the most goals in the past two seasons?', 1461, 30],
    ['Most goals ever in one game', 71, 1],
    ['What is the record for goals in a game?', 67, 1],
    ['Highest scoring individual game in 2026', 67, 1],
    ['Nweke last 5 games', 219, 5],
    ['Nweke highest scoring game in the last 3 matches', 51, 1],
    ['How many shots did Sophie Dwyer miss?', 36, 14],
    ['Who were the top five goal shooters last season?', 841, 14],
    ['Who scored the most goals in the first quarter of any game?', 21, 1],
    ['What was the worst losing streak in SSN?', 13, 13],
    ['Has Grace Nweke ever scored 60 or more?', 3, 3],
    ['How many goals did Nweke score for the Silver Ferns in 2026?', 172, 4],
  ] as const)('%s', async (q, score, games) => {
    expect((await stat(q)).groups[0]).toMatchObject({ score, games });
  });
  it('produces the same rankings from selected question fields and full player reports', async () => {
    const lines = await service({}).lines(ssn);
    const base = buildRows(d, [ssn.id], lines, 'player');
    const matches = new Set(base.map((r) => r.match.id));
    for (const metric of selectableMetrics('player', true, true)) {
      const subset = buildRows(d, [ssn.id], lines, 'player', false, false, {
        matches,
        players: [],
        metrics: [metric],
      });
      const options = { minimumMinutes: 60, mode: 'per60' as const };
      const ranked = (rows: typeof base) =>
        rankRows(rows, metric, options).map((g) => [g.id, g.result, g.rank]);
      expect(ranked(subset), metric).toEqual(ranked(base));
    }
  });
  it('distinguishes match-level qualifying performances from a season total', async () => {
    const ans = await stat('Did Nweke score 50+ goals this season?');
    expect(ans.note).toContain('6 of 14 matches');
    expect(ans.groups[0].score).toBe(667);
    expect((await query('Did any player have 10 super shots in a single quarter?')).answer).toMatchObject({
      type: 'help',
      code: 'empty',
    });
    const a = await stat('Which player had the most wins?');
    expect(a.subject).toBe('player');
    expect(a.groups[0]).toMatchObject({ score: 15, games: 16 });
    const b = await stat('Which team has the smallest winning margin?');
    expect(b.single).toBe(true);
    expect(b.groups[0].score).toBe(1);
    expect(b.groups.every((g) => g.score > 0)).toBe(true);
  });
  it('preserves distinct team and match denominators and the effect of two-point goals', async () => {
    const both = await stat('What is the average number of goals per game in the league?');
    expect(both.aggregate?.score).toBeCloseTo(6674 / 60, 7);
    expect(both.aggregate?.context).toContain('Both teams');
    const one = await stat('How many goals do teams average per game?');
    expect(one.aggregate?.score).toBeCloseTo(6674 / 120, 7);
    expect(one.aggregate?.label).toBe('goals per team per match');
    expect((await stat('What is the combined score for all teams this season?')).aggregate?.score).toBe(7143);
    expect((await stat('Who has the most goals per game?')).aggregate).toBeUndefined();
  });
  it('ranks fixture totals separately from team and player performances, keeping tied matches', async () => {
    for (const [question, title, ties] of [
      ['What was the highest scoring match in 2026?', '143 combined points', 2],
      ['What was the highest combined score in a match?', '143 combined points', 2],
      ['Which match had the most goals?', '137 combined goals', 1],
      ['Closest match in SSN', '1 point margin', 8],
    ] as const) {
      const { answer } = await query(question);
      if (answer.type !== 'games') throw Error('Expected match results');
      expect(answer.title).toBe(title);
      expect(answer.matchIds).toHaveLength(ties);
    }
    expect((await stat('What team scored the most goals in one game?')).groups[0].score).toBe(78);
  });
  it('ranks regulation quarters separately and links results to the correct period', async () => {
    const a = await stat('Who took the most intercepts in a single quarter?');
    expect(a.groups[0]).toMatchObject({ score: 4, quarter: 1, games: 1 });
    expect(a.groups.every((g) => g.quarter && g.quarter <= 4 && g.series.length === 1)).toBe(true);
    const b = await stat('Most goals ever scored in a single quarter');
    expect(b.groups[0]).toMatchObject({ score: 24, quarter: 2 });
    expect(b.heading).toContain('Single-quarter');
    expect((await query('Most goals in a quarter')).text).toContain('Q1');
  });
  it('shows the four periods separately with auditable scores and no extra time', async () => {
    const a = await query('List Nweke’s goals in each quarter');
    expect(a.answer.type).toBe('quarters');
    if (a.answer.type !== 'quarters') throw Error('Missing breakdown');
    const scores = a.answer.parts.map((p) => (p.type === 'stats' ? p.groups[0].score : null));
    expect(scores).toEqual([180, 189, 145, 153]);
    expect(a.text).toContain('Q4 · Grace Nweke · 153');
    const b = await query('How many points were scored in each quarter in the grand final?');
    if (b.answer.type !== 'quarters') throw Error('Missing breakdown');
    expect(b.answer.parts.map((p) => (p.type === 'stats' ? p.aggregate?.score : null))).toEqual([
      23, 29, 22, 27,
    ]);
  });
  it('compares seasons without duplicating a single available season', async () => {
    const a = await stat('Nweke goals 2025 vs 2026');
    expect(a.bySeason).toBe(true);
    expect(a.groups.map((g) => [g.score, g.games])).toEqual([
      [794, 16],
      [667, 14],
    ]);
    expect(new Set(a.groups.map((g) => g.edition)).size).toBe(2);
    const b = await stat('Grace Nweke average goals by season');
    expect(b.groups.map((g) => g.score)).toEqual([794 / 16, 667 / 14]);
    expect((await stat('Most goals by season in SSN')).groups.map((g) => g.score)).toEqual([841, 810]);
    expect((await query('Fowler goals 2025 vs 2026')).status).toBe('NEEDS_CLARIFICATION');
    expect((await query('Nweke goals in the last 3 seasons')).status).toBe('NEEDS_CLARIFICATION');
  });
  it('reports both named players and their combined values only when requested', async () => {
    expect((await stat('How many goals did Nweke and Wallam score combined?')).aggregate?.score).toBe(1285);
    const a = await stat('Who has more intercepts, Latanya Wilson or Shamera Sterling?');
    expect(a.groups.map((g) => g.score)).toEqual([42, 37]);
    expect(a.aggregate).toBeUndefined();
    expect((await stat('Compare the Vixens and Fever in 2026')).groups.map((g) => g.score)).toEqual([11, 10]);
  });
  it('identifies finals, rounds and ladder positions separately', async () => {
    expect((await query('Which teams made finals in 2026?')).text).toContain('4 teams in the finals');
    expect((await query('Who finished last in the league?')).text).toContain('#8 · GIANTS');
    expect((await query('Who won round 2?')).text).toContain('4 matches');
    expect((await query('How often did Nweke shoot 100%?')).text).toContain('0 qualifying matches');
    for (const q of [
      'Which team had the best defence?',
      'How many goals were scored in 2 matches?',
      'Netball Australia vs NZ score in the final',
    ]) {
      expect((await query(q)).status).toBe('NEEDS_CLARIFICATION');
    }
  });
});

describe('Ask across seasons and competitions', () => {
  it('counts only reported playing time for a team or a single round', async () => {
    const a = await stat('Who played for the Vixens?');
    expect(a.aggregate?.score).toBe(15);
    expect(a.groups).toHaveLength(15);
    expect(a.groups.every((g) => Number(g.values.minutes) > 0)).toBe(true);
    const b = await stat('Who played for the Swifts in round 3?');
    expect(b.groups).toHaveLength(10);
    expect(b.groups.every((g) => g.games === 1)).toBe(true);
  });
  it.each([
    ['Most goals this season', 'Elmere van der Berg', 810, 'goals'],
    ['Who had the most points in SSN 2026?', 'Elmere van der Berg', 830, 'points'],
    ['top scorer in a single match', 'Romelda Aiken-George', 67, 'goals'],
    ['Most intercepts', 'Latanya Wilson', 42, 'intercepts'],
    ['Most Net Points', 'Elmere van der Berg', 1375, 'netPoints'],
    ['Who had the most assists in round one?', 'Sasha Glasgow', 27, 'assists'],
    ['Goals by Grace Nweke', 'Grace Nweke', 667, 'goals'],
    ['Nweke goals against the Fever', 'Grace Nweke', 96, 'goals'],
    ['How many goals did Grace Nweke score in her last three games?', 'Grace Nweke', 131, 'goals'],
    ['Who led the league in Super Shots in 2025?', 'Helen Housby', 65, 'twos'],
    ['Who had most goals in the Constellation Cup?', 'Grace Nweke', 172, 'goals'],
    ['How many goals did Grace Nweke score in Q4 in the 2026 Constellation Cup?', 'Grace Nweke', 39, 'goals'],
    ['Most goals in extra time', 'Sophie Garbin', 9, 'goals'],
    ['Most goals in the last 5 minutes', 'Elmere van der Berg', 57, 'goals'],
    ['Most Super Shots in the Power Five', 'Kiera Austin', 60, 'twos'],
    ['Most consecutive games with 50+ goals', 'Elmere van der Berg', 6, 'goals'],
    ['Who scored 50+ goals in a match?', 'Romelda Aiken-George', 67, 'goals'],
    ['Most games with at least 3 intercepts', 'Latanya Wilson', 8, 'intercepts'],
    ['How many times did Grace Nweke score more than 50 goals?', 'Grace Nweke', 5, 'goals'],
    ['What was Nweke’s lowest scoring game?', 'Grace Nweke', 35, 'goals'],
  ] as const)('%s', async (q, name, score, key) => {
    const a = await stat(q);
    const first = a.groups[0];
    expect(d.players.find((p) => p.id === first.id)?.name).toBe(name);
    expect(a.metrics[0]).toBe(key);
    expect(first.score).toBe(score);
    expect(first.series).toHaveLength(first.games);
    expect(
      first.series.every((row) =>
        d.matches.some((m) => m.id === row.game && a.editionIds.includes(m.edition)),
      ),
    ).toBe(true);
  });
  it('uses weighted rates and strict minimums', async () => {
    const ans = await stat('Who was the most accurate shooter with over 100 attempts?');
    const g = ans.groups[0];
    expect(g.score).toBeCloseTo(92.32, 2);
    expect(g.score).toBeCloseTo((100 * g.values.goals!) / g.values.attempts!, 8);
    expect(ans.scope).toContain('101+ attempts');
    expect(ans.groups.every((g) => g.values.attempts! > 100)).toBe(true);
  });
  it('groups adjacent quarters into one appearance and distinguishes the last five minutes from the last five matches', async () => {
    const [first, second, half, clock] = await Promise.all(
      [
        'Nweke goals first half',
        'Nweke goals last 2 quarters',
        'Nweke goals in Q1 and Q2',
        'Nweke goals in the first 5 minutes of Q1',
      ].map(stat),
    );
    expect(first.groups[0]).toMatchObject({ score: 369, games: 14 });
    expect(second.groups[0].score).toBe(298);
    expect(half.groups[0]).toEqual(first.groups[0]);
    expect(clock.scope).toContain('First 5 minutes of Q1');
    expect(clock.scope).not.toContain('5 matches');
  });
  it('returns the two requested players, each with their match log', async () => {
    const { answer, text } = await query('Compare Grace Nweke and Donnell Wallam in a single game');
    expect(answer).toMatchObject({ type: 'stats', compare: true, single: true });
    expect(text).toContain('Grace Nweke');
    expect(text).toContain('Donnell Wallam');
    if (answer.type === 'stats') {
      expect(new Set(answer.groups.map((g) => g.id)).size).toBe(2);
      expect(answer.groups.map((g) => g.score)).toEqual([61, 54]);
    }
  });
  it('distinguishes league totals, qualifying players and no qualifying matches', async () => {
    expect((await stat('How many goals were scored in 2026?')).aggregate?.score).toBe(6674);
    expect((await stat('How many players had 500+ goals?')).aggregate?.score).toBe(7);
    expect((await stat('How many times did a team score at least 70 points?')).aggregate?.score).toBe(16);
    expect((await query('How many times did Nweke score over 80 goals?')).text).toContain(
      '0 qualifying matches',
    );
  });
  it('keeps regular standings separate from finals and counts streaks in order', async () => {
    expect((await query('Thunderbirds on the ladder')).text).toContain('13W 1L');
    expect((await stat('Who won the most games?')).groups[0].score).toBe(15);
    expect((await stat('Who had the longest winning streak?')).groups[0].score).toBe(10);
  });
  it('uses opponent goals and weighted points separately', async () => {
    const goals = await stat('How many goals did the Swifts concede?');
    const points = await stat('How many points did the Swifts concede?');
    expect(goals.groups[0].score).toBe(880);
    expect(goals.metrics).toEqual(['goalsAgainst']);
    expect(points.groups[0].score).toBe(924);
    expect(points.metrics).toEqual(['against']);
    expect((await stat('Which player scored most goals against the Vixens?')).groups[0].score).toBe(197);
  });
  it('ranks a player by opponent and reconciles to the season total', async () => {
    const { answer, text } = await query('Which team did Nweke score the most against?');
    expect(text).toContain('Sunshine Coast Lightning');
    if (answer.type !== 'games') throw Error(text);
    expect(answer.table?.map((t) => t.score)).toEqual([111, 104, 104, 96, 91, 84, 77]);
    expect(answer.table?.reduce((n, r) => n + r.score, 0)).toBe(667);
    expect(answer.matchIds).toHaveLength(2);
  });
  it('distinguishes a squad entry from court time and a non-qualifying team', async () => {
    expect((await query('What team does Grace Nweke play for?')).text).toContain('NSW Swifts');
    expect((await query('What position does Grace Nweke play?')).text).toContain('Goal shooter');
    expect((await query('When did Nweke last play Fever?')).text).toContain('17 May 2026');
    expect((await query('Did Grace Nweke play in the grand final?')).text).toContain('didn’t play');
  });
  it('filters on the direction of a result, and averages over matches not teams', async () => {
    const { answer } = await query('Who did Fever lose to?');
    if (answer.type !== 'games') throw Error('Expected match results');
    expect(answer.matchIds).toHaveLength(6);
    const fever = d.teams.find((t) => t.slug === 'west-coast-fever')!.id;
    for (const id of answer.matchIds) {
      const m = d.matches.find((m) => m.id === id)!;
      expect(m.hs! < m.aws! ? m.home : m.away).toBe(fever);
    }
    expect((await query('What is the average final margin in SSN 2026?')).text).toContain('10.35 points');
  });
  it('uses the requested rate, shot type, and name aliases', async () => {
    expect((await query('How many goals per minute did Grace Nweke score?')).text).toContain(
      '0.8 Goals per minute',
    );
    expect((await stat('Who has the best 2 point percentage?')).metrics).toEqual(['twoAccuracy']);
    expect((await stat('How many goals did Fowler score in 2025?')).groups[0].score).toBe(841);
    expect((await query('Show me Gretel Bueta stats')).answer.type).toBe('help');
  });
  it('does not count a decider as another Test', async () => {
    const { answer, text } = await query('Who won the 2025 Constellation Cup?');
    expect(text).toContain('12–11');
    expect(answer.type === 'games' && answer.matchIds.length).toBe(4);
    expect((await query('Who won the 2026 Constellation Cup?')).text).toContain('New Zealand');
  });
  it('understands a published future draw with no result', async () => {
    const q = await query('When is the first Vixens game in 2027?');
    expect(q.text).toContain('10 Apr 2027');
    expect(q.answer.type === 'games' && q.answer.matchIds[0]).toBe('cd-132430101');
    expect((await query('Most goals in SSN 2027')).status).toBe('NEEDS_CLARIFICATION');
  });
  it.each([
    'Robert Smith goals',
    'How many goals did Jane Doe score?',
    'Grace Nwekee stats',
    'Who had most goals in 1999?',
    'Who had the most intercepts in Q7?',
    'Who had the most Super Shots in the Constellation Cup?',
    'Who scored the most goals in the World Cup?',
    'Most intercepts in the last 2 minutes',
  ])('asks for clarification on %s', async (q) => {
    expect((await query(q)).answer.type).toBe('help');
  });
  it('includes a score-only competition without inventing appearances', async () => {
    const other: Edition = {
      ...ssn,
      id: 'test',
      series: 'commonwealth-games-netball',
      slug: 'glasgow-2026',
      kind: 'TOURNAMENT',
      label: 'Glasgow 2026',
      doubles: false,
    };
    const game: Fixture = {
      ...d.matches.find((m) => m.edition === ssn.id)!,
      id: 'test-1',
      edition: 'test',
      caps: { FINAL_SCORE: 'AVAILABLE' },
      verified: false,
      label: 'Gold medal match',
      final: null,
    };
    const local = { ...d, editions: [...d.editions, other], matches: [game] };
    const missing = service({ question: 'Who took the most intercepts in Glasgow?' });
    vi.spyOn(missing, 'data').mockResolvedValue(local);
    expect((await (await ask(missing)).json()).answer).toMatchObject({ type: 'help', code: 'coverage' });
  });
  it('keeps the selected season on deep links and updates the request when switching seasons', () => {
    expect(landing(d).season).toBe(2026);
    const url = new URL(site + '/explore#q=Most%20goals%20in%202026');
    const v = route(d, url);
    const other = d.editions.find((e) => e.season === 2025 && e.kind === 'LEAGUE')!;
    expect(changeCompetition(d, v, other, ssn, url)).toBe(
      '/competitions/suncorp-super-netball/2025/explore#q=Most%20goals%20in%202025',
    );
    const f = d.matches.find((m) => m.edition === other.id)!;
    expect(route(d, new URL(site + '/match/' + f.id + '/court')).edition.id).toBe(other.id);
  });
});

describe('Model boundary', () => {
  const hint = { phrase: 'through the hoop', metric: 'goals', mode: 'total', subject: 'player' };
  const question = 'Who put the ball through the hoop most often?';
  it('accepts only a known classification with a quote from the question', () => {
    const masked = maskQuestion(question, d)!;
    expect(validateHint(hint, masked)?.metric).toBe('goals');
    for (const bad of [
      { metric: 'fiction' },
      { mode: 'invented' },
      { subject: 'developer' },
      { mode: ['total'] },
      { subject: ['team'] },
      { phrase: 'most' },
      { answer: 500 },
      { phrase: 'shot most' },
    ]) {
      expect(validateHint({ ...hint, ...bad }, masked)).toBeUndefined();
    }
    expect(
      maskQuestion('How often did Grace Nweke put the ball through the hoop against the Vixens?', d),
    ).not.toMatch(/nweke|vixens/i);
    expect(maskQuestion('Contact me at test@example.invalid about the match', d)).toBeUndefined();
  });
  it('can classify a paraphrase and still computes the number from the reports', async () => {
    const run = vi.fn().mockResolvedValue({ response: JSON.stringify(hint) });
    const serviceAI = service({ question }, { AI: { run } });
    vi.spyOn(serviceAI, 'query').mockResolvedValue(true);
    const result = await (await ask(serviceAI)).json();
    expect(result.source).toBe('assisted');
    expect(result.answer.groups[0].score).toBe(810);
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('does not call a model for a direct match, an invalid input, or a depleted budget', async () => {
    const run = vi.fn();
    expect(
      (await (await ask(service({ question: 'Most goals in SSN 2026' }, { AI: { run } }))).json()).source,
    ).toBe('rules');
    await expect(ask(service({ question: '' }, { AI: { run } }))).rejects.toMatchObject({ status: 400 });
    const services = service({ question }, { AI: { run } });
    vi.spyOn(services, 'query').mockResolvedValue(false);
    expect((await (await ask(services)).json()).status).toBe('NEEDS_CLARIFICATION');
    expect(run).not.toHaveBeenCalled();
  });
});
