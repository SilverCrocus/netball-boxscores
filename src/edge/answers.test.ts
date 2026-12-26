// @vitest-environment node
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ask, maskQuestion, validateHint } from './ask';
import { Sports } from './store';
import { attachReports, publications } from './reports';
import type { Bindings } from './runtime';
import { type Directory, type Edition, type Fixture } from '../lib/sport/data';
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
  if (answer.type !== 'stats') throw new Error(q + ' → ' + answer.title);
  return answer;
}
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime('2026-12-26T00:00:00Z');
});
afterAll(() => vi.useRealTimers());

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
      first.series.every((row) => d.matches.some((m) => m.id === row.game && a.editionIds.includes(m.edition))),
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
