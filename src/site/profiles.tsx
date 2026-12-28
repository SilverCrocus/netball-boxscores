import { useMemo, useState, type CSSProperties } from 'react';
import { ArrowUpRight, ArrowLeftRight, ChevronRight, ChevronDown, Search, X } from 'lucide-react';
import {
  byDate,
  editionTitle,
  involves,
  memberOf,
  playerClubs,
  isResult,
  shortTeam,
  stageName,
  type Team,
  type Player,
  type Fixture,
} from '../lib/sport/data';
import { positionWords, words } from '../lib/sport/language';
import { playerUrl, teamUrl, matchUrl, profileInEdition } from '../lib/sport/routes';
import {
  buildRows,
  description,
  labels,
  metricNotes,
  rankRows,
  selectableMetrics,
  show,
  total,
  value,
  type StatRow,
  type Metric,
  type Mode,
} from '../lib/sport/metrics';
import { leagueRanking, leagueTotals, leagueValue, nslMetrics, nslStatistics } from '../lib/sport/nsl';
import { nz2026, uk2026 } from '../lib/sport/leagues';
import { teamRatings } from '../lib/sport/ratings';
import { performanceBoard } from '../lib/sport/performance';
import { PerformancePanel } from './performance';
import { elapsed } from '../lib/sport/game';
import { sumTimes } from '../lib/sport/court';
import {
  Athlete,
  Avatar,
  Badge,
  ClubLink,
  dateOf,
  Empty,
  Loading,
  MatchRow,
  Pick,
  reportedDetail,
  ResultDot,
  Retry,
  Save,
  SectionTitle,
  Share,
  Tabs,
} from './common';
import { StatBars } from './explore';
import { useLines, useSite } from './context';

export function teamTint(team: Team): CSSProperties {
  return { '--team': /^#[a-f0-9]{6}$/i.test(team.color ?? '') ? team.color : '#304463' } as CSSProperties;
}
export function positions() {
  return [
    ['', 'All positions'] as const,
    ...Object.entries(positionWords).map(([id, name]) => [id, id + ' · ' + name] as const),
  ];
}
export function useRoster() {
  const { d, e, club } = useSite();
  const players = useMemo(
    () =>
      d.players
        .filter((p) => p.edition === e.id && !p.withdrawn)
        .sort((a, b) => a.name.localeCompare(b.name, 'en')),
    [d, e.id],
  );
  const teams = d.entries
    .filter((x) => x.edition === e.id)
    .map((x) => club(x.team))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const active = d.matches.some((m) => m.edition === e.id && isResult(m));
  return { teams, players, active };
}
export function StatsUnavailable({ players = true }: { players?: boolean }) {
  const { link, d, e } = useSite();
  const finals = d.matches.some((m) => m.edition === e.id && isResult(m));
  const title = finals
    ? players
      ? 'Player stats are unavailable'
      : 'No match stats yet'
    : 'The season hasn’t started';
  return (
    <Empty
      title={title}
      action={
        <a className="outline" href={link('matches')}>
          See {finals ? 'results' : 'fixtures'}
          <ArrowUpRight size={16} />
        </a>
      }
    >
      {finals
        ? 'We have final scores and squad lists for ' +
          editionTitle(e) +
          '. Individual appearances and box scores haven’t been published here.'
        : 'Stats appear after the first completed match with a published report.'}
    </Empty>
  );
}
export function Teams() {
  const { club, d, e, link } = useSite();
  const { teams, players } = useRoster();
  const [pool, setPool] = useState('');
  const standings = d.standings.filter((s) => s.edition === e.id);
  const pools = [...new Set(standings.map((s) => s.pool).filter((x): x is string => !!x))].sort();
  const rows = teams.filter((t) => !pool || standings.some((s) => s.team === t.id && s.pool === pool));
  return (
    <div className="stack">
      <div className="page-heading toolbar">
        <h1>Teams</h1>
        {pools.length > 0 ? (
          <Tabs
            label="Pool"
            items={[['', 'All teams'], ...pools.map((x) => [x, x] as const)]}
            value={pool}
            onChange={setPool}
          />
        ) : (
          <a className="more-link" href={link('standings')}>
            Standings
            <ArrowUpRight size={18} />
          </a>
        )}
      </div>
      <div className="team-index">
        {rows.map((t) => {
          const record = standings.find((row) => row.team === t.id);
          const games = d.matches.filter((m) => m.edition === e.id && involves(m, t.id));
          const latest = games.filter(isResult)[0] ?? games.at(-1);
          return (
            <section key={t.id} style={teamTint(t)} className="card team-card">
              <div className="toolbar">
                <span>{record?.pool ?? t.abbreviation}</span>
                <Save type="teams" id={t.id} mini />
              </div>
              <a href={teamUrl(t, e)}>
                <Badge team={t} size={92} />
                <h2>{t.name}</h2>
                <p>
                  {record
                    ? '#' +
                      record.rank +
                      ' · ' +
                      record.wins +
                      'W ' +
                      record.draws +
                      'D ' +
                      record.losses +
                      'L'
                    : games.length + ' fixtures'}
                </p>
              </a>
              {latest && (
                <a className="team-last" href={matchUrl(latest)}>
                  <span>
                    <small>{isResult(latest) ? 'Last match' : 'First match'}</small>
                    {isResult(latest)
                      ? [
                          latest.home === t.id ? latest.hs : latest.aws,
                          latest.home === t.id ? latest.aws : latest.hs,
                        ].join('–')
                      : dateOf(latest, e, 'date')}
                    {' v '}
                    {shortTeam(club(latest.home === t.id ? latest.away : latest.home))}
                  </span>
                  <ChevronRight size={17} />
                </a>
              )}
            </section>
          );
        })}
      </div>
      {!players.length && <p className="caption">Squad lists will appear as they become available.</p>}
    </div>
  );
}

export function SearchField({
  text,
  update,
  placeholder,
}: {
  text: string;
  update: (q: string) => void;
  placeholder: string;
}) {
  return (
    <div className="inline-search">
      <Search size={21} />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={text}
        autoComplete="off"
        onChange={(ev) => update(ev.target.value)}
      />
      {text && (
        <button aria-label="Clear search" onClick={() => update('')}>
          <X size={17} />
        </button>
      )}
    </div>
  );
}
export function RosterGrid({ items }: { items: Player[] }) {
  const { club } = useSite();
  return (
    <div className="player-index">
      {items.map((p) => (
        <a href={playerUrl(p)} key={p.id} className="player-item">
          <Avatar p={p} size={58} />
          <div>
            <b>{p.name}</b>
            <small>
              {[p.position, ...playerClubs(p).map((id) => shortTeam(club(id)))].filter(Boolean).join(' · ')}
              {p.captain ? ' · Captain' : ''}
            </small>
          </div>
          <ChevronRight size={18} />
        </a>
      ))}
    </div>
  );
}
export function Players() {
  const { link, e, v, club } = useSite();
  const { teams, players } = useRoster();
  const [q, search] = useState('');
  const [team, setTeam] = useState(
    teams.find((t) => t.slug === v.params.get('team') || t.id === v.params.get('team'))?.id ?? '',
  );
  const [role, setRole] = useState('');
  const term = words(q);
  const shown = players.filter(
    (p) =>
      (!team || memberOf(p, team)) &&
      (!role || p.position === role) &&
      [
        p.name,
        ...p.aliases,
        ...playerClubs(p).map((id) => club(id).name),
        positionWords[p.position] || '',
      ].some((s) => words(s).includes(term)),
  );
  return (
    <div className="stack">
      <div className="page-heading toolbar">
        <h1>Players</h1>
        {players.length > 0 && (
          <a href={link('compare/players')} className="outline">
            <ArrowLeftRight size={18} />
            Compare
          </a>
        )}
      </div>
      <section className="card">
        {players.length > 0 ? (
          <>
            <div className="toolbar">
              <SearchField text={q} update={search} placeholder="Find a player" />
              <div className="control-row">
                <Pick
                  items={[['', 'All teams'], ...teams.map((t) => [t.id, t.name] as const)]}
                  label="Team"
                  value={team}
                  select={setTeam}
                />
                <Pick items={positions()} value={role} label="Position" select={setRole} />
              </div>
            </div>
            {shown.length ? (
              <>
                <p className="count-label">
                  {shown.length} {shown.length === 1 ? 'player' : 'players'} · {editionTitle(e)}
                </p>
                <RosterGrid items={shown} />
              </>
            ) : (
              <Empty
                title="No matching players"
                action={
                  <button
                    className="outline"
                    onClick={() => {
                      setTeam('');
                      setRole('');
                      search('');
                    }}
                  >
                    Clear filters
                  </button>
                }
              >
                Try a different name or team.
              </Empty>
            )}
          </>
        ) : (
          <Empty
            title="Squads haven’t been announced here"
            action={
              <a className="outline" href={link('teams')}>
                View teams
              </a>
            }
          >
            See the participating teams and the draw for {editionTitle(e)}.
          </Empty>
        )}
      </section>
    </div>
  );
}
function SummaryStrip({ stats }: { stats: [string, string | number][] }) {
  return (
    <dl className="summary-strip">
      {stats.map(([name, v]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
function ProfileHeading({ team, p }: { team: Team; p?: Player }) {
  const { link, club } = useSite();
  const credit = p && (p.photoCredit || p.photoSourceUrl || p.photoLicense);
  const data = p
    ? [
        p.withdrawn
          ? 'Withdrew before the tournament'
          : p.position
            ? (positionWords[p.position] ?? p.position)
            : 'Selected squad',
        p.nationality,
        p.height?.replace(/\)$/, ''),
        p.captain ? 'Captain' : null,
      ].filter(Boolean)
    : [];
  return (
    <div className="profile-head" style={teamTint(team)}>
      <div className="profile-symbol">
        {p ? <Avatar p={p} full size={136} /> : <Badge team={team} size={129} />}
      </div>
      <div className="profile-info">
        {p?.otherTeams?.map((id) => (
          <ClubLink key={id} team={club(id)} size={27} />
        ))}
        {p && <ClubLink team={team} size={27} />}
        <h1>{p ? p.name : team.name}</h1>
        <p>{p ? data.join(' · ') : team.abbreviation}</p>
        {p && credit && (
          <p className="credit">
            Photo by{' '}
            {p.photoSourceUrl && /^https:\/\//.test(p.photoSourceUrl) ? (
              <a href={p.photoSourceUrl} rel="noreferrer">
                {p.photoCredit || 'Wikimedia Commons'}
              </a>
            ) : (
              p.photoCredit
            )}
            {p.photoLicense === 'CC BY-SA 4.0' ? (
              <>
                {' '}
                ·{' '}
                <a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="noreferrer">
                  CC BY-SA 4.0
                </a>{' '}
                · cropped
              </>
            ) : p.photoLicense ? (
              ' · ' + p.photoLicense
            ) : (
              ''
            )}
          </p>
        )}
      </div>
      <div className="row-actions">
        {p && p.nsl?.totals.length === 0 ? null : p ? (
          <a href={link('compare/players') + '?left=' + p.id} className="outline">
            <ArrowLeftRight size={19} />
            Compare
          </a>
        ) : (
          <Save type="teams" id={team.id} />
        )}
        <Share />
      </div>
    </div>
  );
}
function OtherEditions({ person, team }: { person?: Player; team?: Team }) {
  const { d, e } = useSite();
  const options = d.editions.filter(
    (x) =>
      x.id !== e.id &&
      (person
        ? profileInEdition(d, person, x.id)
        : team && d.entries.some((t) => t.edition === x.id && t.team === team.id)),
  );
  if (!options.length) return null;
  return (
    <section className="card also-in">
      <h3>Other competitions and seasons</h3>
      {options.map((o) => (
        <a key={o.id} href={person ? playerUrl(profileInEdition(d, person, o.id)!) : teamUrl(team!, o)}>
          {editionTitle(o)} <ArrowUpRight size={16} />
        </a>
      ))}
    </section>
  );
}

function TeamFixtures({ games, team }: { games: Fixture[]; team: Team }) {
  const { link } = useSite();
  const ordered = [
    ...games.filter((m) => m.status === 'SCHEDULED').sort((a, b) => byDate(b, a)),
    ...games.filter((m) => m.status !== 'SCHEDULED'),
  ];
  return (
    <section className="card match-group">
      <SectionTitle href={link('matches') + '?team=' + team.slug} action="All matches">
        {ordered[0]?.status === 'SCHEDULED' ? 'Upcoming matches' : 'Recent results'}
      </SectionTitle>
      {ordered.slice(0, 5).map((m) => (
        <MatchRow m={m} key={m.id} focus={team.id} />
      ))}
      {!games.length && <Empty title="No matches available" />}
    </section>
  );
}
export function TeamPage() {
  const { d, e, v, person, link } = useSite();
  const team = v.team!;
  const roster = useRoster().players.filter((p) => memberOf(p, team.id));
  const games = d.matches.filter((m) => m.edition === e.id && involves(m, team.id));
  const table = d.standings.find((s) => s.edition === e.id && s.team === team.id);
  const rating = teamRatings(d, e).find((t) => t.entity.id === team.id);
  const { lines, stats, loading, error, retry } = useLines();
  const teamRows = buildRows(d, [e.id], lines, 'team').filter((r) => r.id === team.id);
  const playerRows = buildRows(d, [e.id], lines, 'player').filter((r) => r.team === team.id);
  return (
    <div className="stack">
      <section className="card profile-card">
        <ProfileHeading team={team} />
        {table && (
          <SummaryStrip
            stats={[
              [table.pool || 'Standing', '#' + table.rank],
              ['Played', table.played],
              ['Won', table.wins],
              ['Drawn', table.draws],
              ['Lost', table.losses],
              ['Power', show(rating?.rating)],
            ]}
          />
        )}
        {table && (
          <p className="caption">
            {e.kind === 'LEAGUE'
              ? 'Standings cover the regular season. '
              : table.pool
                ? 'Standings cover pool matches. '
                : ''}
            <a href={link('rankings') + '?view=teams'}>Power ratings</a> include all completed matches.
          </p>
        )}
      </section>
      <div className="side-grid">
        <TeamFixtures games={games} team={team} />
        <section className="card">
          <SectionTitle href={link('standings')} action="Standings">
            Team stats
          </SectionTitle>
          {loading ? (
            <Loading name="team stats" />
          ) : error ? (
            <Retry error={error} retry={retry} />
          ) : teamRows.length ? (
            <>
              <dl className="stat-list">
                {(stats
                  ? [
                      'points',
                      'against',
                      'goals',
                      'accuracy',
                      'gains',
                      'intercepts',
                      'feeds',
                      uk2026(e) ? 'twos' : 'assists',
                    ]
                  : ['points', 'against', 'margin', 'winRate']
                ).map((k) => (
                  <div key={k}>
                    <dt>{labels[k as Metric]}</dt>
                    <dd>{show(total(teamRows, k as Metric), k as Metric)}</dd>
                  </div>
                ))}
              </dl>
              <p className="caption">
                Across {teamRows.length} completed matches, including finals where played.
              </p>
            </>
          ) : (
            <Empty title="No results yet" />
          )}
        </section>
      </div>
      {(playerRows.length > 0 || uk2026(e)) && (
        <section className="card">
          <SectionTitle href={link('rankings') + '?team=' + team.id} action="Rankings">
            {uk2026(e) ? 'Regular-season leaders' : 'Team leaders'}
          </SectionTitle>
          <div className="club-leaders">
            {(['goals', uk2026(e) ? 'feeds' : 'assists', 'gains', 'intercepts'] as Metric[]).map((k) => {
              const top = uk2026(e)
                ? leagueRanking(roster, k, { team: team.id })[0]
                : rankRows(playerRows, k)[0];
              const p = top && ('player' in top ? top.player : person(top.id));
              return (
                p && (
                  <div key={k}>
                    <span>{labels[k]}</span>
                    <strong>{show(top.result, k)}</strong>
                    <Athlete p={p} size={36} detail={false} />
                  </div>
                )
              );
            })}
          </div>
        </section>
      )}
      <section className="card">
        <SectionTitle>Squad</SectionTitle>
        {roster.length > 0 && roster.every((p) => !p.position) && (
          <p className="caption squad-info">Selected players. Primary positions are unavailable.</p>
        )}
        {roster.length ? <RosterGrid items={roster} /> : <Empty title="Squad not published yet" />}
      </section>
      <OtherEditions team={team} />
    </div>
  );
}

export const modes = [
  ['total', 'Totals'],
  ['average', 'Per match'],
  ['per60', 'Per 60'],
] as const;
export const segments = [
  [
    'Scoring',
    [
      'goals',
      'points',
      'attempts',
      'accuracy',
      'misses',
      'singles',
      'oneAccuracy',
      'twos',
      'twoAttempts',
      'twoAccuracy',
      'rebounds',
    ],
  ],
  ['Attack', ['assists', 'feeds', 'feedAttempts', 'receives', 'secondPhase', 'attack']],
  [
    'Defence',
    [
      'gains',
      'intercepts',
      'deflections',
      'deflectionsWithGain',
      'pickups',
      'blocks',
      'gainRatio',
      'defence',
    ],
  ],
  [
    'Possession and penalties',
    [
      'turnovers',
      'unforced',
      'interceptsThrown',
      'penalties',
      'contacts',
      'obstructions',
      'badPasses',
      'badHands',
      'breaks',
      'offsides',
      'held',
    ],
  ],
  [
    'Match time',
    ['games', 'minutes', 'plusMinus', 'quarters', 'wins', 'draws', 'losses', 'winRate', 'netPoints'],
  ],
] satisfies [string, Metric[]][];

export function specialities(p: Player): Metric[] {
  return p.position === 'GS' || p.position === 'GA'
    ? ['goals', 'attempts', 'accuracy', 'points', 'twos', 'assists', 'rebounds', 'netPoints']
    : ['GD', 'GK', 'WD'].includes(p.position)
      ? ['intercepts', 'gains', 'deflections', 'pickups', 'rebounds', 'penalties', 'netPoints']
      : ['assists', 'feeds', 'receives', 'gains', 'intercepts', 'turnovers', 'netPoints'];
}
function PlayerLog({ p, rows }: { p: Player; rows: StatRow[] }) {
  const { club, e } = useSite();
  const [category, setCategory] = useState('');
  const fields: Metric[] = category ? segments.find((s) => s[0] === category)![1] : specialities(p);
  const timed = !category && rows.some((row) => row.bibSeconds);
  const columns = [
    ...new Set<Metric>(['minutes', ...(!category ? ['plusMinus' as const] : []), ...fields]),
  ].filter((k) => rows.some((row) => total([row], k) !== null));
  return (
    <section className="card">
      <div className="toolbar">
        <h2>Match log</h2>
        <Pick
          value={category}
          items={[['', 'Key stats'], ...segments.map(([name]) => [name, name] as const)]}
          label="Match log stats"
          select={setCategory}
        />
      </div>
      <div className="table-scroll">
        <table className="detail-table match-log">
          <thead>
            <tr>
              <th>Date</th>
              <th>Opponent</th>
              <th>Result</th>
              {columns.map((k) => (
                <th key={k}>{timed && k === 'minutes' ? 'Time' : k === 'plusMinus' ? '+/−' : labels[k]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const m = row.match;
              return (
                <tr key={m.id}>
                  <td>
                    <a href={matchUrl(m)}>{dateOf(m, e, 'date')}</a>
                  </td>
                  <th scope="row">
                    <a href={matchUrl(m)} className="identity">
                      <Badge team={club(row.opponent)} size={26} />
                      <span>{shortTeam(club(row.opponent))}</span>
                    </a>
                  </th>
                  <td>
                    <a className="log-result" href={matchUrl(m)}>
                      <ResultDot value={row.outcome} />
                      {m.home === row.team ? m.hs + '–' + m.aws : m.aws + '–' + m.hs}
                    </a>
                  </td>
                  {columns.map((k) => (
                    <td key={k}>
                      {timed && k === 'minutes'
                        ? row.bibSeconds
                          ? elapsed(sumTimes(row.bibSeconds))
                          : '–'
                        : show(total([row], k), k)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="caption">
        Scores show {p.otherTeams?.length ? 'the player’s team that day' : shortTeam(club(p.team))} first.
        Open any opponent to see the box score.
        {timed &&
          ' Time and plus-minus use verified minutes and seconds. Select Match time for official whole minutes.'}
      </p>
    </section>
  );
}
function PlayerReport({ p, rows, all }: { p: Player; rows: StatRow[]; all: StatRow[] }) {
  const { d, e, link } = useSite();
  const [mode, setMode] = useState<Mode>('total');
  const things = selectableMetrics('player', e.doubles, true).filter((k) =>
    rows.some((r) => total([r], k) !== null),
  );
  const preferred = specialities(p).filter((k) => things.includes(k));
  const [measure, setMeasure] = useState<Metric>(preferred[0] ?? 'minutes');
  const series = rows.map((x) => ({
    game: x.match.id,
    team: x.team,
    values: { [measure]: total([x], measure) },
  }));
  const playerRating = useMemo(
    () =>
      nz2026(e)
        ? undefined
        : performanceBoard(
            d.players.filter((x) => x.edition === e.id),
            all,
          ).get(p.id),
    [d, e, p.id, all],
  );
  const rank = rankRows(all, measure).find((x) => x.id === p.id);
  return (
    <>
      {!nz2026(e) && <PerformancePanel result={playerRating} appearances={rows.length} />}
      <div className="pair-grid">
        <section className="card form-chart">
          <div className="toolbar">
            <h2>Match by match</h2>
            <Pick
              value={measure}
              items={things.map((k) => [k, labels[k]] as const)}
              label="Chart stat"
              select={setMeasure}
            />
          </div>
          <div className="profile-number">
            <b>{show(total(rows, measure), measure)}</b> {labels[measure]}
            {rank && (
              <a
                className="more-link"
                href={link('rankings') + '?stat=' + measure + '&minimumMinutes=0&attempts=0'}
              >
                #{rank.rank} overall <ArrowUpRight size={17} />
              </a>
            )}
          </div>
          <StatBars series={series} metric={measure} />
          {metricNotes[measure] && (
            <p className="caption">
              {metricNotes[measure]}
              {measure === 'plusMinus' &&
                ' Covers ' +
                  rows.filter((r) => r.values.plusMinus != null).length +
                  ' of ' +
                  rows.length +
                  ' matches.'}
            </p>
          )}
        </section>
        <section className="card">
          <div className="toolbar">
            <h2>Season stats</h2>
            <Tabs items={modes} value={mode} onChange={setMode} label="Stat totals" />
          </div>
          <dl className="stat-list profile-stats">
            {preferred.map((k) => (
              <div key={k}>
                <dt>{labels[k]}</dt>
                <dd>{show(value(rows, k, mode), k)}</dd>
              </div>
            ))}
          </dl>
          <p className="caption">
            {description('goals', mode) === 'Goals'
              ? 'Totals'
              : mode === 'per60'
                ? 'Rates per 60 minutes'
                : 'Averages per appearance'}{' '}
            over {rows.length} {rows.length === 1 ? 'match' : 'matches'}. Percentages use all recorded
            attempts.
          </p>
        </section>
      </div>
      <section className="card">
        <div className="toolbar">
          <h2>All stats</h2>
        </div>
        {segments.map(([name, fields]) => (
          <details className="stat-fold" key={name}>
            <summary>
              {name}
              <ChevronDown size={18} />
            </summary>
            <div className="table-scroll">
              <table className="detail-table fold-table">
                <thead>
                  <tr>
                    <th>Stat</th>
                    <th>Total</th>
                    <th>Per match</th>
                    <th>Per 60</th>
                    <th>Best</th>
                  </tr>
                </thead>
                <tbody>
                  {fields
                    .filter((k) => things.includes(k))
                    .map((k) => (
                      <tr key={k}>
                        <th scope="row">
                          <a href={link('rankings') + '?stat=' + k}>{labels[k]}</a>
                        </th>
                        {(['total', 'average', 'per60', 'best'] as Mode[]).map((m) => (
                          <td key={m}>{show(value(rows, k, m), k)}</td>
                        ))}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </details>
        ))}
        <p className="caption">
          Best shows the highest single-match figure in each category.{' '}
          {!nz2026(e) && <a href="/about#performance">How CentrePass Performance works</a>}
        </p>
      </section>
      <PlayerLog p={p} rows={rows} />
    </>
  );
}
export function PlayerPage() {
  const { v, d, e, club, link } = useSite();
  const p = v.player!,
    team = club(p.team);
  const { lines, loading, error, retry, stats } = useLines(!p.nsl);
  const all = useMemo(() => buildRows(d, [e.id], lines, 'player'), [d, e.id, lines]);
  const rows = all.filter((r) => r.id === p.id);
  const games = d.matches.filter((m) => m.edition === e.id && playerClubs(p).some((id) => involves(m, id)));
  const keyStats = specialities(p)
    .filter((k) => total(rows, k) !== null)
    .slice(0, 3);
  return (
    <div className="stack">
      <section className="card profile-card">
        <ProfileHeading team={team} p={p} />
        {!!p.nsl?.totals.length && (
          <SummaryStrip
            stats={(['games', 'points', 'twos', 'feeds', 'gains', 'intercepts'] as Metric[]).map((k) => [
              labels[k],
              show(leagueValue(leagueTotals(p), k), k),
            ])}
          />
        )}
        {!!rows.length && (
          <SummaryStrip
            stats={[
              ['Matches', rows.length],
              ['Official minutes', show(total(rows, 'minutes'))],
              ...keyStats.map((k) => [labels[k], show(total(rows, k), k)] as [string, string]),
              ...(total(rows, 'netPoints') === null
                ? []
                : [['Net Points', show(total(rows, 'netPoints'))] as [string, string]]),
            ]}
          />
        )}
      </section>
      {p.nsl ? (
        <LeaguePlayerReport p={p} />
      ) : loading ? (
        <section className="card">
          <Loading name="player stats" />
        </section>
      ) : error ? (
        <section className="card">
          <Retry error={error} retry={retry} />
        </section>
      ) : rows.length ? (
        <PlayerReport rows={rows} p={p} all={all} />
      ) : (
        <>
          <div className="card">
            {p.withdrawn ? (
              <Empty
                title="Squad change"
                action={
                  <a className="outline" href={teamUrl(team, e)}>
                    See the squad <ArrowUpRight size={17} />
                  </a>
                }
              >
                <a
                  href="https://teamengland.org/news/clark-ready-to-seize-her-commonwealth-chance"
                  rel="noreferrer"
                  target="_blank"
                >
                  Team England
                </a>{' '}
                confirmed Ella Clark replaced Natalie Metcalf before the first match.
              </Empty>
            ) : stats ? (
              <Empty
                title="No recorded court time"
                action={
                  <a href={link('players')} className="outline">
                    Browse players
                  </a>
                }
              >
                This squad entry has no appearance with recorded minutes in this edition.
              </Empty>
            ) : (
              <StatsUnavailable />
            )}
          </div>
          <TeamFixtures games={games} team={team} />
        </>
      )}
      <OtherEditions person={p} />
    </div>
  );
}

function LeaguePlayerReport({ p }: { p: Player }) {
  const { d, e, link, club } = useSite();
  const [team, selectTeam] = useState('');
  const [mode, selectMode] = useState<'total' | 'average'>('total');
  const data = p.nsl!;
  const rows = leagueTotals(p, team);
  const lookup = new Map(
    data.reports.map(([game, side, singles, rebounds, details]) => [
      game,
      { side, singles, rebounds, details },
    ]),
  );
  const games = d.matches.filter(
    (m) => m.edition === e.id && lookup.has(m.id) && (!team || lookup.get(m.id)?.side === team),
  );
  const hasTwos = games.some((m) => lookup.get(m.id)?.details?.twos !== undefined);
  const source =
    data.slug === 'bethan-dyke'
      ? nslStatistics.replace('team=all', 'team=lexisnexis-dragons')
      : 'https://www.netballsl.com/players/' + data.slug + '/';
  return (
    <div className="pair-grid league-profile">
      {rows.length > 0 && (
        <section className="card">
          <SectionTitle href={link('rankings')} action="Rankings">
            Regular season
          </SectionTitle>
          <div className="toolbar">
            <Tabs
              label="Calculation"
              items={[
                ['total', 'Totals'],
                ['average', 'Per match'],
              ]}
              value={mode}
              onChange={selectMode}
            />
            {data.totals.length > 1 && (
              <Pick
                label="Club"
                value={team}
                select={selectTeam}
                items={[['', 'All clubs'], ...data.totals.map(([id]) => [id, club(id).name] as const)]}
              />
            )}
          </div>
          <dl className="stat-list">
            {nslMetrics.map((key) => (
              <div key={key}>
                <dt>{key === 'unforced' ? 'Unforced errors' : labels[key]}</dt>
                <dd>{show(leagueValue(rows, key, mode === 'average'), key)}</dd>
              </div>
            ))}
          </dl>
          <p className="caption">
            <a href={source} target="_blank" rel="noreferrer">
              NSL player stats
            </a>{' '}
            cover rounds 1–14. Each Super Shot counts as one goal and two points. A dash indicates an
            unavailable figure or rate.
          </p>
        </section>
      )}
      <section className="card">
        <SectionTitle action="All matches" href={link('matches')}>
          Match reports
        </SectionTitle>
        <p className="caption">
          These are the published match figures we found for {p.name}. A dash means a figure is unavailable.
          {games.some((m) => lookup.get(m.id)?.details?.selection === 'Bench') &&
            ' A bench listing alone doesn’t confirm an appearance.'}
          {!data.totals.length && ' The league did not list a regular-season total for this player.'}
        </p>
        {games.length ? (
          <table className="league-log">
            <thead>
              <tr>
                <th scope="col">Match</th>
                <th scope="col" title="One-point goals">
                  1pt
                </th>
                {hasTwos && (
                  <th scope="col" title="Super Shots">
                    2pt
                  </th>
                )}
                <th scope="col" title="Rebounds">
                  Reb
                </th>
              </tr>
            </thead>
            <tbody>
              {games.map((m) => {
                const r = lookup.get(m.id)!;
                const detail = reportedDetail(r.singles, r.details);
                return (
                  <tr key={m.id}>
                    <th scope="row">
                      <a className="identity" href={matchUrl(m)}>
                        <span>
                          {club(m.home).abbreviation} {m.hs}–{m.aws} {club(m.away).abbreviation}
                          <small>
                            {stageName(m)} · {dateOf(m, e, 'date')}
                          </small>
                          {detail && <small>{detail}</small>}
                        </span>
                        <ChevronRight size={16} />
                      </a>
                    </th>
                    <td>{r.singles ?? '—'}</td>
                    {hasTwos && <td>{r.details?.twos ?? '—'}</td>}
                    <td>{r.rebounds ?? '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="caption">No individual match figures for this selection.</p>
        )}
      </section>
    </div>
  );
}
