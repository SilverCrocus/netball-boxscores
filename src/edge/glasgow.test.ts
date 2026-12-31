import { describe, it, expect } from 'vitest';
import { glasgowSquads } from './glasgow';
import { connectRosters } from './rosters';
import { planQuestion, answerText } from '../lib/sport/questions';
import type { Directory, Edition, Fixture, Player } from '../lib/sport/data';

const event: Edition = {
  id: 'event',
  series: 'commonwealth-games-netball',
  slug: 'glasgow-2026',
  season: 2026,
  label: 'Glasgow 2026',
  name: 'Commonwealth Games Netball',
  zone: 'Europe/London',
  kind: 'TOURNAMENT',
  doubles: false,
};

function example(): Directory {
  const teams = Object.entries({
    MWI: 'Malawi',
    UGA: 'Uganda',
    TTO: 'Trinidad and Tobago',
    TON: 'Tonga',
    ENG: 'England',
  }).map(([abbreviation, name]) => ({
    id: abbreviation,
    name,
    abbreviation,
    slug: name.toLowerCase().replaceAll(' ', '-'),
    aliases: [],
  }));
  const england: Player[] = Array.from({ length: 12 }, (_, i) => ({
    id: 'original-' + i,
    edition: event.id,
    team: 'ENG',
    name: i ? 'Test ' + i : 'Natalie Metcalf',
    aliases: [],
    position: 'WA',
  }));
  const game: Fixture = {
    id: 'game',
    edition: event.id,
    home: 'UGA',
    away: 'MWI',
    start: '2026-07-28T09:00:00Z',
    status: 'COMPLETED',
    quality: 'OFFICIAL_FINAL',
    hs: 40,
    aws: 38,
    caps: { FINAL_SCORE: 'AVAILABLE' },
    venue: 'The Hydro',
    final: null,
    period: null,
    clock: null,
    round: null,
    label: null,
    stage: 'Pools',
    phase: 'POOL',
    pool: 'Pool A',
  };
  return {
    editions: [event],
    teams,
    players: england,
    standings: [],
    matches: [game],
    entries: teams.map((t) => ({ team: t.id, edition: event.id })),
  };
}
describe('Tournament placings', () => {
  it('uses medal and classification results independently of pool standings', () => {
    const d = example();
    const base = d.matches[0];
    d.matches.push(
      {
        ...base,
        id: 'gold',
        label: 'Gold medal',
        phase: 'MEDAL_MATCHES',
        home: 'ENG',
        away: 'MWI',
        hs: 45,
        aws: 48,
        pool: null,
      },
      {
        ...base,
        id: 'place',
        label: '7th v 8th',
        phase: 'CLASSIFICATION',
        home: 'UGA',
        away: 'TON',
        hs: 44,
        aws: 30,
        pool: null,
      },
    );
    expect(planQuestion('Who won the silver medal at Glasgow?', d, event)).toMatchObject({
      type: 'games',
      title: 'England finished 2nd',
      matchIds: ['gold'],
    });
    expect(planQuestion('Who finished seventh at the Commonwealth Games?', d, event)).toMatchObject({
      type: 'games',
      title: 'Uganda finished 7th',
      matchIds: ['place'],
    });
    expect(planQuestion('How did Tonga do in Glasgow?', d, event)).toMatchObject({
      type: 'games',
      title: 'Tonga finished 8th',
      matchIds: ['place'],
    });
    expect(planQuestion('Which team finished fourth at Glasgow?', d, event)).toMatchObject({
      type: 'help',
      code: 'coverage',
    });
  });
});
describe('Glasgow selection lists', () => {
  it('adds only selected identities. Never infers a bib or an appearance', () => {
    const d = example();
    glasgowSquads(d);
    glasgowSquads(d);
    const extra = d.players.filter((p) => p.team !== 'ENG');
    expect(extra).toHaveLength(48);
    expect(new Set(extra.map((p) => p.id)).size).toBe(48);
    expect(extra.every((p) => !p.position && !p.photoUrl && !p.captain)).toBe(true);
    const a = planQuestion('Who was in Uganda’s Glasgow squad?', d, event);
    expect(a).toMatchObject({ type: 'games', title: 'Uganda squad', matchIds: [] });
    if (a.type !== 'games') throw Error('Expected a squad');
    expect(a.roster).toHaveLength(12);
    expect(answerText(d, a)).toContain('Mary Nuba');
    expect(planQuestion('Who played for Uganda in Glasgow?', d, event)).toMatchObject({
      type: 'help',
      code: 'coverage',
    });
    expect(planQuestion('What position did Hulita Veve play at Glasgow?', d, event)).toMatchObject({
      type: 'games',
      title: 'Position unavailable',
    });
    expect(d.matches[0].caps).toEqual({ FINAL_SCORE: 'AVAILABLE' });
  });
  it('keeps profile links for a documented withdrawal and uses the updated list in answers', () => {
    const d = example();
    glasgowSquads(d);
    const a = planQuestion('England squad in Glasgow', d, event);
    expect(a).toMatchObject({ type: 'games', title: 'England squad' });
    if (a.type !== 'games') throw Error('Expected the updated squad');
    expect(a.roster).toHaveLength(12);
    expect(answerText(d, a)).toContain('Ella Clark');
    expect(answerText(d, a)).not.toContain('Metcalf');
    expect(d.players.find((p) => p.id === 'original-0')?.withdrawn).toBe(true);
    expect(planQuestion('Who did Natalie Metcalf play for in Glasgow?', d, event)).toMatchObject({
      type: 'games',
      title: 'Natalie Metcalf withdrew',
    });
  });
  it('links reviewed cross-competition aliases without assigning league positions to tournament players', () => {
    const d = example();
    d.players.push({
      id: 'league',
      edition: 'league',
      providerId: 1016559,
      name: 'Mary Cholhok',
      team: 'other',
      position: 'GS',
      aliases: [],
    });
    glasgowSquads(d);
    connectRosters(d);
    expect(planQuestion('Who did Mary Cholhok represent at Glasgow?', d, event)).toMatchObject({
      type: 'games',
      title: 'Uganda',
    });
    expect(d.players.find((p) => p.name === 'Mary Nuba')).toMatchObject({ position: '', providerId: 1016559 });
  });
  it('respects the publication gate, active teams and any existing roster', () => {
    for (const condition of ['edition', 'result', 'entry', 'published-roster']) {
      const d = example();
      if (condition === 'edition') d.editions = [];
      if (condition === 'result') d.matches[0].caps = {};
      if (condition === 'entry') d.entries = d.entries.filter((x) => x.team !== 'UGA');
      if (condition === 'published-roster')
        d.players.push({
          id: 'new',
          name: 'Verified',
          aliases: [],
          edition: event.id,
          team: 'UGA',
          position: 'C',
        });
      glasgowSquads(d);
      expect(d.players.some((p) => p.name === 'Mary Nuba')).toBe(false);
    }
  });
});
