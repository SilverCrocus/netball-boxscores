import { inputPolicyError } from '../stat-query/policy';
import {
  editionTitle,
  isResult,
  involves,
  shortTeam,
  type Directory,
  type Edition,
  type Fixture,
} from './data';
import {
  chooseEdition,
  matchPlayers,
  matchPosition,
  matchTeams,
  parseMetrics,
  positionWords,
  words,
} from './language';
import { champion, deciderLabel } from './standings';
import {
  buildRows,
  description,
  doubles,
  lowerBetter,
  rankRows,
  resultMetrics,
  teamOnly,
  value,
  show,
  type Metric,
  type Mode,
  type ScoreOptions,
  type StatRow,
  type Subject,
} from './metrics';
import type { WireLine } from './data';

type HelpCode = 'input' | 'metric' | 'ambiguous' | 'coverage' | 'empty' | 'unknown';
export type Help = { type: 'help'; code: HelpCode; title: string; message: string; options: string[] };
type Summary = { editionIds: string[]; scope: string; note?: string };
export type GameAnswer = Summary & {
  type: 'games';
  title: string;
  subtitle: string;
  matchIds: string[];
  winner?: string;
  standings?: boolean;
};
export type StatValue = Partial<Record<Metric, number | null>>;
export type StatSample = { game: string; team: string; values: StatValue };
export type StatGroup = {
  id: string;
  rank: number;
  team: string;
  score: number;
  games: number;
  values: StatValue;
  series: StatSample[];
};
export type StatAnswer = Summary & {
  type: 'stats';
  subject: Subject;
  metrics: Metric[];
  mode: Mode;
  heading: string;
  groups: StatGroup[];
  ties: number;
  count: number;
  single: boolean;
  compare: boolean;
  position?: string;
  quarter?: number;
  approximate?: boolean;
};
export type Answer = (Help | GameAnswer | StatAnswer) & { interpretation?: string };
export type Hint = { metric: Metric; mode: Mode; subject: Subject };
type QuestionPlan = Summary & {
  type: 'plan';
  metrics: Metric[];
  subject: Subject;
  options: ScoreOptions;
  matches: Fixture[];
  people: string[];
  teams: string[];
  against?: string;
  position?: string;
  quarter?: number;
  outcome?: string;
  venueSide?: string;
  limit: number;
  compare: boolean;
  threshold?: { min?: number; max?: number };
};
export type Analysis = QuestionPlan | GameAnswer | Help;
export const suggestions = ['Most goals in SSN 2026', 'Grace Nweke stats', 'Who won Glasgow 2026?'];
const help = (code: HelpCode, title: string, message: string, options = suggestions): Help => ({
  type: 'help',
  code,
  title,
  message,
  options,
});
const ordinals = ['first', 'second', 'third', 'fourth'];
function numeralWords(q: string) {
  return q.replace(
    /\b(last|previous|past|first|top|bottom|at least|over|minimum) (one|two|three|four|five|six|seven|eight|nine|ten)\b/g,
    (_, prefix: string, word: string) =>
      prefix +
      ' ' +
      (['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].indexOf(word) + 1),
  );
}
const empty = () =>
  help('empty', 'No matching performances', 'Try a different opponent, time period or competition.');
function scopeTitle(es: Edition[]) {
  return es.length === 1
    ? editionTitle(es[0])
    : es[0].name +
        ' ' +
        es
          .map((e) => e.season)
          .reverse()
          .join(' & ');
}
function resolveQuarter(q: string) {
  const raw = q.match(/\b(?:q|qtr ?|quarter ?)(\d)\b|\b([1-9])(?:st|nd|rd|th) (?:qtr|quarter)\b/);
  if (raw) return Number(raw[1] || raw[2]);
  if (/\b(last|final) (quarter|qtr)\b/.test(q)) return 4;
  const index = ordinals.findIndex((s) => q.includes(s + ' quarter') || q.includes(s + ' qtr'));
  return index >= 0 ? index + 1 : undefined;
}

function gamesAnswer(
  d: Directory,
  e: Edition,
  scope: string,
  matches: Fixture[],
  teams: string[],
  q: string,
  upcoming: boolean,
  wantWinner: boolean,
  last?: number,
): GameAnswer | Help {
  const team = (id: string | null) => d.teams.find((t) => t.id === id)?.name ?? 'TBC';
  const base: Summary = { editionIds: [e.id], scope };
  if (/\b(standings|ladder|table|rankings)\b/.test(q) && !teams.length) {
    return {
      ...base,
      type: 'games',
      title: e.kind === 'TOURNAMENT' ? 'Pool standings' : 'Standings',
      subtitle: scope,
      matchIds: [],
      standings: true,
    };
  }
  const target = matches.filter((m) => teams.every((id) => involves(m, id)));
  const played = target.filter(isResult);
  const whole =
    !/\b(round|semi|prelim|preliminary|quarter|test [1-9]|match [1-9]|last game|last match|bronze|pool)\b/.test(
      q,
    );
  if (wantWinner && whole && !teams.length && !upcoming && played.length > 0) {
    const id = champion(d, e);
    if (id) {
      const final = played.find((m) => m.final === 'GRAND' || m.label?.toLowerCase().includes('gold medal'));
      const wins = played.filter(
        (m) => involves(m, id) && ((m.hs > m.aws && m.home === id) || (m.aws > m.hs && m.away === id)),
      ).length;
      const title = team(id) + (e.kind === 'TOURNAMENT' ? ' won gold' : ' won ' + editionTitle(e));
      return {
        ...base,
        type: 'games',
        title,
        subtitle: final
          ? team(final.home) + ' ' + final.hs + '–' + final.aws + ' ' + team(final.away)
          : (deciderLabel(e) ?? team(id) + ' won ' + wins + ' of ' + played.length + ' Tests.'),
        winner: id,
        matchIds: final ? [final.id] : played.map((m) => m.id),
      };
    }
  }
  const future = target.filter((m) => m.status === 'SCHEDULED' || m.status === 'DELAYED').reverse();
  if (upcoming && future.length) {
    const next = future[0];
    return {
      ...base,
      type: 'games',
      title: team(next.home) + ' v ' + team(next.away),
      subtitle: [next.venue, 'Next scheduled match'].filter(Boolean).join(' · '),
      matchIds: future.slice(0, last ?? 12).map((m) => m.id),
    };
  }
  if (!played.length || upcoming)
    return help(
      'empty',
      upcoming ? 'No upcoming matches in this draw' : 'No published results in this selection',
      'Check the competition and round, or try another season.',
      ['When is SSN round 1 in 2027?', 'Who won SSN 2026?'],
    );
  const selected = played.slice(0, last ?? (/\b(latest|last (?:game|match)|most recent)\b/.test(q) ? 1 : 20));
  const first = selected[0];
  const winner = first.hs === first.aws ? undefined : first.hs > first.aws ? first.home : first.away;
  const firstTeam = teams[0];
  const wins = selected.filter((m) => m.hs !== m.aws && (m.hs > m.aws ? m.home : m.away) === firstTeam).length;
  const draws = selected.filter((m) => m.hs === m.aws).length;
  const score = team(first.home) + ' ' + first.hs + '–' + first.aws + ' ' + team(first.away);
  const title =
    selected.length === 1 && winner && wantWinner
      ? team(winner) + ' won'
      : firstTeam && selected.length > 1
        ? team(firstTeam) +
          ' · ' +
          wins +
          'W ' +
          (selected.length - wins - draws) +
          'L' +
          (draws ? ' ' + draws + 'D' : '')
        : score;
  return {
    ...base,
    type: 'games',
    title,
    subtitle: title === score ? scope : score,
    winner: selected.length === 1 ? winner : undefined,
    matchIds: selected.map((m) => m.id),
  };
}

export function planQuestion(question: string, d: Directory, current: Edition, hint?: Hint): Analysis {
  const issue = inputPolicyError(question);
  if (issue) return help('input', 'Try a netball question', issue);
  const q = numeralWords(words(question));
  if (
    /\b(nba|afl|nrl|nfl|football|soccer|cricket|premier league|anz premiership|world cup|netball super league|nsl|fast5|fast five|netball nations cup)\b/.test(
      q,
    )
  ) {
    return help(
      'coverage',
      'That competition isn’t covered yet',
      'Choose a competition from the list to see its available seasons and stats.',
    );
  }
  if (
    /\b(prediction|predict|will win|odds|forecast|betting|salary|salaries|contract|net worth|address|phone number|medical|injur(?:y|ies)|wages|partner|instagram|born|age|height|tall|how old|birthday)\b/.test(
      q,
    )
  ) {
    return help(
      'coverage',
      'I can answer from published match records',
      'Ask about scores, appearances or a statistic from a player or team box score.',
    );
  }
  const sides = matchTeams(d, q);
  const {
    options: editions,
    unavailable,
    available,
    upcoming,
    all,
    explicit,
  } = chooseEdition(d, current, q, sides);
  if (unavailable.length || !editions.length)
    return help(
      'coverage',
      'That season isn’t available',
      'Available seasons for this competition include ' + available.join(', ') + '.',
    );
  const e = editions[0];
  const ids = editions.map((e) => e.id);
  const athletes = d.players.filter((p) => ids.includes(p.edition));
  const players = matchPlayers(athletes, q);
  const teams = sides.map((t) => t.item.id);
  // Do not silently turn a failed name lookup into a league leaderboard.
  const unknown = () =>
    help(
      'unknown',
      'I couldn’t match that name',
      'Use a player’s full name or a team in ' + editionTitle(e) + '.',
    );
  if (
    players.some(
      (p) =>
        !p.word.includes(' ') &&
        /^[a-z]{2,}\b/.test(q.slice(p.end + 1)) &&
        !/^(?:in|vs|v|and|or|on|for|against|at|with|from|of|to|how|did|has|have|had|this|last|per|over|who|what|was|is|all|career|compared?|super|ssn|most|fewest|highest|lowest|goal\w*|scor\w*|play\w*|make|made|take|took|hit|record\w*|get|got|put|assist\w*|shots?|attempts?|stats?|statistics|performance|average\w*|deflec\w*|feed\w*|pass\w*|intercep\w*|point\w*|net|penalt\w*|accuracy|gain\w*|turnover\w*|win\w*|loss\w*|minutes?|matches|games?|round|test|grand|final\w*|best|biggest|fourth|third|second|first|rebound\w*|block\w*|pickups|centre|contact\w*|obstru\w*)\b/.test(
          q.slice(p.end + 1),
        ) &&
        !players.some((other) => other.start === p.end + 1) &&
        !sides.some((t) => t.start === p.end + 1),
    )
  ) {
    const first = players[0].item;
    return help(
      'ambiguous',
      'Did you mean ' + first.name + '?',
      'Check the name before calculating the result.',
      [first.name + ' stats'],
    );
  }
  if (
    !players.length &&
    !sides.length &&
    /\b(?:goals?|points?|assists?|intercepts?|stats?|gains?|net points|penalties) (?:by|for|from) (?!the |a |an |all |players?\b|teams?\b|any |each |round |test |q[1-4]|ssn |this |last |[0-9]|position|goal |wing |centre |super netball|both |anyone|defenders?|shooters?|midcourt)\w+ \w+/.test(
      q,
    )
  )
    return unknown();
  if (players.length === 1 && /\b(?:more|fewer|less|better|higher|lower)\b.*\bthan\b/.test(q)) {
    return help(
      'input',
      'Choose two players to compare',
      'Include the names of both players, or ask for a leaderboard.',
      ['Top 10 scorers', players[0].item.name + ' stats'],
    );
  }
  const playerIds = players.map((p) => p.item.id);
  const name = (id: string) => d.teams.find((t) => t.id === id)!;
  const collision = players.find((p) => players.some((o) => o.start === p.start && o.item.id !== p.item.id));
  if (collision)
    return help(
      'ambiguous',
      'Which player do you mean?',
      'Several players match that name.',
      players
        .filter((p) => p.start === collision.start)
        .map((p) => q.replace(collision.word, p.item.name))
        .slice(0, 8),
    );
  if (!playerIds.length && !upcoming) {
    const elsewhere = matchPlayers(
      d.players.filter((p) => !ids.includes(p.edition)),
      q,
    ).filter((p) => p.word.includes(' '));
    if (elsewhere.length) {
      const p = elsewhere[0].item,
        which = d.editions.find((a) => a.id === p.edition)!;
      return help(
        'coverage',
        p.name + ' isn’t listed in ' + scopeTitle(editions),
        'Try another competition or season.',
        [p.name + ' stats in ' + editionTitle(which), ...suggestions.slice(0, 1)],
      );
    }
  }
  if (all && !playerIds.length && !teams.length && /career/.test(q))
    return help('input', 'Whose career stats?', 'Use a player’s full name and a stat.');
  const tag = [scopeTitle(editions)];
  let matches = d.matches.filter((m) => ids.includes(m.edition));
  const dateSpan = q.match(/\b(?:between|from) (\d{4}) (?:to|and) (\d{4})\b/);
  if (dateSpan && +dateSpan[2] - +dateSpan[1] > 1)
    return help('coverage', 'Only some years are available', 'Try a single published season.');
  const round = q.match(/\b(?:round|rd|test) ?(\d{1,2})\b/);
  if (round) {
    matches = matches.filter((m) => m.round === +round[1] && !m.final);
    tag.push((e.kind === 'SERIES' ? 'Test ' : 'Round ') + round[1]);
  }
  if (/\bgrand final(s)?\b/.test(q)) {
    matches = matches.filter((m) => m.final === 'GRAND');
    tag.push('Grand Final');
  } else if (/\bsemi ?finals?\b/.test(q)) {
    matches = matches.filter((m) => m.final === 'SEMI' || m.phase === 'SEMI_FINALS');
    tag.push('Semi-finals');
  } else if (/\bprelim(?:inary)?(?: final)?\b/.test(q)) {
    matches = matches.filter((m) => m.final === 'PRELIM');
    tag.push('Preliminary final');
  } else if (/\bregular season|home and away|excluding finals|without finals|before finals\b/.test(q)) {
    matches = matches.filter((m) => m.phase === 'REGULAR_SEASON');
    tag.push('Regular season');
  } else if (/\bfinals\b/.test(q)) {
    matches = matches.filter((m) => m.final || ['MEDAL_MATCHES', 'SEMI_FINALS'].includes(m.phase ?? ''));
    tag.push('Finals');
  }
  if (/\b(gold|bronze)\b/.test(q)) {
    const medal = q.includes('bronze') ? 'bronze' : 'gold';
    matches = matches.filter((m) => m.label?.toLowerCase().includes(medal));
    tag.push(medal + ' medal');
  }
  const pool = q.match(/\bpool ([ab])\b/);
  if (pool) {
    matches = matches.filter((m) => m.pool?.toLowerCase() === pool[0]);
    tag.push('Pool ' + pool[1].toUpperCase());
  }
  const month = q.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/,
  );
  if (month && !q.includes('may i')) {
    const num =
      1 +
      ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(
        month[1].slice(0, 3),
      );
    const day =
      q.match(new RegExp('(?:^| )(\\d{1,2})(?:st|nd|rd|th)? ' + month[1] + '\\b'))?.[1] ??
      q.match(new RegExp('\\b' + month[1] + ' (\\d{1,2})(?:st|nd|rd|th)?\\b'))?.[1];
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: e.zone, month: 'numeric', day: 'numeric' });
    matches = matches.filter((m) => {
      const parts = fmt.formatToParts(new Date(m.start));
      return (
        Number(parts.find((p) => p.type === 'month')?.value) === num &&
        (!day || Number(parts.find((p) => p.type === 'day')?.value) === +day)
      );
    });
    tag.push((day ? day + ' ' : '') + month[1].charAt(0).toUpperCase() + month[1].slice(1));
  }
  const quarter = resolveQuarter(q);
  if (quarter) {
    if (quarter > 4 || !quarter)
      return help('coverage', 'Choose a regulation quarter', 'Use Q1, Q2, Q3 or Q4.');
    tag.push('Q' + quarter);
  }
  if (
    /\b(first half|second half|streak|consecutive|in a row|power five|last five minutes|overtime|extra time|after half time|outside the circle)\b/.test(
      q,
    )
  ) {
    return help(
      'coverage',
      'That split isn’t available in search',
      'Try a quarter, round, opponent or recent match window.',
    );
  }
  const lastMatch = q.match(/\b(last|first|past|previous|recent|opening) (\d{1,3})\b/);
  const last = lastMatch
    ? Number(lastMatch[2])
    : /\b(last|latest|most recent|previous) (?:game|match|test|outing|appearance)\b/.test(q) ||
        (/\b(last|latest|most recent)\b/.test(q) && teams.length >= 2 && !/last (?:year|season)/.test(q))
      ? 1
      : undefined;
  if (last !== undefined && (last < 1 || last > 100))
    return help('input', 'Choose 1 to 100 matches', 'Use a smaller recent match window.');
  const first = lastMatch?.[1] === 'first' || lastMatch?.[1] === 'opening';
  if (last) tag.push((first ? 'First ' : 'Last ') + last + (last === 1 ? ' match' : ' matches'));
  const position = matchPosition(q);
  const mode: Mode = /\b(per 60|per sixty|per hour)\b/.test(q)
    ? 'per60'
    : /\b(averag\w*|avg|mean|per game|per match|a game|each game|ppg|gpg)\b/.test(q)
      ? 'average'
      : (hint?.mode ?? 'total');
  const wantWinner =
    /\b(won|winner|winners|champions?|premiers?|took gold|won gold|lifted|who beat|victor|who wins)\b/.test(q);
  let metrics = parseMetrics(q);
  if (!metrics.length && /\bgpg\b/.test(q)) metrics = ['goals'];
  if (!metrics.length && /\bppg\b/.test(q)) metrics = ['points'];
  if (/\bhow (?:many|often)\b.*\b(win|won|beat)\b/.test(q)) metrics = ['wins'];
  if (/\bhow (?:many|often)\b.*\b(lose|lost)\b/.test(q)) metrics = ['losses'];
  if (/\b(win loss|record|head to head)\b/.test(q) && teams.length && !metrics.length && !playerIds.length)
    metrics = ['wins', 'losses', 'draws'];
  if (/\b(who|which team) (?:had the |got the )?most wins\b/.test(q)) metrics = ['wins'];
  if (
    !players.length &&
    (upcoming ||
      (wantWinner && (!metrics.length || metrics[0] === 'games')) ||
      /\b(?:results?|fixtures?|schedule|standings|ladder|final score|match score|scores|when did|when is|where is|when do|where do|who played|score of|what was the score)\b/.test(
        q,
      ) ||
      (!metrics.length &&
        (teams.length >= 2 ||
          (teams.length === 1 &&
            !/\b(stats|statistics|leaders)\b/.test(q) &&
            [q, words(sides[0].item.name)].includes(sides[0].word)))))
  ) {
    if (!teams.length && !explicit && /\b(who did|who beat|when did|how did)\b/.test(q))
      return help('unknown', 'Which team?', 'Use a team in this draw.');
    return gamesAnswer(d, e, tag.join(' · '), matches, teams, q, upcoming, wantWinner, last);
  }
  const compared =
    players.length >= 2 ||
    (teams.length >= 2 && /compare|comparison|versus|\bvs\b|more|better/.test(q) && !/against/.test(q));
  const explicitStats =
    /\b(stats|statistics|box score|stat line|numbers|profile|performance|perform|did .+ do|compare|comparison|breakdown|how did|show me)\b/.test(
      q,
    );
  if (!metrics.length && hint) metrics = [hint.metric];
  if (
    !metrics.length &&
    (players.length || teams.length) &&
    (explicitStats || compared || players.some((p) => p.word === q))
  ) {
    const defensive = players[0] && ['GK', 'GD', 'WD'].includes(players[0].item.position);
    const mid = players[0] && ['C', 'WA'].includes(players[0].item.position);
    metrics = players.length
      ? defensive
        ? ['intercepts', 'gains', 'deflections', 'rebounds', 'netPoints']
        : mid
          ? ['assists', 'feeds', 'receives', 'gains', 'netPoints']
          : ['goals', 'attempts', 'accuracy', 'assists', 'netPoints']
      : ['wins', 'losses', 'points', 'against', 'margin'];
  }
  if (!metrics.length)
    return help(
      'metric',
      'Which stat would you like?',
      'Try a stat such as goals, intercepts, goal assists or shooting accuracy.',
      players.length
        ? ['Goals', 'Intercepts', 'Net Points'].map((x) => players[0].item.name + ' ' + x)
        : suggestions,
    );
  if (metrics.length > 5)
    return help(
      'input',
      'Choose up to five stats',
      'A smaller selection makes the match breakdown easier to read.',
    );
  const opponent = sides.find((t) =>
    /\b(against|versus|vs|v|facing|opposing|playing) (?:the )?$/.test(q.slice(0, t.start)),
  );
  const askingPlayers =
    /\b(who|players?|shooters?|defenders?|leaders?|scorers?|individuals?|goalers?|midcourters?)\b/.test(q) ||
    !!position;
  const teamMetric = metrics.some(
    (k) => teamOnly.includes(k) || ['wins', 'draws', 'losses', 'winRate'].includes(k),
  );
  const subject: Subject = players.length
    ? 'player'
    : teamMetric ||
        /\b(teams?|clubs?|squads?|nations?|countries|country)\b/.test(q) ||
        (teams.length > 0 && !askingPlayers && !(!compared && teams.length === 1 && opponent)) ||
        (!askingPlayers && hint?.subject === 'team')
      ? 'team'
      : 'player';
  if (subject === 'team' && mode === 'per60')
    return help(
      'input',
      'Choose a player for per-60 stats',
      'Team totals and per-match averages are available.',
    );
  if (subject === 'player' && metrics.some((m) => teamOnly.includes(m)))
    return help('input', 'That stat is recorded for teams', 'Ask about a team, or choose a player stat.');
  if (
    !players.length &&
    !teams.length &&
    /\b(how many|how much|what (?:was|is))\b/.test(q) &&
    /\b(did|does|has|have|by|for|scored by)\b/.test(q) &&
    !/\b(most|highest|best|average player|leading|top)\b/.test(q)
  ) {
    return help(
      'unknown',
      'I couldn’t match that name',
      'Use a player’s full name or a team in ' + editionTitle(e) + '.',
    );
  }
  if (teams.some((id) => !d.entries.some((x) => x.team === id && ids.includes(x.edition))))
    return help('coverage', 'That team isn’t in the selected competition', 'Check the season or tournament.');
  if (!e.doubles && metrics.some((k) => doubles.includes(k)))
    return help(
      'coverage',
      'This competition doesn’t use Super Shots',
      'Try Super Shot stats in Suncorp Super Netball.',
    );
  matches = matches.filter(isResult);
  if (!matches.length) return empty();
  const scoreOnly = !matches.some((m) => m.caps.PLAYER_BOX_SCORE);
  if (scoreOnly && (subject === 'player' || quarter || metrics.some((k) => !resultMetrics.includes(k)))) {
    return help(
      'coverage',
      'Only match scores are available for ' + editionTitle(e),
      'Squads and team results are available here. Individual box scores haven’t been published in CentrePass for this event.',
      ['Who won gold at Glasgow?', 'Australia results in Glasgow', 'Biggest win in Glasgow'],
    );
  }
  if (quarter && metrics.some((k) => ['wins', 'losses', 'draws', 'margin', 'against', 'winRate'].includes(k)))
    return help(
      'coverage',
      'Choose a quarter box score stat',
      'Quarter searches support scoring and player stats. Win records use full matches.',
    );
  if (players.length > 2 || teams.length > 2)
    return help('input', 'Choose two to compare', 'Try a pair of players or teams.');
  const against = compared ? undefined : opponent?.item.id;
  const selectedTeams = teams.filter((id) => id !== against);
  if (subject === 'player' && selectedTeams.length && !playerIds.length)
    tag.push(selectedTeams.map((id) => name(id).name).join(' & '));
  if (against) tag.push('vs ' + name(against).name);
  if (position) tag.push(positionWords[position]);
  const single =
    /\b(single match|single game|one game|one match|in a single|in a game|in a match|best game|best match|game high|career high|season high|biggest|largest|record in a)\b/.test(
      q,
    );
  const ascending =
    /\b(fewest|lowest|least|bottom|smallest|biggest loss|biggest defeat)\b/.test(q) ||
    (lowerBetter.includes(metrics[0]) && /\b(best|better)\b/.test(q));
  const outcome = /\b(in wins|in victories|when (?:they|she) won|in winning games)\b/.test(q)
    ? 'W'
    : /\b(in losses|in defeats|when (?:they|she) lost)\b/.test(q)
      ? 'L'
      : undefined;
  const venueSide = /\b(at home|home (matches|games))\b/.test(q)
    ? 'home'
    : /\b(away (?:games|matches)|on the road)\b/.test(q)
      ? 'away'
      : undefined;
  if (outcome) tag.push(outcome === 'W' ? 'Wins' : 'Losses');
  if (venueSide) tag.push(venueSide === 'home' ? 'Home' : 'Away');
  const min = (unit: string) =>
    Number(
      q.match(
        new RegExp('(?:at least|minimum of|minimum|min|over|more than) (\\d+) (?:goal )?(?:' + unit + ')\\b'),
      )?.[1],
    ) || undefined;
  const minimumAttempts =
    min('shots|attempts') ??
    (['accuracy', 'oneAccuracy', 'twoAccuracy'].includes(metrics[0]) && !players.length && !teams.length
      ? quarter
        ? 3
        : 10
      : undefined);
  const minimumMinutes = min('min|mins|minutes') ?? (mode === 'per60' && !players.length ? 30 : undefined);
  const minimumGames = min('matches|appearances|games');
  if (minimumAttempts) tag.push(minimumAttempts + '+ attempts');
  if (minimumMinutes) tag.push(minimumMinutes + '+ minutes');
  if (minimumGames) tag.push(minimumGames + '+ games');
  if (all) tag.push('Published matches only');
  const minimum = q.match(
    /\b(?:at least|more than|over) (\d+) (?:goals|intercepts|gains|assists|points|penalties)\b/,
  );
  const threshold = minimum ? { min: +minimum[1] + (minimum[0].startsWith('at least') ? 0 : 1) } : undefined;
  return {
    type: 'plan',
    editionIds: ids,
    scope: tag.join(' · '),
    subject,
    metrics,
    people: playerIds,
    teams: selectedTeams,
    against,
    matches,
    position,
    quarter,
    outcome,
    venueSide,
    options: {
      mode: single ? 'total' : mode,
      ascending,
      last,
      first,
      minimumAttempts,
      minimumMinutes,
      minimumGames,
      single,
    },
    limit: Math.max(1, Math.min(100, Number(q.match(/\b(?:top|bottom|first place) (\d+)\b/)?.[1]) || 10)),
    compare: compared,
    threshold,
  };
}

export function answerQuestion(d: Directory, plan: QuestionPlan, lines: WireLine[]): StatAnswer | Help {
  const included = new Set(plan.matches.map((m) => m.id));
  const roster = new Map(d.players.filter((p) => plan.editionIds.includes(p.edition)).map((p) => [p.id, p]));
  const rows = buildRows(d, plan.editionIds, lines, plan.subject, Boolean(plan.quarter)).filter(
    (r) =>
      included.has(r.match.id) &&
      (!plan.people.length || plan.people.includes(r.id)) &&
      (!plan.teams.length || plan.teams.includes(r.team)) &&
      (!plan.against || r.opponent === plan.against) &&
      (!plan.position || (r.player && roster.get(r.player)?.position === plan.position)) &&
      (!plan.outcome || r.outcome === plan.outcome) &&
      (!plan.venueSide || r.match[plan.venueSide as 'home' | 'away'] === r.team),
  );
  const metric = plan.metrics[0],
    mode = plan.options.mode ?? 'total';
  const groups = rankRows(rows, metric, plan.options).filter(
    (g) => !plan.threshold?.min || g.result >= plan.threshold.min,
  );
  if (!groups.length) return empty();
  if (plan.compare && !plan.options.single && groups.length < 2)
    return help('empty', 'No comparable results', 'Both selections need recorded stats in the same window.');
  const extra: Metric[] =
    metric === 'accuracy' || metric === 'goals'
      ? ['goals', 'attempts', 'accuracy', 'points']
      : metric === 'twos' || metric === 'twoAccuracy'
        ? ['twos', 'twoAttempts', 'twoAccuracy']
        : metric === 'wins' || metric === 'losses'
          ? ['wins', 'losses', 'draws', 'margin']
          : ['minutes', 'netPoints'];
  const keys = [...new Set([...plan.metrics, ...extra])];
  const measures = (samples: StatRow[], rate: Mode = 'total'): StatValue =>
    Object.fromEntries(keys.map((k) => [k, value(samples, k, rate)]));
  const output: StatGroup[] = groups.slice(0, plan.limit).map((g, i) => ({
    id: g.id,
    rank: g.rank,
    team: g.rows[0].team,
    score: g.result,
    games: g.rows.length,
    values: measures(g.rows, mode),
    series:
      i === 0 || plan.compare || plan.options.single
        ? g.rows.map((r) => ({ game: r.match.id, team: r.team, values: measures([r]) }))
        : [],
  }));
  const single = Boolean(plan.options.single);
  const heading = description(metric, single ? 'best' : mode);
  const partial = plan.matches.some(
    (m) => m.caps[plan.subject === 'player' ? 'PLAYER_BOX_SCORE' : 'TEAM_BOX_SCORE'] === 'PARTIAL',
  );
  return {
    type: 'stats',
    editionIds: plan.editionIds,
    subject: plan.subject,
    metrics: plan.metrics,
    mode,
    heading,
    groups: output,
    count: groups.length,
    ties: groups.filter((g) => g.rank === 1).length,
    scope: plan.scope,
    single,
    compare: plan.compare,
    position: plan.position,
    quarter: plan.quarter,
    note: partial
      ? 'Only matches with a recorded value are shown. Some box scores have partial coverage.'
      : undefined,
  };
}

export function answerText(d: Directory, result: Answer) {
  if (result.type === 'help') return result.title;
  if (result.type === 'games') return result.title + ' · ' + result.subtitle;
  const first = result.groups[0];
  const team = d.teams.find((t) => t.id === first.team);
  const name =
    result.subject === 'player' ? d.players.find((p) => p.id === first.id)?.name : team && shortTeam(team);
  return (
    (name ?? '') +
    ' · ' +
    show(first.score, result.metrics[0], 2) +
    ' ' +
    result.heading +
    ' · ' +
    first.games +
    (first.games === 1 ? ' match' : ' matches')
  );
}
