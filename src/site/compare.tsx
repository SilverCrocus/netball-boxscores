import { useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronDown, ChevronRight } from 'lucide-react';
import { leagueTotals, leagueValue, leagueRanking, nslMetrics } from '../lib/sport/nsl';
import { nz2026, uk2026 } from '../lib/sport/leagues';
import {
  performanceBoard,
  ratingNames,
  type PerformanceResult,
  type RatingKey,
} from '../lib/sport/performance';
import { sumTimes } from '../lib/sport/court';
import { elapsed } from '../lib/sport/game';
import { signed } from './performance';
import { playerClubs, type Player } from '../lib/sport/data';
import { words } from '../lib/sport/language';
import { playerUrl } from '../lib/sport/routes';
import {
  buildRows,
  labels,
  lowerBetter,
  rankRows,
  selectableMetrics,
  show,
  total,
  value,
  type Group,
  type Metric,
  type Mode,
  type StatRow,
} from '../lib/sport/metrics';
import { Avatar, ClubLink, Dialog, Empty, Loading, Pick, Retry, Share, Tabs } from './common';
import { useLines, useSite } from './context';
import {
  modes,
  SearchField,
  segments,
  specialities,
  StatsUnavailable,
  teamTint,
  useRoster,
} from './profiles';
import { parseMode, positive, windowItems } from './rankings';

function SelectPerson({
  people,
  choose,
  dismiss,
  side,
}: {
  people: Player[];
  choose: (p: Player) => void;
  dismiss: () => void;
  side: string;
}) {
  const { club } = useSite();
  const [q, setQ] = useState('');
  const term = words(q);
  const matches = people.filter((p) =>
    [p.name, ...p.aliases, p.position, ...playerClubs(p).map((id) => club(id).name)].some((x) =>
      words(x || '').includes(term),
    ),
  );
  return (
    <Dialog title={'Choose ' + side + ' player'} onClose={dismiss}>
      <SearchField text={q} update={setQ} placeholder="Search by player, team or position" />
      <div className="choose-people">
        {matches.map((p) => (
          <button key={p.id} onClick={() => choose(p)}>
            <Avatar p={p} size={39} />
            <span>
              {p.name}
              <small>
                {[p.position, ...playerClubs(p).map((id) => club(id).name)].filter(Boolean).join(' · ')}
              </small>
            </span>
            <ChevronRight size={18} />
          </button>
        ))}
        {!matches.length && (
          <Empty
            title="No players match"
            action={
              <button className="outline" onClick={() => setQ('')}>
                Clear search
              </button>
            }
          />
        )}
      </div>
    </Dialog>
  );
}
function CompareHead({
  p,
  rows,
  edit,
  rating,
}: {
  p: Player;
  rows: StatRow[];
  edit: () => void;
  rating?: PerformanceResult | null;
}) {
  const { club } = useSite();
  const games = p.nsl ? total(leagueTotals(p), 'games') : rows.length;
  return (
    <div className="card compared-person" style={teamTint(club(p.team))}>
      <a href={playerUrl(p)} className="compare-profile" aria-label={'View ' + p.name + '’s profile'}>
        <Avatar p={p} size={84} />
      </a>
      <div>
        <button onClick={edit} aria-label={'Change player, ' + p.name}>
          {p.name}
          <ChevronDown size={21} />
        </button>
        {playerClubs(p).map((id) => (
          <ClubLink key={id} team={club(id)} short size={22} />
        ))}
        <small>
          {[
            rating?.position ?? p.position,
            rating === undefined ? games + (games === 1 ? ' match' : ' matches') : undefined,
            p.nsl
              ? undefined
              : rating === undefined
                ? show(total(rows, 'minutes')) + ' min'
                : rating
                  ? elapsed(sumTimes(rating.seconds)) + ' verified'
                  : 'No verified time',
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </div>
    </div>
  );
}
function percentiles(rows: StatRow[], k: Metric, mode: Mode, last: number) {
  const groups = rankRows(rows, k, {
    mode,
    last,
    minimumMinutes: 30,
    minimumAttempts: ['accuracy', 'twoAccuracy', 'oneAccuracy'].includes(k) ? 10 : 0,
    ascending: lowerBetter.includes(k),
  });
  const scores = new Map<string, number>();
  for (let i = 0; i < groups.length;) {
    let to = i + 1;
    while (to < groups.length && groups[to].rank === groups[i].rank) to++;
    const pct = 100 * (1 - (i + to) / (2 * groups.length));
    while (i < to) scores.set(groups[i++].id, pct);
  }
  return scores;
}
function PerformanceComparison({
  left,
  right,
  last,
  adjusted,
}: {
  left?: PerformanceResult;
  right?: PerformanceResult;
  last: number;
  adjusted: boolean;
}) {
  const keys: RatingKey[] = ['performance', 'attackRating', 'defenceRating'];
  if (adjusted && !last) keys.push('adjusted');
  const time = (r?: PerformanceResult) => (r ? elapsed(sumTimes(r.seconds)) : '–');
  const matches = (r?: PerformanceResult) => (r ? r.games + ' / ' + r.appearances : '–');
  const number = (r: PerformanceResult | undefined, k: RatingKey) =>
    k === 'adjusted' ? signed(r?.[k]) : (r?.[k]?.toFixed(2) ?? '–');
  return (
    <>
      <table className="compare-scores performance-pair">
        <tbody>
          <tr>
            <td>{matches(left)}</td>
            <th scope="row">Verified matches</th>
            <td>{matches(right)}</td>
          </tr>
          <tr>
            <td>{time(left)}</td>
            <th scope="row">Court time</th>
            <td>{time(right)}</td>
          </tr>
          <tr>
            <td>{left?.position ?? '–'}</td>
            <th scope="row">Most played</th>
            <td>{right?.position ?? '–'}</td>
          </tr>
          {keys.map((k) => (
            <tr key={k}>
              <td>{number(left, k)}</td>
              <th scope="row">{k === 'adjusted' ? 'Adjusted / 60' : ratingNames[k]}</th>
              <td>{number(right, k)}</td>
            </tr>
          ))}
          <tr>
            <td>{signed(left?.raw)}</td>
            <th scope="row">Raw +/−</th>
            <td>{signed(right?.raw)}</td>
          </tr>
        </tbody>
      </table>
      <p className="caption">
        Court time is in minutes and seconds. A rating needs 30 verified minutes. Each position has a
        benchmark of 50. Raw plus-minus can swing quickly in a short appearance.
        {adjusted && !last && ' Adjusted plus-minus needs 120 minutes and three matches.'}{' '}
        <a className="text-link" href="/about#performance">
          How it works
        </a>
      </p>
    </>
  );
}
function CompareValues({
  candidates,
  a,
  b,
  swap,
  pick,
}: {
  candidates: Group[];
  a: Group;
  b: Group;
  swap: () => void;
  pick: (side: 'a' | 'b') => void;
}) {
  const { v, d, e, person, link } = useSite();
  const uk = uk2026(e);
  const [mode, setMode] = useState<Mode>(
    uk
      ? v.params.get('mode') === 'average'
        ? 'average'
        : 'total'
      : parseMode(v.params.get('mode'), 'average'),
  );
  const [last, setLast] = useState(uk ? 0 : positive(v.params.get('lastN')));
  const supportsRatings = !nz2026(e) && candidates.some((g) => g.rows.some((r) => r.bibSeconds));
  const [view, setView] = useState(
    (v.params.get('performance') ?? v.params.get('impact')) === '1' && supportsRatings
      ? 'performance'
      : !uk && v.params.get('percentiles') === '1'
        ? 'pct'
        : 'stats',
  );
  const [category, setCategory] = useState('');
  const one = person(a.id)!,
    two = person(b.id)!;
  const left = a.rows.slice(0, last || undefined),
    right = b.rows.slice(0, last || undefined);
  const available = selectableMetrics('player', e.doubles, true);
  const metrics =
    category === 'all'
      ? available
      : (segments.find(([n]) => n === category)?.[1] ?? [
          ...new Set<Metric>([
            'netPoints',
            ...specialities(one),
            ...specialities(two),
            'turnovers',
            'penalties',
            'minutes',
          ]),
        ]);
  const leftSeason = leagueTotals(one);
  const rightSeason = leagueTotals(two);
  const columns = uk
    ? nslMetrics
    : metrics.filter(
        (k) =>
          (k !== 'courtTime' || (mode !== 'per60' && mode !== 'perMinute')) &&
          available.includes(k) &&
          (total(left, k) !== null || total(right, k) !== null),
      );
  const all = useMemo(() => candidates.flatMap((g) => g.rows), [candidates]);
  const showRatings = view === 'performance' && supportsRatings;
  const board = useMemo(
    () =>
      showRatings
        ? performanceBoard(
            d.players.filter((p) => p.edition === e.id),
            all,
            last,
          )
        : undefined,
    [d, e.id, all, last, showRatings],
  );
  const pct = view === 'pct';
  const params = new URLSearchParams({
    left: one.id,
    right: two.id,
    mode,
    lastN: String(last),
    percentiles: pct ? '1' : '0',
    ...(showRatings ? { performance: '1' } : {}),
  });
  return (
    <div className="stack">
      <div className="compare-pair">
        <CompareHead
          p={one}
          rows={left}
          rating={board ? (board.get(one.id) ?? null) : undefined}
          edit={() => pick('a')}
        />
        <button aria-label="Swap players" className="swap" onClick={swap}>
          <ArrowLeftRight size={20} />
        </button>
        <CompareHead
          p={two}
          rows={right}
          rating={board ? (board.get(two.id) ?? null) : undefined}
          edit={() => pick('b')}
        />
      </div>
      <section className="card comparison">
        <div className="toolbar">
          {uk ? (
            <h2>Regular season</h2>
          ) : (
            <Tabs
              label="Compared values"
              value={view}
              onChange={setView}
              items={[
                ['stats', 'Stats'],
                ['pct', 'Percentiles'],
                ...(supportsRatings ? [['performance', 'Performance'] as const] : []),
              ]}
            />
          )}
          <div className="control-row">
            {uk ? (
              <Pick value={mode} select={setMode} items={modes.slice(0, 2)} label="Calculation" />
            ) : (
              <>
                {!showRatings && (
                  <>
                    <Pick
                      value={category}
                      select={setCategory}
                      items={[
                        ['', 'Key stats'],
                        ...segments.map(([key]) => [key, key] as const),
                        ['all', 'All stats'],
                      ]}
                      label="Category"
                    />
                    <Pick value={mode} select={setMode} items={modes} label="Calculation" />
                  </>
                )}
                <Pick
                  value={String(last)}
                  select={(s) => setLast(+s)}
                  items={windowItems(last)}
                  label="Match window"
                />
              </>
            )}
          </div>
          <Share path={link('compare/players') + '?' + params.toString()} />
        </div>
        <div className="compare-names">
          <span>{one.name}</span>
          <span>{two.name}</span>
        </div>
        {board ? (
          <PerformanceComparison
            left={board.get(one.id)}
            right={board.get(two.id)}
            last={last}
            adjusted={d.players.some((p) => p.edition === e.id && p.adjusted != null)}
          />
        ) : (
          <>
            <table className="compare-scores">
              <tbody>
                {columns.map((k) => {
                  const scores = pct ? percentiles(all, k, mode, last) : undefined;
                  const x = uk
                      ? leagueValue(leftSeason, k, mode === 'average')
                      : pct
                        ? scores?.get(one.id)
                        : value(left, k, mode),
                    y = uk
                      ? leagueValue(rightSeason, k, mode === 'average')
                      : pct
                        ? scores?.get(two.id)
                        : value(right, k, mode);
                  const direction = !pct && lowerBetter.includes(k) ? -1 : 1;
                  const different =
                    x != null && y != null && (Math.round(x * 10) - Math.round(y * 10)) * direction;
                  return (
                    <tr key={k}>
                      <td className={different && different > 0 ? 'better' : ''}>
                        {show(x, pct ? undefined : k)}
                      </td>
                      <th scope="row">{labels[k]}</th>
                      <td className={different && different < 0 ? 'better' : ''}>
                        {show(y, pct ? undefined : k)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="caption">
              {pct
                ? 'A percentile of 90 means the player ranks above roughly 90% of the eligible field. Players need 30 minutes, plus ten attempts for shooting percentages. Lower penalties and turnovers rank higher.'
                : 'Green marks the better of the two recorded figures, with fewer penalties, turnovers and misses favoured. Rates use combined totals. A dash means too little data.'}
            </p>
          </>
        )}
      </section>
    </div>
  );
}

export function Compare() {
  const { v, d, e, person, link } = useSite();
  const uk = uk2026(e);
  const { stats, loading, lines, error, retry } = useLines(!uk);
  const roster = useRoster().players;
  const initial = (side: string) => {
    const id = v.params.get(side) ?? '';
    return roster.find((p) => p.legacyIds?.includes(id))?.id ?? id;
  };
  const [left, setLeft] = useState(() => initial('left'));
  const [right, setRight] = useState(() => initial('right'));
  const [side, setSide] = useState<'a' | 'b'>();
  const candidates = useMemo<Group[]>(
    () =>
      uk
        ? leagueRanking(roster, 'goals').map(({ player, rank, result }) => ({
            id: player.id,
            rank,
            result,
            rows: [],
          }))
        : rankRows(buildRows(d, [e.id], lines, 'player'), 'minutes').filter((g) =>
            d.players.some((p) => p.id === g.id && p.edition === e.id),
          ),
    [d, e, lines, uk, roster],
  );
  const a = candidates.find((g) => g.id === left) ?? candidates.find((g) => g.id !== right);
  const position = a ? person(a.id)?.position : undefined;
  const b =
    candidates.find((g) => g.id === right && g.id !== a?.id) ??
    candidates.find((g) => g.id !== a?.id && person(g.id)?.position === position) ??
    candidates.find((g) => g.id !== a?.id);
  const swap = () => {
    if (a && b) {
      setLeft(b.id);
      setRight(a.id);
    }
  };
  const options = roster.filter(
    (p) => p.id !== (side === 'a' ? b?.id : a?.id) && candidates.some((g) => g.id === p.id),
  );
  return (
    <div className="stack">
      <div className="toolbar page-heading">
        <h1>Compare players</h1>
        <a className="more-link" href={link('players')}>
          Players
          <ChevronRight size={16} />
        </a>
      </div>
      {loading ? (
        <div className="card">
          <Loading name="player stats" />
        </div>
      ) : error ? (
        <section className="card">
          <Retry error={error} retry={retry} />
        </section>
      ) : !stats ? (
        <div className="card">
          <StatsUnavailable />
        </div>
      ) : !a || !b ? (
        <section className="card">
          <Empty title="Two players need recorded minutes to compare" />
        </section>
      ) : (
        <>
          {((left && left !== a.id) || (right && right !== b.id)) && (
            <p role="status" className="muted">
              A selected player has no comparable stats here. Showing two available players.
            </p>
          )}
          <CompareValues a={a} b={b} swap={swap} candidates={candidates} pick={setSide} />
          {side && (
            <SelectPerson
              people={options}
              side={side === 'a' ? 'first' : 'second'}
              dismiss={() => setSide(undefined)}
              choose={(p) => {
                if (side === 'a') {
                  setLeft(p.id);
                  setRight(b.id);
                } else {
                  setLeft(a.id);
                  setRight(p.id);
                }
                setSide(undefined);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
