import { fields, type Field, type WireLine } from './data';
import type { Metric } from './metrics';
import type { ProviderLine, ProviderTimeline } from './provider';

export type Segment = {
  periods: number[];
  label: string;
  rankPeriods?: boolean;
  byQuarter?: boolean;
  interval?: { first: boolean; minutes: number };
};
export type ShotIndex = Record<number, ProviderTimeline['shots']>;
export const timedMetrics: Metric[] = [
  'goals',
  'points',
  'attempts',
  'accuracy',
  'twos',
  'twoAttempts',
  'twoAccuracy',
  'singles',
  'oneAccuracy',
  'misses',
];

const clockWords =
  /\b(?:(?:rebel )?power ?(?:5|five)|(?:first|opening|last|final|closing) (?:\d+ )?(?:minutes?|mins?))\b/g;
export function withoutClock(q: string) {
  return q.replace(clockWords, ' ').replace(/\s+/g, ' ').trim();
}
export function periodRange(q: string): number[] | undefined {
  const span = q.match(/\b(first|last|opening|final) (\d+) (?:qtrs|quarters)\b/);
  if (span) {
    const size = Number(span[2]);
    if (size < 1 || size > 4) return [];
    const quarters = [1, 2, 3, 4];
    return ['first', 'opening'].includes(span[1]) ? quarters.slice(0, size) : quarters.slice(-size);
  }
  const numbered = [...q.matchAll(/\b(?:q ?|qtr ?|quarters? ?)(\d{1,2})\b/g)].map((m) => +m[1]);
  const ordinal = q.match(
    /\b(first|second|third|fourth) (?:and|to|through) (first|second|third|fourth) quarters?\b/,
  );
  const positions = ['first', 'second', 'third', 'fourth'];
  if (ordinal) numbered.push(positions.indexOf(ordinal[1]) + 1, positions.indexOf(ordinal[2]) + 1);
  const numeric = q.match(/\b(?:q|qtrs? ?|quarters? ?)(\d+) (?:and|to|through) (\d+)\b/);
  if (numeric) numbered.push(+numeric[2]);
  if (numbered.length < 2) return;
  if (numbered.some((n) => n < 1 || n > 4)) return [];
  if (/\b(?:to|through) (?:q|first|second|third|fourth|[1-4]\b)/.test(q))
    return [1, 2, 3, 4].filter((i) => i >= numbered[0] && i <= numbered.at(-1)!);
  return [...new Set(numbered)].sort((a, b) => a - b);
}

const part = /\b(first|1st|opening|second|2nd|last|final) half\b/;
export function segmentFor(q: string, quarter?: number): Segment | 'unsupported' | undefined {
  const multiple = periodRange(q);
  if (multiple) {
    if (!multiple.length || q.match(clockWords)) return 'unsupported';
    return { periods: multiple, label: multiple.map((n) => 'Q' + n).join(' + ') };
  }
  const halves = q.match(part);
  const extra = /\b(?:overtime|extra time|et(?:1|2)?)\b/.test(q);
  const after = /\b(?:after (?:the )?half ?time|after (?:the )?main break|after (?:the )?long break)\b/.test(q);
  const half = halves || after;
  const interval = Array.from(q.matchAll(clockWords), (m) => m[0]);
  if (quarter !== undefined && (quarter < 1 || quarter > 4)) return 'unsupported';
  if (interval.length > 1 || (half && (extra || !!quarter)) || (extra && (quarter || interval.length)))
    return 'unsupported';
  if (extra) {
    if (/\bet[12]\b/.test(q))
      return {
        periods: [q.includes('et1') ? 5 : 6],
        label: q.includes('et1') ? 'Extra time 1' : 'Extra time 2',
      };
    return { periods: [5, 6], label: 'Extra time' };
  }
  const firstHalf = !!halves && ['first', '1st', 'opening'].includes(halves[1]);
  const periods = quarter ? [quarter] : half ? (firstHalf ? [1, 2] : [3, 4]) : [1, 2, 3, 4];
  if (interval.length) {
    const power = interval[0].includes('power');
    const first = /^(?:first|opening)/.test(interval[0]);
    const minutes = power ? 5 : Number(interval[0].match(/\d+/)?.[0] ?? '1');
    if (minutes < 1 || minutes > 15) return 'unsupported';
    const every = power || /\b(?:each|every|all|a|the) (?:qtr|quarter)s?\b/.test(q);
    const selected = every ? periods : [first ? periods[0] : periods.at(-1)!];
    const scope =
      selected.length === 1
        ? 'Q' + selected[0]
        : selected.length === 4
          ? 'each regulation quarter'
          : selected.map((n) => 'Q' + n).join(' & ');
    const label =
      (first ? 'First ' : 'Last ') + minutes + (minutes === 1 ? ' minute' : ' minutes') + ' of ' + scope;
    return { periods: selected, label, interval: { first, minutes } };
  }
  if (
    /\b(?:by|each|every|per|split by) (?:qtr|quarter)s?\b|\bquarter (?:by quarter|breakdown|splits?)\b/.test(q)
  ) {
    if (quarter || half) return 'unsupported';
    return { periods, label: 'Quarter breakdown', byQuarter: true };
  }
  if (quarter || half)
    return { periods, label: quarter ? 'Q' + quarter : firstHalf ? 'First half' : 'Second half' };
  if (
    /\b(?:(?:a|any|one) (?:single )?|single |best |highest scoring |lowest scoring )(?:qtr|quarter)\b/.test(q)
  )
    return { periods, label: 'Each quarter ranked separately · Q1–Q4', rankPeriods: true };
}

// All shooting ratios are computed from attempts and makes. Timing is from
// the published period clock. A shot at 10:00 belongs to the final five.
// A player is listed for a clock interval only if they took a shot in it.
export function shotsInWindow(
  shots: ProviderTimeline['shots'],
  segment: Segment,
  doubles: boolean,
): ProviderLine[] {
  if (!segment.interval) return [];
  const { minutes, first } = segment.interval;
  const rows = new Map<string, ProviderLine>();
  const tracked: Field[] = ['goals', 'points', 'attempts', 'misses'];
  if (doubles) tracked.push('twos', 'twoAttempts');
  const get = (team: number, player: number | null) => {
    const id = team + ':' + player;
    let row = rows.get(id);
    if (!row) {
      row = [team, player, ...fields.map((k) => (tracked.includes(k) ? 0 : null))];
      rows.set(id, row);
    }
    return row;
  };
  function increment(row: ProviderLine, field: Field, by = 1) {
    const i = fields.indexOf(field) + 2;
    row[i] = (row[i] ?? 0) + by;
  }
  for (const [period, sec, team, player, pts, , , attempt] of shots) {
    const squad = get(team, null);
    if (!segment.periods.includes(period) || (first ? sec >= minutes * 60 : sec < (15 - minutes) * 60))
      continue;
    for (const row of [squad, get(team, player)]) {
      increment(row, 'attempts');
      increment(row, pts ? 'goals' : 'misses');
      increment(row, 'points', pts);
      if (doubles && attempt === 2) increment(row, 'twoAttempts');
      if (doubles && pts === 2) increment(row, 'twos');
    }
  }
  return [...rows.values()];
}

// One row per appearance, never one appearance per period. Source percentages
// and team timeouts cannot be summed. Minutes are rounded by the provider.
export function combinePeriods(rows: WireLine[]): WireLine[] {
  const totals = new Map<string, WireLine>();
  for (const [game, team, player, ...values] of rows) {
    const key = [game, team, player].join('|');
    const first = totals.get(key);
    const measures = fields.map((f, i) => {
      if (f === 'possession' || f === 'timeouts') return null;
      const current = values[i];
      if (current == null) return null;
      if (!first) return current;
      const previous = first[3 + i];
      return typeof previous === 'number' ? previous + current : null;
    });
    totals.set(key, [game, team, player, ...measures]);
  }
  return [...totals.values()];
}
