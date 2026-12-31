import { describe, expect, it } from 'vitest';
import { attachReports, publications } from './reports';
import { connectRosters } from './rosters';
import { profileInEdition, route, switchEdition } from '../lib/sport/routes';
import type { Directory, Player } from '../lib/sport/data';

function original() {
  const d: Directory = attachReports(
    { editions: [], players: [], matches: [], entries: [], standings: [], teams: [] },
    publications.filter((p) => !p.linked),
  );
  const edition = {
    ...d.editions.find((e) => e.series === 'suncorp-super-netball')!,
    id: 'primary',
    season: 2026,
    slug: '2026',
  };
  d.editions.push(edition);
  const athlete = d.players.find((p) => p.providerId === 1014127)!;
  const roster: Player = {
    id: 'original',
    edition: edition.id,
    team: athlete.team,
    name: 'Allie Smith',
    position: 'GD',
    aliases: [],
  };
  d.players.push(roster);
  return { d, roster, athlete };
}
describe('Reviewed roster links', () => {
  it('preserves old links and switches seasons without conflating team, position or playing time', () => {
    const { d, roster, athlete } = original();
    const old = athlete.id;
    connectRosters(d);
    const view = route(d, new URL('https://www.centrepass.io/player/' + old + '?edition=' + athlete.edition));
    expect(view.player).toBe(athlete);
    expect(roster.position).toBe('GD');
    expect(athlete.position).toBe('C');
    expect(switchEdition(d, view, d.editions.at(-1)!)).toBe('/player/original?edition=primary');
    expect(profileInEdition(d, roster, athlete.edition)).toBe(athlete);
  });
  it('does not guess between different or ambiguous players', () => {
    for (const conflict of ['team', 'name', 'provider', 'duplicate', 'edition']) {
      const { d, roster, athlete } = original();
      if (conflict === 'team') roster.team = 'other';
      if (conflict === 'name') roster.name = 'Ally Smith';
      if (conflict === 'provider') roster.providerId = 9;
      if (conflict === 'duplicate') d.players.push({ ...roster, id: 'different' });
      if (conflict === 'edition') roster.edition = 'other';
      connectRosters(d);
      expect(athlete.id).toBe('athlete-1014127');
      expect(profileInEdition(d, roster, athlete.edition)).toBeUndefined();
    }
  });
});
