import { useState } from 'react';
import { ArrowUpRight, CalendarDays, ChevronRight, Trophy, Radio } from 'lucide-react';
import {
  editionPath,
  editionTitle,
  involves,
  isResult,
  stageName,
  type Edition,
  type Fixture,
} from '../lib/sport/data';
import {
  featuredLeagues,
  leagueCountry,
  nz2026,
  nzNext,
  UK_SUPER_LEAGUE,
  uk2026,
  winnerOf,
} from '../lib/sport/leagues';
import { matchUrl } from '../lib/sport/routes';
import { Badge, dateOf, EditionMark, Empty, MatchRow, Pick, SectionTitle, Tabs } from './common';
import { useSite } from './context';
import { Winner } from './home';

function schedulePhase(m: Fixture) {
  if (m.phase === 'POOL') return m.pool || 'Pool stage';
  if (m.phase === 'CLASSIFICATION') return 'Classification';
  if (m.phase === 'SEMI_FINALS') return 'Semi-finals';
  if (m.phase === 'MEDAL_MATCHES') return 'Medal matches';
  return stageName(m);
}
function isFinal(m: Fixture) {
  return Boolean(m.final || m.phase === 'SEMI_FINALS' || m.phase === 'MEDAL_MATCHES');
}

export function Matches() {
  const { d, e, club, v, link } = useSite();
  const games = d.matches.filter((m) => m.edition === e.id);
  const teams = d.entries
    .filter((x) => x.edition === e.id)
    .map((x) => club(x.team))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const phases = [...new Set(games.slice().reverse().map(schedulePhase))];
  const upcoming = games.filter(
    (m) => m.status !== 'COMPLETED' && m.status !== 'LIVE' && m.status !== 'AWAITING_RESULT',
  );
  const awaiting = games.filter((m) => m.status === 'AWAITING_RESULT');
  const completed = games.filter((m) => m.status === 'COMPLETED');
  const live = games.filter((m) => m.status === 'LIVE');
  const tabs = [
    ['all', 'All'],
    ['results', 'Results'],
    ['upcoming', 'Fixtures'],
  ] as const;
  const [mode, setMode] = useState<string>(tabs.find(([id]) => id === v.params.get('view'))?.[0] ?? 'all');
  const [team, setTeam] = useState(
    teams.find((t) => [t.id, t.slug].includes(v.params.get('team') ?? ''))?.id ?? '',
  );
  const [phase, setPhase] = useState(
    phases.find((p) => p === v.params.get('stage') || p === 'Round ' + v.params.get('round')) ?? '',
  );
  const include = (m: Fixture) => (!phase || phase === schedulePhase(m)) && (!team || involves(m, team));
  const visible = [
    ...(mode === 'all' ? live : []),
    ...(mode !== 'upcoming' ? awaiting : []),
    ...(mode !== 'results' ? upcoming.reverse() : []),
    ...(mode !== 'upcoming' ? completed : []),
  ].filter(include);
  const sections = new Map<string, Fixture[]>();
  for (const game of visible) {
    const date = dateOf(game, e, 'month');
    const key =
      game.status === 'LIVE'
        ? 'Live now'
        : game.status === 'AWAITING_RESULT'
          ? 'Awaiting results'
          : date +
            (mode === 'all' && completed.length && upcoming.length
              ? game.status === 'COMPLETED'
                ? ' · Results'
                : ' · Fixtures'
              : '');
    if (!sections.has(key)) sections.set(key, []);
    sections.get(key)!.push(game);
  }
  const allFinals = games.some(isFinal);
  const showNZUpdate =
    nz2026(e) &&
    mode === 'upcoming' &&
    !upcoming.length &&
    !d.editions.some((ed) => ed.series === e.series && ed.season > e.season);
  const reset = () => {
    setMode('all');
    setTeam('');
    setPhase('');
  };
  return (
    <div className="stack">
      <div className="page-heading toolbar">
        <div>
          <h1>Matches</h1>
          <p>
            {visible.length} {visible.length === 1 ? 'match' : 'matches'} · Times shown at the venue
          </p>
        </div>
        <div className="row-actions">
          {e.kind === 'LEAGUE' && (
            <a className="outline" href="/calendar">
              <CalendarDays size={18} /> All leagues
            </a>
          )}
          {live.length > 0 && (
            <a className="outline live-text" href={link('live')}>
              <Radio size={19} />
              Live now
            </a>
          )}
          {allFinals && (
            <a className="outline" href={link('bracket')}>
              <Trophy size={18} />
              {e.kind === 'LEAGUE' ? 'Finals' : 'Medal rounds'}
            </a>
          )}
        </div>
      </div>
      <div className="draw-controls toolbar">
        <Tabs items={tabs} value={mode} onChange={setMode} label="Match status" />
        <div className="control-row">
          <Pick
            items={[['', 'All teams'], ...teams.map((t) => [t.id, t.name] as const)]}
            value={team}
            select={setTeam}
            label="Team"
          />
          <Pick
            items={[
              ['', e.kind === 'LEAGUE' ? 'All rounds' : e.kind === 'SERIES' ? 'All Tests' : 'All stages'],
              ...phases.map((x) => [x, x] as const),
            ]}
            value={phase}
            select={setPhase}
            label="Round or stage"
          />
        </div>
      </div>
      {[...sections].map(([name, rows]) => (
        <section key={name} className="card match-group">
          <SectionTitle>
            <span className="with-icon">
              {name === 'Live now' ? <Radio size={23} /> : <CalendarDays size={22} />}
              {name}
            </span>
          </SectionTitle>
          {rows.map((m) => (
            <MatchRow key={m.id} m={m} venue focus={team || undefined} />
          ))}
        </section>
      ))}
      {!visible.length && (
        <div className="card">
          <Empty
            title={
              showNZUpdate
                ? nzNext.title
                : mode === 'upcoming' && !upcoming.length
                  ? 'No more fixtures this season'
                  : mode === 'results' && !completed.length
                    ? 'Results will appear after the first match'
                    : 'No matches for these filters'
            }
            action={
              <button className="outline" onClick={reset}>
                Show all matches
              </button>
            }
          >
            {showNZUpdate ? (
              <>
                {nzNext.detail}{' '}
                <a href={nzNext.source} target="_blank" rel="noreferrer">
                  Netball NZ announcement
                </a>
              </>
            ) : (
              [editionTitle(e), team ? club(team).name : '', phase].filter(Boolean).join(' · ')
            )}
          </Empty>
        </div>
      )}
    </div>
  );
}

function LiveList({ games, e, title }: { games: Fixture[]; e: Edition; title?: string }) {
  const { link } = useSite();
  return (
    <section className="card match-group">
      <SectionTitle href={link('matches', e)} action="All matches">
        {title || editionTitle(e)}
      </SectionTitle>
      {games.map((m) => (
        <MatchRow m={m} key={m.id} venue />
      ))}
    </section>
  );
}
export function Live() {
  const { e, d, link } = useSite();
  const current = d.matches.filter((m) => m.status === 'LIVE');
  const next = d.matches.filter((m) => m.status === 'SCHEDULED').reverse();
  const nearest = d.editions.find((ed) => ed.id === next[0]?.edition);
  const latest = d.matches.filter((m) => m.edition === e.id && isResult(m)).slice(0, 3);
  return (
    <div className="stack">
      <div className="page-heading">
        <h1>Live scores</h1>
        <p>Across all competitions · Local venue times</p>
      </div>
      {d.editions
        .filter((x) => current.some((m) => m.edition === x.id))
        .map((x) => (
          <LiveList games={current.filter((m) => m.edition === x.id)} e={x} key={x.id} />
        ))}
      {!current.length && (
        <div className="card">
          <Empty
            title="No matches live right now"
            action={
              <a className="solid" href={link('matches', nearest ?? e)}>
                See fixtures <ArrowUpRight size={17} />
              </a>
            }
          >
            {next[0] && nearest
              ? 'Next up · ' +
                dateOf(next[0], nearest, 'long') +
                (next[0].timeUnderReview ? ' · Time TBC' : ' at ' + dateOf(next[0], nearest, 'time'))
              : 'Check back on match day.'}
          </Empty>
        </div>
      )}
      {nearest && (
        <LiveList
          e={nearest}
          games={next.filter((m) => m.edition === nearest.id).slice(0, 4)}
          title={'Next in ' + editionTitle(nearest)}
        />
      )}
      {latest.length > 0 && <LiveList games={latest} e={e} title={'Latest in ' + editionTitle(e)} />}
    </div>
  );
}

function FinalGame({ m }: { m: Fixture }) {
  const { e, club } = useSite();
  return (
    <a className="card final-game" href={matchUrl(m)}>
      <div className="toolbar">
        <span>{stageName(m)}</span>
        <span>{dateOf(m, e)}</span>
      </div>
      {[m.home, m.away].map((id, i) => {
        const t = club(id);
        const won = isResult(m) && winnerOf(m) === (i === 0 ? m.home : m.away);
        return (
          <div key={i} className={'playoff-team' + (won ? ' won' : '')}>
            <Badge team={t} size={38} />
            <span>{t.name}</span>
            <b>{(i === 0 ? m.hs : m.aws) ?? '–'}</b>
          </div>
        );
      })}
      <div className="toolbar">
        <span>{m.venue}</span>
        <ChevronRight size={20} />
      </div>
    </a>
  );
}

export function Finals() {
  const { d, e, link } = useSite();
  const games = d.matches.filter((m) => m.edition === e.id && isFinal(m)).reverse();
  const cup = e.kind === 'TOURNAMENT';
  const nz = nz2026(e);
  const rounds = cup
    ? ['SEMI_FINALS', 'MEDAL_MATCHES']
    : nz
      ? ['ELIM', 'GRAND']
      : ['SEMI', 'PRELIM', 'GRAND'];
  return (
    <div className="stack">
      <div className="toolbar page-heading">
        <h1>{cup ? 'Medal rounds' : 'Finals'}</h1>
        <a className="more-link" href={link('standings')}>
          {cup ? 'Pool standings' : 'Standings'}
          <ArrowUpRight size={17} />
        </a>
      </div>
      {games.length > 0 ? (
        <>
          <div className={'finals-grid' + (cup || nz ? ' medals' : '')}>
            {rounds.map((id, i) => {
              const items = games.filter((m) => (cup ? m.phase === id : m.final === id));
              return (
                <section key={id}>
                  <h2>
                    {
                      (cup
                        ? ['Semi-finals', 'Medal matches']
                        : nz
                          ? ['Elimination final', 'Grand Final']
                          : ['Semi-finals', 'Preliminary final', 'Grand Final'])[i]
                    }
                  </h2>
                  <div className="stack">
                    {items.map((m) => (
                      <FinalGame m={m} key={m.id} />
                    ))}
                    {!items.length && <div className="card muted">Teams to be confirmed</div>}
                  </div>
                </section>
              );
            })}
          </div>
          <div className="card finals-winner">
            <Winner />
          </div>
          <p className="caption">
            {cup
              ? 'The two semi-final winners play for gold. The other two teams play for bronze.'
              : nz
                ? 'First place goes straight to the Grand Final. Second and third play an elimination final for the other spot.'
                : 'First plays second for a direct place in the Grand Final. The losing side meets the winner of third versus fourth in the preliminary final.'}
          </p>
        </>
      ) : (
        <section className="card">
          <Empty
            title={
              e.kind === 'SERIES'
                ? 'This series is decided by Test wins'
                : 'Finals fixtures haven’t been published'
            }
            action={
              <a href={link('matches')} className="outline">
                See matches
              </a>
            }
          />
        </section>
      )}
    </div>
  );
}

export function CompetitionsPage() {
  const { d } = useSite();
  const [kind, setKind] = useState('all');
  const latest = featuredLeagues(d.editions);
  const editions = [...latest, ...d.editions.filter((e) => !latest.includes(e))].filter(
    (e) => kind === 'all' || e.kind === kind,
  );
  return (
    <div className="stack competitions-page">
      <div className="page-heading toolbar">
        <div>
          <h1>Competitions</h1>
          <a className="more-link" href="/calendar">
            <CalendarDays size={17} /> League calendar <ArrowUpRight size={16} />
          </a>
        </div>
        <Tabs
          label="Competition type"
          value={kind}
          onChange={setKind}
          items={[
            ['all', 'All'],
            ['LEAGUE', 'Leagues'],
            ['SERIES', 'Series'],
            ['TOURNAMENT', 'Tournaments'],
          ]}
        />
      </div>
      <div className="competition-index">
        {editions.map((e) => {
          const games = d.matches.filter((m) => m.edition === e.id);
          const covered = games.some((m) => m.caps.PLAYER_BOX_SCORE);
          const started = d.standings.some((s) => s.edition === e.id);
          const participants = d.entries.filter((x) => x.edition === e.id);
          return (
            <section className="card competition-entry" key={e.id}>
              <a href={editionPath(e)}>
                <div className="toolbar">
                  <EditionMark e={e} />
                  <span>{[leagueCountry(e), e.label].filter(Boolean).join(' · ')}</span>
                  <ArrowUpRight size={21} />
                </div>
                <h2>{e.name}</h2>
                <p>
                  {participants.length} teams · {games.length} matches
                </p>
                <p>
                  {uk2026(e)
                    ? 'Team box scores, match leaders and player season stats'
                    : covered
                      ? 'Scores, team and player stats'
                      : started
                        ? 'Scores, standings and squads'
                        : e.series === UK_SUPER_LEAGUE && games.some((m) => m.status === 'COMPLETED')
                          ? 'Fixtures and reported scores'
                          : 'Fixtures and venues'}
                </p>
              </a>
              <div className="entry-links">
                <a href={editionPath(e, 'matches')}>Matches</a>
                {started ? (
                  <a href={editionPath(e, 'standings')}>Standings</a>
                ) : (
                  <a href={editionPath(e, 'teams')}>Teams</a>
                )}
                {covered && <a href={editionPath(e, 'rankings')}>Rankings</a>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
