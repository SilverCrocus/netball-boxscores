import { useMemo, useState } from 'react';
import { ArrowUpDown, ArrowUpRight, ChevronRight, Info, SlidersHorizontal } from 'lucide-react';
import { TEAM_POWER_METHODOLOGY } from '../lib/rankings/team-power';
import { impactFacts, impactFor, teamRatings } from '../lib/sport/ratings';
import { editionTitle, isResult, shortTeam, type Edition, type Player } from '../lib/sport/data';
import { matchUrl } from '../lib/sport/routes';
import {
  buildRows,
  labels,
  description,
  lowerBetter,
  metricNotes,
  resultMetrics,
  rankRows,
  rates,
  selectableMetrics,
  show,
  total,
  type Group,
  type Metric,
  type Mode,
  type StatRow,
  type Subject,
} from '../lib/sport/metrics';
import { Athlete, Badge, ClubLink, dateOf, Empty, Loading, Pick, Retry, Share, Tabs } from './common';
import { useLines, useSite } from './context';
import { modes, positions, StatsUnavailable, useRoster } from './profiles';

const oldMetrics: Record<string, Metric> = {
  goal_attempts: 'attempts',
  goal_accuracy: 'accuracy',
  goal_assists: 'assists',
  net_points: 'netPoints',
  centre_pass_receives: 'receives',
  gain_to_turnover_ratio: 'gainRatio',
  defensive_activity: 'defence',
  attacking_involvement: 'attack',
  shooting_volume: 'attempts',
  team_goal_differential: 'margin',
  team_shooting_differential: 'shootingGap',
  team_turnover_differential: 'turnoverGap',
};
const scopes = [
  ['SINGLE_MATCH', 'Single match'],
  ['EDITION', 'Full season'],
  ['FINALS', 'Finals'],
  ['SERIES', 'All seasons'],
  ['CAREER', 'All competitions'],
] as const;

export function parseMode(value: string | null, fallback: Mode = 'total'): Mode {
  if (value === 'PER_GAME' || value === 'average') return 'average';
  if (value === 'PER_60' || value === 'per60') return 'per60';
  if (value === 'TOTAL' || value === 'total') return 'total';
  return fallback;
}
export function positive(s: string | null, max = 100) {
  return s && /^\d+$/.test(s) ? Math.min(max, Number(s)) : 0;
}
export function windowItems(last: number) {
  return [
    ['0', 'All matches'] as const,
    ...[...new Set([3, 5, 10, 20, last])]
      .filter(Boolean)
      .sort((a, b) => a - b)
      .map((n) => [String(n), 'Last ' + n] as const),
  ];
}

function Power() {
  const { d, e } = useSite();
  const entries = teamRatings(d, e);
  return (
    <>
      <div className="toolbar">
        <h2>Team power ratings</h2>
        <Share />
      </div>
      {!entries.length ? (
        <StatsUnavailable players={false} />
      ) : (
        <>
          <div className="table-scroll">
            <table className="ranking-table power-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Team</th>
                  <th>Rating</th>
                  <th>P</th>
                  <th>W</th>
                  <th>D</th>
                  <th>L</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((row) => (
                  <tr key={row.entity.id} className={row.rank === 1 ? 'rank-first' : ''}>
                    <td>{row.rank}</td>
                    <th scope="row">
                      <ClubLink team={d.teams.find((x) => x.id === row.entity.id)!} size={36} />
                    </th>
                    <td className="strong">{show(row.rating, undefined, 2)}</td>
                    <td>{row.games}</td>
                    <td>{row.wins}</td>
                    <td>{row.draws}</td>
                    <td>{row.losses}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="caption">
            Every team starts at 1,500. {TEAM_POWER_METHODOLOGY.description}{' '}
            {e.kind === 'SERIES' && 'Series use the tournament settings.'}{' '}
            <a href="/about">Method and coverage</a>
          </p>
        </>
      )}
    </>
  );
}

function RankResults({
  groups,
  heading,
  player,
  field,
  single,
  across,
}: {
  groups: Group[];
  heading: string;
  player: boolean;
  field: Metric | 'impact';
  single: boolean;
  across: boolean;
}) {
  const { person, d, club, link } = useSite();
  const [expanded, setExpanded] = useState(false);
  const rows = expanded ? groups : groups.slice(0, 25);
  const percent = rates.includes(field as Metric);
  const maximum = Math.max(1, ...groups.map((g) => Math.abs(g.result)));
  const two = field === 'twoAccuracy';
  const summary = (rows: StatRow[]) => {
    if (field === 'accuracy' || two || field === 'oneAccuracy') {
      const makes = total(rows, two ? 'twos' : field === 'oneAccuracy' ? 'singles' : 'goals');
      const attempts = total(rows, two ? 'twoAttempts' : 'attempts');
      return (
        show(makes) +
        ' / ' +
        show(field === 'oneAccuracy' ? (attempts ?? 0) - (total(rows, 'twoAttempts') ?? 0) : attempts)
      );
    }
    return player ? show(total(rows, 'minutes')) : show(total(rows, 'wins'));
  };
  const secondary =
    percent && field !== 'possession' && field !== 'winRate' && field !== 'shootingGap'
      ? 'Made / attempts'
      : player
        ? 'Minutes'
        : 'Wins';
  return (
    <>
      <div className="table-scroll">
        <table className="ranking-table leaders-table">
          <thead>
            <tr>
              <th>#</th>
              <th>{player ? 'Player' : 'Team'}</th>
              <th className="stat-line-cell">{heading}</th>
              {single ? (
                <>
                  <th>Opponent</th>
                  <th>Date</th>
                </>
              ) : (
                <>
                  <th>Matches</th>
                  <th>{secondary}</th>
                </>
              )}
              {player && !single && <th aria-label="Compare" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((g) => {
              const latest = g.rows[0],
                m = latest.match;
              const edition = d.editions.find((x) => x.id === m.edition)!;
              const p = player ? person(g.id, m.edition) : undefined;
              const opp = club(latest.opponent);
              return (
                <tr className={g.rank === 1 ? 'rank-first' : ''} key={m.id + g.id}>
                  <td>{g.rank}</td>
                  <th scope="row">
                    {p ? (
                      <Athlete p={p} size={46} />
                    ) : (
                      <ClubLink team={club(g.id)} edition={edition} size={34} />
                    )}
                  </th>
                  <td className="stat-line-cell">
                    <div className="stat-ruler">
                      <span>
                        <i style={{ width: (Math.abs(g.result) / maximum) * 100 + '%' }} />
                      </span>
                      <b>
                        {show(
                          g.result,
                          field === 'impact' ? undefined : field,
                          field === 'impact' || field === 'gainRatio' ? 2 : 1,
                        )}
                      </b>
                    </div>
                    {single ? (
                      <a className="rank-small" href={matchUrl(m)}>
                        v {opp.abbreviation} · {dateOf(m, edition, 'date')}
                      </a>
                    ) : (
                      <small className="rank-small">
                        {g.rows.length} {g.rows.length === 1 ? 'match' : 'matches'}
                      </small>
                    )}
                  </td>
                  {single ? (
                    <>
                      <td>
                        <a href={matchUrl(m)} className="identity">
                          <Badge team={opp} size={24} />
                          <span>{shortTeam(opp)}</span>
                        </a>
                      </td>
                      <td>
                        <a href={matchUrl(m)} className="identity">
                          {dateOf(m, edition, across ? 'year' : 'date')} <ChevronRight size={17} />
                        </a>
                      </td>
                    </>
                  ) : (
                    <>
                      <td>{g.rows.length}</td>
                      <td>{summary(g.rows)}</td>
                    </>
                  )}
                  {player && !single && (
                    <td>
                      <a href={link('compare/players', edition) + '?left=' + g.id} className="more-link">
                        Compare <ArrowUpRight size={16} />
                      </a>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {groups.length > 25 && (
        <button className="reveal" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
          {expanded ? 'Show top 25' : 'Show all ' + groups.length} <ChevronRight size={16} />
        </button>
      )}
    </>
  );
}

function impactScores(
  rows: StatRow[],
  cohort: StatRow[],
  players: Player[],
  e: Edition,
  min: number,
  last: number,
  ascending: boolean,
) {
  const facts = impactFacts(e, players, cohort, last);
  const groups = rankRows(rows, 'games', { minimumMinutes: min, last });
  const result: Group[] = [];
  for (const g of groups) {
    const p = players.find((x) => x.id === g.id);
    if (!p?.position) continue;
    const score = impactFor(facts, p).value;
    if (score !== null) result.push({ ...g, result: score });
  }
  result.sort((a, b) => (ascending ? a.result - b.result : b.result - a.result));
  result.forEach((g, i) => {
    g.rank = i && result[i - 1].result === g.result ? result[i - 1].rank : i + 1;
  });
  return result;
}

type RankView = 'players' | 'teamStats' | 'teams';
export function Rankings() {
  const { d, e, v, link } = useSite();
  const records = v.page === 'records';
  const query = v.params;
  const { teams, players } = useRoster();
  const hasPlayerStats = d.matches.some((m) => m.edition === e.id && m.caps.PLAYER_BOX_SCORE);
  const requested = query.get('scope');
  const availableScope =
    requested === 'CENTREPASS_ERA' ? 'CAREER' : requested === 'TEAM' ? 'EDITION' : requested;
  const [scope, setScope] = useState<string>(
    records ? (scopes.find(([id]) => id === availableScope)?.[0] ?? 'SINGLE_MATCH') : 'EDITION',
  );
  const history = scope === 'CAREER' ? 'all' : scope === 'SERIES' ? 'series' : 'one';
  const single = scope === 'SINGLE_MATCH';
  const cross = history !== 'one';
  const [view, setView] = useState<RankView>(
    !records && query.get('view') === 'teams'
      ? 'teams'
      : query.get('entity') === 'TEAM' ||
          requested === 'TEAM' ||
          query.get('view') === 'teamStats' ||
          (!hasPlayerStats && !cross)
        ? 'teamStats'
        : 'players',
  );
  const subject: Subject = view === 'players' ? 'player' : 'team';
  const player = subject === 'player';
  const { loading, error, retry, stats, lines } = useLines(view !== 'teams', history);
  const raw = query.get('stat') ?? query.get('metric') ?? '';
  const [selection, choose] = useState<string>(
    Object.hasOwn(oldMetrics, raw) ? oldMetrics[raw] : raw === 'centrepass_impact' ? 'impact' : raw,
  );
  const [mode, setMode] = useState<Mode>(
    parseMode(query.get('mode') ?? query.get('aggregation'), raw === 'shooting_volume' ? 'per60' : 'total'),
  );
  const [role, setRole] = useState(positions().find(([pos]) => pos === query.get('position'))?.[0] ?? '');
  const [team, setTeam] = useState(teams.find((t) => t.id === query.get('team'))?.id ?? '');
  const [last, setLast] = useState(positive(query.get('lastN')));
  const [minutes, setMinutes] = useState(positive(query.get('minimumMinutes'), 10000));
  const [attempts, setAttempts] = useState(
    query.get('attempts') === null ? 10 : positive(query.get('attempts'), 500),
  );
  const [filters, toggle] = useState(false);
  const [order, setOrder] = useState(query.get('sort') ?? '');
  const metrics = selectableMetrics(subject, e.doubles || history === 'all', stats).filter(
    (m) => !single || !['games', 'wins', 'losses', 'draws', 'winRate'].includes(m),
  );
  const metric = metrics.find((k) => k === selection) ?? 'goals';
  const impact = selection === 'impact' && player && !records && stats;
  const ascending = order === 'asc' || (!order && !impact && !records && lowerBetter.includes(metric));
  const accuracy = !impact && ['accuracy', 'twoAccuracy', 'oneAccuracy'].includes(metric);
  const actualMode: Mode =
    single ||
    rates.includes(metric) ||
    ['gainRatio', 'games'].includes(metric) ||
    impact ||
    (!player && mode === 'per60')
      ? 'total'
      : mode;
  const rateMode = !single && !rates.includes(metric) && !['gainRatio', 'games'].includes(metric) && !impact;
  const min = player ? Math.max(impact || actualMode === 'per60' ? 30 : 0, minutes) : 0;
  const field = impact ? 'impact' : metric;
  const heading = impact ? 'CentrePass Impact' : description(metric, actualMode);
  const editionIds = useMemo(
    () =>
      d.editions
        .filter((x) => history === 'all' || (history === 'series' && x.series === e.series) || x.id === e.id)
        .map((x) => x.id),
    [d, e, history],
  );
  const base = useMemo(() => buildRows(d, editionIds, lines, subject), [d, editionIds, lines, subject]);
  function computeGroups() {
    if (loading || view === 'teams') return [];
    const bibs = new Map(d.players.map((p) => [p.id + '|' + p.edition, p.position]));
    const rows = base.filter(
      (r) =>
        (scope !== 'FINALS' ||
          r.match.final ||
          ['SEMI_FINALS', 'MEDAL_MATCHES'].includes(r.match.phase ?? '')) &&
        (!role || !player || bibs.get(r.id + '|' + r.match.edition) === role) &&
        (!team || !player || r.team === team) &&
        (r.values[metric] != null ||
          !resultMetrics.includes(metric) ||
          !cross ||
          impact ||
          metric === 'winRate'),
    );
    const sampled =
      cross && !impact
        ? rows.filter(
            (row) =>
              total([row], metric) !== null ||
              (['accuracy', 'twoAccuracy', 'oneAccuracy', 'gainRatio'].includes(metric) &&
                row.values.attempts != null),
          )
        : rows;
    if (impact) return impactScores(sampled, base, players, e, min, last, ascending);
    return rankRows(sampled, metric, {
      mode: actualMode,
      ascending,
      last: records ? 0 : last,
      single,
      minimumMinutes: min,
      minimumAttempts: accuracy ? attempts : 0,
    });
  }
  const groups = computeGroups();
  const share = new URLSearchParams({
    view,
    stat: String(field),
    scope,
    mode: String(actualMode),
    sort: ascending ? 'asc' : 'desc',
  });
  if (player) {
    share.set('minimumMinutes', String(minutes));
    if (team) share.set('team', team);
    if (role) share.set('position', role);
  }
  if (!records && last) share.set('lastN', String(last));
  if (accuracy) share.set('attempts', String(attempts));
  const clear = () => {
    setRole('');
    setMinutes(0);
    setLast(0);
    setTeam('');
    setAttempts(10);
    choose('goals');
    setOrder('');
    setMode('total');
    setScope(records ? 'SINGLE_MATCH' : 'EDITION');
  };
  const views: [RankView, string][] = [
    ['players', 'Players'],
    ['teamStats', 'Teams'],
  ];
  if (!records) views.push(['teams', 'Power ratings']);
  return (
    <div className="stack">
      <div className="toolbar page-heading">
        <h1 aria-label={records ? 'CentrePass Records' : 'CentrePass Rankings'}>
          {records ? 'Records' : 'Rankings'}
        </h1>
        <Tabs
          value={view}
          items={views}
          label="Rankings"
          onChange={(option) => {
            setView(option);
            setOrder('');
            if (selection === 'impact') choose('goals');
          }}
        />
      </div>
      {view === 'teams' ? (
        <section className="card">
          <Power />
        </section>
      ) : (
        <>
          <div className={'ranking-controls' + (filters ? ' options-open' : '')}>
            <div className="control-row">
              <button
                type="button"
                className="outline show-filters"
                aria-expanded={filters}
                onClick={() => toggle(!filters)}
              >
                <SlidersHorizontal size={16} />
                {filters ? 'Fewer filters' : 'Filters'}
                {!filters && (role || team || min || last || order) ? ' •' : ''}
              </button>
              {records && (
                <Pick
                  value={scope}
                  label="Record scope"
                  items={scopes}
                  select={(s) => {
                    setScope(s);
                    setTeam('');
                  }}
                />
              )}
              <Pick
                value={field}
                label="Statistic"
                items={[
                  ...(!records && player && stats ? [['impact', 'CentrePass Impact'] as const] : []),
                  ...metrics.map((k) => [k, labels[k]] as const),
                ]}
                select={(s) => {
                  choose(s);
                  setOrder('');
                }}
              />
              {rateMode && (
                <Pick
                  label="Calculation"
                  items={player ? modes : modes.slice(0, 2)}
                  value={actualMode}
                  select={setMode}
                />
              )}
              {!records && (
                <Pick
                  label="Match window"
                  items={windowItems(last)}
                  value={String(last)}
                  select={(v) => setLast(+v)}
                />
              )}
              {player && <Pick label="Position" items={positions()} value={role} select={setRole} />}
              {player && !cross && (
                <Pick
                  label="Team"
                  items={[['', 'All teams'], ...teams.map((t) => [t.id, t.name] as const)]}
                  value={team}
                  select={setTeam}
                />
              )}
              {player && (
                <Pick
                  label="Minimum minutes"
                  value={String(min)}
                  items={[...new Set([0, 30, 60, 120, 240, 480, 720, min])]
                    .sort((a, b) => a - b)
                    .filter((n) => !((impact || actualMode === 'per60') && n < 30))
                    .map((n) => [String(n), n ? n + '+ minutes' : 'Any minutes'] as const)}
                  select={(s) => setMinutes(+s)}
                />
              )}
              {accuracy && (
                <Pick
                  label="Minimum attempts"
                  value={String(attempts)}
                  items={[...new Set([0, 5, 10, 30, 50, 100, attempts])]
                    .sort((a, b) => a - b)
                    .map((n) => [String(n), n ? n + '+ attempts' : 'Any attempts'] as const)}
                  select={(s) => setAttempts(+s)}
                />
              )}
              <button className="outline" type="button" onClick={() => setOrder(ascending ? 'desc' : 'asc')}>
                <ArrowUpDown size={16} />
                {ascending ? 'Lowest' : 'Highest'}
              </button>
            </div>
          </div>
          <section className="card ranking-main">
            <div className="toolbar">
              <h2>
                {single ? 'Single-match ' : ''}
                {single ? heading.toLowerCase() : heading}
              </h2>
              <Share path={link(v.page, e) + '?' + share.toString()} />
            </div>
            {loading ? (
              <Loading name="rankings" />
            ) : error ? (
              <Retry error={error} retry={retry} />
            ) : player && !stats ? (
              <StatsUnavailable />
            ) : !groups.length ? (
              <Empty
                title="No matching performances"
                action={
                  <button className="outline" onClick={clear}>
                    <SlidersHorizontal size={17} />
                    Reset filters
                  </button>
                }
              >
                {d.matches.some((m) => editionIds.includes(m.edition) && isResult(m))
                  ? 'Try a different stat or a wider match window.'
                  : 'Rankings need at least one completed match.'}
              </Empty>
            ) : (
              <>
                <RankResults
                  key={share.toString()}
                  groups={records ? groups.slice(0, 50) : groups}
                  heading={heading}
                  player={player}
                  field={field}
                  single={single}
                  across={cross}
                />
                <div className="method-note">
                  <Info size={18} />
                  <p>
                    {impact
                      ? 'CentrePass Impact compares players with others in their position group. At least 30 minutes of court time is required.'
                      : metricNotes[metric]}{' '}
                    {records && groups.length > 50 ? 'Showing the first 50 results. ' : ''}
                    {cross
                      ? 'Only covered matches with this statistic are included. A player’s team is from their most recent included match.'
                      : 'Completed matches in ' + editionTitle(e) + ' only.'}{' '}
                    <a className="text-link" href="/about">
                      How stats work
                    </a>
                  </p>
                </div>
              </>
            )}
          </section>
        </>
      )}
      <div className="rank-links">
        <a className="more-link" href={link(records ? 'rankings' : 'records')}>
          {records ? 'Rankings' : 'Records'}
          <ArrowUpRight size={17} />
        </a>
        <a className="more-link" href={link('compare/players')}>
          Compare players
          <ArrowUpRight size={17} />
        </a>
      </div>
    </div>
  );
}
