import type { Edition, Fixture } from './data';

// Stable series keys outlive a naming rights agreement.
export const SUPER_NETBALL = 'suncorp-super-netball';
export const NZ_PREMIERSHIP = 'anz-premiership';
export const UK_SUPER_LEAGUE = 'netball-super-league';

export const nzNext = {
  title: 'New Zealand’s 2027 Netball Premiership',
  detail:
    'The Mystics, Magic, Pulse, Steel and Tactix will play from May to July. CentrePass is waiting for a confirmed draw.',
  source:
    'https://netballnz.co.nz/netball-nz/news/netball-new-zealand-launches-new-netball-premiership-for-2027-marking-a-new-chapter-for-the-game.html',
};

// Match the competition before overlapping national-team names or club aliases.
const names = [
  [NZ_PREMIERSHIP, /\b(?:anzp?(?: premiership)?|(?:nz|new zealand) (?:netball )?(?:premiership|leagues?))\b/],
  [
    UK_SUPER_LEAGUE,
    /\b(?:nsl|(?:(?:uk|british|united kingdom|english) (?:netball )?(?:super )?|netball super )leagues?|uk|united kingdom|british)\b/,
  ],
  [
    SUPER_NETBALL,
    /\b(?:ssn|(?:hcf|suncorp)(?: super netball)?|(?:australian?|aus|au|aussie) (?:(?:netball )?leagues?|super netball)|super netball)\b/,
  ],
] as const;

export function domesticLeague(q: string) {
  for (const [series, pattern] of names) {
    const found = pattern.exec(q);
    if (found) return { series, start: found.index, end: found.index + found[0].length };
  }
}

export function requestedLeagues(editions: Edition[], q: string) {
  const year = q.match(/\b20\d\d\b/)?.[0];
  const subject = q
    .replace(/\b20\d\d\b/, '')
    .trim()
    .replace(/^(?:show |list )(?:me )?/, '')
    .replace(/^the /, '');
  const all = /^(?:all )?(?:major )?(?:netball )?leagues$/.test(subject);
  const series = names.find(([, pattern]) => subject.match(pattern)?.[0] === subject)?.[0];
  if (!series && !all) return;
  return featuredLeagues(
    editions.filter((e) => (!year || e.season === Number(year)) && (all || series === e.series)),
  );
}

export function leagueCountry(e: Edition) {
  if (e.series === NZ_PREMIERSHIP) return 'New Zealand';
  if (e.series === UK_SUPER_LEAGUE) return 'United Kingdom';
  if (e.series === SUPER_NETBALL) return 'Australia';
}

// Keep the newest season per country visible ahead of the archive.
export function featuredLeagues(editions: Edition[]) {
  return [SUPER_NETBALL, NZ_PREMIERSHIP, UK_SUPER_LEAGUE].flatMap((series) => {
    const seasons = editions.filter((e) => e.series === series);
    return seasons.sort((a, b) => b.season - a.season).slice(0, 1);
  });
}

export const nz2026 = (e: Edition) => e.series === NZ_PREMIERSHIP && e.season === 2026;
export const uk2026 = (e: Edition) => e.series === UK_SUPER_LEAGUE && e.season === 2026;
export const hcf2027 = (e: Edition) => e.series === SUPER_NETBALL && e.season === 2027;

export function leagueRules(e: Edition) {
  if (uk2026(e))
    return 'Three points for a win. A loss by five points or fewer or in extra time earns one bonus point. The top four qualify for finals.';
  if (nz2026(e))
    return 'Three points for a win and one bonus point for a loss by five goals or fewer. The top three qualify for finals.';
  if (hcf2027(e))
    return 'A regular-season tie goes to a shootout. Each team gets five attempts, then sudden death if still level. Finals use extra time.';
  if (e.series === SUPER_NETBALL)
    return 'A win earns four points and a draw two. The top four qualify for finals.';
  return '';
}

// A decider is separate from regulation goals and individual shooting stats.
// Include the awarded competition points only after checking the league record.
export type Shootout = {
  home: number;
  away: number;
  homePoints: number;
  awayPoints: number;
};

export function winnerOf(m: Pick<Fixture, 'home' | 'away' | 'hs' | 'aws' | 'shootout'>) {
  if (m.hs === null || m.aws === null) return undefined;
  if (m.shootout === 'pending') return;
  let delta = m.hs - m.aws;
  if (!delta && m.shootout) delta = m.shootout.home - m.shootout.away;
  return (delta > 0 ? m.home : delta < 0 ? m.away : undefined) ?? undefined;
}

export function shootoutLabel(m: Fixture) {
  if (!m.shootout) return '';
  if (m.shootout === 'pending') return 'Shootout result pending';
  return 'Shootout ' + m.shootout.home + '–' + m.shootout.away;
}
