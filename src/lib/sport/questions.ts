import {
  appearanceFact,
  appearanceQuery,
  opponentFact,
  opponentQuery,
  rosterFact,
  squadFact,
  scoreFact,
  matchLeaders,
  matchMeasure,
} from './facts';
import {
  conditionLabel,
  rankSelection,
  runFor,
  runHeading,
  satisfies,
  thresholdFor,
  type Run,
  type Threshold,
} from './conditions';
import { segmentFor, withoutClock, timedMetrics, type Segment } from './segments';
import { finishPlace, placement } from './placing';
import { closestPlayers, unresolvedName } from './names';
import { inputPolicyError } from '../stat-query/policy';
import {
  byDate,
  editionTitle,
  venueZone,
  isResult,
  memberOf,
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
  rates,
  resultMetrics,
  verifiedSeconds,
  courtRateMinimum,
  needsCourt,
  atPosition,
  byPosition,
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
import { nslAnswer, matchMetrics } from './nsl-answers';
import {
  nz2026,
  uk2026,
  NZ_PREMIERSHIP,
  nzNext,
  requestedLeagues,
  shootoutLabel,
  UK_SUPER_LEAGUE,
  winnerOf,
} from './leagues';
import { ratingNames, priorMinutes, teamMinimum, teamGames } from './performance';
import { bibs } from './court';
import { elapsed } from './game';
import {
  impactQuestion,
  ratingIntent,
  noRating,
  type RatingAnswer,
  type RatingPlan,
} from './rating-questions';

type HelpCode = 'sample' | 'input' | 'metric' | 'ambiguous' | 'coverage' | 'empty' | 'unknown';
export type Help = {
  type: 'help';
  code: HelpCode;
  title: string;
  message: string;
  options: string[];
  source?: { href: string; label: string };
};
type Summary = { editionIds: string[]; scope: string; note?: string };
export type GameAnswer = Summary & {
  type: 'games';
  title: string;
  subtitle: string;
  matchIds: string[];
  winner?: string;
  standings?: boolean;
  leagues?: boolean;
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
  quarter?: number;
  score: number;
  games: number;
  courtSeconds?: number;
  clubs?: string[];
  sampledGames?: number;
  bibSeconds?: number[];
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
  regularTotals?: boolean;
  ties: number;
  count: number;
  single: boolean;
  compare: boolean;
  bySeason?: boolean;
  position?: string;
  quarter?: number;
  run?: Run;
  aggregate?: { score: number; label: string; context: string; metric?: Metric };
};
export type QuarterAnswer = Summary & {
  type: 'quarters';
  title: string;
  parts: (StatAnswer | Help)[];
};
type Guide = Summary & { type: 'method'; title: string; message: string };
export type Answer = (Help | GameAnswer | StatAnswer | QuarterAnswer | RatingAnswer | Guide) & {
  interpretation?: string;
};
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
  aggregate?: 'total' | 'participants' | 'qualifying' | 'matchAverage' | 'teamAverage';
  threshold?: Threshold;
  run?: Run;
  unbeaten?: boolean;
  lookup?: 'appearance' | 'opponent' | 'fixture';
  bySeason?: boolean;
};
export type Analysis = RatingPlan | QuestionPlan | GameAnswer | Help | Guide;
export const suggestions = ['Most goals in SSN 2026', 'Grace Nweke stats', 'Who won Glasgow 2026?'];
const help = (code: HelpCode, title: string, message: string, options = suggestions): Help => ({
  type: 'help',
  code,
  title,
  message,
  options,
});
const nzDrawUpdate = (): Help => ({
  ...help('coverage', nzNext.title, nzNext.detail, [
    '2026 ANZ Premiership finals',
    'NZ league standings',
    'All leagues',
  ]),
  source: { href: nzNext.source, label: 'Netball NZ announcement' },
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
  if (/\bhow many (?:matches|games|fixtures|rounds) (?:are|were|in|does|do|this)\b/.test(q)) {
    const regular = matches.filter((m) => !m.final && teams.every((id) => involves(m, id)));
    const countRounds = /\bhow many rounds\b/.test(q);
    const rounds = new Set(regular.map((m) => m.round).filter((n) => n !== null)).size;
    if (e.kind === 'LEAGUE' && regular.length && rounds)
      return {
        ...base,
        type: 'games',
        title: countRounds ? rounds + ' regular-season rounds' : regular.length + ' regular-season matches',
        subtitle: [
          teams.map(team).join(' v '),
          countRounds ? regular.length + ' matches' : rounds + ' rounds',
          editionTitle(e),
        ]
          .filter(Boolean)
          .join(' · '),
        matchIds: [],
      };
  }
  const place = finishPlace(q);
  if (
    place ||
    /\b(standings|ladder|table|rankings|finish on the ladder)\b/.test(q) ||
    (e.kind === 'LEAGUE' && /\b(?:where did .+ finish|what (?:position|place) did .+ finish)\b/.test(q))
  ) {
    const pool = q.match(/\bpool [ab]\b/)?.[0];
    const rows = d.standings.filter((r) => r.edition === e.id && (!pool || r.pool?.toLowerCase() === pool));
    const top = /\b(top|first place|won|led|leader)\b/.test(q);
    const rank =
      place === 'last' || /\b(?:bottom|last place)\b/.test(q)
        ? Math.max(...rows.map((r) => r.rank))
        : (place ?? (top ? 1 : undefined));
    if (rank && rows.length && !rows.some((r) => r.rank === rank))
      return help('empty', 'No team finished in that place', 'Choose a position in the standings.');
    const row =
      teams.length === 1
        ? rows.find((r) => r.team === teams[0])
        : rank && rows.filter((r) => r.rank === rank).length === 1
          ? rows.find((r) => r.rank === rank)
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
    !/\b(round|semi|prelim|preliminary|elimination|quarter|test [1-9]|match [1-9]|last game|last match|bronze|pool)\b/.test(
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
    if (
      id &&
      (e.kind === 'SERIES' ||
        played.some((m) => m.final === 'GRAND' || m.label?.toLowerCase().includes('gold medal')))
    ) {
      const final = played.find((m) => m.final === 'GRAND' || m.label?.toLowerCase().includes('gold medal'));
      const wins = played.filter((m) => winnerOf(m) === id).length;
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
        next.timeUnderReview ? 'Start time under review' : undefined,
        next.venue,
      ]
        .filter(Boolean)
        .join(' · '),
      matchIds: future.slice(0, last ?? 12).map((m) => m.id),
    };
  }
  if (!upcoming && !played.length && e.series === UK_SUPER_LEAGUE) {
    const reported = target.filter((m) => m.quality === 'UNOFFICIAL_FINAL' || m.status === 'AWAITING_RESULT');
    const first = reported[0];
    if (first)
      return {
        ...base,
        type: 'games',
        title:
          team(first.home) +
          (first.hs === null ? ' v ' : ' ' + first.hs + '–' + first.aws + ' ') +
          team(first.away),
        subtitle:
          first.hs === null
            ? 'Score pending · No live coverage'
            : 'Reported by Sky Sports · Provisional score',
        matchIds: reported.slice(0, last ?? 12).map((m) => m.id),
      };
  }
  if (
    upcoming &&
    nz2026(e) &&
    !/\b2026\b/.test(q) &&
    !d.editions.some((ed) => ed.series === NZ_PREMIERSHIP && ed.season > e.season)
  )
    return nzDrawUpdate();
  if (!played.length || upcoming)
    return help(
      'empty',
      upcoming ? 'No upcoming matches in this draw' : 'No published results in this selection',
      'Check the competition and round, or try another season.',
      ['When is SSN round 1 in 2027?', 'Who won SSN 2026?'],
    );
  const selected = played.slice(0, last ?? (/\b(latest|last (?:game|match)|most recent)\b/.test(q) ? 1 : 20));
  const first = selected[0];
  const winner = winnerOf(first);
  const firstTeam = teams[0];
  const wins = selected.filter((m) => winnerOf(m) === firstTeam).length;
  const draws = selected.filter((m) => !winnerOf(m)).length;
  const score =
    team(first.home) +
    ' ' +
    first.hs +
    '–' +
    first.aws +
    ' ' +
    team(first.away) +
    (first.shootout ? ' · ' + shootoutLabel(first) : '');
  const roundWinners = !teams.length && selected.length > 1 && wantWinner && /\b(?:round|rd) ?\d+\b/.test(q);
  const title = roundWinners
    ? selected
        .map((m) => {
          const id = winnerOf(m);
          return id ? team(id) : 'Draw';
        })
        .join(', ')
    : selected.length === 1 && winner && wantWinner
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
    subtitle: roundWinners ? 'Results · ' + selected.length + ' matches' : title === score ? scope : score,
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
        .replace(/\b(\d{1,3}) (?:per cent|percent)\b/gi, '$1%')
        .replace(/\b(\d+)(%?) (?:or more|or higher|and above)\b/gi, 'at least $1$2')
        .replace(/\b(shoot|shot|shooting|hit|converted) (\d{1,3})%(?!\w)/gi, '$1 exactly $2%')
        .replace(/\b(\d+) (?:or less|or fewer|or lower)\b/gi, 'at most $1'),
    ),
  );
  const q = withoutClock(original);
  const leagues = requestedLeagues(d.editions, q);
  if (leagues?.length) {
    const first = leagues[0];
    const fixtures = d.matches.filter((m) => leagues.some((e) => e.id === m.edition));
    const next = fixtures.filter((m) => m.status === 'SCHEDULED').reverse();
    return {
      type: 'games',
      leagues: true,
      editionIds: leagues.map((e) => e.id),
      scope: 'Domestic leagues',
      title: leagues.length > 1 ? 'Netball leagues' : editionTitle(first),
      subtitle:
        leagues.length > 1
          ? leagues.map(editionTitle).join(' · ')
          : d.entries.filter((t) => t.edition === first.id).length +
            ' teams · ' +
            fixtures.length +
            ' matches',
      matchIds: (next.length ? next : fixtures).slice(0, 4).map((m) => m.id),
    };
  }
  const impact = impactQuestion(q, question, d, current);
  if (impact) return impact;
  if (
    /\b(?:in|over|across) (?:the )?(?:\d+|two|three|four|five|six|seven|eight|nine|ten) (?:games|matches|tests)\b/.test(
      q,
    )
  ) {
    return help(
      'input',
      'Which matches should I use?',
      'Choose a window such as the last three matches or a range of rounds.',
    );
  }
  if (/\b(?:last|past|previous|first|next) (?:\d+ )?(?:weeks?|months?|days?)\b/.test(q)) {
    return help(
      'coverage',
      'Choose a date or round',
      'Try the month name and season, or ask for the last few games.',
    );
  }
  if (
    /\b(nba|afl|nrl|nfl|football|soccer|cricket|premier league|world cup|fast5|fast five|netball nations cup)\b/.test(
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
  const rating = ratingIntent(q);
  const directMetrics = parseMetrics(q);
  const asksAboutRating = rating || directMetrics.includes('plusMinus');
  if (
    asksAboutRating &&
    ((/\b(?:explain|formula|methodology|definition|calculated|calculation|computed|measured|mean|work|works|why does|why is|how do you|how is .* calculated|does .+ count|take into account|count towards)\b/.test(
      q,
    ) &&
      !/\b(?:mean|average) (?:raw )?plus ?minus\b/.test(q)) ||
      /^(?:what is|what s|whats|how does) (?:the )?(?:(?:(?:centre|center) ?pass|cp) )?(?:performance(?: rating| score)?|(?:adjusted |raw )?plus ?minus)$/.test(
        q,
      ))
  ) {
    const message =
      'CentrePass Performance compares actions per 60 with the positions played. A player needs ' +
      courtRateMinimum +
      ' verified minutes. The rating starts at 50 and applies minutes ÷ (minutes + ' +
      priorMinutes +
      ') to the gap. Raw plus-minus measures team scoring while on court. Adjusted plus-minus needs ' +
      teamMinimum +
      ' minutes in ' +
      teamGames +
      ' matches. Neither changes the individual rating.';
    return {
      type: 'method',
      title: 'How CentrePass Performance works',
      message,
      scope: editionTitle(current),
      editionIds: [current.id],
    };
  }
  const sides = matchTeams(d, q, current);
  const ambiguous = sides.find((s, i) => sides.findIndex((x) => x.word === s.word) !== i);
  if (ambiguous) {
    const choices = sides.filter((s) => s.word === ambiguous.word).map((s) => s.item.name);
    return help(
      'input',
      'Which team do you mean?',
      choices.join(' or ') + '?',
      choices.map((name) => q.replace(ambiguous.word, name)),
    );
  }
  const {
    options: editions,
    unavailable,
    available,
    upcoming,
    all,
    explicit,
  } = chooseEdition(d, current, q, sides);
  if (
    unavailable.includes(2027) &&
    (explicit ?? current.series) === NZ_PREMIERSHIP &&
    available.includes(2026)
  )
    return nzDrawUpdate();
  if (unavailable.length || !editions.length)
    return help(
      'coverage',
      'That season isn’t available',
      'Available seasons for this competition include ' + available.join(', ') + '.',
    );
  const e = editions[0];
  const ids = editions.map((e) => e.id);
  if (nz2026(e) && directMetrics.includes('netPoints'))
    return help(
      'coverage',
      'No Net Points for this league',
      'The NZ reports include goals, assists, intercepts and two-point shots.',
    );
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
    !rating &&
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
  if (!rating && players.length === 1 && editions.length === 1 && !directMetrics.includes('courtTime')) {
    const roster = rosterFact(d, e, scopeTitle(editions), players[0].item, q);
    if (roster) return roster;
  }
  if (!playerIds.length && !upcoming) {
    const elsewhere = matchPlayers(
      d.players.filter((p) => !ids.includes(p.edition)),
      q,
    ).filter((p) => p.word.includes(' '));
    if (elsewhere.length) {
      // A full name unique to the UK archive can be looked up from the
      // landing page. Don't redirect a question explicitly scoped elsewhere.
      if (
        !explicit &&
        !teams.length &&
        !all &&
        !/\b(?:last|previous|next|this) (?:year|season)\b/.test(q) &&
        elsewhere.every(({ item }) => item.nsl) &&
        !uk2026(e)
      ) {
        const uk = d.editions.find(uk2026);
        if (uk) return planQuestion(question, d, uk, hint);
      }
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
  if (!rating && !players.length && editions.length === 1 && !upcoming) {
    const result = placement(d, e, q, teams, matches);
    if (result) return result;
  }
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
    tag.push(
      (e.kind === 'SERIES' ? 'Tests ' : 'Rounds ') + first + (rounds[2] === 'and' ? ' & ' : '–') + last,
    );
  }
  const round = !rounds && q.match(/\b(?:round|rd|test) ?(\d{1,2})\b/);
  if (round) {
    matches = matches.filter((m) => m.round === +round[1] && !m.final);
    tag.push((e.kind === 'SERIES' ? 'Test ' : 'Round ') + round[1]);
  }
  const finalGame =
    /\bfinal\b(?= (?:at |in |against |of |between |from |for |20\d\d|v |vs )|$)/.test(q) &&
    !/\b(?:preliminary|prelim|semi|grand|bronze|gold) final\b/.test(q);
  if (finalGame && e.kind === 'SERIES') {
    return help(
      'coverage',
      'This series has no Grand Final',
      'Choose a numbered Test or ask who won the series.',
      ['Who won ' + editionTitle(e) + '?', 'Test 4 score in ' + editionTitle(e)],
    );
  }
  if (/\belimination final\b/.test(q)) {
    matches = matches.filter((m) => m.final === 'ELIM');
    tag.push('Elimination final');
  } else if (finalGame && e.kind !== 'SERIES') {
    matches = matches.filter((m) => m.final === 'GRAND' || /gold medal/i.test(m.label ?? ''));
    tag.push(e.kind === 'LEAGUE' ? 'Grand Final' : 'Gold medal');
  } else if (/\bgrand final(?:s|ists?)?\b/.test(q)) {
    matches = matches.filter((m) => m.final === 'GRAND');
    tag.push('Grand Final');
  } else if (uk2026(e) && /\b(?:major|minor) semi ?final\b/.test(q)) {
    const label = /\bminor\b/.test(q) ? 'Minor semi-final' : 'Major semi-final';
    matches = matches.filter((m) => m.final === 'SEMI' && m.label === label);
    tag.push(label);
  } else if (/\bsemi ?final(?:s|ists?)?\b/.test(q)) {
    matches = matches.filter((m) => m.final === 'SEMI' || m.phase === 'SEMI_FINALS');
    tag.push('Semi-finals');
  } else if (/\bprelim(?:inary)?(?: final)?\b/.test(q)) {
    matches = matches.filter((m) => m.final === 'PRELIM');
    tag.push('Preliminary final');
  } else if (/\bregular season|home and away|excluding finals|without finals|before finals\b/.test(q)) {
    matches = matches.filter((m) => m.phase === 'REGULAR_SEASON');
    tag.push('Regular season');
  } else if (/\b(?:finals|playoffs)\b/.test(q)) {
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
    /\b(last|first|past|previous|recent|opening) (\d{1,3})\b(?! (?:quarters?|qtrs?|min(?:ute)?s?|seasons?|years?|months?|weeks?|days?))/,
  );
  const last = lastMatch
    ? Number(lastMatch[2])
    : /\b(last|latest|most recent|previous|first) (?:game|match|test|outing|appearance|play|played|face|appear)\b/.test(
          q,
        ) ||
        (/\b(last|latest|most recent)\b/.test(q) &&
          teams.length >= 2 &&
          !/(?:last|past|previous) (?:\d+ )?(?:year|season)/.test(q))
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
  if (rating) {
    if (nz2026(e))
      return help(
        'coverage',
        'No performance ratings for this league',
        'Try goals, assists or intercepts from ANZ Premiership box scores.',
      );
    const adjusted = rating === 'adjusted';
    if (
      ids.length !== 1 ||
      upcoming ||
      all ||
      segment ||
      tag.length > 1 + (last ? 1 : 0) ||
      first ||
      teams.length > 1 ||
      /\b(?:against|versus|opponent|career|home|away|wins|losses|victories|defeats|per game|per match|per minute|average|minimum|at least|over \d+ minutes|in losses|when|streak)\b/.test(
        q,
      ) ||
      (adjusted && last)
    )
      return noRating(
        'Choose one competition and season',
        adjusted
          ? 'Adjusted plus-minus is fitted across a full league season. Use raw plus-minus to look at one match.'
          : 'Ratings are calculated for one season or the last few appearances. Team and position filters use the same competition benchmarks.',
      );
    if (playerIds.length > 2)
      return help('input', 'Choose up to two players', 'Ask for a comparison or a ranked list.');
    const limit = Number(q.match(/\b(?:top|bottom) (\d+)\b/)?.[1] ?? 10);
    return {
      type: 'rating-plan',
      edition: e,
      metric: rating,
      scope: tag.join(' · '),
      people: playerIds,
      team: teams[0],
      position,
      last,
      ascending: /\b(?:worst|least|bottom|lowest|fewest)\b/.test(q),
      limit: Math.min(100, Math.max(1, limit)),
    };
  }
  const mode: Mode = /\bper (?:minute|min)\b/.test(q)
    ? 'perMinute'
    : /\b(per 60|per sixty|per hour)\b/.test(q)
      ? 'per60'
      : /\b(averag\w*|avg|mean|per game|per match|a game|each game|ppg|gpg)\b/.test(q)
        ? 'average'
        : (hint?.mode ?? 'total');
  const wantWinner =
    /\b(won|winner|winners|champions?|premiers?|took gold|won gold|lifted|who beat|victor|who wins)\b/.test(
      q,
    );
  const metricQuestion = q
    .replace(/\bcommonwealth games(?: netball)?\b/g, 'competition')
    .replace(/\b(?:goals|points) against (?:the )?([a-z]+)/g, (phrase: string, word: string) =>
      sides.some((s) => s.word.split(' ')[0] === word) ? phrase.replace('against', 'versus') : phrase,
    )
    .replace(/\bper (?:minute|min)\b/g, '');
  let metrics = parseMetrics(metricQuestion);
  const timedPosition =
    position && /\b(?:minutes?|time|mins|how long)\b/.test(q) && /\b(?:playing|played|at|as|in)\b/.test(q);
  if (
    !segment &&
    !/\bofficial (?:minutes|time)\b/.test(q) &&
    (timedPosition ||
      /\b(?:on court|minutes and seconds|time by position|time in each position|actual court time)\b/.test(
        q,
      )) &&
    /\b(?:minutes?|time|mins|how long)\b/.test(q) &&
    !/\b(?:at least|minimum|min|last|over|under|per) \d+ (?:minutes?|mins)\b/.test(q) &&
    metrics.every((k) => ['minutes', 'courtTime', 'games', 'plusMinus'].includes(k))
  ) {
    metrics = metrics.includes('plusMinus') ? ['plusMinus', 'courtTime'] : ['courtTime'];
  }
  if (segment && metrics.includes('courtTime'))
    return noRating(
      'No verified time split',
      'Ask for verified court time over a full match, or official minutes for this quarter.',
    );
  if (
    metrics.includes('plusMinus') &&
    metrics.includes('minutes') &&
    metrics.length === 2 &&
    mode === 'total'
  )
    metrics = ['plusMinus', 'minutes'];
  if (metrics.includes('courtTime') && (mode === 'per60' || mode === 'perMinute'))
    return noRating(
      'Choose a time total or an average',
      'Ask for total court time or average court time per match.',
    );
  if (position && metrics.includes('courtTime') && metrics.length > 1)
    return noRating(
      'Choose court time for a single position',
      'Individual actions and plus-minus are available for the full match only. Ask for time at ' +
        position +
        ' separately.',
    );

  if (
    /\b(?:goals?|points?)\b/.test(q) &&
    /\b(?:concede|conceded|allow|allowed|give up|given up)\b/.test(q) &&
    !players.length &&
    !/penalties|turnovers|assists/.test(q)
  ) {
    metrics = [/\bgoals?\b/.test(q) ? 'goalsAgainst' : 'against'];
  }
  if (
    !players.length &&
    /\b(?:(?:highest|lowest|biggest|highest ever|largest|combined|average) (?:team )?score|score for all teams)\b/.test(
      q,
    )
  )
    metrics = ['points'];
  const measure = !players.length && !upcoming && !position ? matchMeasure(q, metrics) : undefined;
  if (measure) {
    if (
      segment?.byQuarter ||
      segment?.rankPeriods ||
      segment?.interval ||
      (segment && measure === 'margin') ||
      rates.includes(measure) ||
      [
        'games',
        'gainRatio',
        'against',
        'goalsAgainst',
        'minutes',
        'quarters',
        'turnoverGap',
        'wins',
        'draws',
        'losses',
      ].includes(measure)
    )
      return help(
        'input',
        'Choose a match total',
        'Try “Which match had the most goals?” or “Closest match this season”.',
      );
    const games = matches
      .filter(isResult)
      .filter((m) => teams.every((t) => involves(m, t)))
      .sort(byDate);
    const selected = last ? (first ? games.slice(-last) : games.slice(0, last)) : games;
    if (!selected.length) return empty();
    if (teams.length) tag.push(teams.map((id) => name(id).name).join(' v '));
    const ascending = /\b(?:lowest|low|fewest|least|closest|narrowest|tightest|slimmest|smallest)\b/.test(q);
    return {
      type: 'plan',
      lookup: 'fixture',
      editionIds: ids,
      scope: tag.join(' · '),
      subject: 'team',
      matches: selected,
      people: [],
      teams: [],
      metrics: [measure],
      segment,
      options: { ascending },
      compare: false,
      limit: 10,
    };
  }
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
    players.length === 1 &&
    !upcoming &&
    !segment &&
    appearanceQuery(q) &&
    metrics.every((k) => k === 'games');
  if (appearance) metrics = ['games'];
  const byOpponent = players.length === 1 && opponentQuery(q);
  if (byOpponent && !metrics.length && /\bscor\w*\b/.test(q)) metrics = ['goals'];
  if (!metrics.length && /\b(?:top(?: \d+)?|leading) (?:goal )?shooters?\b/.test(q)) metrics = ['goals'];
  if (!metrics.length && /\bbest (?:goal )?shooters?\b/.test(q))
    return help(
      'input',
      'How should we rank shooters?',
      'Choose goals made or the percentage of shots that went in.',
      ['Most goals', 'Highest shooting accuracy', 'Most goal attempts'].map(
        (text) => text + ' in ' + editionTitle(e),
      ),
    );
  if (!metrics.length && /\b(?:best|strongest) (?:team )?defen(?:ce|se|sive team)\b/.test(q))
    return help(
      'input',
      'Which defensive measure?',
      'A low score conceded and a high number of gains measure different things.',
      [
        'Which team conceded the fewest points per game',
        'Which team had the most gains',
        'Which team had the most intercepts',
      ].map((text) => text + ' in ' + editionTitle(e)),
    );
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
  const drawOnly = Boolean(
    (round || /\b(?:finals?|playoffs)\b/.test(q)) &&
    !metrics.length &&
    !players.length &&
    !wantWinner &&
    !/\bresults?\b/.test(q),
  );
  if (
    !players.length &&
    !participants &&
    !metrics.some((k) => needsCourt(k) || k === 'minutes') &&
    (upcoming ||
      drawOnly ||
      (uk2026(e) && /\b(?:league )?table\b/.test(q) && !metrics.length) ||
      /\bhow many (?:matches|games|fixtures|rounds) (?:are|were|in|does|do|this)\b/.test(q) ||
      Boolean(finishPlace(q)) ||
      (teams.length === 1 &&
        /\b(?:where did .+ finish|what (?:position|place) did .+ finish|how did .+ (?:do|go))\b/.test(q) &&
        metrics.length === 0) ||
      (wantWinner && (!metrics.length || metrics[0] === 'games')) ||
      /\b(?:results?|fixtures?|schedule|standings|ladder|final score|match score|scores|when did|when is|where is|when do|where do|who played|score of|what was the score)\b/.test(
        q,
      ) ||
      (!metrics.length &&
        ((teams.length >= 2 && !/\b(?:compare|comparison|combined|together)\b/.test(q)) ||
          (teams.length === 1 &&
            !/\b(stats|statistics|leaders)\b/.test(q) &&
            [q, words(sides[0].item.name)].includes(sides[0].word)))))
  ) {
    if (!teams.length && !explicit && /\b(who did|who beat|when did|how did)\b/.test(q))
      return help('unknown', 'Which team?', 'Use a team in this draw.');
    return gamesAnswer(
      d,
      e,
      tag.join(' · '),
      matches,
      teams,
      q,
      upcoming || (drawOnly && matches.some((g) => g.status === 'SCHEDULED')),
      wantWinner,
      last,
    );
  }
  const combined = players.length === 2 && /\b(?:combined|together|between them|between the two)\b/.test(q);
  const bySeason =
    editions.length === 2 &&
    ((players.length === 1 && teams.length <= 1) ||
      (!players.length && teams.length === 1) ||
      (!players.length &&
        !teams.length &&
        /\b(?:most|fewest|highest|lowest|best|led|leader|leading|top|scorer|who)\b/.test(q))) &&
    /\b(?:compare|comparison|\d{4} (?:v|vs|versus) (?:in )?\d{4}|by season|each season|season by season|each year|improve\w*|chang\w*|difference)\b/.test(
      q,
    );
  const compared =
    bySeason ||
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
    uk2026(e) &&
    !metrics.length &&
    !players.length &&
    !teams.length &&
    /\bplayers? (?:stats|statistics|rankings)\b/.test(q) &&
    !round &&
    !rounds &&
    !/\bfinals?\b/.test(q)
  )
    metrics = ['goals', 'points', 'twos', 'feeds', 'gains'];
  if (
    !metrics.length &&
    (players.length || teams.length) &&
    (explicitStats ||
      compared ||
      (players.length === 1 && (!!last || (teams.length && /\b(?:vs|v|versus|against)\b/.test(q)))) ||
      players.some((p) => p.word === q))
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
    if (players.length && uk2026(e)) {
      const reported =
        players.length === 1 && (matches.length === 1 || round)
          ? matchMetrics(
              players[0].item,
              matches.map((m) => m.id),
            )
          : [];
      metrics = reported.length
        ? reported
        : defensive
          ? ['intercepts', 'gains', 'deflections', 'rebounds', 'pickups']
          : mid
            ? ['feeds', 'receives', 'gains', 'intercepts', 'deflections']
            : ['goals', 'attempts', 'accuracy', 'twos', 'points'];
    }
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
  const overallAverage =
    mode === 'average' &&
    !/\b(?:record|single|in a (?:game|match))\b/.test(q) &&
    !players.length &&
    !teams.length &&
    !askingPlayers &&
    !countParticipants &&
    !/\b(?:most|fewest|least|top|bottom|best|highest|lowest|worst|which|by team|each team|every team|per player)\b/.test(
      q,
    ) &&
    /\b(?:league|teams?|clubs?|tournament|competition|series|per match|per game|a game|each game|average score|scored per)\b/.test(
      q,
    ) &&
    metrics.length === 1 &&
    ![
      'games',
      'wins',
      'draws',
      'losses',
      'turnoverGap',
      'margin',
      'gainRatio',
      'minutes',
      'quarters',
      'goalsAgainst',
      'against',
      'timeouts',
    ].includes(metrics[0]) &&
    !rates.includes(metrics[0]);
  const total =
    !countParticipants &&
    !players.length &&
    !teams.length &&
    !position &&
    !/\b(most|fewest|least|best|highest|lowest|per|times|average|a player|a team|by a player|who|did|has|have|by|for|most|under|over|more than|fewer than|exactly)\b/.test(
      q.replace('at least', '').replace('for all teams', ''),
    ) &&
    /\b(?:how many|in total|in all|altogether|league wide|combined|total across)\b/.test(q);
  const explicitPlayer =
    !!position ||
    (metrics.some(needsCourt) && !/\b(?:which|what) (?:teams?|clubs?)\b/.test(q)) ||
    /\b(?:players?|shooters?|defenders?|scorers?|goalers?|midcourters?)\b/.test(q);
  const subject: Subject =
    players.length || explicitPlayer
      ? 'player'
      : teamMetric ||
          total ||
          overallAverage ||
          (countParticipants && /\b(?:teams|clubs)\b/.test(q)) ||
          (compared && teams.length > 0) ||
          /\b(teams?|clubs?|squads?|nations?|countries|country)\b/.test(q) ||
          (teams.length > 0 && !askingPlayers && !(!compared && teams.length === 1 && opponent)) ||
          (!askingPlayers && hint?.subject === 'team')
        ? 'team'
        : 'player';
  if (subject === 'team' && metrics.some(needsCourt))
    return help(
      'input',
      'Choose a player for court time or plus-minus',
      'For a team scoring difference, ask for the point margin instead.',
    );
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
    !/\b(most|highest|best|average player|leading|top|anyone|a team|a player|the league|players|teams|record for)\b/.test(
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
  if (segment && metrics.includes('plusMinus'))
    return noRating(
      'Plus-minus uses full match reports',
      'Ask for one match or a season. There is no separate plus-minus figure for a quarter or part of a quarter.',
    );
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
    !memberOf(players[0].item, teams[0]) &&
    /\b(?:play|played|score against|face|faced|beat)\b/.test(q);
  const against =
    compared && !bySeason ? undefined : (opponent?.item.id ?? (naturalOpponent ? teams[0] : undefined));
  const selectedTeams = teams.filter((id) => id !== against);
  if (subject === 'player' && selectedTeams.length && !playerIds.length)
    tag.push(selectedTeams.map((id) => name(id).name).join(' & '));
  if (against) tag.push('vs ' + name(against).name);
  if (position)
    tag.push(
      metrics[0] === 'courtTime'
        ? 'Time at ' + positionWords[position].toLowerCase()
        : positionWords[position],
    );
  const threshold = thresholdFor(q, metrics);
  if (threshold?.metric === 'courtTime')
    return noRating(
      'Use a threshold in official minutes',
      'For time thresholds, ask for official minutes. Verified court time is available as a total or average.',
    );
  const run =
    runFor(q, threshold) ??
    (threshold &&
    players.length === 1 &&
    /\b(?:ever|which (?:games|matches)|when did)\b/.test(q) &&
    !/\b(?:season total|in total|overall|combined)\b/.test(q)
      ? 'matches'
      : undefined);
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
    return help(
      'input',
      'Choose a match total',
      'Streaks and qualifying matches use individual match totals.',
    );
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
    return help(
      'input',
      'Specify the streak to find',
      'Try “Most consecutive games with at least 50 goals”.',
    );
  if (threshold) tag.push(conditionLabel(threshold));
  if (
    segment?.rankPeriods &&
    (run ||
      total ||
      countParticipants ||
      last ||
      mode === 'perMinute' ||
      mode === 'per60' ||
      /\b(?:per|average|avg|mean)\b/.test(q) ||
      metrics.includes('games'))
  )
    return help(
      'input',
      'Choose a quarter for this calculation',
      'Try a specific quarter such as Q2, or ask who scored the most in any single quarter.',
    );
  const winningMargin =
    metrics[0] === 'margin' &&
    /\b(?:winning margin|(?:largest|biggest|closest|narrowest|smallest) (?:win|victory))\b/.test(q);
  const losingMargin =
    metrics[0] === 'margin' && /\b(?:losing margin|(?:largest|biggest) (?:loss|defeat))\b/.test(q);
  const single =
    !run &&
    (!!segment?.rankPeriods ||
      ((winningMargin || losingMargin) && mode !== 'average') ||
      /\b(single match|single game|one game|one match|any game|any match|in a single|in a game|in a match|(?:best|worst|highest|lowest|top)(?: scoring)? (?:individual |player )?(?:game|match|performance)|game high|career (?:high|best)|season (?:high|best)|biggest|largest|record in a)\b/.test(
        q,
      ));
  const ascending =
    (!run || run === 'matches') &&
    (/\b(fewest|lowest|least|bottom|smallest|closest|narrowest|biggest loss|largest loss|biggest defeat|worst)\b/.test(
      q.replace(/\bat least\b/g, ''),
    ) ||
      (lowerBetter.includes(metrics[0]) && /\b(best|better)\b/.test(q)));
  const outcome =
    winningMargin || /\b(in wins|in victories|when (?:they|she) won|in winning games)\b/.test(q)
      ? 'W'
      : losingMargin || /\b(in losses|in defeats|when (?:they|she) lost)\b/.test(q)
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
    min('min|mins|minutes') ??
    ((mode === 'per60' || mode === 'perMinute') && !players.length ? 30 : undefined);
  const minimumGames = min('matches|appearances|games');
  if (minimumAttempts) tag.push(minimumAttempts + '+ attempts');
  if (minimumMinutes) tag.push(minimumMinutes + '+ minutes');
  if (minimumGames) tag.push(minimumGames + '+ games');
  if (all) tag.push('Published matches only');
  return {
    type: 'plan',
    lookup: appearance ? 'appearance' : byOpponent ? 'opponent' : undefined,
    bySeason,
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
      minimumMinutes:
        metrics[0] === 'courtTime' && position && !players.length
          ? Math.max(1 / 60, minimumMinutes ?? 0)
          : minimumMinutes,
      minimumGames,
      single,
    },
    limit: participants
      ? 100
      : compared
        ? 2
        : Math.max(1, Math.min(100, Number(q.match(/\b(?:top|bottom|first place) (\d+)\b/)?.[1]) || 10)),
    compare: compared,
    aggregate: overallAverage
      ? /\b(?:teams?|clubs?)\b/.test(q) && !/\b(?:combined|both teams)\b/.test(q)
        ? 'teamAverage'
        : 'matchAverage'
      : countParticipants
        ? 'participants'
        : countQualifying
          ? 'qualifying'
          : total || combined
            ? 'total'
            : undefined,
    threshold,
    run,
    unbeaten,
  };
}

type ReadLines = (edition: Edition, segment?: Segment) => Promise<WireLine[]>;

export async function answerQuestion(d: Directory, plan: QuestionPlan, read: ReadLines): Promise<Answer> {
  if (plan.editionIds.length === 1 && plan.editionIds[0] === 'nsl-2026' && plan.subject === 'player')
    return nslAnswer(d, plan);
  if (!plan.segment?.byQuarter) return answerSelection(d, plan, read);
  if (
    plan.run ||
    plan.lookup ||
    plan.threshold ||
    plan.compare ||
    plan.aggregate === 'participants' ||
    plan.options.single
  )
    return help(
      'input',
      'Choose a quarter for this calculation',
      'Ask about one quarter at a time, or choose a player and a stat for a breakdown.',
    );
  const parts = await Promise.all(
    plan.segment.periods.map(async (quarter) => {
      const label = 'Q' + quarter;
      const answer = await answerSelection(
        d,
        {
          ...plan,
          quarter,
          segment: { periods: [quarter], label },
          scope: plan.scope.replace('Quarter breakdown', label),
        },
        read,
      );
      return answer.type === 'games' ? empty() : answer;
    }),
  );
  if (parts.every((p) => p.type === 'help')) return parts[0];
  return {
    type: 'quarters',
    title: description(plan.metrics[0], plan.options.mode) + ' by quarter',
    editionIds: plan.editionIds,
    scope: plan.scope,
    parts,
  };
}

async function answerSelection(
  d: Directory,
  plan: QuestionPlan,
  read: ReadLines,
): Promise<StatAnswer | GameAnswer | Help> {
  const metric = plan.metrics[0],
    mode = plan.options.mode ?? 'total';
  const extra: Metric[] = needsCourt(metric)
    ? []
    : metric === 'accuracy' || metric === 'goals'
      ? ['goals', 'attempts', 'accuracy', 'points']
      : metric === 'twos' || metric === 'twoAccuracy'
        ? ['twos', 'twoAttempts', 'twoAccuracy']
        : (plan.subject === 'team' && ['wins', 'losses', 'games', 'draws', 'winRate'].includes(metric)) ||
            metric === 'wins' ||
            metric === 'losses'
          ? ['wins', 'losses', 'draws', 'margin']
          : ['minutes', 'netPoints'];
  const keys = [...new Set([...plan.metrics, ...extra, ...(plan.run ? ['games' as const] : [])])];
  const included = new Set(plan.matches.map((m) => m.id));
  const order = new Map([...plan.matches].sort(byDate).map((m, i) => [m.id, i]));
  const selection = {
    matches: included,
    players: plan.people,
    metrics: plan.threshold ? [...keys, plan.threshold.metric] : keys,
  };
  const roster = new Map(
    d.players.filter((p) => plan.editionIds.includes(p.edition)).map((p) => [p.id + '|' + p.edition, p]),
  );
  // A single-quarter record needs separate observations for every quarter.
  // Multi-quarter totals still merge adjacent periods into one appearance.
  const segment = plan.segment;
  const selections = segment?.rankPeriods
    ? segment.periods.map((q): Segment => ({ periods: [q], label: 'Q' + q }))
    : [segment];
  const batches = await Promise.all(
    selections.flatMap((split) =>
      plan.editionIds.map(async (id) => {
        const e = d.editions.find((item) => item.id === id)!;
        const lines = await read(e, split);
        const samples = buildRows(d, [id], lines, plan.subject, !!split, !!split?.interval, selection);
        if (segment?.rankPeriods) for (const r of samples) r.quarter = split!.periods[0];
        return samples;
      }),
    ),
  );
  const joined =
    batches.length === 1
      ? batches[0]
      : batches.flat().sort((a, b) => order.get(a.match.id)! - order.get(b.match.id)!);
  const selectionRows = joined.filter(
    (r) =>
      (!plan.teams.length || plan.teams.includes(r.team)) &&
      (!plan.against || r.opponent === plan.against) &&
      (!plan.position ||
        metric === 'courtTime' ||
        (r.player && roster.get(r.player + '|' + r.match.edition)?.position === plan.position)) &&
      (!plan.outcome || r.outcome === plan.outcome) &&
      (!plan.venueSide || r.match[plan.venueSide as 'home' | 'away'] === r.team),
  );
  const rows =
    metric === 'courtTime' && plan.position ? atPosition(selectionRows, plan.position) : selectionRows;
  if (plan.lookup === 'fixture')
    return matchLeaders(d, plan.editionIds, plan.scope, plan.matches, rows, metric, !!plan.options.ascending);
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
  if (plan.bySeason) {
    groups = [...plan.editionIds].reverse().flatMap((id) =>
      rankSelection(
        rows.filter((r) => r.match.edition === id),
        metric,
        plan.options,
        plan.threshold,
        plan.run,
        plan.unbeaten,
      ).slice(0, 1),
    );
  }
  if (plan.compare && plan.options.single && !plan.bySeason) {
    const included = new Set<string>();
    groups = groups.filter((g) => {
      if (included.has(g.id)) return false;
      included.add(g.id);
      return true;
    });
  }
  if (!groups.length && metric === 'plusMinus' && (mode === 'per60' || mode === 'perMinute') && !plan.run) {
    const full = rankSelection(rows, metric, { ...plan.options, mode: 'total', minimumMinutes: 0 });
    const only = plan.people.length === 1 && full.length === 1 ? full[0] : undefined;
    if (only && verifiedSeconds(only.rows) < courtRateMinimum * 60) {
      const p = roster.get(only.id + '|' + only.rows[0].match.edition)!;
      return help(
        'sample',
        'Too little court time for a rate',
        p.name +
          ' recorded ' +
          show(only.result, 'plusMinus') +
          ' in ' +
          elapsed(verifiedSeconds(only.rows)) +
          ' of verified court time (min:sec). Plus-minus rates need ' +
          courtRateMinimum +
          ' minutes.',
        [p.name + ' plus-minus', p.name + ' court time', 'How does CentrePass Performance work?'],
      );
    }
  }
  if (!groups.length && needsCourt(metric) && rows.length && rows.every((r) => r.values[metric] == null))
    return noRating(
      'Court time unavailable',
      'The reports in this selection have no verified court intervals. Try official minutes or a different match.',
    );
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
        subtitle:
          'Checked ' + ids.length + (ids.length === 1 ? ' match' : ' matches') + ' in this selection.',
        matchIds: ids.slice(0, 20),
      };
    }
    return empty();
  }
  if (plan.compare && groups.length !== 2)
    return help('empty', 'No comparable results', 'Both selections need recorded stats in the same window.');
  const measures = (samples: StatRow[], rate: Mode = 'total'): StatValue =>
    Object.fromEntries(keys.map((k) => [k, value(samples, k, rate)]));
  const appearances = new Map<string, number>();
  const appearanceKey = (r: StatRow) => r.id + (plan.bySeason ? '|' + r.match.edition : '');
  if (needsCourt(metric) && !plan.options.single && !plan.run) {
    for (const row of rows) {
      const key = appearanceKey(row);
      appearances.set(key, Math.min(plan.options.last ?? Infinity, (appearances.get(key) ?? 0) + 1));
    }
  }
  const output: StatGroup[] = groups.slice(0, plan.limit).map((g, i) => ({
    id: g.id,
    rank: g.rank,
    team: g.rows[0].team,
    edition: g.rows[0].match.edition,
    quarter: g.rows[0].quarter,
    score: g.result,
    games: g.rows.length,
    courtSeconds: metric === 'plusMinus' ? verifiedSeconds(g.rows) : undefined,
    sampledGames: appearances.get(appearanceKey(g.rows[0])),
    bibSeconds:
      metric === 'courtTime' && !plan.position && mode === 'total' && !plan.run
        ? byPosition(g.rows)
        : undefined,
    values: measures(g.rows, mode),
    series:
      i === 0 || plan.compare || plan.options.single
        ? g.rows.map((r) => ({ game: r.match.id, team: r.team, values: measures([r]) }))
        : [],
  }));
  const single = Boolean(plan.options.single);
  const heading =
    metric === 'courtTime' && plan.position
      ? 'Time at ' + plan.position + (mode === 'average' ? ' per match' : '')
      : plan.run
        ? runHeading(metric, plan.run, plan.threshold, plan.unbeaten)
        : plan.segment?.rankPeriods
          ? 'Single-quarter ' + labels[metric].toLowerCase()
          : description(metric, single ? 'best' : mode);
  const counted = groups.flatMap((g) => g.rows);
  const matches = new Set(counted.map((r) => r.match.id)).size;
  const participantLabel = plan.subject === 'team' ? 'teams' : 'players';
  const average = plan.aggregate === 'teamAverage' || plan.aggregate === 'matchAverage';
  const combinedAppearances = metric === 'games' && plan.subject === 'player';
  const whole =
    average || (plan.aggregate === 'total' && (metric !== 'games' || combinedAppearances))
      ? value(counted, metric, average ? 'total' : mode)
      : matches;
  // Both sides must be present for every result. Never treat a missing
  // report as a zero or compute a mean of unweighted team averages.
  if (
    average &&
    (whole === null || counted.length !== 2 * plan.matches.length || matches !== plan.matches.length)
  )
    return help(
      'coverage',
      'A complete average isn’t available',
      'Both teams need a recorded value in every match. Choose a round or a team.',
    );
  const aggregate: StatAnswer['aggregate'] =
    average && whole !== null
      ? {
          score: whole / (plan.aggregate === 'teamAverage' ? counted.length : matches),
          metric,
          label:
            labels[metric].toLowerCase() +
            (plan.aggregate === 'teamAverage' ? ' per team per match' : ' per match'),
          context:
            (plan.aggregate === 'teamAverage' ? 'Each side counted separately' : 'Both teams combined') +
            ' · ' +
            matches +
            (matches === 1 ? ' match' : ' matches'),
        }
      : plan.aggregate === 'participants'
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
                label: combinedAppearances
                  ? 'appearances'
                  : metric === 'games' && whole === 1
                    ? 'match'
                    : description(metric, mode).toLowerCase(),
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
  const threshold = plan.threshold;
  const qualifyingGames =
    threshold &&
    !plan.run &&
    !single &&
    !plan.compare &&
    mode === 'total' &&
    plan.people.length === 1 &&
    counted.every((r) => value([r], threshold.metric) !== null)
      ? counted.filter((r) => satisfies([r], threshold)).length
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
    bySeason: plan.bySeason,
    position: plan.position,
    quarter: plan.quarter,
    note:
      [
        metric === 'courtTime'
          ? 'Times show minutes and seconds from verified match intervals.' +
            (plan.position ? ' Only time at ' + plan.position + ' counts.' : '')
          : '',
        plan.metrics.includes('plusMinus')
          ? 'Only verified court time counts, shown in minutes and seconds. A short scoring run can change plus-minus quickly.'
          : '',
        plan.run
          ? 'Counts use matching ' +
            (plan.subject === 'player' ? 'player appearances' : 'team matches') +
            (plan.run === 'matches' ? '.' : '. Streaks reset between seasons.')
          : '',
        qualifyingGames !== undefined && threshold
          ? 'In ' +
            qualifyingGames +
            ' of ' +
            matches +
            (matches === 1 ? ' match' : ' matches') +
            ', the player recorded ' +
            conditionLabel(threshold) +
            '.'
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

export function answerText(d: Directory, result: Answer): string {
  if (result.type === 'method') return result.message;
  if (result.type === 'ratings')
    return result.rows
      .slice(0, result.selected ? 2 : 1)
      .map((row) => {
        const name = d.players.find((p) => p.edition === result.editionIds[0] && p.id === row.id)?.name;
        return [
          name,
          ratingNames[result.metric],
          (result.metric === 'adjusted' && row.score > 0 ? '+' : '') + row.score.toFixed(2),
          '#' + row.rank + ' of ' + result.eligible,
        ].join(' · ');
      })
      .join(' vs ');
  if (result.type === 'quarters')
    return result.parts.map((part, i) => 'Q' + (i + 1) + ' · ' + answerText(d, part)).join(' / ');
  if (result.type === 'help')
    return result.source
      ? result.title + ' · ' + result.message
      : result.code === 'sample'
        ? result.message
        : result.title;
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
      result.bySeason
        ? (name ?? '') + ' (' + d.editions.find((e) => e.id === g.edition)?.season + ')'
        : (name ?? ''),
      show(g.score, result.run ? undefined : result.metrics[0], 2) + ' ' + label,
      g.bibSeconds
        ? g.bibSeconds
            .map((seconds, i) => (seconds ? bibs[i] + ' ' + elapsed(seconds) : ''))
            .filter(Boolean)
            .join(' · ')
        : '',
      g.quarter ? 'Q' + g.quarter : result.run || result.metrics[0] === 'games' ? '' : count,
    ]
      .filter(Boolean)
      .join(' · ');
  });
  return list.join(' vs ');
}
