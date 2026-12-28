import { domesticLeague, UK_SUPER_LEAGUE, uk2026 } from './leagues';
import { normalizeStatQuestion } from '../stat-query/normalize';
import { labels, type Metric } from './metrics';
import type { Directory, Edition, Player, Team } from './data';

export function words(input: string) {
  return normalizeStatQuestion(
    input
      .replace(/±|\+\s*\/?\s*[-−–]/g, ' plus minus ')
      .replace(/['’]s\b/gi, '')
      .replace(/[–—]/g, ' '),
  )
    .replace(/[-+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const vocabulary: Partial<Record<Metric, string>> = {
  twoAccuracy:
    'two point accuracy|super shot accuracy|two point percentage|super shot percentage|2 point accuracy|2 point percentage|2 point %|2pt accuracy|2pt percentage|2pt %|super shot %|super shot conversion|super shot conversion rate|supershot accuracy|supershot percentage',
  oneAccuracy:
    'one point accuracy|one point percentage|1 point accuracy|1 point percentage|1pt accuracy|1pt percentage',
  twoAttempts: 'super shot attempts|supershot attempts|two point attempts|2 point attempts|2pt attempts',
  twos: 'super shot|super shots|supers|double goals|2pt|supershot|supershots|2 point goals|2 point shots|two point goals|two point shots|two pointers|two pointer|2 pointers|2pt goals|twos|2s',
  singles: 'one point goals|one point shots|1 point goals|one pointers|singles|1pt goals',
  accuracy:
    'accuracy|accurate|accurately|most accurate shooter|shooting %|shooting percentage|shooting percent|goal percentage|shot percentage|shot accuracy|hit rate|conversion rate|shooting efficiency|goal accuracy|goals percentage|scoring percentage|goals from attempts|shooting pct|shooting%|shot %|goal %|percentage shooting',
  goals:
    'goal|goal count|goal total|top goal scorers|goals scored|goals made|made shots|made the most shots|made the fewest shots|top scorer|leading scorer|leading scorers|top scorers|top goal scorer|goal scorers|goal scorer|most goals scored|most shots made|highest scorer|scorer|scorers|scoring leaders|shots made|buckets|goals did|goals per game|goals per match|scoring average|goal tally|top shooter|top shooters|leading shooter|leading shooters|shot the most goals',
  points: 'point|points scored|match points|scoreboard points|pts',
  attempts:
    'attempts|attempt|shots attempted|shots taken|shot attempts|shots|goal attempt|shot volume|shooting volume',
  assists:
    'assists|assist|goal assist|assisted goals|feeds resulting in goals|goals assisted|dimes|set up the most goals',
  plusMinus: 'plus minus|plusminus|on court point differential|on court margin',
  netPoints: 'net point|netpoints|net pts|netball points|netpts|np',
  intercepts: 'intercept|interception|interceptions|intercepted|ints|intercepted passes|steals',
  gains: 'gain|ball gains|possessions gained',
  deflections: 'deflection|deflects|tips',
  pickups: 'pick ups|pick up|pickup|loose ball pickups',
  blocks: 'blocked shots|shot blocks|block',
  rebounds: 'rebound|boards|rebounding',
  feeds: 'feed|circle feeds|feeds into the circle',
  receives:
    'cpr|centre pass receive|centre passes received|center pass receives|centre pass receptions|centre receives|received the most centre passes',
  turnovers: 'turnover|turn overs|general play turnovers|balls lost|turning the ball over',
  penalties: 'penalty|total penalties|penalised|penalized|most penalties conceded',
  contacts: 'contact penalty|contacts|contact|contact calls',
  obstructions: 'obstruction|obstruction penalties',
  badPasses: 'bad pass',
  unforced: 'unforced errors',
  secondPhase: 'second phase receives|second phase receptions',
  interceptsThrown: 'intercepts thrown|interceptions thrown|intercept passes|intercept pass thrown',
  misses: 'miss|missed|misses|missed goals|goal misses|shots missed|shots did they miss|missed attempts',
  minutes: 'minutes played|minute|mins|official minutes',
  courtTime:
    'time on court|court time|actual playing time|actual minutes|verified minutes|minutes on court|time played on court|minutes and seconds|time in each position|time by position',
  quarters: 'quarters played',
  feedAttempts: 'feeds with attempts|feed with attempt|feeds with attempt|feeds to attempts',
  defence: 'defensive actions|defensive activity|defence rating',
  attack: 'attacking involvement|attack involvement',
  gainRatio: 'gain to turnover ratio|gains to turnovers|gains per turnover',
  possession: 'possession percentage|time in possession',
  changes: 'possession changes|changes of possession',
  fromCentre: 'goals from centre passes|goals from center passes|goals from centre pass',
  fromGains: 'goals from gain|goals from gains',
  held: 'held ball|held ball turnovers',
  games:
    'games|appearances|games played|matches played|caps|matches did|games did|matches has|games has|tests played',
  winRate: 'win %|win percentage|winning percentage|win ratio|win percent|win loss percentage',
  wins: 'victories|wins|games won|matches won|tests won|win count',
  losses: 'defeats|losses|games lost|matches lost',
  draws: 'draws|ties',
  margin:
    'point differential|goal differential|goal difference|margin|winning margin|margins|biggest win|biggest loss|largest win|biggest victory|biggest defeat|largest margin|biggest margin|narrowest win|smallest win|closest win|largest loss|won by|winning by',
  against: 'points allowed|points against|conceded|points given up',
  goalsAgainst: 'goals allowed|goals against|goals given up|goals conceded',
};
const entries = (Object.keys(labels) as Metric[])
  .flatMap((metric) =>
    [words(labels[metric]), ...(vocabulary[metric]?.split('|') ?? [])].map((word) => ({ metric, word })),
  )
  .sort((a, b) => b.word.length - a.word.length);

const vocabularyWords = new Set(entries.flatMap((e) => e.word.split(' ')));
export const isMetricWord = (word: string) => vocabularyWords.has(word);
export function parseMetrics(q: string): Metric[] {
  const clean = q
    .replace(/\bgoal (shooter|keeper|attack|defen[cs]e)s?\b/g, 'role')
    .replace(/\b(?:in|during) (?:wins|losses|defeats|victories)\b/g, '')
    .replace(/\bwhen (?:they|she|he) (?:won|lost)\b/g, '');
  let sentence = ' ' + clean + ' ';
  const matches: { metric: Metric; offset: number }[] = [];
  for (const { metric, word } of entries) {
    const i = sentence.indexOf(' ' + word + ' ');
    if (i < 0) continue;
    matches.push({ metric, offset: i });
    // Leave the positions of all other words intact.
    sentence = sentence.slice(0, i + 1) + ' '.repeat(word.length) + sentence.slice(i + 1 + word.length);
  }
  const result = [...new Set(matches.sort((a, b) => a.offset - b.offset).map((m) => m.metric))];
  const missed = /\b(?:shots?|attempts?|goals?)\b.*\b(?:miss|missed|misses)\b/.test(q) && !/\band\b/.test(q);
  const filtered = result.filter((k) => {
    if (missed && result.includes('misses') && (k === 'attempts' || k === 'goals')) return false;
    if (k === 'games' && (result.length > 1 || /\b(?:last|first|past|recent|previous) \d+/.test(q)))
      return false;
    if (
      k === 'minutes' &&
      /\b(?:per 60|at least \d+|minimum \d+|over \d+|min \d+) (minutes|mins)\b/.test(q) &&
      result.length > 1
    )
      return false;
    if (k === 'attempts' && /\b(accuracy|accurate)\b/.test(q) && /\d+ (shots|attempts)/.test(q)) return false;
    if (k === 'goals' && /\b(shooting|goal) (accuracy|percentage)\b/.test(q) && !q.includes(' and '))
      return false;
    return true;
  });
  if (!filtered.length) {
    if (/\b(win|won)\b/.test(q) && /how (many|often)|most (games|matches)|number of/.test(q)) return ['wins'];
    if (/\b(lose|lost)\b/.test(q) && /how (many|often)/.test(q)) return ['losses'];
    if (/\b(score|scored|scoring|shoot|shot)\b/.test(q) && !/\b(score of|final score|match score)\b/.test(q))
      return ['goals'];
  }
  return filtered;
}

type Found<T> = { item: T; start: number; end: number; word: string };
function find<T extends { id: string }>(q: string, items: T[], names: (item: T) => string[]) {
  const matches: Found<T>[] = [];
  const source = ' ' + q + ' ';
  for (const item of items) {
    for (const label of names(item)) {
      const word = words(label);
      if (word.length < 2) continue;
      const start = source.indexOf(' ' + word + ' ');
      if (start >= 0) matches.push({ item, start, end: start + word.length, word });
    }
  }
  matches.sort((a, b) => b.word.length - a.word.length || a.start - b.start);
  const chosen: Found<T>[] = [];
  for (const item of matches) {
    if (
      chosen.some(
        (c) =>
          c.item.id === item.item.id || (c.start < item.end && c.end > item.start && c.word !== item.word),
      )
    )
      continue;
    chosen.push(item);
  }
  return chosen.sort((a, b) => a.start - b.start);
}

export function matchTeams(d: Directory, q: string, active?: Edition) {
  const league = domesticLeague(q);
  // Normalisation splits Jamie-Lee into two words. Mask registered hyphenated
  // names only for club lookup, keeping offsets and any separate LEE intact.
  let teamText = ' ' + q + ' ';
  for (const p of d.players) {
    if (!p.name.includes('-')) continue;
    for (const part of p.name.split(/\s+/)) {
      if (!part.includes('-')) continue;
      const name = ' ' + words(part) + ' ';
      if (teamText.includes(name)) teamText = teamText.replaceAll(name, ' '.repeat(name.length));
    }
  }
  const matches = find(teamText.slice(1, -1), d.teams, (t) => [t.name, ...t.aliases, t.abbreviation]).filter(
    (m) => !league || m.start < league.start || m.end > league.end,
  );
  // Use league context only to resolve overlapping aliases. An explicit
  // "London Pulse" must still work from a Central Pulse page.
  const editionIds = new Set(
    d.editions.filter((e) => e.series === (league?.series ?? active?.series)).map((e) => e.id),
  );
  const local = new Set(d.entries.filter((x) => editionIds.has(x.edition)).map((x) => x.team));
  return matches.filter(
    (m) => local.has(m.item.id) || !matches.some((x) => x.word === m.word && local.has(x.item.id)),
  );
}
export function matchPlayers(players: Player[], q: string) {
  return find(q, players, (p) => {
    const split = p.name.split(/\s+/);
    const short = split.at(-1)!;
    const additional = [split.slice(1).join(' '), short].filter(
      (x) => !['glasgow', 'england', 'wales', 'may', 'june', 'july'].includes(words(x)),
    );
    if (split[0].length >= 4 && !['Court', 'Hope', 'April', 'May', 'June', 'Jordan'].includes(split[0]))
      additional.push(split[0]);
    if (p.name.includes('Fowler'))
      additional.push('Jhaniele Fowler Nembhard', 'Fowler Nembhard', 'Jhaniele Fowler', 'Fowler');
    if (p.name.includes('Aiken')) additional.push('Romelda Aiken', 'Aiken');
    if (p.providerId === 80830 || p.name === 'Shamera Sterling-Humphrey')
      additional.push('Shamera Sterling', 'Sterling');
    return [p.name, ...p.aliases, ...additional];
  });
}
export const positionWords: Record<string, string> = {
  GS: 'Goal shooter',
  GA: 'Goal attack',
  WA: 'Wing attack',
  C: 'Centre',
  WD: 'Wing defence',
  GD: 'Goal defence',
  GK: 'Goal keeper',
};
export function matchPosition(query: string) {
  const q =
    ' ' +
    query
      .replaceAll('defense', 'defence')
      .replace(/cent(?:er|re) pass(?:es)?/g, 'pass')
      .replace(/goalkeeper/g, 'goal keeper') +
    ' ';
  return Object.entries(positionWords).find(([short, long]) =>
    [short.toLowerCase(), long.toLowerCase()].some(
      (w) => q.includes(' ' + w + ' ') || (w.length > 2 && q.includes(' ' + w + 's ')),
    ),
  )?.[0];
}

export function chooseEdition(d: Directory, active: Edition, q: string, teams: Found<Team>[]) {
  const seasons = [...new Set(q.match(/\b(?:19|20)\d{2}\b/g)?.map(Number) ?? [])];
  const now = new Date().getUTCFullYear();
  if (!seasons.length && /\bhcf\b/.test(q) && !/\b(last|next|previous) (season|year)\b/.test(q))
    seasons.push(2027);
  if (!seasons.length && /\b(last (?:year|season)|previous (?:year|season))\b/.test(q))
    seasons.push(active.season - 1);
  if (!seasons.length && /\bnext (season|year)\b/.test(q)) seasons.push(active.season + 1);
  const flag = (abbr: string) => teams.some((t) => t.item.abbreviation === abbr);
  const explicit =
    /(?<!sasha )glasgow|commonwealth|comm games|\bcwg\b|\bgold\b|\bbronze\b|\bsilver medal\b/.test(q)
      ? 'commonwealth-games-netball'
      : /constellation|con cup/.test(q)
        ? 'constellation-cup'
        : (domesticLeague(q)?.series ??
          (/jamaica series/.test(q)
            ? 'australia-jamaica'
            : /south africa series/.test(q)
              ? 'australia-south-africa'
              : undefined));
  const bilateral =
    flag('AUS') && flag('NZL')
      ? 'constellation-cup'
      : flag('AUS') && flag('JAM')
        ? 'australia-jamaica'
        : flag('AUS') && flag('RSA')
          ? 'australia-south-africa'
          : undefined;
  const eligible = (e: Edition) =>
    teams.every((t) => d.entries.some((x) => x.edition === e.id && x.team === t.item.id));
  let series = explicit ?? (eligible(active) ? active.series : bilateral);
  if (!series && teams.length) {
    const candidates = d.editions.filter(
      (e) => eligible(e) && (!seasons.length || seasons.includes(e.season)),
    );
    const stat = /goals|points|assists|stats|intercepts|feeds|gains|scored/.test(q);
    series =
      (stat
        ? candidates.find((e) => d.matches.some((m) => m.edition === e.id && m.caps.PLAYER_BOX_SCORE))
        : undefined
      )?.series ?? candidates[0]?.series;
  }
  if (!series) series = active.series;
  const all =
    /\b(career|all time|ever|all seasons|both seasons|every season|all years|across seasons|by season|each season|season by season|each year|(?:last|previous|past) \d+ (?:seasons?|years?))\b/.test(
      q,
    );
  let options = d.editions.filter((e) => e.series === series).sort((a, b) => b.season - a.season);
  const window = q.match(/\b(?:last|past|previous) (\d+) (?:seasons?|years?)\b/);
  const available = options.map((e) => e.season);
  const unavailable = seasons.filter((n) => !available.includes(n));
  const upcoming = /\b(next|upcoming|future|schedule|fixtures?|when (?:is|are|does|do|will))\b/.test(q);
  if (seasons.length) options = options.filter((e) => seasons.includes(e.season));
  else if (all) {
    options = options.filter((e) => d.matches.some((m) => m.edition === e.id && m.status === 'COMPLETED'));
    if (window) {
      const n = Number(window[1]);
      options = n > options.length ? [] : options.slice(0, n);
    }
  } else {
    const next =
      upcoming &&
      !/this season|this year/.test(q) &&
      options.find((e) => d.matches.some((m) => m.edition === e.id && m.status === 'SCHEDULED'));
    const current = options.find((e) => e.id === active.id);
    // UK fixture and stats seasons can differ. Prefer the completed season
    // for unqualified results questions without overriding an explicit year.
    const played =
      series === UK_SUPER_LEAGUE && !upcoming && !/\b(?:this season|this year)\b/.test(q)
        ? options.find((e) => d.matches.some((m) => m.edition === e.id && m.status === 'COMPLETED'))
        : undefined;
    const chosen =
      next ||
      (current && uk2026(current) ? current : played) ||
      current ||
      options.find((e) => e.season <= now) ||
      options[0];
    options = chosen ? [chosen] : [];
  }
  const archivedDraw =
    options.length === 1 &&
    uk2026(options[0]) &&
    /\b(?:fixtures?|schedule)\b/.test(q) &&
    !/\b(?:upcoming|future|next)\b/.test(q);
  return { options, available, unavailable, upcoming: upcoming && !archivedDraw, all, explicit };
}
