import { ArrowUpRight, ChevronRight, Trophy } from 'lucide-react';
import { useState } from 'react';
import {
  editionPath,
  editionTitle,
  isResult,
  shortTeam,
  type Edition,
  type Fixture,
  type Standing,
} from '../lib/sport/data';
import { buildRows, labels, rankRows, show, type Metric } from '../lib/sport/metrics';
import {
  featuredLeagues,
  leagueCountry,
  leagueRules,
  nz2026,
  uk2026,
  UK_SUPER_LEAGUE,
  winnerOf,
} from '../lib/sport/leagues';
import { leagueRanking, nslStandings } from '../lib/sport/nsl';
import { champion, deciderLabel } from '../lib/sport/standings';
import { matchUrl, playerUrl, teamUrl } from '../lib/sport/routes';
import { AskBar, CompetitionBar } from './navigation';
import { useLines, useSite } from './context';
import {
  Athlete,
  Avatar,
  Badge,
  ClubLink,
  dateOf,
  EditionMark,
  Empty,
  Loading,
  MatchRow,
  ResultDot,
  Retry,
  SectionTitle,
  Tabs,
} from './common';

export function StandingsTable({
  rows,
  compact = false,
  edition,
}: {
  rows: Standing[];
  compact?: boolean;
  edition?: Edition;
}) {
  const { d, e: active, club } = useSite();
  const e = edition ?? active;
  const series = e.kind === 'SERIES',
    knockout = e.kind === 'TOURNAMENT';
  const games = d.matches
    .filter((m) => m.edition === e.id && !m.final && (!knockout || m.phase === 'POOL'))
    .filter(isResult);
  const showBonus = (nz2026(e) || uk2026(e)) && !compact;
  const showDraws = (!compact && !showBonus) || rows.some((s) => s.draws > 0);
  return (
    <div className={'standings-scroll' + (compact ? ' mini-table' : '')}>
      <table className="standings">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Team</th>
            {showBonus && (
              <>
                <th title="Points">Pts</th>
                <th title="Bonus points">BP</th>
              </>
            )}
            <th title="Played">P</th>
            <th title="Won">W</th>
            {showDraws && <th title="Drawn">D</th>}
            <th title="Lost">L</th>
            {!compact && (
              <>
                <th title="Points for">For</th>
                <th title="Points against">Ag</th>
                <th title="Score differential">+/−</th>
                <th title="Scoring percentage">%</th>
              </>
            )}
            {!showBonus && <th>{series ? 'Diff' : 'Pts'}</th>}
            {!compact && <th>Form</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const team = club(s.team);
            const top = nz2026(e)
              ? 3
              : uk2026(e) || e.series === 'suncorp-super-netball'
                ? 4
                : knockout
                  ? 2
                  : 1;
            return (
              <tr key={s.team} className={s.rank <= top ? 'qualified' : ''}>
                <td>{s.rank}</td>
                <th scope="row">
                  <ClubLink edition={e} team={team} size={compact ? 27 : 33} short={compact} />
                </th>
                {showBonus && (
                  <>
                    <td className="strong">{s.points}</td>
                    <td>{s.bonus ?? '–'}</td>
                  </>
                )}
                <td>{s.played}</td>
                <td>{s.wins}</td>
                {showDraws && <td>{s.draws}</td>}
                <td>{s.losses}</td>
                {!compact && (
                  <>
                    <td>{s.gf}</td>
                    <td>{s.ga}</td>
                    <td>
                      {s.gf > s.ga ? '+' : ''}
                      {s.gf - s.ga}
                    </td>
                    <td>{s.pct.toFixed(1)}</td>
                  </>
                )}
                {!showBonus && (
                  <td className="strong">{series ? (s.gf > s.ga ? '+' : '') + (s.gf - s.ga) : s.points}</td>
                )}
                {!compact && (
                  <td>
                    <div className="form-results">
                      {games
                        .filter((m) => m.home === s.team || m.away === s.team)
                        .slice(0, 5)
                        .reverse()
                        .map((m) => {
                          const winner = winnerOf(m);
                          return (
                            <a
                              key={m.id}
                              title={
                                dateOf(m, e) +
                                ' · ' +
                                club(m.home).name +
                                ' ' +
                                m.hs +
                                '–' +
                                m.aws +
                                ' ' +
                                club(m.away).name
                              }
                              href={matchUrl(m)}
                            >
                              <ResultDot value={!winner ? 'D' : winner === s.team ? 'W' : 'L'} />
                            </a>
                          );
                        })}
                    </div>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
export function Ladder({ compact = false }: { compact?: boolean }) {
  const { d, e, link } = useSite();
  const rows = d.standings.filter((s) => s.edition === e.id);
  const pools = [...new Set(rows.map((s) => s.pool ?? 'Table'))];
  const [pool, select] = useState(pools[0]);
  const series = e.kind === 'SERIES';
  const title = series ? 'Series standings' : pools.length > 1 ? 'Pool standings' : 'Standings';
  const decider = deciderLabel(e);
  return (
    <section className={'card ladder-card' + (compact ? ' compact' : '')}>
      <SectionTitle
        as={compact ? 'h2' : 'h1'}
        action={compact && rows.length ? 'Full table' : undefined}
        href={compact && rows.length ? link('standings') : undefined}
      >
        {title}
      </SectionTitle>
      {!rows.length && (
        <Empty
          title={
            e.series === UK_SUPER_LEAGUE
              ? 'Netball Super League fixtures'
              : 'The first round is still to come'
          }
          action={
            <a href={link('matches')} className="outline">
              See fixtures <ArrowUpRight size={17} />
            </a>
          }
        >
          {e.series === UK_SUPER_LEAGUE ? (
            <>
              Browse all 14 rounds. Times are local to the venue. We flag any start times that differ between
              listings.
              {d.editions.filter(uk2026).map((season) => (
                <a key={season.id} href={editionPath(season)} className="text-link archive-link">
                  2026 results and player stats
                </a>
              ))}
            </>
          ) : (
            leagueRules(e) || 'The ladder will appear after the first results.'
          )}
        </Empty>
      )}
      {compact && pools.length > 1 && (
        <Tabs items={pools.map((p) => [p, p])} value={pool} onChange={select} label="Pool" />
      )}
      {pools
        .filter((name) => !compact || pool === name)
        .map((name) => (
          <div className="pool-table" key={name}>
            {pools.length > 1 && !compact && <h2>{name}</h2>}
            <StandingsTable rows={rows.filter((s) => (s.pool ?? 'Table') === name)} compact={compact} />
          </div>
        ))}
      {rows.length > 0 && !compact && (
        <p className="caption">
          {series
            ? 'Teams are ordered by Test wins. Diff is points scored minus points conceded.'
            : e.kind === 'TOURNAMENT'
              ? 'The top two in each pool advance to the semi-finals. A win is worth two points and a draw one.'
              : leagueRules(e)}{' '}
          Form reads from oldest to newest. {uk2026(e) && <a href={nslStandings}>NSL standings</a>}
        </p>
      )}
      {decider && (
        <p className="caption">
          {decider} <a href={e.source}>Series report</a>
        </p>
      )}
      {series && compact && <Winner />}
    </section>
  );
}
export function Winner() {
  const { d, e, club } = useSite();
  const id = champion(d, e);
  if (!id) return null;
  return (
    <div className="winner">
      <Trophy size={25} />
      <div>
        <small>
          {e.kind === 'TOURNAMENT'
            ? 'Gold medallists'
            : e.kind === 'SERIES'
              ? 'Series winners'
              : e.season + ' premiers'}
        </small>
        <a href={teamUrl(club(id), e)}>
          {club(id).name} <ArrowUpRight size={18} />
        </a>
      </div>
    </div>
  );
}
export function StandingsPage() {
  const { link, d, e } = useSite();
  const finals = d.matches.some((m) => m.edition === e.id && (m.final || m.phase === 'MEDAL_MATCHES'));
  return (
    <div className="stack">
      <Ladder />
      {finals && (
        <section className="card">
          <SectionTitle href={link('bracket')} action="All finals">
            Finals
          </SectionTitle>
          {d.matches
            .filter((m) => m.edition === e.id && (m.final || m.phase === 'MEDAL_MATCHES'))
            .slice(0, 2)
            .map((m) => (
              <MatchRow key={m.id} m={m} venue />
            ))}
        </section>
      )}
      {e.kind === 'TOURNAMENT' && <Winner />}
    </div>
  );
}
function Leaders() {
  const { d, e, person, club, link } = useSite();
  const uk = uk2026(e);
  const { lines, stats, loading, error, retry } = useLines(!uk);
  if (!stats) return null;
  const rows = uk ? [] : buildRows(d, [e.id], lines, 'player');
  const roster = uk ? d.players.filter((p) => p.edition === e.id) : [];
  const metrics: Metric[] = uk
    ? ['goals', 'feeds', 'intercepts', 'twos']
    : ['goals', 'assists', 'intercepts', nz2026(e) ? 'twos' : 'netPoints'];
  return (
    <section className="leaders">
      <SectionTitle href={link('rankings')} action="All rankings">
        {uk ? 'Regular-season leaders' : 'Player leaders'}
      </SectionTitle>
      {loading ? (
        <Loading name="player leaders" />
      ) : error ? (
        <Retry error={error} retry={retry} />
      ) : (
        <div className="leader-grid">
          {metrics.map((k) => {
            const list = uk
              ? leagueRanking(roster, k)
                  .slice(0, 3)
                  .map(({ player, games, rank, result }) => ({ id: player.id, games, rank, result }))
              : rankRows(rows, k)
                  .slice(0, 3)
                  .map((r) => ({ ...r, games: r.rows.length }));
            if (!list.length) return null;
            const first = person(list[0].id)!;
            return (
              <section key={k} className="card leader">
                <a className="leader-heading" href={link('rankings') + '?stat=' + k}>
                  {labels[k]}
                  <ChevronRight size={19} />
                </a>
                <a href={playerUrl(first)} className="first-leader">
                  <div>
                    <strong>{show(list[0].result)}</strong>
                    <b>{first.name}</b>
                    <small>
                      {shortTeam(club(first.team))} · {list[0].games} matches
                    </small>
                  </div>
                  <Avatar p={first} size={80} />
                </a>
                {list.slice(1).map((r) => (
                  <div key={r.id} className="leader-row">
                    <span>{r.rank}</span>
                    <Athlete p={person(r.id)!} size={30} detail={false} />
                    <b>{show(r.result)}</b>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
export function ExploreDraws() {
  const { d, e } = useSite();
  const latest = featuredLeagues(d.editions);
  const draws = [
    ...latest,
    ...d.editions.filter((a) => !latest.includes(a)).sort((a, b) => b.season - a.season),
  ].filter((a) => a.id !== e.id);
  return (
    <section className="leaders">
      <SectionTitle action="All competitions" href="/competitions">
        More competitions
      </SectionTitle>
      <div className="draw-grid">
        {draws.slice(0, 3).map((x) => (
          <a className="card draw-link" key={x.id} href={editionPath(x)}>
            <EditionMark e={x} />
            <span>
              {editionTitle(x)}
              <small>
                {x.series === 'commonwealth-games-netball'
                  ? x.name
                  : [leagueCountry(x), d.matches.filter((m) => m.edition === x.id).length + ' matches']
                      .filter(Boolean)
                      .join(' · ')}
              </small>
            </span>
            <ChevronRight size={21} />
          </a>
        ))}
      </div>
    </section>
  );
}
export function Home() {
  const { d, e, link, club, user } = useSite();
  const selected = d.matches.filter((m) => m.edition === e.id);
  const results = selected.filter((m) => m.status === 'COMPLETED');
  const upcoming = selected.filter((m) => m.status === 'SCHEDULED').reverse();
  const live = selected.filter((m) => m.status === 'LIVE');
  const pending = selected.filter((m) => m.status === 'AWAITING_RESULT');
  const latest = results.length > 0 ? results : upcoming.length ? upcoming : pending;
  const favourite = user?.teams
    .map((id) => selected.find((m) => m.home === id || m.away === id))
    .find(Boolean);
  return (
    <>
      <AskBar hero />
      <CompetitionBar />
      {live.length > 0 && (
        <section className="card live-panel">
          <SectionTitle href={link('live')} action="Match centre">
            Live now
          </SectionTitle>
          {live.map((m) => (
            <MatchRow m={m} key={m.id} />
          ))}
        </section>
      )}
      {favourite && (
        <div className="follow-bar">
          <a href="/settings">
            My teams <ChevronRight size={16} />
          </a>
          {user?.teams
            .filter((id) => d.entries.some((x) => x.team === id && x.edition === e.id))
            .map((id) => (
              <ClubLink key={id} team={club(id)} short />
            ))}
        </div>
      )}
      <div className="home-grid">
        <section className="card result-card">
          <SectionTitle href={link('matches')} action="All matches">
            {results.length ? 'Latest results' : upcoming.length ? 'Upcoming matches' : 'Awaiting results'}
          </SectionTitle>
          {latest.slice(0, 4).map((m: Fixture) => (
            <MatchRow key={m.id} m={m} />
          ))}
          {!latest.length && <Empty title="No fixtures available">Check the full draw for updates.</Empty>}
        </section>
        <Ladder compact />
      </div>
      {results.length > 0 && upcoming.length > 0 && (
        <section className="card coming">
          <SectionTitle action="Fixtures" href={link('matches') + '?view=upcoming'}>
            Coming up
          </SectionTitle>
          {upcoming.slice(0, 2).map((m) => (
            <MatchRow key={m.id} m={m} venue />
          ))}
        </section>
      )}
      <Leaders />
      {e.kind === 'TOURNAMENT' && (
        <section className="card podium">
          <SectionTitle action="Finals" href={link('bracket')}>
            Medallists
          </SectionTitle>
          <div>
            {['Gold', 'Silver', 'Bronze'].map((label, i) => {
              const m = results.find((m) => m.label?.includes(i === 2 ? 'Bronze' : 'Gold'));
              if (!m || !isResult(m)) return null;
              const id = m.hs > m.aws !== (i === 1) ? m.home : m.away;
              return (
                <a className="medal" key={id} href={teamUrl(club(id), e)}>
                  <Badge team={club(id)} size={42} />
                  <span>
                    <small>{label}</small>
                    {club(id).name}
                  </span>
                </a>
              );
            })}
          </div>
        </section>
      )}
      <ExploreDraws />
    </>
  );
}
