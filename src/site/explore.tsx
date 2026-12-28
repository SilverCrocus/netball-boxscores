import { useEffect, useState } from 'react';
import { ArrowUpRight, CalendarDays, ChevronRight, Search } from 'lucide-react';
import type {
  Answer,
  GameAnswer,
  QuarterAnswer,
  StatAnswer,
  StatGroup,
  StatSample,
} from '../lib/sport/questions';
import { labels, description, metricNotes, show, type Metric } from '../lib/sport/metrics';
import { editionPath, editionTitle, shortTeam, type Edition } from '../lib/sport/data';
import { ratingNames } from '../lib/sport/performance';
import { bibs } from '../lib/sport/court';
import { elapsed } from '../lib/sport/game';
import { signed } from './performance';
import { PerformanceMethod } from './about';
import { href, matchUrl, playerUrl, teamUrl } from '../lib/sport/routes';
import { useSite } from './context';
import { fetchJson } from './context';
import {
  Athlete,
  Badge,
  ClubLink,
  EditionMark,
  Empty,
  Loading,
  MatchRow,
  Retry,
  SectionTitle,
  Share,
} from './common';
import { RosterGrid } from './profiles';
import { StandingsTable } from './home';
import { nz2026, uk2026, UK_SUPER_LEAGUE } from '../lib/sport/leagues';
import { AskBar, CompetitionBar } from './navigation';

export const ideas = (e: Edition) =>
  nz2026(e)
    ? [
        'Who won the ANZ Premiership in 2026?',
        'Most goals in the Grand Final',
        'Most intercepts',
        'Mystics results',
        'Top 5 players for assists',
        'Who scored the most two-point shots?',
      ]
    : uk2026(e)
      ? [
          'Who won the Netball Super League in 2026?',
          'Who scored the most Super Shots?',
          'London Pulse results',
          'Most intercepts',
          'Liv Tchine stats',
          'Most team goals in the Grand Final',
        ]
      : e.series === UK_SUPER_LEAGUE
        ? [
            'When is round 1?',
            'London Pulse fixtures',
            'AO Thunder fixtures',
            'London Mavericks fixtures',
            'When is round 14?',
          ]
        : e.kind === 'TOURNAMENT'
          ? [
              'Who won gold at Glasgow?',
              'Biggest win in Glasgow',
              'Australia results in Glasgow',
              'Who won the bronze medal?',
              'Pool A standings',
              'Who was in Uganda’s Glasgow squad?',
            ]
          : e.kind === 'SERIES'
            ? [
                'Who won the series?',
                'Which player scored the most goals?',
                'Who had the most gains?',
                'Most assists in Test 1',
                'Most intercepts in Q4',
                'Australia results',
              ]
            : [
                'Who scored the most goals this season?',
                'Grace Nweke stats',
                'Who has the highest CentrePass Performance?',
                'How many times did Grace Nweke score over 50 goals?',
                'Who had the longest winning streak?',
                'Most points in the Power Five',
                'Top 5 players for intercepts',
                'Who scored the most Super Shots in 2025?',
                'Compare Grace Nweke and Donnell Wallam',
                'Who had the most assists in the grand final?',
                'Most gains by a goal keeper',
                'Vixens results against Fever',
                'Most goals in the fourth quarter',
                'Grace Nweke goals by quarter',
                'Which match had the most goals?',
                'Who won the Constellation Cup?',
                'Who won gold in Glasgow?',
                'When is the first Vixens game in 2027?',
              ];

export function Ideas({ options }: { options: string[] }) {
  const { link } = useSite();
  return (
    <div className="ideas">
      {options.map((q) => (
        <a key={q} href={link('explore') + '#q=' + encodeURIComponent(q)}>
          {q}
          <ArrowUpRight size={18} />
        </a>
      ))}
    </div>
  );
}
function figureLabel(k: Metric, answer: StatAnswer) {
  if (k === 'courtTime' && answer.position) return answer.heading;
  if (k === 'margin' && answer.single) return 'point margin';
  return description(k, answer.mode).replace(/^./, (letter) => letter.toLowerCase());
}
export function StatBars({ series, metric }: { series: StatSample[]; metric: Metric }) {
  const { d, club } = useSite();
  const matches = [...series].reverse().filter((s) => d.matches.some((m) => m.id === s.game));
  const values = matches.map((s) => s.values[metric] ?? null);
  const visible = values.filter((v): v is number => v !== null);
  if (!matches.length) return null;
  const max = Math.max(1, ...visible),
    min = Math.min(0, ...visible);
  const raw = (max - min) / 4;
  const base = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * base >= raw) ?? 10) * base;
  const high = step * Math.ceil(max / step),
    low = step * Math.floor(min / step);
  const ticks = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => high - i * step);
  const range = high - low;
  const zero = (-low / range) * 100;
  return (
    <figure className="stat-chart" aria-label={labels[metric] + ' in match order'}>
      <div className="bar-chart">
        {ticks.map((n, i) => (
          <div
            className={'bar-tick' + (Math.abs(n) < 0.001 ? ' zero' : '')}
            key={i}
            style={{ top: (100 * i) / (ticks.length - 1) + '%' }}
          >
            <span>{show(n, metric === 'courtTime' ? 'courtTime' : undefined, 2)}</span>
          </div>
        ))}
        {matches.map((item, i) => {
          const m = d.matches.find((m) => m.id === item.game)!;
          const opponent = club(m.home === item.team ? m.away : m.home);
          const v = values[i];
          const title = v === null ? 'No value' : show(v, metric);
          const name = opponent.name + ' · ' + title + ' ' + labels[metric];
          return (
            <a key={item.game} className="bar" href={matchUrl(m)} aria-label={name}>
              <span className="bar-tooltip" aria-hidden="true">
                {opponent.abbreviation} · {title}
              </span>
              {v === null ? (
                <span className="unavailable-bar" aria-hidden="true">
                  –
                </span>
              ) : (
                <span
                  className={'fill' + (v < 0 ? ' negative' : '')}
                  style={{
                    bottom: (v < 0 ? zero + (100 * v) / range : zero) + '%',
                    height: (Math.abs(v) * 100) / range + '%',
                  }}
                />
              )}
              <small>
                {matches.length < 6
                  ? opponent.abbreviation
                  : matches.length < 20 || i % Math.ceil(matches.length / 12) === 0
                    ? i + 1
                    : ''}
              </small>
            </a>
          );
        })}
      </div>
      <figcaption>
        {matches.length < 6 ? 'Opponent' : 'Match'} · {labels[metric]}
        {visible.length !== values.length && ' · A dash means no recorded rate'}
      </figcaption>
    </figure>
  );
}
function ResultIdentity({
  answer,
  group,
  big = false,
}: {
  answer: StatAnswer;
  group: StatGroup;
  big?: boolean;
}) {
  const { d, club } = useSite();
  const p = d.players.find((p) => p.edition === group.edition && p.id === group.id);
  const team = club(group.team);
  const e =
    d.editions.find((e) => e.id === group.edition) ?? d.editions.find((e) => e.id === answer.editionIds[0])!;
  if (big)
    return (
      <a href={p ? playerUrl(p) : teamUrl(team, e)}>
        {p?.name ?? team.name}
        {answer.bySeason ? ' · ' + e.season : ''}
      </a>
    );
  return p ? <Athlete p={p} size={38} detail={false} /> : <ClubLink team={team} size={30} edition={e} />;
}
function BigStat({ answer, group }: { answer: StatAnswer; group: StatGroup }) {
  const { club, d } = useSite();
  const k = answer.metrics[0];
  const m = d.matches.find((m) => m.id === group.series[0]?.game);
  const e = d.editions.find((e) => e.id === group.edition)!;
  const team = club(group.team);
  const Title = answer.compare || answer.aggregate ? 'h2' : 'h1';
  const showMargin =
    answer.subject === 'team' &&
    ['games', 'wins', 'losses', 'draws', 'winRate'].includes(k) &&
    group.values.margin != null;
  const choices = answer.metrics.filter((field) => group.values[field] != null);
  const [chart, select] = useState<Metric>(showMargin ? 'margin' : k);
  const label = answer.run
    ? answer.heading.startsWith('Matches with')
      ? answer.heading.replace('Matches', group.score === 1 ? 'match' : 'matches')
      : /winning streak/.test(answer.heading)
        ? group.score === 1
          ? 'win'
          : 'wins in a row'
        : /losing streak/.test(answer.heading)
          ? group.score === 1
            ? 'loss'
            : 'losses in a row'
          : /unbeaten streak/.test(answer.heading)
            ? 'unbeaten matches'
            : answer.heading.toLowerCase().replace(/^(?:longest|current) streak/, 'straight matches')
    : figureLabel(k, answer);
  const unit =
    group.score === 1 && label === labels[k].toLowerCase()
      ? k === 'games'
        ? 'match'
        : label.replace(/s$/, '')
      : label;
  return (
    <section className="card stat-feature">
      <Title>
        <ResultIdentity answer={answer} group={group} big />
      </Title>
      <div className={'big-value' + (label.length > 19 ? ' longer-stat' : '')}>
        <strong>{show(group.score, answer.run ? undefined : k, 2)}</strong>
        <span>{unit}</span>
      </div>
      <div className="result-context">
        {answer.subject === 'player' &&
          (group.clubs ?? [team.id]).map((id) => <ClubLink key={id} team={club(id)} size={29} edition={e} />)}
        {!answer.run && k !== 'games' && (
          <span>
            {group.quarter
              ? 'Q' + group.quarter
              : group.games +
                (group.sampledGames && group.sampledGames > group.games ? ' of ' + group.sampledGames : '') +
                ((group.sampledGames ?? group.games) === 1 ? ' match' : ' matches')}
          </span>
        )}
        {group.courtSeconds != null && <span>{elapsed(group.courtSeconds)} played</span>}
        {answer.ties > 1 && !answer.compare && <span>Joint first · {answer.ties} tied</span>}
      </div>
      {group.series.length > 1 ? (
        <>
          {choices.length > 1 && !showMargin && (
            <div className="series-choices" role="group" aria-label="Chart stat">
              {choices.map((field) => (
                <button
                  type="button"
                  key={field}
                  aria-pressed={field === chart}
                  onClick={() => select(field)}
                >
                  {labels[field]}
                </button>
              ))}
            </div>
          )}
          <StatBars series={group.series} metric={chart} />
        </>
      ) : (
        m && (
          <div className="one-match">
            <MatchRow m={m} />
          </div>
        )
      )}
    </section>
  );
}
function AnswerBreakdown({ answer, group }: { answer: StatAnswer; group: StatGroup }) {
  const { d, club } = useSite();
  const keys = Object.keys(group.values).filter((k) => group.values[k as Metric] != null) as Metric[];
  const columns = [...new Set([...answer.metrics, ...keys])].slice(0, 5);
  return (
    <section className="card breakdown">
      <SectionTitle action={<Share />}>
        {group.quarter ? 'Q' + group.quarter + ' breakdown' : 'Match breakdown'}
      </SectionTitle>
      {answer.compare && (
        <h3>
          <ResultIdentity answer={answer} group={group} big />
        </h3>
      )}
      <div className="table-scroll">
        <table className="detail-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Opponent</th>
              {columns.map((k) => (
                <th key={k}>{labels[k]}</th>
              ))}
              <th>
                <span className="sr-only">Match</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {group.series.map((s) => {
              const m = d.matches.find((item) => item.id === s.game);
              if (!m) return null;
              const e = d.editions.find((e) => e.id === m.edition)!;
              const opp = club(m.home === s.team ? m.away : m.home);
              return (
                <tr key={s.game}>
                  <td>
                    <a href={matchUrl(m)}>
                      {new Intl.DateTimeFormat('en-GB', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        timeZone: e.zone,
                      }).format(new Date(m.start))}
                    </a>
                  </td>
                  <th scope="row">
                    <a href={matchUrl(m)} className="identity">
                      <Badge team={opp} size={27} />
                      {shortTeam(opp)}
                    </a>
                  </th>
                  {columns.map((k) => (
                    <td key={k}>{show(s.values[k], k)}</td>
                  ))}
                  <td>
                    <a className="cell-link" href={matchUrl(m)} aria-label={'Match against ' + opp.name}>
                      <ChevronRight size={18} />
                    </a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {answer.mode !== 'total' && (
        <p className="caption">Each row shows the recorded match figures before averaging.</p>
      )}
    </section>
  );
}
function AnswerSummary({ answer }: { answer: StatAnswer }) {
  const { d, e } = useSite();
  const [expanded, setExpanded] = useState(false);
  const group = answer.groups[0],
    k = answer.metrics[0];
  const multiple = answer.groups.length > 1;
  const rows = answer.groups;
  const keys = (Object.keys(group.values) as Metric[]).filter(
    (key) => answer.metrics.includes(key) || rows.some((g) => g.values[key] != null),
  );
  const hasMatch = answer.single && multiple;
  const scope = answer.scope === editionTitle(e) ? '' : answer.scope.replace(editionTitle(e) + ' · ', '');
  const visible = expanded ? rows : rows.slice(0, 5);
  const title = answer.run
    ? answer.run === 'matches'
      ? 'Qualifying matches'
      : 'Streaks'
    : answer.single
      ? 'Best performances'
      : answer.subject === 'player'
        ? k === 'goals'
          ? 'Top scorers'
          : 'Player rankings'
        : 'Team rankings';
  return (
    <div className="stack results-area">
      {scope && (
        <div className="answer-byline">
          <span>{scope}</span>
          <span>{group.quarter ? 'Single quarter' : answer.single ? 'Single match' : answer.heading}</span>
        </div>
      )}
      {answer.compare && !answer.aggregate && (
        <h1 className="sr-only">Compare {answer.subject === 'player' ? 'players' : 'teams'}</h1>
      )}
      {answer.aggregate && (
        <section className="card total-answer">
          <div>
            <h1>
              {show(answer.aggregate.score, answer.aggregate.metric, 2)} {answer.aggregate.label}
            </h1>
            <p>{answer.aggregate.context}</p>
          </div>
          <Share />
        </section>
      )}
      <div className={answer.compare ? 'pair-grid' : 'answer-grid'}>
        <BigStat answer={answer} group={group} />
        {answer.compare && rows[1] ? (
          <BigStat answer={answer} group={rows[1]} />
        ) : (
          <section className="card answer-ranks">
            <SectionTitle>{multiple ? title : 'Stat summary'}</SectionTitle>
            {multiple ? (
              <div className="table-scroll">
                <table className="ranking-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>{answer.subject === 'player' ? 'Player' : 'Team'}</th>
                      {!answer.run && k !== 'games' && <th title="Matches">{hasMatch ? 'Date' : 'M'}</th>}
                      {k === 'plusMinus' && !answer.metrics.includes('courtTime') && <th>Time</th>}
                      <th>{answer.run ? 'Matches' : labels[k]}</th>
                      {!answer.run &&
                        answer.metrics.slice(1).map((field) => <th key={field}>{labels[field]}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((g, i) => {
                      const match =
                        hasMatch && g.series[0] ? d.matches.find((m) => m.id === g.series[0].game) : null;
                      return (
                        <tr className={g.rank === 1 ? 'rank-first' : ''} key={g.id + i}>
                          <td>{g.rank}</td>
                          <th scope="row">
                            <ResultIdentity group={g} answer={answer} />
                          </th>
                          {!answer.run && k !== 'games' && (
                            <td>
                              {match ? (
                                <a href={matchUrl(match)}>
                                  {g.quarter && 'Q' + g.quarter + ' · '}
                                  {new Date(match.start).toLocaleDateString('en-GB', {
                                    day: 'numeric',
                                    month: 'short',
                                    timeZone: d.editions.find((x) => x.id === match.edition)?.zone ?? 'UTC',
                                  })}
                                </a>
                              ) : (
                                g.games
                              )}
                            </td>
                          )}
                          {k === 'plusMinus' && !answer.metrics.includes('courtTime') && (
                            <td>{g.courtSeconds == null ? '–' : elapsed(g.courtSeconds)}</td>
                          )}
                          <td className="strong">{show(g.score, answer.run ? undefined : k, 2)}</td>
                          {!answer.run &&
                            answer.metrics
                              .slice(1)
                              .map((field) => <td key={field}>{show(g.values[field], field, 2)}</td>)}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <dl className="stat-list">
                {group.bibSeconds?.map(
                  (s, i) =>
                    s > 0 && (
                      <div key={bibs[i]}>
                        <dt>Time at {bibs[i]}</dt>
                        <dd>{elapsed(s)}</dd>
                      </div>
                    ),
                )}
                {group.courtSeconds != null && !answer.metrics.includes('courtTime') && (
                  <div>
                    <dt>Verified court time</dt>
                    <dd>{elapsed(group.courtSeconds)}</dd>
                  </div>
                )}
                {keys.map((field) => (
                  <div key={field}>
                    <dt>{description(field, answer.mode)}</dt>
                    <dd>{show(group.values[field], field)}</dd>
                  </div>
                ))}
              </dl>
            )}
            {rows.length > 5 && (
              <button className="reveal" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Show top 5' : 'Show all ' + rows.length} <ChevronRight size={16} />
              </button>
            )}
            {metricNotes[k] && <p className="caption">{metricNotes[k]}</p>}
          </section>
        )}
      </div>
      {answer.compare && rows[1] && (
        <div className="card">
          <SectionTitle>{answer.bySeason ? 'Season comparison' : 'Head to head'}</SectionTitle>
          <table className="compare-scores">
            <tbody>
              {keys.map((key) => (
                <tr key={key}>
                  <td>{show(group.values[key], key)}</td>
                  <th>{description(key, answer.mode)}</th>
                  <td>{show(rows[1].values[key], key)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {answer.note && <p className="caption">{answer.note}</p>}
      {rows
        .slice(0, answer.compare ? 2 : 1)
        .filter((g) => g.series.length)
        .map((g, i) => (
          <AnswerBreakdown answer={answer} group={g} key={i} />
        ))}
      <p className="caption">
        {answer.regularTotals
          ? 'Calculated from NSL regular-season player totals. Open a player profile for the full breakdown.'
          : 'Calculated from published match reports. Open a match to check the source.'}{' '}
        <a href="/about">How we count stats</a>
      </p>
    </div>
  );
}
function MatchesAnswer({ answer }: { answer: GameAnswer }) {
  const { d, link, club } = useSite();
  const e = d.editions.find((e) => e.id === answer.editionIds[0])!;
  return (
    <section className="card game-answer">
      <div className="answer-byline">
        <span>{answer.scope}</span>
        <Share />
      </div>
      <div className="game-answer-title">
        {(answer.winner || answer.club) && <Badge team={club(answer.winner ?? answer.club!)} size={66} />}
        <h1>{answer.title}</h1>
      </div>
      {answer.subtitle !== answer.scope && (!answer.leagues || answer.editionIds.length === 1) && (
        <p>{answer.subtitle}</p>
      )}
      {answer.leagues && (
        <div className="choices answer-profile">
          {answer.editionIds.map((id) => {
            const league = d.editions.find((o) => o.id === id)!;
            return (
              <a key={id} className="choice" href={editionPath(league)}>
                <EditionMark e={league} />
                <span>{editionTitle(league)}</span>
                <ChevronRight size={18} />
              </a>
            );
          })}
          <a className="choice" href="/calendar">
            <CalendarDays size={24} />
            <span>League calendar</span>
            <ArrowUpRight size={18} />
          </a>
        </div>
      )}
      {answer.roster && (
        <>
          <RosterGrid
            items={answer.roster.flatMap((id) =>
              d.players.filter((p) => p.id === id && p.edition === e.id && !p.withdrawn),
            )}
          />
          <p className="caption">
            {answer.note} {answer.club && <a href={teamUrl(club(answer.club), e)}>See team results</a>}
          </p>
        </>
      )}
      {answer.profile && (
        <a className="outline answer-profile" href={playerUrl(answer.profile)}>
          Player profile <ArrowUpRight size={17} />
        </a>
      )}
      {answer.table && answer.tableMetric && (
        <div className="opponents table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Opponent</th>
                <th>Matches</th>
                <th>{labels[answer.tableMetric]}</th>
              </tr>
            </thead>
            <tbody>
              {answer.table.map((t) => (
                <tr key={t.team}>
                  <td>
                    <ClubLink team={club(t.team)} edition={e} size={24} />
                  </td>
                  <td>{t.games}</td>
                  <td>
                    <strong>{show(t.score, answer.tableMetric, 2)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <h2>
            Matches against the{' '}
            {answer.table.filter((t) => t.score === answer.table![0].score).length > 1
              ? 'tied teams'
              : 'selected team'}
          </h2>
        </div>
      )}
      {answer.standingIds &&
        [
          ...new Set(
            d.standings
              .filter((r) => r.edition === e.id && answer.standingIds!.includes(r.team))
              .map((r) => r.pool),
          ),
        ].map((pool) => (
          <div className="answer-standings" key={pool ?? 'main'}>
            {pool && <h2>{pool}</h2>}
            <StandingsTable
              rows={d.standings.filter(
                (r) => r.edition === e.id && r.pool === pool && answer.standingIds!.includes(r.team),
              )}
              edition={e}
              compact
            />
          </div>
        ))}
      {answer.standings && (
        <a className="solid" href={link('standings', e)}>
          See standings <ArrowUpRight size={18} />
        </a>
      )}
      {answer.leagues && answer.matchIds.length > 0 && (
        <SectionTitle>
          {d.matches.some((m) => m.id === answer.matchIds[0] && m.status === 'SCHEDULED')
            ? 'Next matches · Venue times'
            : 'Latest matches'}
        </SectionTitle>
      )}
      {answer.matchIds
        .filter((id) => d.matches.some((m) => m.id === id))
        .map((id) => (
          <MatchRow key={id} m={d.matches.find((m) => m.id === id)!} venue />
        ))}
      {e.source && answer.editionIds.length === 1 && (
        <p className="caption">
          <a href={e.source}>Competition source</a>
        </p>
      )}
    </section>
  );
}
function QuarterSummary({ answer }: { answer: QuarterAnswer }) {
  const { d, club } = useSite();
  const [selected, select] = useState(
    Math.max(
      0,
      answer.parts.findIndex((p) => p.type === 'stats'),
    ),
  );
  const visible = answer.parts[selected];
  return (
    <div className="stack">
      <section className="card quarter-results">
        <h2>{answer.title}</h2>
        <div className="period-buttons" role="group" aria-label="Quarter to inspect">
          {answer.parts.map((part, index) => {
            const group = part.type === 'stats' ? part.groups[0] : undefined;
            const name =
              part.type === 'stats' && group
                ? part.aggregate
                  ? 'All teams'
                  : part.subject === 'player'
                    ? d.players.find((p) => p.id === group.id && p.edition === group.edition)?.name
                    : shortTeam(club(group.team))
                : undefined;
            const score =
              part.type === 'stats' ? show(part.aggregate?.score ?? group!.score, part.metrics[0], 2) : '–';
            return (
              <button
                aria-pressed={index === selected}
                aria-controls="quarter-result"
                type="button"
                key={index}
                onClick={() => select(index)}
              >
                <span>Q{index + 1}</span>
                <strong>{score}</strong>
                <small>{name ?? 'Unavailable'}</small>
              </button>
            );
          })}
        </div>
        <p className="caption">Select a quarter for the match breakdown. Extra time is excluded.</p>
      </section>
      <div id="quarter-result" key={selected}>
        {visible.type === 'stats' ? (
          <AnswerSummary answer={visible} />
        ) : (
          <div className="card">
            <Empty as="h1" title={visible.title}>
              {visible.message}
            </Empty>
          </div>
        )}
      </div>
    </div>
  );
}

function RatingSummary({ answer }: { answer: Extract<Answer, { type: 'ratings' }> }) {
  const { d, person } = useSite();
  const edition = d.editions.find((e) => e.id === answer.editionIds[0])!;
  const query = new URLSearchParams({ stat: answer.metric, sort: answer.ascending ? 'asc' : 'desc' });
  if (answer.last) query.set('lastN', String(answer.last));
  if (answer.team) query.set('team', answer.team);
  if (answer.position) query.set('position', answer.position);
  const ranking = href(d, edition, 'rankings') + '?' + query;
  return (
    <section className="card rating-answer">
      <div className="toolbar">
        <h1>{ratingNames[answer.metric]}</h1>
        <Share />
      </div>
      <p className="caption">
        {answer.scope} · {answer.eligible} eligible players{answer.ascending ? ' · Lowest first' : ''}
      </p>
      <ol className="rating-results">
        {answer.rows.map((row) => {
          const p = person(row.id, edition.id);
          if (!p) return null;
          return (
            <li key={row.id}>
              <span className="rating-rank">#{row.rank}</span>
              <div>
                <Athlete p={{ ...p, position: row.position }} size={40} />
                <p className="caption">
                  {elapsed(row.seconds)} played · {row.games}
                  {row.games < row.appearances ? ' of ' + row.appearances : ''}{' '}
                  {row.appearances === 1 ? 'match' : 'matches'}
                </p>
              </div>
              <strong>{answer.metric === 'adjusted' ? signed(row.score) : row.score.toFixed(2)}</strong>
            </li>
          );
        })}
      </ol>
      <p className="caption">
        {answer.note} Court time is in minutes and seconds.{' '}
        <a className="text-link" href="/about#performance">
          How it works
        </a>
      </p>
      <a className="more-link" href={ranking}>
        Full rankings <ArrowUpRight size={17} />
      </a>
    </section>
  );
}

export function Explore() {
  const { d, e, url } = useSite();
  const q = new URLSearchParams(url.hash.slice(1)).get('q') || url.searchParams.get('q') || '';
  const [result, setResult] = useState<Answer>();
  const [error, setError] = useState('');
  const [tries, retry] = useState(0);
  useEffect(() => {
    if (!q) return;
    const controller = new AbortController();
    fetchJson<{ answer: Answer }>('/api/stats/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: q, editionId: e.id }),
      signal: controller.signal,
    })
      .then((r) => {
        if (!controller.signal.aborted) setResult(r.answer);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [e.id, q, tries]);
  const active =
    result && result.type !== 'help' && result.editionIds.length === 1
      ? d.editions.find((x) => x.id === result.editionIds[0])
      : undefined;
  return (
    <>
      <AskBar initial={q} hero={!q} active={active} />
      {(result?.type === 'games' && result.leagues && result.editionIds.length > 1) ||
      (result?.type === 'help' && result.source) ? (
        <div className="toolbar league-index-link">
          <a className="more-link" href="/competitions">
            All competitions <ArrowUpRight size={17} />
          </a>
        </div>
      ) : (
        <CompetitionBar active={active} />
      )}
      {q ? (
        error ? (
          <div className="card">
            <Retry
              error={error}
              retry={() => {
                setError('');
                retry(tries + 1);
              }}
            />
          </div>
        ) : !result ? (
          <div className="card">
            <Loading name="match reports" />
          </div>
        ) : (
          <>
            {result.interpretation && (
              <p className="interpretation">
                Interpreted as <b>{result.interpretation}</b>. All numbers come from match reports.
              </p>
            )}
            {result.type === 'method' ? (
              <div className="stack about">
                <PerformanceMethod question />
              </div>
            ) : result.type === 'ratings' ? (
              <RatingSummary answer={result} />
            ) : result.type === 'quarters' ? (
              <QuarterSummary answer={result} />
            ) : result.type === 'stats' ? (
              <AnswerSummary answer={result} />
            ) : result.type === 'games' ? (
              <MatchesAnswer answer={result} />
            ) : (
              <div className="card">
                <Empty as="h1" title={result.title}>
                  {result.message}
                  {result.source && (
                    <>
                      {' '}
                      <a href={result.source.href} target="_blank" rel="noreferrer">
                        {result.source.label}
                      </a>
                    </>
                  )}
                </Empty>
                <Ideas options={result.options} />
              </div>
            )}
          </>
        )
      ) : (
        <section className="card">
          <SectionTitle>
            <span className="with-icon">
              <Search size={23} /> Try a question
            </span>
          </SectionTitle>
          <Ideas options={ideas(e)} />
          <p className="caption">
            Search published scores and box scores for {editionTitle(e)} or include a specific competition and
            year. Questions we can’t match may be interpreted by AI. Keep personal information out of
            questions. <a href="/about">How answers work</a>
          </p>
        </section>
      )}
    </>
  );
}
