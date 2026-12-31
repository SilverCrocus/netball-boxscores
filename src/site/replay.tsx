import { useEffect, useState } from 'react';
import { ArrowUpDown, ChevronDown, Pause, Play, StepBack, StepForward } from 'lucide-react';
import type { LineupReview } from '../lib/sport/nz-lineups';
import { type Fixture, type Selection, type Shot, type Team, type Timeline } from '../lib/sport/data';
import { elapsed, lineupAt, moments, periodName } from '../lib/sport/game';
import { show } from '../lib/sport/metrics';
import { playerUrl } from '../lib/sport/routes';
import { Athlete, Badge, ClubLink, Empty, Pick, Tabs } from './common';
import { useSite } from './context';
import { teamTint } from './profiles';

function periodOptions(report: Timeline) {
  const n =
    report.quarters?.length ??
    Math.max(0, ...(report.flow ?? []).map((s) => s[0]), ...(report.events ?? []).map((ev) => ev[0]));
  return [
    ['', 'All periods'] as const,
    ...Array.from({ length: n }, (_, i) => [String(i + 1), periodName(i + 1)] as const),
  ];
}
export function PlayByPlay({ report, m }: { report: Timeline; m: Fixture }) {
  const { club, person } = useSite();
  const [period, setPeriod] = useState('');
  const [team, setTeam] = useState('');
  const [player, setPlayer] = useState('');
  const [type, setType] = useState('');
  const [reverse, reorder] = useState(m.status === 'LIVE');
  const [limit, more] = useState(32);
  const events = moments(report);
  const all = events.filter((ev) => (!team || ev.team === team) && (!period || ev.period === +period));
  const items = all.filter(
    (ev) =>
      (!player || ev.player === player) && (!type || ev.type === type || (type === 'two' && ev.points === 2)),
  );
  const people = [...new Set(all.map((e) => e.player).filter((id): id is string => !!id && !!person(id)))]
    .map((id) => person(id)!)
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const options = [
    ['', 'All plays'],
    ['score', 'Goals'],
    ['miss', 'Misses'],
  ];
  if (events.some((ev) => ev.type === 'change')) options.push(['change', 'Changes']);
  if (events.some((ev) => ev.points === 2)) options.splice(2, 0, ['two', 'Super Shots']);
  const ordered = reverse ? items.reverse() : items;
  function clear() {
    setPlayer('');
    setType('');
    setPeriod('');
    setTeam('');
  }
  return (
    <section className="card game-log">
      <div className="toolbar">
        <h2>Play by play</h2>
        <Tabs
          label="Period"
          value={period}
          items={periodOptions(report)}
          onChange={(s) => {
            setPeriod(s);
            setPlayer('');
          }}
        />
      </div>
      <div className="toolbar play-controls">
        <div className="control-row">
          <Pick
            label="Team"
            value={team}
            select={(s) => {
              setTeam(s);
              setPlayer('');
            }}
            items={[['', 'Both teams'], ...[m.home, m.away].map((id) => [id!, club(id).name] as const)]}
          />
          <Pick
            label="Player"
            value={player}
            select={setPlayer}
            items={[['', 'All players'], ...people.map((p) => [p.id, p.name] as const)]}
          />
          <Pick label="Type of play" value={type} select={setType} items={options as [string, string][]} />
          <button className="outline" onClick={() => reorder(!reverse)}>
            <ArrowUpDown size={16} />
            {reverse ? 'Latest first' : 'Earliest first'}
          </button>
        </div>
        <small>{items.length} plays · Elapsed time</small>
      </div>
      {ordered.length ? (
        <ol className="plays">
          {ordered.slice(0, limit).map((ev) => {
            const p = person(ev.player);
            return (
              <li key={ev.index}>
                <div className="play-clock">
                  <b>{periodName(ev.period)}</b> {elapsed(ev.sec)}
                </div>
                <Badge team={club(ev.team)} size={28} />
                <div className="play-desc">
                  {p ? <a href={playerUrl(p)}>{p.name}</a> : club(ev.team).name}
                  <small>{ev.title}</small>
                </div>
                <span className={'play-tag' + (ev.points === 2 ? ' double' : '')}>
                  {ev.points ? '+' + ev.points : ''}
                </span>
                <div className="play-score">
                  {ev.home !== null && (
                    <>
                      <b className={m.home === ev.team ? 'scored' : ''}>{ev.home}</b>–
                      <b className={m.away === ev.team ? 'scored' : ''}>{ev.away}</b>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <Empty
          title="No plays for this selection"
          action={
            <button onClick={clear} className="outline">
              Clear filters
            </button>
          }
        />
      )}
      {items.length > limit && (
        <button className="outline load-more" onClick={() => more((n) => n + 40)}>
          Show {Math.min(items.length - limit, 40)} more <ChevronDown size={18} />
        </button>
      )}
      <p className="caption">
        {report.events?.length ? 'Scoring attempts and changes' : 'Scoring attempts'} from the match report.
        Scores follow the team order at the top.
      </p>
    </section>
  );
}

function accuracy(shots: Shot[]) {
  const made = shots.filter((s) => s[4] > 0).length;
  return {
    made,
    total: shots.length,
    pct: shots.length ? show((made / shots.length) * 100, 'accuracy') : '–',
    points: shots.reduce((sum, s) => sum + s[4], 0),
  };
}
function ShootingArc({ shots, doubles }: { shots: Shot[]; doubles: boolean }) {
  const single = accuracy(shots.filter((s) => s[9] === 1));
  const superShots = accuracy(shots.filter((s) => s[9] === 2));
  return (
    <svg
      className="shooting-arc"
      viewBox="0 0 400 228"
      role="img"
      aria-label={
        single.made +
        ' goals on ' +
        single.total +
        ' one-point attempts. ' +
        (doubles ? superShots.made + ' made from ' + superShots.total + ' Super Shots.' : '')
      }
    >
      <path
        d="M8 18h384a192 192 0 0 1-384 0Z"
        fill={doubles ? '#c4ff80' : '#dcffe4'}
        stroke="#364435"
        strokeWidth={1.5}
      />
      {doubles && (
        <path d="M69 18h262a131 131 0 0 1-262 0Z" fill="#f4f7fa" stroke="#364435" strokeWidth={1.5} />
      )}
      <circle cx={200} cy={18} r={11} stroke="#162518" strokeWidth={3} fill="white" />
      <g textAnchor="middle" fill="#0b1515" fontFamily="Inter, Arial, sans-serif">
        <text x={200} y={79} fontWeight="840" fontSize={35}>
          {single.made} / {single.total}
        </text>
        <text x={200} y={105} fontSize={14} fontWeight="640">
          {doubles ? 'One point' : 'Goals'} · {single.pct}
        </text>
        {doubles && (
          <>
            <text x={200} y={172} fontSize={21} fontWeight="830">
              {superShots.made} / {superShots.total}
            </text>
            <text x={200} y={191} fontSize={13} fontWeight="650">
              Two points · {superShots.pct}
            </text>
          </>
        )}
      </g>
    </svg>
  );
}
function ShootingPanel({ team, shots }: { team: Team; shots: Shot[] }) {
  const { person, e } = useSite();
  const [player, select] = useState('');
  const options = [...new Set(shots.filter((s) => person(s[5])).map((s) => s[5]!))].map(
    (id) => [id, person(id)!.name] as const,
  );
  const filtered = player ? shots.filter((s) => s[5] === player) : shots;
  const result = accuracy(filtered);
  return (
    <section className="card shooting-panel" style={teamTint(team)}>
      <h3>
        <ClubLink team={team} size={31} />
      </h3>
      <Pick
        label={'Shooter for ' + team.name}
        value={player}
        select={select}
        items={[['', 'All shooters'], ...options]}
      />
      <ShootingArc shots={filtered} doubles={e.doubles} />
      <dl className="summary-strip">
        <div>
          <dt>Goals</dt>
          <dd>{result.made}</dd>
        </div>
        <div>
          <dt>Accuracy</dt>
          <dd>{result.pct}</dd>
        </div>
        <div>
          <dt>Points</dt>
          <dd>{result.points}</dd>
        </div>
      </dl>
      <div className="shot-stream" aria-label="Attempts in order">
        {filtered.map(([q, sec, , , points, p, , , , attempt], i) => {
          const title = [
            person(p)?.name,
            periodName(q),
            elapsed(sec),
            points === 2
              ? 'Super Shot'
              : points === 1
                ? 'Goal'
                : attempt === 2
                  ? 'Missed Super Shot'
                  : 'Miss',
          ].join(' · ');
          return (
            <span key={i} className={points ? 'shot made' : 'shot missed'} title={title} aria-label={title}>
              {points || '×'}
            </span>
          );
        })}
      </div>
    </section>
  );
}
export function LineupNote({ review }: { review: LineupReview }) {
  return (
    <p className="caption">
      {review.detail}{' '}
      <a href={review.source} rel="noreferrer" target="_blank">
        Match account
      </a>
    </p>
  );
}

function Lineup({
  rows,
  home,
  away,
  vacancy,
  review,
}: {
  rows: Selection[];
  home: Team;
  away: Team;
  vacancy?: LineupReview['shortHanded'];
  review?: LineupReview;
}) {
  const { person } = useSite();
  const bibs = ['GS', 'GA', 'WA', 'C', 'WD', 'GD', 'GK'];
  return (
    <div className="lineup">
      <div className="lineup-header">
        <ClubLink team={home} short />
        <ClubLink team={away} short />
      </div>
      {bibs.map((bib, i) => (
        <div key={bib} className="court-row">
          {[home, away].map((t, j) => {
            const position = j ? bibs[6 - i] : bib;
            const vacant = vacancy?.home === (j === 0) && vacancy.bib === position;
            const p = person(rows.find((row) => row[0] === t.id && row[2] === position)?.[1] ?? null);
            return (
              <div className="lineup-person" key={t.id} style={teamTint(t)}>
                <b>{position}</b>
                {p ? (
                  <Athlete p={p} size={31} detail={false} />
                ) : (
                  <small>{vacant ? 'Vacant' : 'Unconfirmed'}</small>
                )}
              </div>
            );
          })}
        </div>
      ))}
      {review ? (
        <LineupNote review={review} />
      ) : (
        <p className="caption">
          The starting seven and published changes determine these matchups. A position stays unconfirmed if
          the feed is incomplete.
        </p>
      )}
    </div>
  );
}
function Replay({ report, m }: { report: Timeline; m: Fixture }) {
  const { club, person } = useSite();
  const [playing, play] = useState(false);
  const [index, setIndex] = useState(0);
  const events = moments(report);
  const n = events.length;
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      const position = Math.min(index + 1, n);
      setIndex(position);
      if (position === n) play(false);
    }, 950);
    return () => window.clearTimeout(timer);
  }, [playing, n, index]);
  const current = events[index - 1];
  const short = report.lineupReview?.shortHanded;
  const vacancy =
    short && current?.period === short.q && current.sec >= short.start && current.sec < short.end
      ? short
      : undefined;
  const score = events.slice(0, index).findLast((e) => e.home !== null);
  const lineup =
    report.starters?.length === 14
      ? lineupAt(report.starters, report.events ?? [], current?.period ?? 0, current?.sec ?? 0)
      : undefined;
  const a = club(m.home),
    b = club(m.away);
  const move = (i: number) => {
    play(false);
    setIndex(Math.max(0, Math.min(n, i)));
  };
  if (!n) return null;
  return (
    <section className="card replay-panel">
      <div className="toolbar">
        <h2>{lineup ? 'Lineup replay' : 'Score replay'}</h2>
        <div className="row-actions">
          {periodOptions(report)
            .slice(1)
            .map(([id, title]) => (
              <button
                key={id}
                onClick={() => {
                  const i = events.findIndex((e) => e.period === +id);
                  if (i !== -1) move(i + 1);
                }}
                className={current?.period === +id ? 'active-period' : ''}
              >
                {title}
              </button>
            ))}
        </div>
      </div>
      <div className="replay-readout">
        <span>
          <Badge team={a} size={33} />
          {a.abbreviation}
        </span>
        <strong>
          {score?.home ?? 0}–{score?.away ?? 0}
        </strong>
        <span>
          {b.abbreviation}
          <Badge team={b} size={33} />
        </span>
      </div>
      <p className="replay-event">
        {current ? (
          <>
            <b>
              {periodName(current.period)} · {elapsed(current.sec)}
            </b>
            {person(current.player)?.name || club(current.team).name} · {current.title}
          </>
        ) : (
          'Start of match'
        )}
      </p>
      <div className="replay-controls">
        <button aria-label="Previous play" disabled={!index} onClick={() => move(index - 1)}>
          <StepBack size={19} />
        </button>
        <button
          aria-label={playing ? 'Pause' : 'Play'}
          className="play-toggle"
          onClick={() => {
            if (index >= n) setIndex(0);
            play(!playing);
          }}
        >
          {playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}
        </button>
        <button aria-label="Next play" disabled={index >= n} onClick={() => move(index + 1)}>
          <StepForward size={19} />
        </button>
        <input
          type="range"
          min="0"
          step="1"
          max={n}
          value={Math.min(index, n)}
          aria-label="Play number"
          onChange={(ev) => move(+ev.target.value)}
        />
        <span>
          {index} / {n}
        </span>
      </div>
      {lineup && <Lineup rows={lineup} home={a} away={b} review={report.lineupReview} vacancy={vacancy} />}
    </section>
  );
}
export function Court({ report, m }: { report: Timeline; m: Fixture }) {
  const { club } = useSite();
  const [period, select] = useState('');
  const shots = (report.flow ?? []).filter((s) => !period || s[0] === +period);
  const covered = shots.length > 0 && shots.every((s) => s[9] === 1 || s[9] === 2);
  return (
    <div className="stack">
      <Replay report={report} m={m} />
      <section className="shooting">
        <div className="toolbar">
          <h2>Shooting circle</h2>
          <Tabs items={periodOptions(report)} value={period} onChange={select} label="Shooting period" />
        </div>
        {covered ? (
          <>
            <div className="pair-grid">
              {[m.home, m.away].map((id) => (
                <ShootingPanel
                  key={String(id) + period}
                  team={club(id)}
                  shots={shots.filter((s) => s[6] === id)}
                />
              ))}
            </div>
            <p className="caption">
              Each band shows makes out of attempts for that shot value. The diagram groups attempts by value
              and doesn’t locate individual shots. Below it, numbers are made shots in order and × marks a
              miss.
            </p>
          </>
        ) : (
          <div className="card">
            <Empty title="No shot breakdown for this period" />
          </div>
        )}
      </section>
    </div>
  );
}
