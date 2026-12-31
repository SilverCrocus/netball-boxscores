/* eslint-disable @next/next/no-img-element -- These screens run in workerd without the Next image optimizer. */
import { ArrowUpRight, Check, ChevronRight, Heart, Star, Bell, Share2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { secondaryPlayerPhotoUrl } from '../lib/player-photo';
import { countryFlagForTeam } from '../lib/country-flags';
import {
  playerClubs,
  shortTeam,
  stageName,
  venueZone,
  type Edition,
  type Fixture,
  type Player,
  type Team,
} from '../lib/sport/data';
import {
  nslStatistics,
  usesCalculatedValue,
  type CalculatedFigure,
  type MatchDetails,
  type MatchPlayer,
} from '../lib/sport/nsl';
import { matchUrl, playerUrl, teamUrl } from '../lib/sport/routes';
import { NZ_PREMIERSHIP, UK_SUPER_LEAGUE, winnerOf } from '../lib/sport/leagues';
import { useSite, type Preference } from './context';

export function EditionMark({ e }: { e: Edition }) {
  if (e.series === NZ_PREMIERSHIP || e.series === UK_SUPER_LEAGUE) {
    const nz = e.series === NZ_PREMIERSHIP;
    return (
      <svg className="edition-mark" viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="20" fill={nz ? '#073c73' : '#50248b'} />
        <path
          d="M6 16Q22 3 38 16M6 28Q22 41 38 28"
          stroke={nz ? '#53cfff' : '#ff79b9'}
          strokeWidth="2.5"
          fill="none"
        />
        <text x="22" y="27.5" fill="white" textAnchor="middle" fontSize="15" fontWeight="900">
          {nz ? 'NZ' : 'UK'}
        </text>
      </svg>
    );
  }
  if (e.series === 'suncorp-super-netball')
    return (
      <svg className="edition-mark" viewBox="0 0 44 42" aria-hidden="true">
        <path d="M1 40 7 12 34 31 32 40 12 26 11 33Z M8 8 10 1 29 14 31 7 43 1 36 29Z" fill="#e80067" />
      </svg>
    );
  if (e.series === 'commonwealth-games-netball')
    return (
      <svg className="edition-mark" viewBox="0 0 44 44" fill="none" strokeWidth="6.5" aria-hidden="true">
        <path stroke="#275adf" d="m6 8 16 14L38 8" />
        <path stroke="#ec315d" d="m6 20 16 14 16-14" />
        <circle cx="22" cy="9" r="5" fill="#ffb911" />
      </svg>
    );
  return (
    <svg className="edition-mark" viewBox="0 0 42 42" aria-hidden="true">
      <path fill="#176446" d="m22 0 5 13 15 1-11 10 3 14-12-7-13 7 4-14-11-10 15-1z" />
      <path fill="#ffd435" d="m22 10 3 8 8 1-6 5 1 7-6-4-7 4 3-8-7-4 8-1z" />
    </svg>
  );
}
export function Badge({ team, size = 34 }: { team: Team; size?: number }) {
  const flag = countryFlagForTeam(team);
  const provider =
    team.providerId && !flag && !team.initialsOnly
      ? 'https://netball.com.au/sites/netballnation/files/migrated_images/team_logos/' +
        team.providerId +
        '.svg'
      : undefined;
  const [failed, setFailed] = useState<string[]>([]);
  const logo = [flag, provider, team.logoUrl].find((url): url is string =>
    Boolean(url && !failed.includes(url)),
  );
  return (
    <span
      className={'badge' + (flag ? ' flag' : '')}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {logo ? (
        <img
          src={logo}
          width={size}
          height={size}
          alt=""
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed((v) => (v.includes(logo) ? v : [...v, logo]))}
        />
      ) : (
        <span className="initial-mark" style={{ backgroundColor: team.color || '#374056' }}>
          <svg width="100%" height="100%" viewBox="0 0 40 40">
            <text x="20" y="24.5" textAnchor="middle" fontSize="12.5" fill="currentColor">
              {team.abbreviation}
            </text>
          </svg>
        </span>
      )}
    </span>
  );
}
export function Avatar({ p, size = 43, full = false }: { p: Player; size?: number; full?: boolean }) {
  const { club } = useSite();
  const url = full ? p.photoUrl : secondaryPlayerPhotoUrl(p);
  const [failed, setFailed] = useState('');
  const initials = p.name.split(/\s+/).filter(Boolean);
  const color = club(p.team).color || '#49546f';
  return (
    <span
      className={'avatar' + (full ? ' portrait' : '')}
      style={{ width: size, height: size, backgroundColor: color + '16', color, fontSize: size * 0.34 }}
      aria-hidden="true"
    >
      {url && failed !== url ? (
        <img
          loading={full ? 'eager' : 'lazy'}
          src={url}
          alt=""
          width={size}
          height={size}
          onError={() => setFailed(url)}
          referrerPolicy="no-referrer"
        />
      ) : (
        <b>
          {initials[0]?.[0]}
          {initials.length > 1 ? initials.at(-1)?.[0] : ''}
        </b>
      )}
    </span>
  );
}
export function ClubLink({
  team,
  short = false,
  size = 28,
  edition,
}: {
  team: Team;
  short?: boolean;
  size?: number;
  edition?: Edition;
}) {
  const { e } = useSite();
  return (
    <a className="identity" href={teamUrl(team, edition ?? e)}>
      <Badge team={team} size={size} />
      <span>{short ? shortTeam(team) : team.name}</span>
    </a>
  );
}
export function reportedDetail(singles: number | null, stats?: MatchDetails) {
  if (!stats) return '';
  const pieces: string[] = [];
  if (stats.selection) pieces.push(stats.selection);
  if (stats.playerOfMatch) pieces.push('Player of the Match');
  if (stats.twos !== undefined && singles !== null) {
    const points = singles + 2 * stats.twos;
    pieces.push(
      points + (points === 1 ? ' point' : ' points') + (usesCalculatedValue('points', stats) ? '*' : ''),
    );
    if (stats.attempts != null) {
      const goals = singles + stats.twos;
      pieces.push(
        goals + '/' + stats.attempts + ' shooting' + (usesCalculatedValue('goals', stats) ? '*' : ''),
      );
    }
  }
  if (stats.twoMisses !== undefined && stats.twoAttempts === undefined)
    pieces.push(stats.twoMisses + ' missed Super Shot' + (stats.twoMisses === 1 ? '' : 's'));
  const details = [
    ['feeds', 'feed'],
    ['receives', 'centre pass receive'],
    ['gains', 'gain'],
    ['intercepts', 'intercept'],
    ['deflections', 'deflection'],
    ['pickups', 'pick-up'],
  ] as const;
  for (const [key, label] of details) {
    const count = stats[key];
    if (count !== undefined) {
      const calculated = (key === 'intercepts' || key === 'feeds') && stats.calculated?.includes(key);
      pieces.push(count + (calculated ? '* ' : ' ') + label + (count === 1 ? '' : 's'));
    }
  }
  return pieces.join(' · ');
}

type LeagueRow = Pick<MatchPlayer, 'singles' | 'rebounds' | 'details'>;

export function LeagueFigures({ row, hasTwos }: { row: LeagueRow; hasTwos: boolean }) {
  const { singles, rebounds, details } = row;
  const { oneAttempts, twos, twoAttempts, calculated } = details ?? {};
  const value = (n: number | null | undefined, field: CalculatedFigure) =>
    n == null ? '—' : String(n) + (calculated?.includes(field) ? '*' : '');
  return (
    <>
      <td>
        {value(singles, 'singles')}
        {oneAttempts != null && '/' + value(oneAttempts, 'oneAttempts')}
      </td>
      {hasTwos && (
        <td>
          {value(twos, 'twos')}
          {twoAttempts != null && '/' + value(twoAttempts, 'twoAttempts')}
        </td>
      )}
      <td>{value(rebounds, 'rebounds')}</td>
    </>
  );
}

export function LeagueKey({ rows }: { rows: LeagueRow[] }) {
  const attempts = rows.some(({ details }) => details?.oneAttempts != null || details?.twoAttempts != null);
  const calculated = rows.some(({ details }) => details?.calculated?.length);
  return (
    <>
      {attempts && 'Shooting figures show goals made, with attempts after the slash when known. '}A dash means
      a figure is unavailable.
      {calculated && (
        <>
          {' '}
          * Calculated from match reports and{' '}
          <a href={nslStatistics} target="_blank" rel="noreferrer">
            published totals
          </a>{' '}
          only when one value is possible.
        </>
      )}
    </>
  );
}

export function Athlete({
  p,
  size = 44,
  detail = true,
}: {
  p: Player;
  size?: number;
  detail?: boolean | string;
}) {
  const { club } = useSite();
  return (
    <a href={playerUrl(p)} className="identity">
      <Avatar p={p} size={size} />
      <span>
        {p.name}
        {detail && (
          <small>
            {typeof detail === 'string'
              ? detail
              : [p.position, ...playerClubs(p).map((id) => shortTeam(club(id)))].filter(Boolean).join(' · ')}
          </small>
        )}
      </span>
    </a>
  );
}
export function SectionTitle({
  children,
  action,
  href,
  as = 'h2',
}: {
  children: ReactNode;
  action?: ReactNode;
  href?: string;
  as?: 'h1' | 'h2' | 'h3';
}) {
  const Title = as;
  return (
    <div className="section-title">
      <Title>{children}</Title>
      {href ? (
        <a className="more-link" href={href}>
          {action}
          <ArrowUpRight size={19} strokeWidth={2.6} />
        </a>
      ) : (
        action
      )}
    </div>
  );
}
export function Empty({
  title,
  children,
  action,
  as: Title = 'h2',
}: {
  title: string;
  as?: 'h1' | 'h2' | 'h3';
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <Title>{title}</Title>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
export function Loading({ name = 'scores' }: { name?: string }) {
  return (
    <div className="loading" role="status">
      <span className="spin" />
      Loading {name}…
    </div>
  );
}
export function Retry({ error, retry }: { error: string; retry: () => void }) {
  return (
    <Empty
      title="Something went wrong"
      action={
        <button className="outline" onClick={retry}>
          Try again
        </button>
      }
    >
      {error}
    </Empty>
  );
}
const dateCache = new Map<string, Intl.DateTimeFormat>();
export function dateOf(
  m: Fixture,
  e: Edition,
  style: 'short' | 'date' | 'long' | 'year' | 'time' | 'month' = 'short',
  timeZone = venueZone(m, e),
) {
  const key = timeZone + style;
  if (!dateCache.has(key)) {
    const options: Intl.DateTimeFormatOptions =
      style === 'time'
        ? { hour: 'numeric', minute: '2-digit', hour12: true }
        : {
            day: style === 'month' ? undefined : 'numeric',
            month: style === 'long' || style === 'month' ? 'long' : 'short',
            year: style === 'long' || style === 'year' || style === 'month' ? 'numeric' : undefined,
            weekday: style === 'long' ? 'long' : style === 'short' ? 'short' : undefined,
          };
    dateCache.set(
      key,
      new Intl.DateTimeFormat(style === 'time' ? 'en-AU' : 'en-GB', { ...options, timeZone }),
    );
  }
  return dateCache
    .get(key)!
    .format(new Date(m.start))
    .replaceAll(',', '')
    .replace(/\s+/g, ' ')
    .replace('Sept', 'Sep');
}
export function MatchRow({
  m,
  venue = false,
  focus,
  zone,
  heading,
}: {
  m: Fixture;
  venue?: boolean;
  focus?: string;
  zone?: string;
  heading?: string;
}) {
  const { club, d, e } = useSite();
  const home = club(m.home),
    away = club(m.away);
  const edition = d.editions.find((x) => x.id === m.edition) ?? e;
  const final = m.status === 'COMPLETED',
    live = m.status === 'LIVE',
    scores = (final || live) && m.hs !== null && m.aws !== null;
  const status =
    m.shootout === 'pending'
      ? 'SO pending'
      : m.shootout
        ? 'SO ' + m.shootout.home + '–' + m.shootout.away
        : m.status === 'AWAITING_RESULT'
          ? 'Pending'
          : m.timeUnderReview
            ? 'Time TBC'
            : m.quality === 'UNOFFICIAL_FINAL'
              ? 'Reported'
              : final
                ? m.extraTime
                  ? 'AET'
                  : 'FT'
                : live
                  ? 'Live'
                  : m.status === 'SCHEDULED'
                    ? dateOf(m, edition, 'time', zone)
                    : m.status.toLowerCase();
  const label = stageName(m);
  const winner = winnerOf(m);
  const outcome =
    focus && scores && final && !m.shootout && m.quality !== 'UNOFFICIAL_FINAL'
      ? winner === focus
        ? 'W'
        : winner
          ? 'L'
          : 'D'
      : undefined;
  return (
    <a href={matchUrl(m)} className={'match-row' + (scores ? '' : ' unscored')}>
      <span className="match-date">
        <b>{heading ?? dateOf(m, edition, edition.season !== e.season ? 'year' : 'short', zone)}</b>
        <small>{label}</small>
      </span>
      <span className="match-clubs">
        {[home, away].map((team, i) => (
          <span className="match-club" key={i}>
            <Badge team={team} size={32} />
            <span className="result-name">{team.name}</span>
            {scores && <strong>{i === 0 ? m.hs : m.aws}</strong>}
          </span>
        ))}
      </span>
      {venue && <span className="match-venue">{m.venue || 'Venue TBC'}</span>}
      <span className={'match-state' + (live ? ' live-text' : '')}>
        {outcome !== undefined ? <ResultDot value={outcome} /> : status}
      </span>
      <ChevronRight className="row-arrow" size={25} strokeWidth={2.3} />
    </a>
  );
}
export function ResultDot({ value }: { value: string }) {
  return (
    <span className={'result-dot ' + value} title={value === 'W' ? 'Win' : value === 'L' ? 'Loss' : 'Draw'}>
      {value}
    </span>
  );
}
export function Save({ type, id, mini = false }: { type: Preference; id: string; mini?: boolean }) {
  const { user, save } = useSite();
  const active = user?.[type]?.includes(id) ?? false;
  const Icon = type === 'teams' ? Heart : type === 'reminders' ? Bell : Star;
  const label =
    type === 'teams'
      ? active
        ? 'Following'
        : 'Follow'
      : type === 'reminders'
        ? active
          ? 'Reminder set'
          : 'Remind me'
        : active
          ? 'Saved'
          : 'Save';
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      title={label}
      className={(mini ? 'icon-button' : 'outline') + ' save' + (active ? ' selected' : '')}
      onClick={() => save(type, id)}
    >
      <Icon size={19} fill={active ? 'currentColor' : 'none'} />
      {!mini && label}
    </button>
  );
}
export function Share({ path }: { path?: string }) {
  const { message } = useSite();
  return (
    <button
      className="outline"
      onClick={async () => {
        const url = path ? new URL(path, location.origin).href : location.href;
        try {
          if (navigator.share) await navigator.share({ url, title: document.title });
          else {
            await navigator.clipboard.writeText(url);
            message('Link copied');
          }
        } catch (error) {
          if ((error as Error).name !== 'AbortError') message('Copy the link from your address bar.');
        }
      }}
    >
      <Share2 size={18} />
      Share
    </button>
  );
}
export function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    const target = el.querySelector('input');
    if (target) target.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      el.close();
      document.body.style.overflow = '';
    };
  }, []);
  return (
    <dialog
      className="dialog"
      ref={dialog}
      onCancel={onClose}
      aria-label={title}
      onClick={(ev) => {
        if (ev.target === dialog.current) onClose();
      }}
    >
      <section className="dialog-body">
        <SectionTitle
          action={
            <button className="icon-button" type="button" aria-label="Close" onClick={onClose}>
              <X />
            </button>
          }
        >
          {title}
        </SectionTitle>
        {children}
      </section>
    </dialog>
  );
}
export function Pick<T extends string>({
  value,
  items,
  select,
  label,
}: {
  value: T;
  items: readonly (readonly [T, string])[];
  select: (s: T) => void;
  label: string;
}) {
  return (
    <label className="picker">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => select(e.target.value as T)}>
        {items.map(([id, name]) => (
          <option value={id} key={id}>
            {name}
          </option>
        ))}
      </select>
      <ChevronRight size={17} aria-hidden="true" />
    </label>
  );
}
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: readonly (readonly [T, string])[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div className="tab-wrap">
      <div className="tabs" role="group" aria-label={label}>
        {items.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
export { Check };
