import type { Directory, Edition, Fixture } from './data';
import { leagueCountry } from './leagues';

export const zones = [
  ['Pacific/Auckland', 'Auckland'],
  ['Australia/Sydney', 'Sydney'],
  ['Australia/Melbourne', 'Melbourne'],
  ['Australia/Brisbane', 'Brisbane'],
  ['Australia/Adelaide', 'Adelaide'],
  ['Australia/Perth', 'Perth'],
  ['Europe/London', 'London'],
  ['UTC', 'UTC'],
] as const;

export type LeagueWeek = {
  monday: string;
  title: string;
  days: Map<string, { fixture: Fixture; edition: Edition }[]>;
};

const weekTitle = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

// Group by a fan's local calendar day *before* looking up its Monday. Using
// 168-hour buckets shifts Sunday fixtures across weeks on DST weekends.
export function leagueWeeks(d: Directory, zone: string, series?: string) {
  const leagues = new Map(
    d.editions.filter((e) => leagueCountry(e) && (!series || e.series === series)).map((e) => [e.id, e]),
  );
  const calendar = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const weeks = new Map<string, LeagueWeek>();
  let next: string | undefined;
  for (const fixture of [...d.matches].reverse()) {
    const edition = leagues.get(fixture.edition);
    if (!edition) continue;
    const [day, month, year] = calendar.format(new Date(fixture.start)).split('/').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    const key = date.toISOString().slice(0, 10);
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    const monday = date.toISOString().slice(0, 10);
    if (!weeks.has(monday)) {
      const sunday = new Date(date);
      sunday.setUTCDate(sunday.getUTCDate() + 6);
      weeks.set(monday, { monday, title: weekTitle.formatRange(date, sunday), days: new Map() });
    }
    if (!next && ['LIVE', 'SCHEDULED', 'DELAYED'].includes(fixture.status)) next = monday;
    const { days } = weeks.get(monday)!;
    if (!days.has(key)) days.set(key, []);
    days.get(key)!.push({ fixture, edition });
  }
  const list = [...weeks.values()];
  return { list, next: next ?? list.at(-1)?.monday };
}
