import { useId, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  MapPin,
} from 'lucide-react';
import {
  canSchedule,
  courtTimes,
  involves,
  isResult,
  stageName,
  sourceLink,
  unpack,
  venueZoneLabel,
  type Fixture,
  type Line,
  type Shot,
  type Team,
  type Timeline,
} from '../lib/sport/data';
import { hcf2027, leagueRules, shootoutLabel, uk2026, UK_SUPER_LEAGUE } from '../lib/sport/leagues';
import { sumTimes } from '../lib/sport/court';
import { calendarLink, elapsed, periodName, runStats } from '../lib/sport/game';
import { matchUrl, playerUrl, teamUrl } from '../lib/sport/routes';
import { labels, show, type Metric } from '../lib/sport/metrics';
import { attributedPoints, type MatchPlayer, type NSLVideo } from '../lib/sport/nsl';
import {
  Athlete,
  Badge,
  ClubLink,
  dateOf,
  Empty,
  Loading,
  MatchRow,
  LeagueFigures,
  LeagueKey,
  reportedDetail,
  Retry,
  Save,
  SectionTitle,
  Share,
  Tabs,
} from './common';
import { useResource, useSite } from './context';
import { Court, LineupNote, PlayByPlay } from './replay';

export function Calendar({ m }: { m: Fixture }) {
  if (!canSchedule(m)) return null;
  return (
    <a className="outline" href={calendarLink(m)} download>
      <CalendarPlus size={18} />
      Add to calendar
    </a>
  );
}
function ScoreClub({ id }: { id: string | null }) {
  const { e, club } = useSite();
  const t = club(id);
  const content = (
    <>
      <span className="crest">
        <Badge team={t} size={93} />
      </span>
      <span>{t.name}</span>
    </>
  );
  return id ? (
    <a className="score-team" href={teamUrl(t, e)}>
      {content}
    </a>
  ) : (
    <span className="score-team">{content}</span>
  );
}
function Scoreboard({ m }: { m: Fixture }) {
  const { e, club } = useSite();
  const live = m.status === 'LIVE';
  const hasScore = m.hs !== null && m.aws !== null;
  const status = m.shootout
    ? shootoutLabel(m)
    : m.status === 'AWAITING_RESULT'
      ? 'Score pending'
      : m.timeUnderReview
        ? 'Time TBC'
        : m.quality === 'UNOFFICIAL_FINAL'
          ? 'Reported score'
          : live
            ? 'Live' + (m.period ? ' · ' + periodName(m.period) : '')
            : m.status === 'COMPLETED'
              ? m.extraTime
                ? 'After extra time'
                : 'Full time'
              : m.status === 'SCHEDULED'
                ? dateOf(m, e, 'time')
                : m.status[0] + m.status.slice(1).toLowerCase();
  const where = m.venue === 'To Be Confirmed' ? 'Venue TBC' : m.venue;
  const zone = hasScore ? undefined : venueZoneLabel(m, e);
  const date = dateOf(m, e, 'long');
  return (
    <section className="scoreboard">
      <div className="score-top">
        <span>{stageName(m)}</span>
        <span>{date}</span>
      </div>
      <div className="score-hero">
        <ScoreClub id={m.home} />
        <div className="score-centre">
          <h1 className="sr-only">
            {club(m.home).name} v {club(m.away).name}
          </h1>
          {hasScore ? (
            <div className="score-number">
              <b>{m.hs}</b>
              <i>–</i>
              <b>{m.aws}</b>
            </div>
          ) : (
            <div className="score-versus">v</div>
          )}
          <span className={live ? 'match-live' : ''}>{status}</span>
          {m.shootout && m.shootout !== 'pending' && (
            <span>{club(m.shootout.home > m.shootout.away ? m.home : m.away).name} won</span>
          )}
        </div>
        <ScoreClub id={m.away} />
      </div>
      <div className="score-venue">
        <MapPin size={16} />
        <span>
          {where || 'Venue TBC'}
          {zone ? ' · ' + zone : ''}
        </span>
      </div>
    </section>
  );
}
function QuarterTable({ m, report }: { m: Fixture; report: Timeline }) {
  const { club } = useSite();
  const scores = report.quarters ?? report.intervals;
  if (!scores?.length) return null;
  return (
    <div className="table-scroll">
      <table className="quarters">
        <thead>
          <tr>
            <th>Team</th>
            {scores.map(([n]) => (
              <th key={n}>{periodName(n)}</th>
            ))}
            <th>{m.status === 'LIVE' ? 'Now' : 'FT'}</th>
          </tr>
        </thead>
        <tbody>
          {[m.home, m.away].map((t, index) => (
            <tr key={index}>
              <th scope="row">
                <ClubLink team={club(t)} short size={28} />
              </th>
              {scores.map(([n, h, a]) => (
                <td className={(index ? a > h : h > a) ? 'q-winner' : ''} key={n}>
                  {index ? a : h}
                </td>
              ))}
              <td>{index ? m.aws : m.hs}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const safeColor = (t: Team) => (t.color && /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#192336');
function LeadChart({ m, report }: { m: Fixture; report: Timeline }) {
  const { club } = useSite();
  const [selected, change] = useState<number>();
  const token = useId();
  const shots = report.flow ?? [];
  if (!shots.length) return null;
  const home = club(m.home),
    away = club(m.away);
  const info = runStats(shots);
  const extent = Math.max(5, Math.ceil(Math.max(info.home, info.away) / 5) * 5);
  const periods = report.quarters?.length || shots.at(-1)![0];
  const lengths = Array.from({ length: periods }, (_, i) =>
    Math.max(1, report.lengths?.[i] || (i < 4 ? 900 : 300)),
  );
  const starts = lengths.map((_, i) => lengths.slice(0, i).reduce((s, n) => s + n, 0));
  const duration = lengths.reduce((s, n) => s + n, 0);
  const time = (s: Shot) => (starts[s[0] - 1] + s[1]) / duration;
  const y = (s: Shot) => 100 - (92 * (s[2] - s[3])) / extent;
  const path =
    'M0 100' +
    shots.map((s) => ' H' + (time(s) * 800).toFixed(2) + ' V' + y(s).toFixed(2)).join('') +
    ' H800';
  const i = Math.min(shots.length - 1, selected ?? shots.length - 1);
  const current = shots[i];
  return (
    <section className="card margin-card">
      <SectionTitle>Score margin</SectionTitle>
      <div className="lead-summary">
        <span>
          <Badge team={home} size={22} />
          {home.abbreviation}
        </span>
        <span aria-live="polite">
          {periodName(current[0])} · {elapsed(current[1])}{' '}
          <b>
            {current[2]}–{current[3]}
          </b>
        </span>
        <span>
          {away.abbreviation}
          <Badge team={away} size={22} />
        </span>
      </div>
      <div className="margin-plot">
        <span className="lead-top">
          {home.abbreviation} +{extent}
        </span>
        <span className="lead-zero">0</span>
        <span className="lead-bottom">
          {away.abbreviation} +{extent}
        </span>
        <svg
          viewBox="0 0 800 200"
          width="100%"
          height="100%"
          preserveAspectRatio="none"
          role="img"
          aria-label={'Score margin. ' + info.switches + ' lead changes.'}
        >
          <defs>
            <clipPath id={token + '-home'}>
              <rect width="800" height="100" />
            </clipPath>
            <clipPath id={token + '-away'}>
              <rect y="100" width="800" height="100" />
            </clipPath>
          </defs>
          {[0, 50, 100, 150, 200].map((n) => (
            <line
              key={n}
              x1="0"
              x2="800"
              y1={n}
              y2={n}
              stroke={n === 100 ? '#717a89' : '#cbd1dc'}
              strokeDasharray={n === 100 ? 'none' : '4 5'}
            />
          ))}
          {starts.map((n) => (
            <line
              key={n}
              x1={(n / duration) * 800}
              x2={(n / duration) * 800}
              y1="0"
              y2="200"
              stroke="#cbd1dc"
            />
          ))}
          {[home, away].map((t, j) => (
            <g key={t.id} clipPath={'url(#' + token + (j ? '-away' : '-home') + ')'}>
              <path d={path + ' V100 Z'} fill={safeColor(t)} opacity=".13" />
              <path
                d={path}
                stroke={safeColor(t)}
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
                fill="none"
              />
            </g>
          ))}
          <line
            x1={time(current) * 800}
            x2={time(current) * 800}
            y1={0}
            y2={200}
            stroke="#0b111d"
            strokeWidth="1.8"
          />
        </svg>
        {starts.map((n, i) => (
          <span
            className="period-tick"
            key={n}
            style={{ left: ((n + lengths[i] / 2) / duration) * 100 + '%' }}
          >
            {periodName(i + 1)}
          </span>
        ))}
        <input
          type="range"
          min={0}
          max={1000}
          step={1}
          value={Math.round(time(current) * 1000)}
          aria-label="Explore match score by time"
          aria-valuetext={
            periodName(current[0]) + ' ' + elapsed(current[1]) + ', ' + current[2] + ' to ' + current[3]
          }
          onKeyDown={(ev) => {
            if (['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(ev.key)) {
              ev.preventDefault();
              change(
                Math.max(
                  0,
                  Math.min(shots.length - 1, i + (['ArrowLeft', 'ArrowDown'].includes(ev.key) ? -1 : 1)),
                ),
              );
            }
          }}
          onChange={(ev) => {
            const t = Number(ev.target.value) / 1000;
            change(
              Math.max(
                0,
                shots.findLastIndex((s) => time(s) <= t),
              ),
            );
          }}
        />
      </div>
      <div className="lead-facts">
        <span>
          <b>{info.switches}</b> Lead changes
        </span>
        <span>
          <b>{info.ties}</b> Times level
        </span>
        <span>
          <b>{Math.max(info.home, info.away)}</b> Biggest lead
        </span>
      </div>
    </section>
  );
}

type BoxStat = keyof Omit<Line, 'game' | 'team' | 'player'> | 'accuracy' | 'singles' | 'twoAccuracy';
const boxGroups: [string, BoxStat[]][] = [
  [
    'Key stats',
    [
      'minutes',
      'plusMinus',
      'points',
      'goals',
      'attempts',
      'accuracy',
      'twos',
      'assists',
      'gains',
      'intercepts',
      'turnovers',
      'penalties',
      'netPoints',
    ],
  ],
  [
    'Shooting',
    ['minutes', 'goals', 'points', 'attempts', 'misses', 'accuracy', 'twos', 'twoAttempts', 'rebounds'],
  ],
  [
    'Attack',
    [
      'minutes',
      'assists',
      'feeds',
      'feedAttempts',
      'receives',
      'secondPhase',
      'turnovers',
      'badPasses',
      'badHands',
    ],
  ],
  [
    'Defence',
    ['minutes', 'gains', 'intercepts', 'deflections', 'deflectionsWithGain', 'pickups', 'blocks', 'rebounds'],
  ],
  [
    'Penalties',
    [
      'minutes',
      'penalties',
      'contacts',
      'obstructions',
      'offsides',
      'breaks',
      'held',
      'unforced',
      'interceptsThrown',
    ],
  ],
];
const headers: Partial<Record<Metric, string>> = {
  minutes: 'Min',
  plusMinus: '+/−',
  points: 'Pts',
  goals: 'G',
  attempts: 'Att',
  accuracy: 'Acc',
  twos: 'SS',
  assists: 'GA',
  intercepts: 'Int',
  netPoints: 'Net Pts',
  deflectionsWithGain: 'Defl. with gain',
  twoAttempts: 'SS attempts',
  feedAttempts: 'Feeds to shot',
  receives: 'CP receives',
  secondPhase: '2nd phase',
  interceptsThrown: 'Int. thrown',
};
function stat(line: Line, key: BoxStat) {
  if (key === 'accuracy')
    return line.attempts && line.goals !== null ? (100 * line.goals) / line.attempts : null;
  if (key === 'singles') return line.goals !== null && line.twos !== null ? line.goals - line.twos : null;
  if (key === 'twoAccuracy')
    return line.twoAttempts && line.twos !== null ? (100 * line.twos) / line.twoAttempts : null;
  return line[key];
}
function BoxTable({
  lines,
  team,
  columns,
  times,
}: {
  lines: Line[];
  team: Team;
  columns: BoxStat[];
  times: Map<string, number>;
}) {
  const { person } = useSite();
  const [sort, order] = useState<{ field: BoxStat; dir: number }>({ field: 'minutes', dir: -1 });
  const all = lines.filter((r) => r.team === team.id && r.player && person(r.player));
  const k = columns.includes(sort.field) ? sort.field : columns[0];
  if (!k || !all.length) return null;
  const timed = columns.includes('plusMinus') && times.size > 0;
  const sortKey = (line: Line) =>
    timed && k === 'minutes' ? (times.get(line.player!) ?? null) : stat(line, k);
  const players = all.sort((a, b) => {
    const x = sortKey(a),
      y = sortKey(b);
    return x === null || y === null ? Number(x === null) - Number(y === null) : sort.dir * (x - y);
  });
  const total = lines.find((l) => !l.player && l.team === team.id);
  return (
    <section className="team-box">
      <h3>
        <ClubLink team={team} size={32} />
      </h3>
      <div className="table-scroll" role="region" tabIndex={0} aria-label={team.name + ' box score'}>
        <table className="box">
          <thead>
            <tr>
              <th>Player</th>
              {columns.map((field) => (
                <th
                  key={field}
                  aria-sort={field === k ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}
                >
                  <button
                    title={
                      timed && field === 'minutes'
                        ? 'Verified court time in minutes and seconds'
                        : labels[field]
                    }
                    aria-label={'Sort by ' + labels[field]}
                    onClick={() => order({ field, dir: field === k ? -sort.dir : -1 })}
                  >
                    {timed && field === 'minutes' ? 'Time' : headers[field] || labels[field]}
                    {field === k && (sort.dir < 0 ? <ArrowDown size={14} /> : <ArrowUp size={14} />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {players.map((row) => (
              <tr key={row.player}>
                <th scope="row">
                  <Athlete p={person(row.player)!} size={32} detail={false} />
                </th>
                {columns.map((field) => (
                  <td className={field === k ? 'sorted' : ''} key={field}>
                    {timed && field === 'minutes'
                      ? times.has(row.player!)
                        ? elapsed(times.get(row.player!)!)
                        : '–'
                      : show(stat(row, field), field)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {total && (
            <tfoot>
              <tr>
                <th scope="row">Team total</th>
                {columns.map((field) => (
                  <td key={field}>{timed && field === 'minutes' ? '–' : show(stat(total, field), field)}</td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
}
function TeamStats({ m, lines }: { m: Fixture; lines: Line[] }) {
  const { club, e } = useSite();
  const a = lines.find((l) => !l.player && l.team === m.home),
    b = lines.find((l) => !l.player && l.team === m.away);
  if (!a || !b) return null;
  const keys: BoxStat[] = uk2026(e)
    ? [
        'points',
        'singles',
        'twos',
        'goals',
        'attempts',
        'accuracy',
        'twoAttempts',
        'twoAccuracy',
        'misses',
        'feeds',
        'receives',
        'gains',
        'intercepts',
        'deflections',
        'pickups',
        'rebounds',
        'penalties',
        'unforced',
      ]
    : [
        'points',
        'goals',
        'attempts',
        'accuracy',
        'twos',
        'twoAttempts',
        'possession',
        'fromCentre',
        'fromGains',
        'assists',
        'feeds',
        'gains',
        'intercepts',
        'deflections',
        'rebounds',
        'turnovers',
        'penalties',
        'netPoints',
      ];
  return (
    <section className="card team-stats">
      <SectionTitle>Team stats</SectionTitle>
      <div className="compare-names">
        <span>
          <Badge team={club(m.home)} size={26} />
          {club(m.home).abbreviation}
        </span>
        <span>
          {club(m.away).abbreviation}
          <Badge team={club(m.away)} size={26} />
        </span>
      </div>
      <table className="compare-scores">
        <tbody>
          {keys.map((k) => {
            const x = stat(a, k),
              y = stat(b, k);
            if (x === null && y === null) return null;
            const diff =
              x === null || y === null
                ? 0
                : (x - y) * (['turnovers', 'penalties', 'unforced', 'misses'].includes(k) ? -1 : 1);
            return (
              <tr key={k}>
                <td className={diff > 0 ? 'better' : ''}>{show(x, k)}</td>
                <th scope="row">{uk2026(e) && k === 'unforced' ? 'Unforced errors' : labels[k]}</th>
                <td className={diff < 0 ? 'better' : ''}>{show(y, k)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

const publisher: Record<string, string> = {
  'sportsgazette.co.uk': 'Sports Gazette',
  'sportin.wales': 'Sportin Wales',
  'podscan.fm': 'Sky Sports · Off the Court',
  'www.thundernetball.co.uk': 'AO Thunder · Pathway squads',
  'netball.teambath.com': 'Team Bath · NXT Gen line-up',
  'netball.sport': 'World Netball',
  'londonmavericks.co.uk': 'London Mavericks',
  'centrepassmedia.com': 'Centre Pass Media',
  'www.netballjunkie.com': 'Netball Junkie',
  'www.lboro.ac.uk': 'Loughborough Lightning',
  'netball.therhinos.co.uk': 'Leeds Rhinos',
  'www.premierleague.com': 'Nottingham Forest',
  'www.guardian.co.tt': 'Trinidad Guardian',
};

function reportLabel(url: string) {
  const { hostname, pathname } = new URL(url);
  if (hostname === 'www.netballsl.com') {
    const round = pathname.match(/round-(\d+)/)?.[1];
    if (round) return 'NSL · Round ' + round + ' preview';
    if (pathname.includes('unwrapped')) return 'NSL · Round review';
    if (pathname.includes('stats-entertainment')) return 'NSL · Mid-season stats';
    if (pathname.includes('high-flying-mccall')) return 'NSL · Niamh McCall';
    if (pathname.includes('zara-everitt')) return 'NSL · Zara Everitt';
    return 'NSL · Grand Final';
  }
  if (hostname === 'centrepassmedia.com' && pathname.includes('final-preview'))
    return 'Centre Pass Media · Final preview';
  if (hostname === 'netball.sport') {
    const round = pathname.match(/round-(\d+)/)?.[1];
    if (round) return 'World Netball · Round ' + round;
  }
  return publisher[hostname] ?? hostname;
}

function TeamSheets({ m, report }: { m: Fixture; report: Timeline }) {
  const { club, person } = useSite();
  const side = (id: string | null) => report.nslPlayers!.filter((row) => row.team === id);
  const home = side(m.home),
    away = side(m.away);
  const link = (id: string) => {
    const p = person(id)!;
    return <a href={playerUrl(p)}>{p.name}</a>;
  };
  return (
    <>
      <table className="league-log league-sheet">
        <thead>
          <tr>
            <th scope="col">
              <ClubLink team={club(m.home)} size={26} short />
            </th>
            <th scope="col">Bib</th>
            <th scope="col">
              <ClubLink team={club(m.away)} size={26} short />
            </th>
          </tr>
        </thead>
        <tbody>
          {home.map((r, i) => (
            <tr key={r.player}>
              <td>{link(r.player)}</td>
              <th scope="row">{r.details!.selection}</th>
              <td>{link(away[i].player)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="caption">
        The first seven players started in these positions. A place on the bench doesn’t confirm time on
        court.
      </p>
    </>
  );
}

function videoTime(seconds: number) {
  if (seconds < 3600) return elapsed(seconds);
  return Math.floor(seconds / 3600) + ':' + elapsed(seconds % 3600).padStart(5, '0');
}

function VideoSource({ video, names }: { video: NSLVideo; names: Map<string, string> }) {
  const url = 'https://www.youtube.com/watch?v=' + video.id;
  const entries: [string, number[]][] = [];
  if (video.sheets) entries.push(['Team sheets', video.sheets]);
  if (video.breaks) entries.push(['Scores at breaks', video.breaks]);
  for (const [slug, goals] of Object.entries(video.shots ?? {})) {
    for (const [field, label] of [
      ['singles', '1pt'],
      ['twos', '2pt'],
      ['twoMisses', 'missed 2pt'],
    ] as const) {
      const times = goals[field];
      if (times?.length) entries.push([(names.get(slug) ?? slug) + ' · ' + label, times]);
    }
  }
  for (const { at, player, stats } of video.figures ?? []) {
    const label = [
      stats.oneAttempts != null || stats.attempts != null || stats.twos != null ? 'Shooting' : '',
      reportedDetail(null, stats),
    ]
      .filter(Boolean)
      .join(' · ');
    entries.push([(names.get(player) ?? player) + ' · ' + label, [at]]);
  }
  for (const { at, label } of video.checks ?? []) entries.push([label, [at]]);
  return (
    <div className="league-video">
      <a className="more-link" href={url} target="_blank" rel="noreferrer">
        {video.title ??
          (video.fromRound
            ? 'Sky Sports · Round ' + video.fromRound + ' commentary'
            : 'Sky Sports · Match replay')}
        <ArrowUpRight size={16} />
      </a>
      {video.note && <p className="caption">{video.note}</p>}
      {entries.length > 0 && (
        <details open={entries.length < 3}>
          <summary>Video timestamps</summary>
          <dl>
            {entries.map(([label, times]) => (
              <div key={label + times[0]}>
                <dt>{label}</dt>
                <dd>
                  {times.map((time) => (
                    <a
                      key={time}
                      href={url + '&t=' + time + 's'}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={label + ' at ' + videoTime(time)}
                    >
                      {videoTime(time)}
                    </a>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </div>
  );
}

function MatchVideos({ videos, rows }: { videos: NSLVideo[]; rows: MatchPlayer[] }) {
  const { person } = useSite();
  const names = new Map<string, string>();
  for (const { player } of rows) {
    const p = person(player);
    if (p?.nsl) names.set(p.nsl.slug, p.name);
  }
  return (
    <section className="card">
      <h3>Match videos</h3>
      {videos.map((video) => (
        <VideoSource key={video.id} video={video} names={names} />
      ))}
      <p className="caption">Videos open on YouTube. Availability varies by country.</p>
    </section>
  );
}

function LeagueReport({ m, report }: { m: Fixture; report: Timeline }) {
  const { club, person, link } = useSite();
  const [mode, select] = useState('leaders');
  const rows = report.nslPlayers ?? [];
  const hasTwos = rows.some((r) => r.details?.twos !== undefined);
  const attributed = attributedPoints(rows);
  const points = m.hs! + m.aws!;
  const teams = Boolean(report.starters?.length);
  return (
    <div className="match-summary league-report">
      <div className="stack">
        <section className="card">
          <SectionTitle href={link('rankings')} action="Season stats">
            {teams ? 'Player stats' : 'Match leaders'}
          </SectionTitle>
          {teams && (
            <div className="toolbar">
              <Tabs
                label="Player reports"
                value={mode}
                onChange={select}
                items={[
                  ['leaders', 'Match leaders'],
                  ['lineups', 'Team sheets'],
                ]}
              />
            </div>
          )}
          {teams && mode === 'lineups' ? (
            <TeamSheets m={m} report={report} />
          ) : (
            <>
              {[m.home!, m.away!].map((team) => {
                const leaders = rows
                  .filter(
                    (r) =>
                      r.team === team &&
                      (r.singles !== null ||
                        r.rebounds !== null ||
                        Object.keys(r.details ?? {}).some((k) => k !== 'selection')),
                  )
                  .sort(
                    (a, b) =>
                      (b.singles ?? -1) - (a.singles ?? -1) || (b.rebounds ?? -1) - (a.rebounds ?? -1),
                  );
                return (
                  <table className="league-log" key={team} aria-label={club(team).name + ' match leaders'}>
                    <thead>
                      <tr>
                        <th scope="col">
                          <ClubLink team={club(team)} size={27} short />
                        </th>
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
                      {leaders.map((r) => (
                        <tr key={r.player}>
                          <th scope="row">
                            <Athlete
                              p={person(r.player)!}
                              size={32}
                              detail={reportedDetail(r.singles, r.details)}
                            />
                          </th>
                          <LeagueFigures row={r} hasTwos={hasTwos} />
                        </tr>
                      ))}
                    </tbody>
                  </table>
                );
              })}
              <p className="caption">
                {attributed === points
                  ? 'All ' + points + ' points'
                  : attributed + ' of ' + points + ' points'}{' '}
                traced to individual shooters. Other player stats are partial. <LeagueKey rows={rows} />
              </p>
            </>
          )}
        </section>
        <section className="card">
          <h3>How the score adds up</h3>
          <div className="league-points">
            {report.lines?.map(unpack).map((r) => (
              <div key={r.team}>
                <ClubLink team={club(r.team)} size={25} short />
                <span>
                  {stat(r, 'singles')} + {r.twos} × 2 = <b>{r.points}</b>
                </span>
              </div>
            ))}
          </div>
          <p className="caption">
            Each Super Shot counts as one goal and two points. Shooting accuracy includes attempts from both
            ranges.
          </p>
        </section>
        {report.nslVideos && <MatchVideos videos={report.nslVideos} rows={rows} />}
        {report.sources?.length && (
          <section className="card">
            <h3>Additional reports</h3>
            <div className="league-sources">
              {report.sources.map((url) => (
                <a className="more-link" href={url} key={url} target="_blank" rel="noreferrer">
                  {reportLabel(url)}
                  <ArrowUpRight size={15} />
                </a>
              ))}
            </div>
          </section>
        )}
      </div>
      <div className="stack">
        {(report.quarters || report.intervals) && (
          <section className="card quarter-card">
            <SectionTitle>{report.quarters ? 'Quarter scores' : 'Scores at breaks'}</SectionTitle>
            <QuarterTable m={m} report={report} />
            {report.intervals && (
              <p className="caption">Running totals at the reported breaks and full time.</p>
            )}
          </section>
        )}
        <TeamStats m={m} lines={(report.lines ?? []).map(unpack)} />
      </div>
    </div>
  );
}

function BoxScores({ m, report }: { m: Fixture; report: Timeline }) {
  const { club } = useSite();
  const [period, set] = useState('');
  const [category, choose] = useState('Key stats');
  const [team, select] = useState('');
  const records = period ? report.periods?.[+period - 1] : report.lines;
  const times = new Map<string, number>();
  if (!period)
    for (const row of records ?? []) {
      const seconds = courtTimes(row);
      if (seconds) times.set(row[2]!, sumTimes(seconds));
    }
  const lines = (records ?? []).map(unpack);
  const a = club(m.home),
    b = club(m.away);
  const player = lines.some((l) => l.player);
  const columns = boxGroups
    .find(([key]) => key === category)![1]
    .filter((k) => lines.some((l) => stat(l, k) !== null));
  const options: [string, string][] = [
    ['', 'Full match'],
    ...(report.periods ?? []).map((_, i): [string, string] => [String(i + 1), periodName(i + 1)]),
  ];
  if (!report.lines?.length) return null;
  return (
    <>
      <section className="card box-panel">
        <div className="toolbar">
          <h2>Box score</h2>
          {options.length > 1 && <Tabs label="Period" value={period} onChange={set} items={options} />}
        </div>
        {player && (
          <>
            <div className="toolbar box-tools">
              <Tabs
                items={[
                  ['', 'Both teams'],
                  [a.id, a.abbreviation],
                  [b.id, b.abbreviation],
                ]}
                value={team}
                onChange={select}
                label="Box score teams"
              />
              <Tabs
                items={boxGroups.map(([name]) => [name, name] as const)}
                value={category}
                onChange={choose}
                label="Column group"
              />
            </div>
            {[a, b]
              .filter((t) => !team || team === t.id)
              .map((t) => (
                <BoxTable team={t} lines={lines} columns={columns} times={times} key={t.id} />
              ))}
            {!period && category === 'Key stats' && (
              <p className="caption box-court-note">
                {columns.includes('plusMinus')
                  ? 'Time shows minutes and seconds on court. Plus-minus counts team points scored minus points conceded in that time. Short spells can produce large swings.'
                  : isResult(m)
                    ? 'Plus-minus is unavailable because the court intervals could not be verified.'
                    : ''}
              </p>
            )}
            <details className="box-glossary">
              <summary>
                Stat abbreviations <ChevronDown size={15} />
              </summary>
              <dl>
                {Object.entries(headers).map(([k, label]) => (
                  <div key={k}>
                    <dt>{label}</dt>
                    <dd>{labels[k as Metric]}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </>
        )}
        {!lines.length && <Empty title="No box score available for this period" />}
      </section>
      <TeamStats m={m} lines={lines} />
    </>
  );
}
function FixturePreview({ m }: { m: Fixture }) {
  const { d, e, link, user, club } = useSite();
  const older = d.matches
    .filter(
      (g) =>
        g.id !== m.id &&
        m.home &&
        m.away &&
        involves(g, m.home) &&
        involves(g, m.away) &&
        isResult(g) &&
        Date.parse(g.start) < Date.parse(m.start) &&
        d.editions.some((o) => o.id === g.edition && o.series === e.series),
    )
    .slice(0, 4);
  return (
    <>
      <div className="card upcoming-info">
        <div>
          <h2>{m.timeUnderReview ? 'Start time under review' : 'Match day'}</h2>
          {m.timeUnderReview ? (
            <p className="caption">
              The host lists {dateOf(m, e, 'time')} UK time. Other listings differ, so calendar alerts are
              paused.{' '}
              <a href={sourceLink(m, e)} target="_blank" rel="noreferrer">
                Check the host listing
              </a>
            </p>
          ) : (
            <p className="caption">
              Starts at {dateOf(m, e, 'time')} local time. The calendar file sets a 30-minute alert and
              reserves two hours. Check for schedule changes before travelling.
            </p>
          )}
          {hcf2027(e) && !m.final && (
            <p className="caption">
              The clock stops after goals in the last two minutes of Q4. {leagueRules(e)}{' '}
              <a
                href="https://netball.com.au/news/super-netball-innovates-2027"
                target="_blank"
                rel="noreferrer"
              >
                2027 rules
              </a>
            </p>
          )}
        </div>
        {canSchedule(m) && (
          <div className="row-actions">
            <Calendar m={m} />
            <Save type="reminders" id={m.id} />
          </div>
        )}
        {canSchedule(m) && user?.reminders.includes(m.id) && (
          <p className="caption">
            Saved in <a href="/settings">My CentrePass</a>. Add it to your calendar for the timed alert.
          </p>
        )}
      </div>
      {!!older.length && (
        <section className="card match-group">
          <SectionTitle>Previous meetings</SectionTitle>
          {older.map((g) => (
            <MatchRow m={g} key={g.id} venue />
          ))}
        </section>
      )}
      <div className="pair-grid">
        {[m.home, m.away].map((id, index) => {
          if (!id) return null;
          const games = d.matches
            .filter(
              (g) =>
                g.id !== m.id &&
                g.edition === m.edition &&
                involves(g, id) &&
                g.status === 'SCHEDULED' &&
                Date.parse(g.start) > Date.parse(m.start),
            )
            .reverse()
            .slice(0, 3);
          return (
            <section className="card" key={index}>
              <SectionTitle href={link('matches') + '?team=' + club(id).slug} action="Fixtures">
                <ClubLink team={club(id)} short />
              </SectionTitle>
              {games.length ? (
                games.map((g) => <MatchRow key={g.id} m={g} />)
              ) : (
                <p className="caption">No later fixtures in this draw.</p>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

function TournamentResult({ m }: { m: Fixture }) {
  const { d, e, link, club } = useSite();
  if (!isResult(m)) return null;
  const margin = Math.abs(m.hs - m.aws);
  const winner = m.hs > m.aws ? m.home : m.away;
  const medal = stageName(m) === 'Gold medal' ? ' gold' : stageName(m) === 'Bronze medal' ? ' bronze' : '';
  return (
    <>
      <section className="card upcoming-info">
        <div>
          <h2>
            {margin
              ? club(winner).name + ' won' + medal + ' by ' + margin + (margin === 1 ? ' goal' : ' goals')
              : 'Draw'}
          </h2>
          <p className="caption">
            For individual stats, see the netball results on the{' '}
            <a href={sourceLink(m, e)} target="_blank" rel="noreferrer">
              Glasgow 2026 website
            </a>
            .
          </p>
        </div>
        <a className="outline" href={link(m.phase === 'POOL' ? 'pools' : 'bracket')}>
          {m.phase === 'POOL' ? 'Pool tables' : 'Finals'} <ArrowUpRight size={17} />
        </a>
      </section>
      <div className="pair-grid">
        {[m.home, m.away].map((id) => {
          const side = club(id);
          const previous = d.matches
            .filter(isResult)
            .filter(
              (g) => g.edition === e.id && involves(g, id) && Date.parse(g.start) < Date.parse(m.start),
            );
          const wins = previous.filter((g) => (g.home === id ? g.hs > g.aws : g.aws > g.hs)).length;
          const drawn = previous.filter((g) => g.hs === g.aws).length;
          return (
            <section key={id} className="card tournament-form">
              <SectionTitle href={link('players') + '?team=' + side.slug} action="Squad">
                <ClubLink team={side} short size={30} />
              </SectionTitle>
              {previous.length ? (
                <>
                  <p className="caption">
                    Before this match · {wins}W {drawn > 0 && drawn + 'D '}
                    {previous.length - wins - drawn}L
                  </p>
                  {previous.map((g) => (
                    <MatchRow key={g.id} m={g} />
                  ))}
                </>
              ) : (
                <p className="caption">First match of the tournament.</p>
              )}
              <a className="more-link" href={teamUrl(side, e)}>
                All results <ArrowUpRight size={16} />
              </a>
            </section>
          );
        })}
      </div>
    </>
  );
}

export function MatchPage() {
  const { v, e, link } = useSite();
  const m = v.match!;
  const live = m.status === 'LIVE',
    showStats = Boolean(
      m.caps.TEAM_BOX_SCORE ||
      m.caps.SCORE_FLOW ||
      m.caps.PLAYER_BOX_SCORE ||
      m.caps.PERIOD_SCORES ||
      m.caps.MATCH_EVENTS,
    );
  const enabled = showStats && (live || m.status === 'COMPLETED');
  const {
    value: report,
    loading,
    error,
    retry,
  } = useResource<Timeline>(enabled ? '/api/matches/' + m.id + '/report' : undefined, live ? 15000 : 0);
  const subpage = v.tab ?? 'summary';
  return (
    <div className="stack game-page">
      <Scoreboard m={m} />
      <div className="game-nav">
        <nav aria-label="Match views">
          <a href={matchUrl(m)} aria-current={subpage === 'summary' ? 'page' : undefined}>
            Overview
          </a>
          {enabled && Boolean(m.caps.SCORE_FLOW || m.caps.MATCH_EVENTS) && (
            <a href={matchUrl(m) + '/live'} aria-current={subpage === 'live' ? 'page' : undefined}>
              Play by play
            </a>
          )}
          {enabled && !uk2026(e) && Boolean(m.caps.SCORE_FLOW || m.caps.LINEUPS) && (
            <a href={matchUrl(m) + '/court'} aria-current={subpage === 'court' ? 'page' : undefined}>
              Court
            </a>
          )}
        </nav>
        <div className="row-actions">
          <Save type="favorites" id={m.id} />
          <Share />
        </div>
      </div>
      {m.status === 'SCHEDULED' ? (
        <FixturePreview m={m} />
      ) : !enabled && isResult(m) && e.slug === 'glasgow-2026' ? (
        <TournamentResult m={m} />
      ) : !enabled ? (
        <section className="card">
          <Empty
            title={
              m.shootout === 'pending'
                ? 'Waiting for the shootout result'
                : m.status === 'AWAITING_RESULT'
                  ? 'Waiting for a reported score'
                  : m.quality === 'UNOFFICIAL_FINAL'
                    ? 'Score reported by Sky Sports'
                    : m.status === 'COMPLETED'
                      ? 'Final score only'
                      : 'Match updates are unavailable'
            }
            action={
              <a className="outline" href={link(e.series === UK_SUPER_LEAGUE ? 'matches' : 'standings')}>
                {e.series === UK_SUPER_LEAGUE ? 'Matches' : 'Standings'} <ArrowUpRight size={17} />
              </a>
            }
          >
            {m.shootout === 'pending'
              ? 'This match will count towards standings once the decider is confirmed.'
              : m.status === 'AWAITING_RESULT'
                ? 'The scheduled start has passed. We’re checking for a result from Sky Sports. Live scoring is unavailable for this match.'
                : m.quality === 'UNOFFICIAL_FINAL'
                  ? 'We haven’t verified this score against the official result.'
                  : m.status === 'COMPLETED'
                    ? 'This report doesn’t include player stats, periods or play by play.'
                    : 'Check the draw for the latest schedule.'}
          </Empty>
        </section>
      ) : loading ? (
        <div className="card">
          <Loading name="match report" />
        </div>
      ) : error ? (
        <div className="card">
          <Retry error={error} retry={retry} />
        </div>
      ) : (
        report &&
        (uk2026(e) ? (
          <LeagueReport m={m} report={report} />
        ) : subpage === 'court' ? (
          <Court m={m} report={report} />
        ) : subpage === 'live' ? (
          <PlayByPlay m={m} report={report} />
        ) : (
          <>
            <div className="match-summary">
              <section className="card quarter-card">
                <SectionTitle>Quarter scores</SectionTitle>
                <QuarterTable m={m} report={report} />
                {report.flow?.length ? (
                  <div className="game-stat-link">
                    <a href={matchUrl(m) + '/live'}>
                      See every play
                      <ChevronRight size={19} />
                    </a>
                    <a href={matchUrl(m) + '/court'}>
                      Explore shooting
                      <ChevronRight size={19} />
                    </a>
                  </div>
                ) : null}
              </section>
              <LeadChart m={m} report={report} />
            </div>
            <BoxScores m={m} report={report} />
          </>
        ))
      )}
      {report?.lineupReview && subpage !== 'court' && <LineupNote review={report.lineupReview} />}
      <div className="match-source">
        <a className="more-link" href={link('matches')}>
          All matches <ArrowUpRight size={16} />
        </a>
        <a className="more-link" href={sourceLink(m, e)} rel="noreferrer" target="_blank">
          {e.slug === 'glasgow-2026'
            ? 'Glasgow 2026'
            : m.feed && m.game && m.status !== 'SCHEDULED'
              ? 'Match report'
              : m.timeUnderReview
                ? 'Host listing'
                : uk2026(e)
                  ? 'NSL match report'
                  : e.series === UK_SUPER_LEAGUE
                    ? 'Sky Sports'
                    : 'Competition source'}{' '}
          <ArrowUpRight size={16} />
        </a>
      </div>
    </div>
  );
}
