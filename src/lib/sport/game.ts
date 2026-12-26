import {
  canonical,
  type Directory,
  type Fixture,
  type MatchEvent,
  type Selection,
  type Shot,
  type Timeline,
} from './data';

export function periodName(n: number) {
  return n <= 4 ? 'Q' + n : 'ET' + (n - 4);
}
export function elapsed(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}
export function moments(timeline: Timeline) {
  const shots = (timeline.flow ?? []).map(
    ([period, sec, home, away, points, player, team, , , attempt], index) => ({
      period,
      sec,
      home,
      away,
      points,
      player,
      team,
      type: points ? 'score' : 'miss',
      title:
        points === 2
          ? 'Super Shot'
          : points === 1
            ? 'Goal'
            : attempt === 2
              ? 'Missed Super Shot'
              : 'Missed shot',
      index,
    }),
  );
  const substitutions = (timeline.events ?? []).map(([period, sec, title, player, team], i) => ({
    period,
    sec,
    title,
    player,
    team,
    type: 'change',
    index: shots.length + i,
    home: null,
    away: null,
    points: null,
  }));
  return [...shots, ...substitutions].sort((a, b) => a.period - b.period || a.sec - b.sec || a.index - b.index);
}
export function lineupAt(starters: Selection[], events: MatchEvent[], period: number, second: number) {
  const people = new Map(starters.map((a) => [a[1], a]));
  for (const [q, at, label, p, team] of events.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    if (q > period || (q === period && at > second) || !p || !team) continue;
    const next = label.split(' → ')[1];
    if (next === 'Bench') people.delete(p);
    else if (next && /^(?:GS|GA|WA|C|WD|GD|GK)$/.test(next)) people.set(p, [team, p, next]);
  }
  const result = [...people.values()];
  const spot = (a: Selection) => a[0] + '/' + a[2];
  // A pair of substitution events can be a second apart. Leave disputed
  // positions empty until the next movement instead of showing two players.
  return result.filter((a) => !result.some((b) => a !== b && spot(a) === spot(b)));
}

export function runStats(shots: Shot[]) {
  const best = new Map<string, number>();
  let last = '',
    run = 0,
    previous = 0,
    switches = 0,
    home = 0,
    away = 0,
    ties = 0;
  for (const [, , h, a, points, , team] of shots) {
    if (!points) continue;
    run = (team === last ? run : 0) + points;
    last = team;
    best.set(team, Math.max(best.get(team) ?? 0, run));
    const lead = h - a;
    if (previous * lead < 0) switches++;
    if (!lead) ties++;
    previous = lead || previous;
    home = Math.max(home, lead);
    away = Math.max(away, -lead);
  }
  return { best, switches, ties, home, away };
}

function escapeCalendar(text: string) {
  return text
    .replaceAll('\\', '\\\\')
    .replace(/[\r\n]+/g, '\\n')
    .replace(/[,;]/g, '\\$&');
}
function fold(line: string) {
  const bytes = new TextEncoder();
  let width = 0,
    buffer = '';
  for (const char of line) {
    const n = bytes.encode(char).length;
    if (width + n > 75) {
      buffer += '\r\n ';
      width = 1;
    }
    width += n;
    buffer += char;
  }
  return buffer;
}
export const calendarLink = (m: Fixture) => '/api/matches/' + m.id + '/calendar.ics';
export function eventCalendar(d: Directory, m: Fixture, now = Date.now()) {
  const date = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const team = (id: string | null) => d.teams.find((t) => t.id === id)?.name ?? 'TBC';
  const title = escapeCalendar(team(m.home) + ' v ' + team(m.away));
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'CALSCALE:GREGORIAN',
    'PRODID:-//CentrePass//Netball//EN',
    'BEGIN:VEVENT',
    'UID:' + m.id + '@centrepass.io',
    'DTSTAMP:' + date(now),
    'DTSTART:' + date(Date.parse(m.start)),
    'DURATION:PT2H',
    'SUMMARY:' + title,
    'LOCATION:' + escapeCalendar(m.venue || 'Venue TBC'),
    'URL:' + canonical + '/match/' + m.id,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:' + title,
    'TRIGGER:-PT30M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
}
