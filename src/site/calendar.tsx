import { useSyncExternalStore } from 'react';
import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { leagueWeeks, zones } from '../lib/sport/calendar';
import { featuredLeagues, leagueCountry } from '../lib/sport/leagues';
import { useSite } from './context';
import { dateOf, Empty, MatchRow, Pick, SectionTitle, Tabs } from './common';

const subscribe = () => () => {};
const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const serverZone = () => 'Australia/Sydney';

export function LeagueCalendar() {
  const { d, go, v } = useSite();
  const browser = useSyncExternalStore(subscribe, deviceZone, serverZone);
  const choices: [string, string][] = zones.map(([id, label]) => [id, label]);
  if (!choices.some(([id]) => id === browser))
    choices.unshift([browser, 'My time · ' + browser.split('/').at(-1)?.replaceAll('_', ' ')]);
  const zone = choices.find(([id]) => v.params.get('zone') === id)?.[0] ?? browser;
  const leagues = featuredLeagues(d.editions);
  const series = leagues.find((e) => e.series === v.params.get('league'))?.series ?? '';
  const { list, next } = leagueWeeks(d, zone, series);
  const selected = list.find((w) => w.monday === v.params.get('week')) ?? list.find((w) => w.monday === next);
  if (!selected) return <Empty title="No league fixtures available" />;
  const index = list.indexOf(selected);
  function change(week: string, timeZone = zone, league = series) {
    // When a filter has no games that week, share the week actually shown.
    const schedule =
      league === series && timeZone === zone ? { list, next } : leagueWeeks(d, timeZone, league);
    const shown = schedule.list.find((w) => w.monday === week)?.monday ?? schedule.next;
    if (!shown) return;
    const params = new URLSearchParams({ week: shown });
    if (zones.some(([id]) => id === timeZone)) params.set('zone', timeZone);
    if (league) params.set('league', league);
    go('/calendar?' + params);
  }
  return (
    <div className="stack league-calendar">
      <div className="page-heading toolbar">
        <div>
          <h1>League calendar</h1>
          <p>Match times and dates in {choices.find(([id]) => id === zone)?.[1]}</p>
        </div>
        <a className="more-link" href="/competitions">
          All competitions <ArrowUpRight size={18} />
        </a>
      </div>
      <div className="toolbar calendar-controls">
        <Tabs
          label="League"
          value={series}
          items={[
            ['', 'All leagues'],
            ...leagues.map(
              (e) => [e.series, leagueCountry(e) === 'United Kingdom' ? 'UK' : leagueCountry(e)!] as const,
            ),
          ]}
          onChange={(s) => change(selected.monday, zone, s)}
        />
        <div className="calendar-period">
          <button
            type="button"
            aria-label="Previous match week"
            className="icon-button"
            disabled={index === 0}
            onClick={() => change(list[index - 1].monday)}
          >
            <ChevronLeft size={20} />
          </button>
          <Pick
            label="Match week"
            items={list.map((w) => [w.monday, w.title] as const)}
            value={selected.monday}
            select={(week) => change(week)}
          />
          <button
            type="button"
            aria-label="Next match week"
            className="icon-button"
            disabled={index === list.length - 1}
            onClick={() => change(list[index + 1].monday)}
          >
            <ChevronRight size={20} />
          </button>
          <Pick label="Time zone" items={choices} value={zone} select={(z) => change(selected.monday, z)} />
        </div>
      </div>
      {[...selected.days].map(([day, rows]) => (
        <section key={day} className="card match-group">
          <SectionTitle>
            <span className="with-icon">
              <CalendarDays size={22} />
              {dateOf(rows[0].fixture, rows[0].edition, 'long', zone)}
            </span>
          </SectionTitle>
          {rows.map(({ fixture, edition }) => (
            <MatchRow
              key={fixture.id}
              m={fixture}
              venue
              zone={zone}
              heading={leagueCountry(edition) === 'United Kingdom' ? 'UK' : leagueCountry(edition)}
            />
          ))}
        </section>
      ))}
    </div>
  );
}
