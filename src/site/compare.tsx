import { useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronDown, ChevronRight } from 'lucide-react';
import { type Player } from '../lib/sport/data';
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
import { modes, SearchField, segments, specialities, StatsUnavailable, teamTint, useRoster } from './profiles';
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
    [p.name, ...p.aliases, p.position, club(p.team).name].some((x) => words(x || '').includes(term)),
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
              <small>{[p.position, club(p.team).name].filter(Boolean).join(' · ')}</small>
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
function CompareHead({ p, rows, edit }: { p: Player; rows: StatRow[]; edit: () => void }) {
  const { club } = useSite();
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
        <ClubLink team={club(p.team)} short size={22} />
        <small>
          {[
            p.position,
            rows.length + (rows.length === 1 ? ' match' : ' matches'),
            show(total(rows, 'minutes')) + ' min',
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
  const { v, e, person, link } = useSite();
  const [mode, setMode] = useState<Mode>(parseMode(v.params.get('mode'), 'average'));
  const [last, setLast] = useState(positive(v.params.get('lastN')));
  const [view, setView] = useState(v.params.get('percentiles') === '1' ? 'pct' : 'stats');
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
  const columns = metrics.filter(
    (k) => available.includes(k) && (total(left, k) !== null || total(right, k) !== null),
  );
  const all = candidates.flatMap((g) => g.rows);
  const pct = view === 'pct';
  const params = new URLSearchParams({
    left: one.id,
    right: two.id,
    mode,
    lastN: String(last),
    percentiles: pct ? '1' : '0',
  });
  return (
    <div className="stack">
      <div className="compare-pair">
        <CompareHead p={one} rows={left} edit={() => pick('a')} />
        <button aria-label="Swap players" className="swap" onClick={swap}>
          <ArrowLeftRight size={20} />
        </button>
        <CompareHead p={two} rows={right} edit={() => pick('b')} />
      </div>
      <section className="card comparison">
        <div className="toolbar">
          <Tabs
            label="Compared values"
            value={view}
            onChange={setView}
            items={[
              ['stats', 'Stats'],
              ['pct', 'Percentiles'],
            ]}
          />
          <div className="control-row">
            <Pick
              value={category}
              select={setCategory}
              items={[['', 'Key stats'], ...segments.map(([key]) => [key, key] as const), ['all', 'All stats']]}
              label="Category"
            />
            <Pick value={mode} select={setMode} items={modes} label="Calculation" />
            <Pick
              value={String(last)}
              select={(s) => setLast(+s)}
              items={windowItems(last)}
              label="Match window"
            />
          </div>
          <Share path={link('compare/players') + '?' + params.toString()} />
        </div>
        <div className="compare-names">
          <span>{one.name}</span>
          <span>{two.name}</span>
        </div>
        <table className="compare-scores">
          <tbody>
            {columns.map((k) => {
              const scores = pct ? percentiles(all, k, mode, last) : undefined;
              const x = pct ? scores?.get(one.id) : value(left, k, mode),
                y = pct ? scores?.get(two.id) : value(right, k, mode);
              const direction = !pct && lowerBetter.includes(k) ? -1 : 1;
              const different = x != null && y != null && (Math.round(x * 10) - Math.round(y * 10)) * direction;
              return (
                <tr key={k}>
                  <td className={different && different > 0 ? 'better' : ''}>{show(x, pct ? undefined : k)}</td>
                  <th scope="row">{labels[k]}</th>
                  <td className={different && different < 0 ? 'better' : ''}>{show(y, pct ? undefined : k)}</td>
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
      </section>
    </div>
  );
}

export function Compare() {
  const { v, d, e, person, link } = useSite();
  const { stats, loading, lines, error, retry } = useLines();
  const roster = useRoster().players;
  const initial = (side: string) => {
    const id = v.params.get(side) ?? '';
    return roster.find((p) => p.legacyIds?.includes(id))?.id ?? id;
  };
  const [left, setLeft] = useState(() => initial('left'));
  const [right, setRight] = useState(() => initial('right'));
  const [side, setSide] = useState<'a' | 'b'>();
  const candidates = useMemo(
    () =>
      rankRows(buildRows(d, [e.id], lines, 'player'), 'minutes').filter((g) =>
        d.players.some((p) => p.id === g.id && p.edition === e.id),
      ),
    [d, e, lines],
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
              A selected player has no comparable minutes here. Showing two available players.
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
