import {
  ArrowRight,
  ArrowUpRight,
  ChartColumn,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  House,
  Search,
  UserRound,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { featuredLeagues, NZ_PREMIERSHIP, uk2026, UK_SUPER_LEAGUE } from '../lib/sport/leagues';
import { editionTitle, type Edition } from '../lib/sport/data';
import { changeCompetition, directorySearch, type Page } from '../lib/sport/routes';
import { Badge, Dialog, EditionMark, Empty } from './common';
import { useSite, type OpenPanel } from './context';

const main = [
  ['', 'Home'],
  ['matches', 'Matches'],
  ['standings', 'Standings'],
  ['players', 'Players'],
  ['teams', 'Teams'],
] as const;
const more = [
  ['explore', 'Ask CentrePass'],
  ['rankings', 'Rankings'],
  ['records', 'Records'],
  ['compare/players', 'Compare players'],
] as const;
export function Brand() {
  return (
    <a className="brand" href="/" aria-label="CentrePass home">
      <svg
        viewBox="0 0 48 48"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="24" cy="24" r="21.5" strokeWidth="4" />
        <path d="M24 26C25 19 20 11 13 6M24 26C31 28 39 27 45 22M24 26C17 30 14 36 14 42M3 23Q9 14 19 12M5 34Q9 24 23 19M21 3Q32 10 34 26M33 5Q40 13 41 24M15 36Q27 44 39 39M19 30Q31 37 43 32" />
      </svg>
      <span>CentrePass</span>
    </a>
  );
}
function Dropdown({
  label,
  children,
  active = false,
  className = '',
  aria,
}: {
  label: ReactNode;
  children: ReactNode;
  active?: boolean;
  className?: string;
  aria?: string;
}) {
  const [show, setShow] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!show) return;
    function outside(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) setShow(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [show]);
  return (
    <div
      className={'dropdown ' + className}
      ref={ref}
      onBlur={(ev) => {
        if (!ev.currentTarget.contains(ev.relatedTarget)) setShow(false);
      }}
      onKeyDown={(ev) => {
        if (ev.key === 'Escape') {
          setShow(false);
          ref.current?.querySelector('button')?.focus();
        }
      }}
    >
      <button
        type="button"
        className={active ? 'active' : ''}
        aria-label={aria}
        aria-expanded={show}
        onClick={() => setShow(!show)}
      >
        {label}
        <ChevronDown aria-hidden="true" size={21} strokeWidth={2.6} />
      </button>
      {show && (
        <div className="dropdown-list" onClick={() => setShow(false)}>
          {children}
        </div>
      )}
    </div>
  );
}
export function Header() {
  const { link, open, v, user } = useSite();
  const selected: Page =
    v.page === 'player'
      ? 'players'
      : v.page === 'team'
        ? 'teams'
        : ['match', 'live', 'bracket'].includes(v.page)
          ? 'matches'
          : v.page === 'pools'
            ? 'standings'
            : v.page;
  const active = (page: Page) => (selected === page ? 'page' : undefined);
  const accountName = user?.name?.split(' ')[0] || (user ? 'My profile' : 'Sign in');
  return (
    <>
      <a className="skip" href="#page">
        Skip to content
      </a>
      <header className="site-top">
        <div className="shell header-content">
          <Brand />
          <nav className="primary" aria-label="Main navigation">
            {main.map(([page, text]) => (
              <a href={link(page)} aria-current={active(page)} key={page}>
                {text}
              </a>
            ))}
            <Dropdown label="Stats" className="stats-nav" active={more.some(([k]) => selected === k)}>
              {more.map(([page, text]) => (
                <a href={link(page)} key={page}>
                  {text}
                  <ArrowUpRight size={17} />
                </a>
              ))}
            </Dropdown>
          </nav>
          <div className="actions">
            <button
              className="icon-button"
              type="button"
              title="Search"
              aria-label="Search players, teams and matches"
              onClick={() => open('search')}
            >
              <Search size={28} strokeWidth={2.2} />
            </button>
            <span className="divider" />
            <a className="account-link" href={user ? '/settings' : '/auth/signin'}>
              <UserRound size={29} strokeWidth={2.2} />
              <span>{accountName}</span>
            </a>
          </div>
        </div>
      </header>
      <nav aria-label="Mobile navigation" className="mobile-nav">
        {main.slice(0, 4).map(([page, label], i) => {
          const Icon = [House, CalendarDays, ChartColumn, UserRound][i];
          return (
            <a href={link(page)} key={page} aria-current={active(page)}>
              <Icon />
              {label}
            </a>
          );
        })}
        <button type="button" onClick={() => open('more')}>
          <Ellipsis />
          More
        </button>
      </nav>
    </>
  );
}

function Competitions({ seasons = false, active }: { seasons?: boolean; active?: Edition }) {
  const { v, e: current, d, url } = useSite();
  const e = active ?? current;
  const change = (next: Edition) => changeCompetition(d, v, next, e, url);
  const series = [...new Set([...featuredLeagues(d.editions), ...d.editions].map((x) => x.series))];
  return (
    <div className="choices">
      {series.map((key) => {
        const options = d.editions.filter((x) => x.series === key).sort((a, b) => b.season - a.season);
        const pick = options.find((o) => o.season === e.season) ?? options[0];
        return (
          <div key={key}>
            <a className="choice" href={change(pick)}>
              <EditionMark e={pick} />
              <span>{pick.name}</span>
              {e.series === key ? <Check size={19} /> : <ChevronRight size={19} />}
            </a>
            {seasons && (
              <div className="year-choices">
                {options.map((o) => (
                  <a key={o.id} href={change(o)} aria-current={e.id === o.id ? 'page' : undefined}>
                    {o.label}
                  </a>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
export function CompetitionBar({ active }: { active?: Edition } = {}) {
  const { e: current, v, d, open, url } = useSite();
  const e = active ?? current;
  const change = (next: Edition) => changeCompetition(d, v, next, e, url);
  const options = d.editions.filter((x) => x.series === e.series).sort((a, b) => b.season - a.season);
  return (
    <div className="competition-bar">
      <Dropdown
        aria={'Change competition, ' + e.name}
        label={
          <>
            <EditionMark e={e} />
            <span>{e.name}</span>
          </>
        }
        className="league"
      >
        <Competitions active={e} />
      </Dropdown>
      <span className="divider" />
      {options.length > 1 ? (
        <Dropdown label={e.label} aria={'Change season, ' + e.label} className="seasons">
          {options.map((o) => (
            <a key={o.id} href={change(o)}>
              {o.label}
              {o.id === e.id && <Check size={17} />}
            </a>
          ))}
        </Dropdown>
      ) : (
        <span className="season-label">{e.label}</span>
      )}
      {v.page === '' && e.kind === 'LEAGUE' && (
        <a
          href="/calendar"
          className="more-link calendar-home"
          aria-label="League calendar"
          title="League calendar"
        >
          <CalendarDays size={21} />
          <span>League calendar</span>
        </a>
      )}
      <button className="outline all-comps" type="button" onClick={() => open('competitions')}>
        All competitions <ChevronDown size={19} strokeWidth={2.5} />
      </button>
    </div>
  );
}

export function questions(e: Edition, latest?: string) {
  if (e.kind === 'TOURNAMENT') return ['Who won gold?', 'Australia results', 'Biggest win'];
  if (e.kind === 'SERIES') return ['Most goals', 'Who won the series?', 'Most intercepts'];
  if (e.series === NZ_PREMIERSHIP) return ['Most goals', 'Mystics results', 'Most intercepts'];
  if (uk2026(e)) return ['Most goals', 'London Pulse results', 'Most intercepts'];
  if (e.series === UK_SUPER_LEAGUE) return ['When is round 1?', 'Pulse fixtures', 'Thunder fixtures'];
  if (latest === 'upcoming') return ['When is round 1?', 'Vixens fixtures', 'Most goals in 2026'];
  return ['Most goals this season', 'Grace Nweke stats', 'Most intercepts'];
}
export function AskBar({
  initial = '',
  hero = false,
  active,
}: {
  initial?: string;
  hero?: boolean;
  active?: Edition;
}) {
  const { e: current, link, go, d } = useSite();
  const e = active ?? current;
  const [question, setQuestion] = useState(initial);
  const form = useRef<HTMLFormElement>(null);
  const inputProps = {
    name: 'question',
    enterKeyHint: 'search' as const,
    'aria-label': 'Ask a question about netball',
    placeholder: 'Ask a question about netball…',
    maxLength: 300,
    autoComplete: 'off',
    value: question,
    onChange: (ev: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setQuestion(ev.target.value),
  };
  useEffect(() => {
    if (hero || CSS.supports('field-sizing', 'content')) return;
    const area = form.current?.querySelector('textarea');
    if (!area) return;
    const resize = () => {
      area.style.height = 'auto';
      area.style.height = area.scrollHeight + 'px';
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [hero, question]);
  const examples = questions(
    e,
    d.matches.some((m) => m.edition === e.id && m.status === 'COMPLETED') ? undefined : 'upcoming',
  );
  function ask(value: string) {
    if (!value.trim()) return form.current?.querySelector<HTMLElement>('[name="question"]')?.focus();
    go(link('explore', e) + '#q=' + encodeURIComponent(value.trim()));
  }
  return (
    <section className={hero ? 'ask-area hero' : 'ask-area compact-ask'} aria-label="Ask CentrePass">
      {hero && (
        <h1>
          Ask{' '}
          <span>
            CentrePass<i>.</i>
          </span>
        </h1>
      )}
      <form
        ref={form}
        className="question"
        role="search"
        onSubmit={(ev) => {
          ev.preventDefault();
          ask(question);
        }}
      >
        <Search className="ask-icon" size={29} strokeWidth={2.4} />
        {hero ? (
          <input type="text" {...inputProps} />
        ) : (
          <textarea
            rows={1}
            {...inputProps}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter' && !ev.nativeEvent.isComposing) {
                ev.preventDefault();
                form.current?.requestSubmit();
              }
            }}
          />
        )}
        <button className="ask-go" type="submit" aria-label="Ask CentrePass">
          <ArrowUpRight size={35} strokeWidth={3} />
        </button>
      </form>
      {hero && (
        <div className="questions">
          {examples.map((q) => (
            <button type="button" key={q} onClick={() => ask(q)}>
              {q}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
function SearchBox() {
  const { d, e, go, link } = useSite();
  const [value, setValue] = useState('');
  const query = value.trim();
  const results = query.length >= 2 ? directorySearch(d, query, e) : null;
  const blocks =
    results &&
    ([
      ['Players', results.players],
      ['Teams', results.teams],
      ['Competitions', results.editions],
      ['Matches', results.matches],
    ] as const);
  return (
    <>
      <form
        role="search"
        className="dialog-search"
        onSubmit={(e) => {
          e.preventDefault();
          if (query) go(link('explore') + '#q=' + encodeURIComponent(query));
        }}
      >
        <Search size={22} />
        <input
          type="search"
          aria-label="Find players, teams or matches"
          placeholder="Player, team, league or match"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={180}
        />
      </form>
      {blocks ? (
        <div className="search-results">
          {blocks.every(([, items]) => items.length === 0) && (
            <Empty title="No matches found">Try the player’s surname or a team name.</Empty>
          )}
          <a className="query-jump" href={link('explore') + '#q=' + encodeURIComponent(query)}>
            Ask CentrePass about “{query}” <ArrowUpRight size={20} />
          </a>
          {blocks.map(
            ([title, items]) =>
              items.length > 0 && (
                <div key={title}>
                  <h3>{title}</h3>
                  {items.slice(0, 5).map((item) => (
                    <a key={item.href} className="search-result" href={item.href}>
                      <span>
                        {item.label}
                        <small>{item.meta}</small>
                      </span>
                      <ChevronRight size={17} />
                    </a>
                  ))}
                </div>
              ),
          )}
        </div>
      ) : (
        <div className="quick-search">
          <h3>Browse {editionTitle(e)}</h3>
          {d.entries
            .filter((t) => t.edition === e.id)
            .map((x) => {
              const team = d.teams.find((t) => t.id === x.team)!;
              return (
                <a key={x.team} href={'/team/' + team.slug + '?edition=' + e.id}>
                  <Badge team={team} size={29} />
                  {team.name}
                </a>
              );
            })}
        </div>
      )}
    </>
  );
}
export function Panel({ type }: { type: NonNullable<OpenPanel> }) {
  const { open, link } = useSite();
  return (
    <Dialog
      title={type === 'search' ? 'Search' : type === 'competitions' ? 'All competitions' : 'More'}
      onClose={() => open(null)}
    >
      {type === 'competitions' ? (
        <>
          <a href="/calendar" className="choice">
            <CalendarDays size={22} />
            <span>League calendar</span>
            <ArrowRight size={18} />
          </a>
          <Competitions seasons />
        </>
      ) : type === 'search' ? (
        <SearchBox />
      ) : (
        <nav className="more-menu">
          {(
            [
              ['teams', 'Teams'],
              ...more,
              ['calendar', 'League calendar'],
              ['competitions', 'All competitions'],
              ['live', 'Live scores'],
              ['settings', 'My CentrePass'],
              ['about', 'About'],
            ] as const
          ).map(([key, item]) => (
            <a key={key} href={link(key)}>
              {item}
              <ArrowRight size={19} />
            </a>
          ))}
        </nav>
      )}
    </Dialog>
  );
}
export function Footer() {
  const { link } = useSite();
  return (
    <footer className="site-footer shell">
      <div>
        <Brand />
        <p>Independent netball scores and stats.</p>
      </div>
      <nav aria-label="Footer">
        <a href="/competitions">Competitions</a>
        <a href="/calendar">League calendar</a>
        <a href={link('live')}>Live scores</a>
        <a href={link('rankings')}>Rankings</a>
        <a href={link('records')}>Records</a>
        <a href={link('explore')}>Ask CentrePass</a>
        <a href="/about">About the data</a>
      </nav>
    </footer>
  );
}
