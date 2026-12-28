import type { Directory, Player } from './data';
import { description, type Metric } from './metrics';
import {
  leagueRanking,
  leagueValue,
  nslMetrics,
  nslStatistics,
  reportedValues,
  usesCalculatedValue,
} from './nsl';
import type { Analysis, Help, StatAnswer, StatGroup } from './questions';

type Plan = Extract<Analysis, { type: 'plan' }>;
function unavailable(plan: Plan): Help {
  const match = plan.matches.length === 1 ? plan.matches[0] : undefined;
  return {
    type: 'help',
    code: 'coverage',
    title: 'Limited UK player breakdown',
    message:
      'For 2026 we have regular-season totals and selected player figures from match reports. This breakdown isn’t available.',
    options: [
      'Top goals in NSL 2026',
      'Most rebounds in the NSL 2026 Grand Final',
      'Most team goals in NSL 2026',
    ],
    source: match?.source
      ? { href: match.source, label: 'NSL match report' }
      : { href: nslStatistics, label: 'NSL player totals' },
  };
}

// For a "player stats" question about an individual game, show the
// available measures. A bench listing alone has no statistical value.
export function matchMetrics(p: Player, ids: string[]): Metric[] {
  const entry = p.nsl?.reports.find(([game]) => ids.includes(game));
  if (!entry) return [];
  const values = reportedValues(entry[2], entry[3], entry[4]);
  return nslMetrics.filter((k) => values[k] != null).slice(0, 5);
}

// A leaderboard establishes only those values explicitly listed.
// Allow individual entries, never totals or averages over these samples.
function matchLeaders(plan: Plan, players: Player[]): StatGroup[] {
  const metric = plan.metrics[0];
  const matches = new Set(plan.matches.map((m) => m.id));
  const rounds = new Set(plan.matches.map((m) => m.round));
  const oneRound = rounds.size === 1 && plan.matches.every((m) => !m.final);
  const shooting = !plan.people.length && ['goals', 'points', 'twos'].includes(metric);
  if (plan.matches.length !== 1 && !plan.options.single && !oneRound) return [];
  if (
    (plan.metrics.length !== 1 && (plan.people.length !== 1 || (plan.matches.length !== 1 && !oneRound))) ||
    (!['singles', 'rebounds'].includes(metric) &&
      ((!plan.people.length && !shooting) ||
        (plan.options.single && plan.matches.length > 1 && !oneRound))) ||
    plan.options.ascending ||
    plan.options.minimumGames ||
    plan.options.minimumAttempts
  )
    return [];
  const results: StatGroup[] = [];
  for (const p of players) {
    for (const [game, team, singles, rebounds, details] of p.nsl!.reports) {
      if (!matches.has(game) || (plan.teams.length && !plan.teams.includes(team))) continue;
      const values = reportedValues(singles, rebounds, details);
      const score = values[metric];
      if (score == null || plan.metrics.some((k) => values[k] == null)) continue;
      results.push({
        id: p.id,
        edition: p.edition,
        team,
        score,
        values,
        games: 1,
        rank: 0,
        series: [{ game, team, values }],
      });
    }
  }
  // Rank shooters only if the returned rows account for both ranges on
  // every requested side. Missing player stats cannot imply a low rank.
  if (shooting) {
    if (plan.position) return [];
    for (const m of plan.matches) {
      for (const [team, points] of [
        [m.home, m.hs],
        [m.away, m.aws],
      ] as const) {
        if (!team || (plan.teams.length && !plan.teams.includes(team))) continue;
        const scored = results
          .filter((r) => r.team === team && r.series[0].game === m.id)
          .reduce((sum, r) => sum + (r.values.points ?? 0), 0);
        if (scored !== points) return [];
      }
    }
    // A scoring leaderboard cannot establish the list of non-scorers.
    return rank(results.filter((r) => r.score > 0));
  }
  return rank(results);
}

function rank(results: StatGroup[]) {
  results.sort((a, b) => b.score - a.score);
  results.forEach((g, i) => (g.rank = i && results[i - 1].score === g.score ? results[i - 1].rank : i + 1));
  return results;
}

export function nslAnswer(d: Directory, plan: Plan): StatAnswer | Help {
  const { options, metrics, people, editionIds, position } = plan;
  const mode = options.mode ?? 'total';
  const metric = metrics[0];
  if (
    plan.segment ||
    plan.quarter ||
    plan.against ||
    plan.venueSide ||
    plan.outcome ||
    plan.run ||
    plan.threshold ||
    plan.aggregate ||
    (plan.lookup && (plan.lookup !== 'appearance' || metric !== 'games')) ||
    options.minimumMinutes ||
    options.last ||
    options.first ||
    plan.teams.length > 1 ||
    (mode !== 'average' && mode !== 'total') ||
    !metrics.every((k) => nslMetrics.includes(k))
  )
    return unavailable(plan);
  const roster = d.players.filter(
    (p) =>
      p.nsl &&
      p.edition === editionIds[0] &&
      (!position || p.position === position) &&
      (!people.length || people.includes(p.id)),
  );
  const regularTotals = !options.single && plan.matches.filter((m) => !m.final).length === 56;
  const groups: StatGroup[] = [];
  if (regularTotals) {
    const average = mode === 'average';
    const extra: Metric[] = [
      'goals',
      'attempts',
      'points',
      'accuracy',
      'twos',
      'twoAccuracy',
      'singles',
      'oneAccuracy',
    ].includes(metric)
      ? ['goals', 'attempts', 'accuracy', 'twos', 'twoAttempts', 'points']
      : ['feeds', 'receives', 'gains', 'intercepts', 'deflections', 'rebounds'];
    const fields = [...new Set([...metrics, ...extra])];
    const eligible = roster.filter(
      (p) =>
        p
          .nsl!.totals.filter(([id]) => !plan.teams.length || plan.teams.includes(id))
          .reduce((n, [, games]) => n + games, 0) >= (options.minimumGames ?? 1),
    );
    const ranks = leagueRanking(eligible, metric, {
      team: plan.teams[0],
      average,
      ascending: options.ascending,
      minimum: options.minimumAttempts,
    });
    for (const { player, games, rows, result, rank } of ranks) {
      const clubs = rows.map((r) => r.team);
      const values = Object.fromEntries(fields.map((k) => [k, leagueValue(rows, k, average)]));
      groups.push({
        id: player.id,
        rank,
        team: clubs.at(-1)!,
        clubs,
        edition: player.edition,
        score: result,
        games,
        values,
        series: [],
      });
    }
  } else if (mode === 'total') groups.push(...matchLeaders(plan, roster));
  if (!groups.length || (plan.compare && groups.length !== 2)) return unavailable(plan);
  if (plan.compare) groups.sort((a, b) => people.indexOf(a.id) - people.indexOf(b.id));
  const scope =
    regularTotals && !plan.scope.includes('Regular season') ? plan.scope + ' · Regular season' : plan.scope;
  const shown = groups.slice(0, plan.limit);
  const calculated =
    !regularTotals &&
    shown.some((g) => {
      const line = roster
        .find((p) => p.id === g.id)
        ?.nsl?.reports.find(([game]) => game === g.series[0].game);
      return metrics.some((k) => usesCalculatedValue(k, line?.[4]));
    });
  return {
    type: 'stats',
    subject: 'player',
    mode,
    metrics,
    editionIds,
    scope,
    regularTotals,
    heading: description(metric, mode),
    groups: shown,
    count: groups.length,
    single: !regularTotals,
    compare: plan.compare,
    ties: groups.filter((g) => g.rank === 1).length,
    note: regularTotals
      ? 'Rounds 1–14 only. A Super Shot counts as one goal and two points. Some replacement players have no published season totals.'
      : (calculated
          ? 'Includes figures calculated exactly from match reports and published totals. '
          : 'Selected figures from match reports. ') + 'One-point goals exclude Super Shots.',
  };
}
