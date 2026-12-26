import {
  appearanceFact,
  appearanceQuery,
  opponentFact,
  opponentQuery,
  rosterFact,
  squadFact,
  scoreFact,
} from './facts';
import {
  conditionLabel,
  rankSelection,
  runFor,
  runHeading,
  thresholdFor,
  type Run,
  type Threshold,
} from './conditions';
import { segmentFor, withoutClock, timedMetrics, type Segment } from './segments';
import { closestPlayers, unresolvedName } from './names';
import { inputPolicyError } from '../stat-query/policy';
import {
  editionTitle,
  venueZone,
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
  labels,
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
  standingIds?: string[];
  profile?: { id: string; edition: string };
  club?: string;
  roster?: string[];
  table?: { team: string; score: number; games: number }[];
  tableMetric?: Metric;
};
export type StatValue = Partial<Record<Metric, number | null>>;
export type StatSample = { game: string; team: string; values: StatValue };
export type StatGroup = {
  id: string;
  rank: number;
  team: string;
  edition: string;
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
  run?: Run;
  aggregate?: { score: number; label: string; context: string; metric?: Metric };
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
  segment?: Segment;
  outcome?: string;
  venueSide?: string;
  limit: number;
  compare: boolean;
  aggregate?: 'total' | 'participants' | 'qualifying';
  threshold?: Threshold;
  run?: Run;
  unbeaten?: boolean;
  lookup?: 'appearance' | 'opponent';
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
    /\b(round|rd|test|quarter|q|last|previous|past|first|final|opening|closing|top|bottom|at least|over|minimum|more than|under|fewer than) (one|two|three|four|five|six|seven|eight|nine|ten)\b/g,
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
  const raw = q.match(/\b(?:q ?|qtr ?|quarter ?)(\d{1,2})\b|\b([1-9])(?:st|nd|rd|th) (?:qtr|quarter)\b/);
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
  if (/\b(standings|ladder|table|rankings|finish on the ladder)\b/.test(q)) {
    const pool = q.match(/\bpool [ab]\b/)?.[0];
    const rows = d.standings.filter((r) => r.edition === e.id && (!pool || r.pool?.toLowerCase() === pool));
    const top = /\b(top|first place|won|led|leader)\b/.test(q);
    const row =
      teams.length === 1
        ? rows.find((r) => r.team === teams[0])
        : top && rows.filter((r) => r.rank === 1).length === 1
          ? rows.find((r) => r.rank === 1)
          : undefined;
    if (!rows.length || (teams.length === 1 && !row))
      return help(
        'empty',
        'Standings aren’t available for this selection',
        'Choose a competition with completed matches.',
      );
    const where = row?.pool ?? (e.kind === 'SERIES' ? 'Series' : 'Regular season');
    return {
      ...base,
      type: 'games',
      title: row
        ? '#' + row.rank + ' · ' + team(row.team)
        : e.kind === 'TOURNAMENT'
          ? pool
            ? rows[0].pool + ' standings'
            : 'Pool standings'
          : 'Standings',
      subtitle: row
        ? [
            where,
            row.wins + 'W ' + row.losses + 'L' + (row.draws ? ' ' + row.draws + 'D' : ''),
            e.kind === 'SERIES' ? null : row.points + ' points',
          ]
            .filter(Boolean)
            .join(' · ')
        : scope,
      matchIds: [],
      standings: true,
      standingIds: rows.filter((r) => !row?.pool || r.pool === row.pool).map((r) => r.team),
    };
  }
  const target = matches.filter((m) => teams.every((id) => involves(m, id)));
  const played = target.filter(isResult);
  const whole =
    !/\b(round|semi|prelim|preliminary|quarter|test [1-9]|match [1-9]|last game|last match|bronze|pool)\b/.test(
      q,
    );
  if (
    wantWinner &&
    whole &&
    (!teams.length || (e.kind === 'SERIES' && teams.length === 2)) &&
    !upcoming &&
    played.length > 0
  ) {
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
      subtitle: [
        new Intl.DateTimeFormat('en-AU', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
          timeZone: venueZone(next, e),
          timeZoneName: 'short',
        }).format(new Date(next.start)),
        next.venue,
      ]
        .filter(Boolean)
        .join(' · '),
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
  const original = numeralWords(
    words(
      question
        .replace(/\b(\d+)\s*[-–—]\s*(\d+)\b/g, '$1 to $2')
        .replace(/\b(\d+)(%?)\s*\+(?=\s|$|\?)/g, 'at least $1$2')
        .replace(/\b(\d+) (?:or more|or higher|and above)\b/gi, 'at least $1')
        .replace(/\b(\d+) (?:or less|or fewer|or lower)\b/gi, 'at most $1'),
    ),
  );
  const q = withoutClock(original);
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
  const missing = unresolvedName(q, players, sides);
  if (missing && !d.players.some((p) => words(p.name) === missing)) {
    const choices = closestPlayers(missing, athletes);
    return help(
      'unknown',
      choices.length === 1 ? 'Did you mean ' + choices[0] + '?' : 'I couldn’t match that name',
      'Check the spelling or use a player’s full name in ' + editionTitle(e) + '.',
      choices.length ? choices.map((n) => q.replace(missing, n)) : suggestions,
    );
  }
  if (players.length === 1 && /\b(?:more|fewer|less|better|higher|lower)\b.*\bthan\b(?! \d)/.test(q)) {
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
  if (
    players.length === 0 &&
    teams.length === 1 &&
    editions.length === 1 &&
    /\b(squad|roster|team|who|players)\b/.test(q) &&
    parseMetrics(q).every((k) => k === 'games') &&
    !matchPosition(q)
  ) {
    const squad = squadFact(d, e, scopeTitle(editions), teams[0], q);
    if (squad) return squad;
  }
  if (players.length === 1 && editions.length === 1) {
    const roster = rosterFact(d, e, scopeTitle(editions), players[0].item, q);
    if (roster) return roster;
  }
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
  const rounds = q.match(/\b(?:rounds?|rd|tests?) ?(\d{1,2}) (through|to|and) (?:round |test )?(\d{1,2})\b/);
  if (rounds) {
    const first = Number(rounds[1]),
      last = Number(rounds[3]);
    matches = matches.filter(
      (m) =>
        m.round !== null &&
        !m.final &&
        (rounds[2] === 'and' ? [first, last].includes(m.round) : m.round >= first && m.round <= last),
    );
    tag.push((e.kind === 'SERIES' ? 'Tests ' : 'Rounds ') + first + (rounds[2] === 'and' ? ' & ' : '–') + last);
  }
  const round = !rounds && q.match(/\b(?:round|rd|test) ?(\d{1,2})\b/);
  if (round) {
    matches = matches.filter((m) => m.round === +round[1] && !m.final);
    tag.push((e.kind === 'SERIES' ? 'Test ' : 'Round ') + round[1]);
  }
  if (/\bgrand final(?:s|ists?)?\b/.test(q)) {
    matches = matches.filter((m) => m.final === 'GRAND');
    tag.push('Grand Final');
  } else if (/\bsemi ?final(?:s|ists?)?\b/.test(q)) {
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
  const segment = segmentFor(original, quarter);
  if (
    segment === 'unsupported' ||
    /\b(?:outside the circle|in the paint|left corner|right corner|seconds left|seconds remaining)\b/.test(q)
  )
    return help(
      'coverage',
      'That split isn’t available in search',
      'Try Q1 to Q4, a half, extra time or a shooting total in the final five minutes.',
    );
  if (segment) tag.push(segment.label);
  const lastMatch = q.match(
    /\b(last|first|past|previous|recent|opening) (\d{1,3})\b(?! (?:quarters?|qtrs?|min(?:ute)?s?))/,
  );
  const last = lastMatch
    ? Number(lastMatch[2])
    : /\b(last|latest|most recent|previous|first) (?:game|match|test|outing|appearance|play|played|face|appear)\b/.test(
          q,
        ) ||
        (/\b(last|latest|most recent)\b/.test(q) && teams.length >= 2 && !/last (?:year|season)/.test(q))
      ? 1
      : undefined;
  if (last !== undefined && (last < 1 || last > 100))
    return help('input', 'Choose 1 to 100 matches', 'Use a smaller recent match window.');
  const first =
    lastMatch?.[1] === 'first' ||
    lastMatch?.[1] === 'opening' ||
    /\bfirst (?:play|match|face|game|appearance)\b/.test(q);
  if (last) tag.push((first ? 'First ' : 'Last ') + last + (last === 1 ? ' match' : ' matches'));
  const position = matchPosition(q);
  const mode: Mode = /\bper (?:minute|min)\b/.test(q)
    ? 'perMinute'
    : /\b(per 60|per sixty|per hour)\b/.test(q)
      ? 'per60'
      : /\b(averag\w*|avg|mean|per game|per match|a game|each game|ppg|gpg)\b/.test(q)
        ? 'average'
        : (hint?.mode ?? 'total');
  const wantWinner =
    /\b(won|winner|winners|champions?|premiers?|took gold|won gold|lifted|who beat|victor|who wins)\b/.test(q);
  const metricQuestion = q
    .replace(/\b(?:goals|points) against (?:the )?([a-z]+)/g, (phrase: string, word: string) =>
      sides.some((s) => s.word.split(' ')[0] === word) ? phrase.replace('against', 'versus') : phrase,
    )
    .replace(/\bper (?:minute|min)\b/g, '');
  let metrics = parseMetrics(metricQuestion);
  if (
    /\b(?:goals?|points?)\b/.test(q) &&
    /\b(?:concede|conceded|allow|allowed|give up|given up)\b/.test(q) &&
    !players.length &&
    !/penalties|turnovers|assists/.test(q)
  ) {
    metrics = [/\bgoals?\b/.test(q) ? 'goalsAgainst' : 'against'];
  }
  if (!players.length && /\b(?:highest|lowest|biggest|highest ever|largest) (?:team )?score\b/.test(q))
    metrics = ['points'];
  if (!players.length && !upcoming && !segment && editions.length === 1) {
    const result = scoreFact(d, e, tag.join(' · '), matches, teams, q, last);
    if (result) return result;
  }
  const participants =
    !players.length &&
    teams.length > 0 &&
    !upcoming &&
    /\b(?:who|which players|how many (?:different )?players) (?:played|took the court|appeared|had court time) (?:for|with)\b/.test(
      q,
    ) &&
    metrics.every((k) => k === 'games');
  if (participants) metrics = ['games'];
  const appearance =
    players.length === 1 && !upcoming && !segment && appearanceQuery(q) && metrics.every((k) => k === 'games');
  if (appearance) metrics = ['games'];
  const byOpponent = players.length === 1 && opponentQuery(q);
  if (byOpponent && !metrics.length && /\bscor\w*\b/.test(q)) metrics = ['goals'];
  if (!metrics.length && /\b(?:top|best) defender\b/.test(q))
    return help('metric', 'How should we rank defenders?', 'Choose a measure to see the leaders.', [
      'Most intercepts',
      'Most gains',
      'Most deflections',
    ]);
  if (/\b(?:won|lost) (?:the )?(?:most|fewest|least) (?:games|matches|tests)\b/.test(q))
    metrics = [q.includes('lost') ? 'losses' : 'wins'];
  if (/\b(?:won|win|winning|unbeaten|undefeated)\b/.test(q) && runFor(q)) metrics = ['wins'];
  if (/\b(?:lost|lose|losing)\b/.test(q) && runFor(q)) metrics = ['losses'];
  if (
    /\b(?:at least|above|under|over|more than|fewer than|below|exactly) \d+%/.test(q) &&
    !metrics.some((m) => ['accuracy', 'twoAccuracy', 'oneAccuracy', 'winRate', 'possession'].includes(m))
  )
    metrics = ['accuracy'];
  if (!metrics.length && /\b(?:winning|losing)? ?streak\b/.test(q)) metrics = ['wins'];
  if (!metrics.length && /\bgpg\b/.test(q)) metrics = ['goals'];
  if (!metrics.length && /\bppg\b/.test(q)) metrics = ['points'];
  if (/\bhow (?:many|often)\b.*\b(win|won|beat)\b/.test(q) && !/\b(in wins|when \w+ won)\b/.test(q))
    metrics = ['wins'];
  if (/\bhow (?:many|often)\b.*\b(lose|lost)\b/.test(q)) metrics = ['losses'];
  if (/\b(win loss|record|head to head)\b/.test(q) && teams.length && !metrics.length && !playerIds.length)
    metrics = ['wins', 'losses', 'draws'];
  if (/\b(who|which team) (?:had the |got the )?most wins\b/.test(q)) metrics = ['wins'];
  if (!metrics.length && /\b(?:win|beat|defeat)\b/.test(q) && teams.length === 2 && !/\bdid\b/.test(q))
    metrics = ['wins'];
  if (
    !players.length &&
    !participants &&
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
    (!players.length &&
      teams.length === 2 &&
      /compare|comparison|more|better|which team|versus|\bvs\b/.test(q) &&
      !/\b(?:against|record|head to head|beat|win loss)\b/.test(q));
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
    /\b(?:most|fewest|highest|leading|top \d+) (?:goals|points|assists|intercepts|gains|deflections|feeds|net points|super shots) (?:for|from|at)\b/.test(
      q,
    ) ||
    /\b(who|players?|shooters?|defenders?|leaders?|scorers?|individuals?|goalers?|midcourters?)\b/.test(q) ||
    !!position;
  const teamMetric = metrics.some(
    (k) => teamOnly.includes(k) || ['wins', 'draws', 'losses', 'winRate'].includes(k),
  );
  const countParticipants =
    participants ||
    (!players.length &&
      /\b(?:how many|number of|count) (?:different |unique )?(?:players|teams|shooters|defenders|clubs)\b/.test(
        q,
      ));
  const total =
    !countParticipants &&
    !players.length &&
    !teams.length &&
    !position &&
    !/\b(most|fewest|least|best|highest|lowest|per|times|average|a player|a team|by a player|who|did|has|have|by|for|most|under|over|more than|fewer than|exactly)\b/.test(
      q.replace('at least', ''),
    ) &&
    /\b(?:how many|in total|in all|altogether|league wide|combined|total across)\b/.test(q);
  const subject: Subject = players.length
    ? 'player'
    : teamMetric ||
        total ||
        (countParticipants && /\b(?:teams|clubs)\b/.test(q)) ||
        compared ||
        /\b(teams?|clubs?|squads?|nations?|countries|country)\b/.test(q) ||
        (teams.length > 0 && !askingPlayers && !(!compared && teams.length === 1 && opponent)) ||
        (!askingPlayers && hint?.subject === 'team')
      ? 'team'
      : 'player';
  if (subject === 'team' && (mode === 'per60' || mode === 'perMinute'))
    return help(
      'input',
      'Choose a player for time-based rates',
      'Team totals and per-match averages are available.',
    );
  if (subject === 'player' && metrics.some((m) => teamOnly.includes(m)))
    return help('input', 'That stat is recorded for teams', 'Ask about a team, or choose a player stat.');
  if (
    !players.length &&
    !teams.length &&
    /\b(how many|how much|what (?:was|is))\b/.test(q) &&
    /\b(did|does|has|have|by|for|scored by)\b/.test(q) &&
    !/\b(most|highest|best|average player|leading|top|anyone|a team|a player|the league|players|teams)\b/.test(
      q,
    )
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
  if (scoreOnly && (subject === 'player' || segment || metrics.some((k) => !resultMetrics.includes(k)))) {
    return help(
      'coverage',
      'Only match scores are available for ' + editionTitle(e),
      'Squads and team results are available here. Individual box scores haven’t been published in CentrePass for this event.',
      ['Who won gold at Glasgow?', 'Australia results in Glasgow', 'Biggest win in Glasgow'],
    );
  }
  if (segment?.interval && (metrics.some((k) => !timedMetrics.includes(k)) || mode !== 'total')) {
    return help(
      'coverage',
      'Choose a shooting total for a timed interval',
      'Try goals, points, Super Shots, misses, attempts or accuracy. Full quarters also have other stats.',
      ['Who scored the most points in the Power Five?', 'Most intercepts in Q4'],
    );
  }
  if (
    segment &&
    (metrics.includes('timeouts') || (segment.periods.length > 1 && metrics.includes('possession')))
  )
    return help(
      'coverage',
      'That measure needs a full match',
      'Ask about a full match or choose a different stat.',
    );
  if (segment && metrics.some((k) => ['wins', 'losses', 'draws', 'margin', 'against', 'winRate'].includes(k)))
    return help(
      'coverage',
      'Choose a quarter box score stat',
      'Quarter searches support scoring and player stats. Win records use full matches.',
    );
  if (players.length > 2 || teams.length > 2)
    return help('input', 'Choose two to compare', 'Try a pair of players or teams.');
  const naturalOpponent =
    players.length === 1 &&
    teams.length === 1 &&
    players[0].item.team !== teams[0] &&
    /\b(?:play|played|score against|face|faced|beat)\b/.test(q);
  const against = compared ? undefined : (opponent?.item.id ?? (naturalOpponent ? teams[0] : undefined));
  const selectedTeams = teams.filter((id) => id !== against);
  if (subject === 'player' && selectedTeams.length && !playerIds.length)
    tag.push(selectedTeams.map((id) => name(id).name).join(' & '));
  if (against) tag.push('vs ' + name(against).name);
  if (position) tag.push(positionWords[position]);
  const threshold = thresholdFor(q, metrics);
  const run = runFor(q, threshold);
  const countQualifying =
    run === 'matches' && !players.length && !teams.length && /\bhow (?:many|often)\b/.test(q);
  const unbeaten = /\b(unbeaten|undefeated)\b/.test(q);
  if (
    run &&
    (segment?.interval ||
      mode === 'per60' ||
      mode === 'perMinute' ||
      (mode === 'average' && !/\b(?:per game|per match|a game)\b/.test(q)))
  )
    return help('input', 'Choose a match total', 'Streaks and qualifying matches use individual match totals.');
  if (
    run &&
    !threshold &&
    !unbeaten &&
    ![
      'wins',
      'losses',
      'goals',
      'points',
      'assists',
      'intercepts',
      'gains',
      'twos',
      'blocks',
      'rebounds',
    ].includes(metrics[0])
  )
    return help('input', 'Specify the streak to find', 'Try “Most consecutive games with at least 50 goals”.');
  if (threshold) tag.push(conditionLabel(threshold));
  const single =
    !run &&
    /\b(single match|single game|one game|one match|in a single|in a game|in a match|(?:best|worst|highest|lowest|top)(?: scoring)? (?:game|match|performance)|game high|career (?:high|best)|season (?:high|best)|biggest|largest|record in a)\b/.test(
      q,
    );
  const ascending =
    /\b(fewest|lowest|least|bottom|smallest|biggest loss|biggest defeat|worst)\b/.test(
      q.replace(/\bat least\b/g, ''),
    ) ||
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
  const min = (unit: string) => {
    const m = q.match(
      new RegExp('\\b(at least|minimum of|minimum|min|over|more than) (\\d+) (?:goal )?(?:' + unit + ')\\b'),
    );
    return m ? Number(m[2]) + Number(m[1] === 'over' || m[1] === 'more than') : undefined;
  };
  const minimumAttempts =
    min('shots|attempts') ??
    (['accuracy', 'oneAccuracy', 'twoAccuracy'].includes(metrics[0]) && !players.length && !teams.length
      ? segment
        ? 3
        : 10
      : undefined);
  const minimumMinutes =
    min('min|mins|minutes') ?? ((mode === 'per60' || mode === 'perMinute') && !players.length ? 30 : undefined);
  const minimumGames = min('matches|appearances|games');
  if (minimumAttempts) tag.push(minimumAttempts + '+ attempts');
  if (minimumMinutes) tag.push(minimumMinutes + '+ minutes');
  if (minimumGames) tag.push(minimumGames + '+ games');
  if (all) tag.push('Published matches only');
  return {
    type: 'plan',
    lookup: appearance ? 'appearance' : byOpponent ? 'opponent' : undefined,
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
    segment,
    outcome,
    venueSide,
    options: {
      mode: single || run ? 'total' : mode,
      ascending,
      last,
      first,
      minimumAttempts,
      minimumMinutes,
      minimumGames,
      single,
    },
    limit: participants
      ? 100
      : compared
        ? 2
        : Math.max(1, Math.min(100, Number(q.match(/\b(?:top|bottom|first place) (\d+)\b/)?.[1]) || 10)),
    compare: compared,
    aggregate: countParticipants
      ? 'participants'
      : countQualifying
        ? 'qualifying'
        : total
          ? 'total'
          : undefined,
    threshold,
    run,
    unbeaten,
  };
}

export function answerQuestion(
  d: Directory,
  plan: QuestionPlan,
  lines: WireLine[],
): StatAnswer | GameAnswer | Help {
  const included = new Set(plan.matches.map((m) => m.id));
  const roster = new Map(
    d.players.filter((p) => plan.editionIds.includes(p.edition)).map((p) => [p.id + '|' + p.edition, p]),
  );
  const rows = buildRows(
    d,
    plan.editionIds,
    lines,
    plan.subject,
    Boolean(plan.segment),
    Boolean(plan.segment?.interval),
  ).filter(
    (r) =>
      included.has(r.match.id) &&
      (!plan.people.length || plan.people.includes(r.id)) &&
      (!plan.teams.length || plan.teams.includes(r.team)) &&
      (!plan.against || r.opponent === plan.against) &&
      (!plan.position ||
        (r.player && roster.get(r.player + '|' + r.match.edition)?.position === plan.position)) &&
      (!plan.outcome || r.outcome === plan.outcome) &&
      (!plan.venueSide || r.match[plan.venueSide as 'home' | 'away'] === r.team),
  );
  const metric = plan.metrics[0],
    mode = plan.options.mode ?? 'total';
  if (plan.lookup) {
    if (
      plan.editionIds.length !== 1 ||
      plan.run ||
      plan.threshold ||
      plan.options.single ||
      plan.metrics.length !== 1 ||
      plan.segment ||
      plan.options.mode === 'perMinute' ||
      plan.options.mode === 'per60'
    ) {
      return help(
        'input',
        'Choose a single season and stat',
        'Try “Which team did Grace Nweke score most against in 2026?”',
      );
    }
    const e = d.editions.find((e) => e.id === plan.editionIds[0])!;
    const p = roster.get(plan.people[0] + '|' + e.id)!;
    if (plan.lookup === 'appearance')
      return appearanceFact(
        d,
        e,
        plan.scope,
        p,
        rows,
        plan.matches.filter((m) => !plan.against || involves(m, plan.against)),
        !!plan.options.first,
        plan.options.last,
      );
    return (
      opponentFact(d, e, plan.scope, p, rows, metric, mode, !!plan.options.ascending, plan.options.last) ??
      empty()
    );
  }
  let groups = rankSelection(rows, metric, plan.options, plan.threshold, plan.run, plan.unbeaten);
  if (plan.compare && plan.options.single) {
    const included = new Set<string>();
    groups = groups.filter((g) => {
      if (included.has(g.id)) return false;
      included.add(g.id);
      return true;
    });
  }
  if (!groups.length) {
    if (
      (plan.run || plan.aggregate === 'participants') &&
      rows.length &&
      !plan.compare &&
      !plan.segment?.interval &&
      rows.every((r) => value([r], plan.threshold?.metric ?? metric) !== null) &&
      (plan.subject === 'team' || plan.matches.every((m) => m.caps.PLAYER_BOX_SCORE === 'AVAILABLE'))
    ) {
      const ids = [...new Set(rows.map((r) => r.match.id))];
      const person = plan.people.length
        ? d.players.find((p) => p.id === plan.people[0])?.name
        : plan.teams.length
          ? d.teams.find((t) => t.id === plan.teams[0])?.name
          : '';
      const what =
        plan.aggregate === 'participants' ? (plan.subject === 'team' ? 'teams' : 'players') : 'matches';
      return {
        type: 'games',
        editionIds: plan.editionIds,
        scope: plan.scope,
        title: (person ? person + ' · ' : '') + '0 qualifying ' + what,
        subtitle: 'Checked ' + ids.length + (ids.length === 1 ? ' match' : ' matches') + ' in this selection.',
        matchIds: ids.slice(0, 20),
      };
    }
    return empty();
  }
  if (plan.compare && groups.length !== 2)
    return help('empty', 'No comparable results', 'Both selections need recorded stats in the same window.');
  const extra: Metric[] =
    metric === 'accuracy' || metric === 'goals'
      ? ['goals', 'attempts', 'accuracy', 'points']
      : metric === 'twos' || metric === 'twoAccuracy'
        ? ['twos', 'twoAttempts', 'twoAccuracy']
        : (plan.subject === 'team' && ['wins', 'losses', 'games', 'draws', 'winRate'].includes(metric)) ||
            metric === 'wins' ||
            metric === 'losses'
          ? ['wins', 'losses', 'draws', 'margin']
          : ['minutes', 'netPoints'];
  const keys = [...new Set([...plan.metrics, ...extra, ...(plan.run ? ['games' as const] : [])])];
  const measures = (samples: StatRow[], rate: Mode = 'total'): StatValue =>
    Object.fromEntries(keys.map((k) => [k, value(samples, k, rate)]));
  const output: StatGroup[] = groups.slice(0, plan.limit).map((g, i) => ({
    id: g.id,
    rank: g.rank,
    team: g.rows[0].team,
    edition: g.rows[0].match.edition,
    score: g.result,
    games: g.rows.length,
    values: measures(g.rows, mode),
    series:
      i === 0 || plan.compare || plan.options.single
        ? g.rows.map((r) => ({ game: r.match.id, team: r.team, values: measures([r]) }))
        : [],
  }));
  const single = Boolean(plan.options.single);
  const heading = plan.run
    ? runHeading(metric, plan.run, plan.threshold, plan.unbeaten)
    : description(metric, single ? 'best' : mode);
  const counted = groups.flatMap((g) => g.rows);
  const matches = new Set(counted.map((r) => r.match.id)).size;
  const participantLabel = plan.subject === 'team' ? 'teams' : 'players';
  const whole = plan.aggregate === 'total' && metric !== 'games' ? value(counted, metric, mode) : matches;
  const aggregate: StatAnswer['aggregate'] =
    plan.aggregate === 'participants'
      ? { score: groups.length, label: participantLabel, context: 'Matching this selection' }
      : plan.aggregate === 'qualifying'
        ? {
            score: counted.length,
            label: plan.subject === 'team' ? 'team performances' : 'player performances',
            context: heading,
          }
        : plan.aggregate === 'total' && whole !== null
          ? {
              score: whole,
              metric,
              label: description(metric, mode).toLowerCase(),
              context:
                'Across ' +
                groups.length +
                ' ' +
                participantLabel +
                ' · ' +
                matches +
                (matches === 1 ? ' match' : ' matches'),
            }
          : undefined;
  const partial = plan.matches.some((m) => {
    const status = m.caps[plan.subject === 'player' ? 'PLAYER_BOX_SCORE' : 'TEAM_BOX_SCORE'];
    return (
      status === 'PARTIAL' ||
      (!status && (plan.subject === 'player' || plan.metrics.some((k) => !resultMetrics.includes(k)))) ||
      (!!plan.segment && !m.verified)
    );
  });
  return {
    type: 'stats',
    editionIds: plan.editionIds,
    subject: plan.subject,
    metrics: plan.metrics,
    mode,
    heading,
    groups: output,
    count: groups.length,
    run: plan.run,
    aggregate,
    ties: groups.filter((g) => g.rank === 1).length,
    scope: plan.scope,
    single,
    compare: plan.compare,
    position: plan.position,
    quarter: plan.quarter,
    note:
      [
        plan.run
          ? 'Counts use matching ' +
            (plan.subject === 'player' ? 'player appearances' : 'team matches') +
            (plan.run === 'matches' ? '.' : '. Streaks reset between seasons.')
          : '',
        partial ? 'Only matches with a recorded value are shown. Some box scores have partial coverage.' : '',
        plan.segment?.interval
          ? 'Timed by the published quarter clock. Player totals include only matches with an attempt in this interval.'
          : '',
        plan.segment && (plan.metrics.includes('minutes') || mode === 'per60' || mode === 'perMinute')
          ? 'Quarter minutes are rounded by the provider.'
          : '',
      ]
        .filter(Boolean)
        .join(' ') || undefined,
  };
}

export function answerText(d: Directory, result: Answer) {
  if (result.type === 'help') return result.title;
  if (result.type === 'games') {
    const names = result.roster
      ?.map((id) => d.players.find((p) => p.id === id && p.edition === result.editionIds[0])?.name)
      .filter(Boolean);
    return result.title + ' · ' + result.subtitle + (names?.length ? ' · ' + names.join(', ') : '');
  }
  if (result.aggregate)
    return (
      show(result.aggregate.score, result.aggregate.metric, 2) +
      ' ' +
      result.aggregate.label +
      ' · ' +
      result.aggregate.context
    );
  const list = result.groups.slice(0, result.compare ? 2 : 1).map((g) => {
    const team = d.teams.find((t) => t.id === g.team);
    const name =
      result.subject === 'player'
        ? d.players.find((p) => p.id === g.id && p.edition === g.edition)?.name
        : team && shortTeam(team);
    const count = g.games + (g.games === 1 ? ' match' : ' matches');
    const label =
      g.score === 1 && result.heading === labels[result.metrics[0]]
        ? result.metrics[0] === 'games'
          ? 'Match'
          : result.heading.replace(/s$/, '')
        : g.score === 1
          ? result.heading.replace(/^Matches with/, 'Match with')
          : result.heading;
    return [
      name ?? '',
      show(g.score, result.run ? undefined : result.metrics[0], 2) + ' ' + label,
      result.run || result.metrics[0] === 'games' ? '' : count,
    ]
      .filter(Boolean)
      .join(' · ');
  });
  return list.join(' vs ');
}
