import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronRight, Search } from 'lucide-react';
import type { Answer, GameAnswer, StatAnswer, StatGroup, StatSample } from '../lib/sport/questions';
import { labels, description, metricNotes, show, type Metric } from '../lib/sport/metrics';
import { editionTitle, shortTeam, type Edition } from '../lib/sport/data';
import { matchUrl, playerUrl, teamUrl } from '../lib/sport/routes';
import { useSite } from './context';
import { fetchJson } from './context';
import { Athlete, Badge, ClubLink, Empty, Loading, MatchRow, Retry, SectionTitle, Share } from './common';
import { AskBar, CompetitionBar } from './navigation';

export const ideas = (e: Edition) =>
  e.kind === 'TOURNAMENT'
    ? [
        'Who won gold at Glasgow?',
        'Biggest win in Glasgow',
        'Australia results in Glasgow',
        'Who won the bronze medal?',
        'Pool A standings',
        'New Zealand results',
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
          'Top 5 players for intercepts',
          'Who scored the most Super Shots in 2025?',
          'Compare Grace Nweke and Donnell Wallam',
          'Who had the most assists in the grand final?',
          'Most gains by a goal keeper',
          'Vixens results against Fever',
          'Most goals in the fourth quarter',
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
  if (k === 'margin' && answer.single) return 'point margin';
  return description(k, answer.mode).replace(/^./, (letter) => letter.toLowerCase());
}
export function StatBars({ series, metric }: { series: StatSample[]; metric: Metric }) {
  const { d, club } = useSite();
  const matches = [...series].reverse();
  const values = matches.map((s) => s.values[metric] ?? 0);
  if (!matches.length) return null;
  const max = Math.max(1, ...values),
    min = Math.min(0, ...values);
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
            <span>{show(n, undefined, 2)}</span>
          </div>
        ))}
        {matches.map((item, i) => {
          const m = d.matches.find((m) => m.id === item.game)!;
          const opponent = club(m.home === item.team ? m.away : m.home);
          const v = values[i];
          const name = opponent.name + ' · ' + show(item.values[metric], metric) + ' ' + labels[metric];
          return (
            <a key={item.game} className="bar" href={matchUrl(m)} aria-label={name}>
              <span className="bar-tooltip" aria-hidden="true">
                {opponent.abbreviation} · {show(item.values[metric], metric)}
              </span>
              <span
                className={'fill' + (v < 0 ? ' negative' : '')}
                style={{
                  bottom: (v < 0 ? zero + (100 * v) / range : zero) + '%',
                  height: (Math.abs(v) * 100) / range + '%',
                }}
              />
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
  const p = d.players.find((p) => answer.editionIds.includes(p.edition) && p.id === group.id);
  const team = club(group.team);
  const e = d.editions.find((e) => e.id === answer.editionIds[0])!;
  if (big) return <a href={p ? playerUrl(p) : teamUrl(team, e)}>{p?.name ?? team.name}</a>;
  return p ? <Athlete p={p} size={38} detail={false} /> : <ClubLink team={team} size={30} edition={e} />;
}
function BigStat({ answer, group }: { answer: StatAnswer; group: StatGroup }) {
  const { club, d } = useSite();
  const k = answer.metrics[0];
  const m = d.matches.find((m) => m.id === group.series[0]?.game);
  const e = d.editions.find((e) => e.id === m?.edition)!;
  const team = club(group.team);
  return (
    <section className="card stat-feature">
      <h1>
        <ResultIdentity answer={answer} group={group} big />
      </h1>
      <div className="big-value">
        <strong>{show(group.score, k)}</strong> <span>{figureLabel(k, answer)}</span>
      </div>
      <div className="result-context">
        {answer.subject === 'player' && <ClubLink team={team} size={29} edition={e} />}
        <span>
          {group.games} {group.games === 1 ? 'match' : 'matches'}
        </span>
        {answer.ties > 1 && !answer.compare && <span>Joint first · {answer.ties} tied</span>}
      </div>
      {group.series.length > 1 ? (
        <StatBars series={group.series} metric={k} />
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
      <SectionTitle action={<Share />}>Match breakdown</SectionTitle>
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
              <th aria-label="Match" />
            </tr>
          </thead>
          <tbody>
            {group.series.map((s) => {
              const m = d.matches.find((item) => item.id === s.game)!;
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
  const keys = Object.keys(group.values).filter((key) => group.values[key as Metric] !== null) as Metric[];
  const hasMatch = answer.single && multiple;
  const scope = answer.scope === editionTitle(e) ? '' : answer.scope.replace(editionTitle(e) + ' · ', '');
  const visible = expanded ? rows : rows.slice(0, 5);
  const title = answer.single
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
          <span>{answer.single ? 'Single match' : answer.heading}</span>
        </div>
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
                      <th title="Matches">{hasMatch ? 'Date' : 'M'}</th>
                      <th>{labels[k]}</th>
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
                          <td>
                            {match ? (
                              <a href={matchUrl(match)}>
                                {new Date(match.start).toLocaleDateString('en-GB', {
                                  day: 'numeric',
                                  month: 'short',
                                  timeZone: 'UTC',
                                })}
                              </a>
                            ) : (
                              g.games
                            )}
                          </td>
                          <td className="strong">{show(g.score, k)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <dl className="stat-list">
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
      {answer.compare && (
        <div className="card">
          <SectionTitle>Head to head</SectionTitle>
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
      {rows.slice(0, answer.compare ? 2 : 1).map((g, i) => (
        <AnswerBreakdown answer={answer} group={g} key={i} />
      ))}
      <p className="caption">
        Calculated from published match reports. Open a match to check the source.{' '}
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
        {answer.winner && <Badge team={club(answer.winner)} size={66} />}
        <h1>{answer.title}</h1>
      </div>
      {answer.subtitle !== answer.scope && <p>{answer.subtitle}</p>}
      {answer.standings && (
        <a className="solid" href={link('standings', e)}>
          See standings <ArrowUpRight size={18} />
        </a>
      )}
      {answer.matchIds.map((id) => (
        <MatchRow key={id} m={d.matches.find((m) => m.id === id)!} venue />
      ))}
      {e.source && (
        <p className="caption">
          <a href={e.source}>Competition source</a>
        </p>
      )}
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
  return (
    <>
      <AskBar initial={q} hero={!q} />
      <CompetitionBar
        active={
          result && result.type !== 'help' && result.editionIds.length === 1
            ? d.editions.find((x) => x.id === result.editionIds[0])
            : undefined
        }
      />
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
            {result.type === 'stats' ? (
              <AnswerSummary answer={result} />
            ) : result.type === 'games' ? (
              <MatchesAnswer answer={result} />
            ) : (
              <div className="card">
                <Empty title={result.title}>{result.message}</Empty>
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
            year. Questions we can’t match may be interpreted by AI. Keep personal information out of questions.{' '}
            <a href="/about">How answers work</a>
          </p>
        </section>
      )}
    </>
  );
}
