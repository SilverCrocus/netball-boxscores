import { shootoutLabel, winnerOf } from './leagues';
import {
  isResult,
  involves,
  memberOf,
  playerClubs,
  venueZone,
  type Player,
  type Directory,
  type Edition,
  type Fixture,
} from './data';
import { labels, show, value, type Mode, type Metric, type StatRow } from './metrics';
import type { GameAnswer, Help } from './questions';
import { positionWords } from './language';

function context(d: Directory, e: Edition, scope: string) {
  const team = (id: string) => d.teams.find((t) => t.id === id)?.name ?? 'Unconfirmed';
  const summary: GameAnswer = {
    type: 'games',
    editionIds: [e.id],
    scope,
    title: '',
    subtitle: scope,
    matchIds: [],
  };
  return { team, summary };
}

export function squadFact(
  d: Directory,
  e: Edition,
  scope: string,
  club: string,
  q: string,
): GameAnswer | Help | undefined {
  const requested =
    /\b(?:squad|roster|team list|squad list)\b|\b(?:who|which players) (?:was|were|is|are) (?:in|on|selected for|named (?:for|in))\b|\b(?:list|show|name)(?: me)? (?:all )?(?:the )?players (?:on|for|in)\b/.test(
      q,
    );
  if (
    !requested ||
    /\b(?:starting|line ?up|starters|played|playing|start|scored|round|test|match|final|goals?|wins?|losses|gains?|most|least|captain|intercepts?|penalties|feeds?|assists?|stats?|points?|minutes?|tallest|shortest|youngest|oldest|best|position|shooters?|defenders?)\b/.test(
      q,
    )
  )
    return;
  const { summary, team } = context(d, e, scope);
  const roster = d.players
    .filter((p) => memberOf(p, club) && p.edition === e.id && !p.withdrawn)
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  if (!roster.length)
    return {
      type: 'help',
      code: 'coverage',
      title: 'No squad listed for ' + team(club),
      message: 'Try a different season or check the draw.',
      options: [team(club) + ' fixtures'],
    };
  return {
    ...summary,
    club,
    title: team(club) + ' squad',
    subtitle:
      roster.length +
      ' listed players · ' +
      (e.kind === 'TOURNAMENT' ? 'Tournament selection' : 'Season roster'),
    roster: roster.map((p) => p.id),
    note: 'Squad lists do not confirm who took the court.',
  };
}

export function rosterFact(
  d: Directory,
  e: Edition,
  scope: string,
  p: Player,
  q: string,
): GameAnswer | undefined {
  const teamQuery =
    /\b(?:which|what) (?:team|side|club|country|squad|franchise)\b|\b(?:who|where) (?:does|did) .+ (?:play|playing) for\b|\b(?:who does|who did) .+ represent\b|\bwho is .+ playing for\b/.test(
      q,
    ) && /\b(?:for|represent|on|in|join|with|signed)\b/.test(q);
  const positionQuery = /\b(?:what|which) (?:position|bib)\b|\bposition$/.test(q);
  if (!teamQuery && !positionQuery) return;
  const { team, summary } = context(d, e, scope);
  if (p.withdrawn)
    return {
      ...summary,
      title: p.name + ' withdrew',
      subtitle: 'Originally selected by ' + team(p.team) + ' · Withdrawn before the tournament',
      club: p.team,
      profile: { id: p.id, edition: e.id },
    };
  const clubs = playerClubs(p).map(team).join(' · ');
  const bib = p.position ? (positionWords[p.position] ?? p.position) : '';
  return {
    ...summary,
    title: positionQuery ? bib || 'Position unavailable' : clubs,
    subtitle: p.name + (positionQuery ? ' · ' + clubs : bib ? ' · ' + bib : '') + ' · Listed squad',
    profile: { id: p.id, edition: e.id },
    club: p.team,
  };
}

export function scoreFact(
  d: Directory,
  e: Edition,
  scope: string,
  matches: Fixture[],
  teams: string[],
  q: string,
  last?: number,
): GameAnswer | undefined {
  const { summary, team } = context(d, e, scope);
  const games = matches.filter(isResult).filter((m) => teams.every((t) => involves(m, t)));
  if (!games.length) return;
  type Final = (typeof games)[number];
  const win = winnerOf;
  const score = (m: Final) =>
    team(m.home) +
    ' ' +
    m.hs +
    '–' +
    m.aws +
    ' ' +
    team(m.away) +
    (m.shootout ? ' · ' + shootoutLabel(m) : '');
  if (
    /\b(?:made|reached|qualified for|making|through to|played in|in) (?:the )?finals\b|\bfinalists\b/.test(
      q,
    ) &&
    /\b(?:which (?:teams?|clubs?|sides?)|who|list|finalists)\b/.test(q) &&
    !/\b(?:won|scored?|lost|goals?|stats?|points?|intercepts?|assists?|gains?|grand|semi|preliminary|players?|most|highest)\b/.test(
      q,
    )
  ) {
    const finals = games.filter((m) => m.final || m.phase === 'SEMI_FINALS' || m.phase === 'MEDAL_MATCHES');
    if (finals.length) {
      const clubs = [...new Set(finals.flatMap((m) => [m.home, m.away]))];
      return {
        ...summary,
        title: clubs.map(team).join(', '),
        subtitle: clubs.length + ' teams in the finals',
        matchIds: finals.map((m) => m.id),
      };
    }
  }
  if (teams.length === 1) {
    const defeats =
      /\b(?:who|which (?:team|teams|countries|sides?)) (?:beat|defeated|has beaten|have beaten|knocked out|won against|won over)\b|\bwho did .+ lose to\b|\b(?:losses|defeats) (?:for|by)\b/.test(
        q,
      );
    const victories =
      /\b(?:who|which (?:teams?|countries|sides?)) did .+ (?:beat|defeat|win against)\b|\bwho (?:lost to|was beaten by)\b/.test(
        q,
      );
    if (defeats || victories) {
      const id = teams[0];
      const found = games.filter((m) => win(m) && (win(m) === id) === victories).slice(0, last);
      const names = [...new Set(found.map((m) => team(m.home === id ? m.away : m.home)))];
      return {
        ...summary,
        title: names.length ? names.join(', ') : 'No matching ' + (victories ? 'wins' : 'losses'),
        subtitle:
          found.length === 1
            ? score(found[0])
            : team(id) + ' · ' + found.length + ' ' + (victories ? 'wins' : 'losses') + ' in the selection',
        matchIds: found.map((m) => m.id),
        winner: found.length === 1 ? win(found[0]) : undefined,
      };
    }
  }
  if (
    /\b(?:semi ?finalists?|semi ?finals?|grand finalists?|grand final)\b/.test(q) &&
    /\b(?:who|which teams?|semi ?finalists?|grand finalists?)\b/.test(q) &&
    !/\b(?:goals?|players?|stats|points?|assists?|intercepts?|scored|deflections?|feeds?|super shots?|gains?|rebounds?)\b/.test(
      q,
    )
  ) {
    const winners = /\b(?:won|winners?|victors?)\b/.test(q);
    if (/\bsemi/.test(q) || !winners) {
      const names = [
        ...new Set(
          games
            .flatMap((m) => (winners ? [win(m)] : [m.home, m.away]))
            .filter((v): v is string => !!v)
            .map(team),
        ),
      ];
      return {
        ...summary,
        title: names.join(', '),
        subtitle: (/\bsemi/.test(q) ? 'Semi-final' : 'Grand final') + (winners ? ' winners' : ' teams'),
        matchIds: games.map((m) => m.id),
      };
    }
  }
  if (
    /\b(?:average|mean)\b.*\b(?:margin|difference)\b/.test(q) &&
    (teams.length !== 1 || /\b(?:winning|losing|of victory|of defeat)\b/.test(q))
  ) {
    const direction = /\b(?:winning|of victory)\b/.test(q)
      ? 'winning'
      : /\b(?:losing|of defeat)\b/.test(q)
        ? 'losing'
        : '';
    const chosen = games
      .filter(
        (m) =>
          !direction ||
          (win(m) && (teams.length !== 1 || (win(m) === teams[0]) === (direction === 'winning'))),
      )
      .slice(0, last);
    if (!chosen.length)
      return {
        ...summary,
        title: 'No matching results',
        subtitle: 'Choose a different season or a team with a result.',
      };
    const avg = chosen.reduce((s, m) => s + Math.abs(m.hs - m.aws), 0) / chosen.length;
    return {
      ...summary,
      title: show(avg, undefined, 2) + ' ' + (avg === 1 ? 'point' : 'points'),
      subtitle:
        'Average ' +
        (direction ? direction + ' ' : '') +
        'margin · ' +
        chosen.length +
        (chosen.length === 1 ? ' match' : ' matches'),
      matchIds: chosen.map((m) => m.id),
    };
  }
}

// In Super Netball a successful Super Shot counts as one goal and two
// points. Combined goals and combined scoreboard points can lead to
// different record holders, even over exactly the same matches.
export function matchMeasure(q: string, metrics: Metric[]) {
  if (/\b(?:players?|individual|by a team|single team|team score|which team|who|averag\w*)\b/.test(q)) return;
  if (
    /\b(?:closest|tightest|narrowest|most one sided) (?:game|match|test)\b|\b(?:smallest|narrowest|slimmest) (?:winning )?margin\b|\b(?:which|what) (?:game|match|test) (?:had|saw|has) (?:the )?(?:biggest|largest|smallest) (?:winning )?margin\b/.test(
      q,
    )
  )
    return 'margin';
  if (
    /\b(?:highest|lowest|high|low|top) scoring (?:game|match|test)\b|\b(?:highest|lowest|biggest|largest) combined score\b/.test(
      q,
    )
  )
    return 'points';
  if (metrics.length !== 1) return;
  if (
    /\b(?:which|what) (?:game|test|match) (?:had|saw|has) (?:the )?(?:most|fewest|least|highest|lowest)\b|\b(?:most|fewest|least|highest|lowest) (?:total |combined ).+ (?:in|from) (?:any |a |one |a single )?(?:game|test|match)\b|\b(?:most|fewest|least) .+ (?:in|from) (?:any |a |one |a single )?(?:game|test|match) (?:combined|by both teams)\b/.test(
      q,
    )
  )
    return metrics[0];
}

export function matchLeaders(
  d: Directory,
  editionIds: string[],
  scope: string,
  matches: Fixture[],
  rows: StatRow[],
  metric: Metric,
  ascending: boolean,
): GameAnswer | Help {
  const values = new Map<string, StatRow[]>();
  for (const row of rows) {
    const id = row.match.id;
    if (!values.has(id)) values.set(id, []);
    values.get(id)!.push(row);
  }
  const results: { game: Fixture; score: number }[] = [];
  for (const game of matches) {
    const pair = values.get(game.id) ?? [];
    const score = metric === 'margin' && isResult(game) ? Math.abs(game.hs - game.aws) : value(pair, metric);
    if (score === null || pair.length !== 2)
      return {
        type: 'help',
        code: 'coverage',
        title: 'Incomplete match reports',
        message: 'Each team needs a recorded value to compare matches. Try total points or choose a round.',
        options: ['Highest scoring match', 'Closest match'],
      };
    results.push({ game, score });
  }
  results.sort((a, b) => (ascending ? a.score - b.score : b.score - a.score));
  const best = results[0];
  const tied = results.filter((r) => r.score === best.score);
  const team = (id: string | null) => d.teams.find((t) => t.id === id)?.name ?? 'TBC';
  const m = best.game;
  const measure = metric === 'margin' ? 'point margin' : 'combined ' + labels[metric].toLowerCase();
  return {
    type: 'games',
    scope,
    editionIds,
    title: show(best.score, metric, 2) + ' ' + measure,
    subtitle:
      team(m.home) +
      ' ' +
      m.hs +
      '–' +
      m.aws +
      ' ' +
      team(m.away) +
      (tied.length > 1 ? ' · ' + tied.length + ' matches tied' : ''),
    matchIds: tied.map((x) => x.game.id),
  };
}

export function appearanceQuery(q: string) {
  return /\b(?:when|where|who) (?:was|is|did) .*(?:play|match|game|face|appearance|court)\b|\b(?:did|has|have) .+ (?:play|played|appear|take the court)\b|\b(?:last|first) (?:played|appeared|appearance)\b/.test(
    q,
  );
}
export function opponentQuery(q: string) {
  return /\b(?:which|what) (?:team|opponent|side|club) did .+ (?:against|versus)|\bwho did .+ against\b|\b(?:by|per) opponent\b|\bagainst (?:whom|who|which (?:team|opponent)|what team)\b/.test(
    q,
  );
}

export function appearanceFact(
  d: Directory,
  e: Edition,
  scope: string,
  p: Player,
  rows: StatRow[],
  games: Fixture[],
  first: boolean,
  last?: number,
): GameAnswer | Help {
  const { team, summary } = context(d, e, scope);
  const possible = games.filter((m) => playerClubs(p).some((id) => involves(m, id)));
  if (!possible.length)
    return {
      type: 'help',
      code: 'empty',
      title: team(p.team) + ' didn’t play in this selection',
      message: 'Choose a match involving ' + p.name + '’s team.',
      options: [p.name + ' stats', team(p.team) + ' results'],
    };
  const selected = (first ? [...rows].reverse() : rows).slice(0, last);
  const match = selected[0]?.match;
  const played = selected.length === 1 && match;
  const when =
    played &&
    new Intl.DateTimeFormat('en-AU', {
      timeZone: venueZone(match, e),
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(match.start));
  return {
    ...summary,
    profile: { id: p.id, edition: e.id },
    club: p.team,
    title: played
      ? p.name + ' v ' + team(selected[0].opponent)
      : selected.length
        ? p.name + ' · ' + selected.length + ' appearances'
        : 'No recorded appearance for ' + p.name,
    subtitle: played
      ? [when, match.venue, show(selected[0].values.minutes) + ' minutes'].filter(Boolean).join(' · ')
      : selected.length
        ? 'Appearances with recorded court time'
        : 'No playing time recorded in the available box scores.',
    matchIds: selected.length ? selected.map((r) => r.match.id) : possible.map((m) => m.id),
  };
}

export function opponentFact(
  d: Directory,
  e: Edition,
  scope: string,
  p: Player,
  rows: StatRow[],
  k: Metric,
  mode: Mode,
  ascending: boolean,
  last?: number,
): GameAnswer | undefined {
  const { summary, team } = context(d, e, scope);
  const groups = new Map<string, StatRow[]>();
  for (const row of rows.slice(0, last)) {
    if (!groups.has(row.opponent)) groups.set(row.opponent, []);
    groups.get(row.opponent)!.push(row);
  }
  const table = [...groups]
    .flatMap(([id, records]) => {
      const n = value(records, k, mode);
      return n === null ? [] : [{ team: id, score: n, games: records.length }];
    })
    .sort((a, b) => (ascending ? 1 : -1) * (a.score - b.score));
  if (!table.length) return;
  const best = table.filter((t) => t.score === table[0].score);
  return {
    ...summary,
    title: best.map((t) => team(t.team)).join(', '),
    subtitle:
      p.name +
      ' · ' +
      show(table[0].score, k, 2) +
      ' ' +
      labels[k].toLowerCase() +
      (mode === 'average' ? ' per match' : ''),
    profile: { id: p.id, edition: e.id },
    table,
    tableMetric: k,
    matchIds: best.flatMap((t) => groups.get(t.team)!.map((r) => r.match.id)),
  };
}
