import { byDate } from './data';
import { parseMetrics } from './language';
import {
  labels,
  rates,
  value,
  type Group,
  type Metric,
  type ScoreOptions,
  type StatRow,
  rankRows,
} from './metrics';

export type Threshold = {
  metric: Metric;
  comparator: 'gt' | 'gte' | 'lt' | 'lte' | 'eq';
  amount: number;
};
export type Run = 'matches' | 'longest' | 'current';

const comparators = {
  'at least': 'gte',
  'more than': 'gt',
  over: 'gt',
  above: 'gt',
  'greater than': 'gt',
  'fewer than': 'lt',
  'less than': 'lt',
  under: 'lt',
  below: 'lt',
  'at most': 'lte',
  'no more than': 'lte',
  exactly: 'eq',
} as const;
const clause =
  /\b(no more than|at most|at least|over|above|greater than|more than|less than|below|under|fewer than|exactly) (\d+)(%?)(?= |$)/g;
export function thresholdFor(q: string, metrics: Metric[]): Threshold | undefined {
  for (const m of q.matchAll(clause)) {
    const after = q.slice(m.index! + m[0].length).trim();
    // Workload minima are evaluated on the eligible sample before ranking.
    if (
      /^(?:(?:goal )?attempts?|shots?|min(?:ute)?s?|games?|matches|appearances)\b/.test(after) &&
      metrics.some((k) => !['minutes', 'games', 'attempts'].includes(k))
    )
      continue;
    const metric = m[3]
      ? (metrics.find((k) => rates.includes(k)) ?? 'accuracy')
      : (parseMetrics(after)[0] ?? metrics[0]);
    if (!metric) continue;
    return { metric, comparator: comparators[m[1] as keyof typeof comparators], amount: Number(m[2]) };
  }
  if (
    /\b(?:in (?:a |one |any |a single )?(?:match|game|quarter|qtr)|how many times|how often|ever)\b/.test(q)
  ) {
    const exact = q.match(
      /\b(?:recorded|record|score|scored|made|make|took|take|had|have|shoot|shot) (\d{1,3}) (goals?|points?|intercepts?|assists?|gains?|rebounds?|super shots?)\b/,
    );
    if (exact) return { metric: parseMetrics(exact[2])[0], comparator: 'eq', amount: Number(exact[1]) };
  }
  const special = q.match(
    /\b(\d+) (goal|point|intercept|assist|gain|rebound|super shot)s? (?:matches|games|performances)\b/,
  );
  if (special) return { metric: parseMetrics(special[2])[0], comparator: 'gte', amount: Number(special[1]) };
}
export function runFor(q: string, threshold?: Threshold): Run | undefined {
  if (/\b(streaks?|consecutive|in a row|winning run|losing run|unbeaten run|back to back)\b/.test(q)) {
    return /\b(current|ongoing|still|active|right now|to finish|to end)\b/.test(q) ? 'current' : 'longest';
  }
  if (
    threshold &&
    /\b(how (?:many (?:times|games|matches|tests|appearances)|often)|(?:most|fewest|number of|count) (?:games|matches|appearances|times)|(?:goals?|points?|intercepts?|gains?|assists?|rebounds?|shots?) (?:matches|games|performances)|games with|matches with)\b/.test(
      q,
    )
  )
    return 'matches';
}
export function conditionLabel(t: Threshold) {
  const op = { gte: 'at least', gt: 'over', lt: 'under', lte: 'at most', eq: 'exactly' }[t.comparator];
  return op + ' ' + t.amount + (rates.includes(t.metric) ? '%' : '') + ' ' + labels[t.metric].toLowerCase();
}
export function satisfies(rows: StatRow[], threshold: Threshold, mode: ScoreOptions['mode'] = 'total') {
  const n = value(rows, threshold.metric, mode),
    v = threshold.amount;
  if (n == null) return false;
  switch (threshold.comparator) {
    case 'gt':
      return n > v;
    case 'gte':
      return n >= v;
    case 'lt':
      return n < v;
    case 'lte':
      return n <= v;
    case 'eq':
      return n === v;
  }
}
function order(groups: Group[]) {
  let rank = 1;
  return groups.map((g, i) => {
    if (i && groups[i - 1].result !== g.result) rank = i + 1;
    return { ...g, rank };
  });
}
export function rankSelection(
  rows: StatRow[],
  metric: Metric,
  options: ScoreOptions,
  threshold?: Threshold,
  run?: Run,
  unbeaten?: boolean,
) {
  if (!run) {
    const result = rankRows(rows, metric, options);
    return threshold ? order(result.filter((g) => satisfies(g.rows, threshold, options.mode))) : result;
  }
  const groups = rankRows(rows, 'games', { ...options, single: false });
  const results: Group[] = [];
  for (const g of groups) {
    const ok = (r: StatRow) =>
      threshold
        ? satisfies([r], threshold)
        : unbeaten
          ? r.outcome !== 'L'
          : metric === 'wins'
            ? r.outcome === 'W'
            : metric === 'losses'
              ? r.outcome === 'L'
              : (value([r], metric) ?? 0) > 0;
    let eligible: StatRow[] = [];
    if (run === 'matches') eligible = g.rows.filter(ok);
    else {
      // The rows are newest first. Keep the most recent run when lengths tie.
      let start = 0;
      for (let i = 0; i < g.rows.length; i++) {
        if (!ok(g.rows[i])) {
          if (run === 'current') break;
          start = i + 1;
          continue;
        }
        if (i && g.rows[i].match.edition !== g.rows[i - 1].match.edition) {
          if (run === 'current') break;
          start = i;
        }
        if (i - start + 1 > eligible.length) eligible = g.rows.slice(start, i + 1);
      }
    }
    if (eligible.length) results.push({ ...g, rows: eligible, result: eligible.length });
  }
  results.sort(
    (a, b) =>
      (options.ascending ? a.result - b.result : b.result - a.result) ||
      byDate(a.rows[0].match, b.rows[0].match) ||
      a.id.localeCompare(b.id),
  );
  return order(results);
}
export function runHeading(metric: Metric, run: Run, t?: Threshold, unbeaten?: boolean) {
  const prefix = run === 'current' ? 'Current' : run === 'longest' ? 'Longest' : '';
  if (run !== 'matches' && !t) {
    if (unbeaten) return prefix + ' unbeaten streak';
    if (metric === 'wins') return prefix + ' winning streak';
    if (metric === 'losses') return prefix + ' losing streak';
  }
  const desc = t ? conditionLabel(t) : 'at least one ' + labels[metric].toLowerCase().replace(/s$/, '');
  return (run === 'matches' ? 'Matches' : prefix + ' streak') + ' with ' + desc;
}
