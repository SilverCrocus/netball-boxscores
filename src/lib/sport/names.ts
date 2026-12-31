import { editDistance } from '../stat-query/normalize';
import { isMetricWord, type matchPlayers, type matchTeams, words } from './language';
import type { Player } from './data';

const grammar = new Set(
  (
    'rating ratings impact centrepass centerpass cp adjusted raw plus minus rapm apm defensive offensive tournament meet face beat beats beaten winner winners opponent finalists defeat defeated semi medals silver bronze gold defend roster listed position wearing draw qualify qualified spot league won conceded allowed concede rival minute hour came end finish finished versus were played who knocked out over coaches opponents person club a an the my your his her their she he they you i some with without by to or for on each across at after before above under against and in between from during vs v versus while as of is was are were will do did does can could would should which if than ' +
    'who whose what how many much often most least more less fewer fewest best better highest higher biggest longest shortest first last latest lowest win winning lost lose losing every any no all ever per total top bottom play played got get had have has find me give show see tell list look up compare compared comparison made make take took hit did put score scored scoring average averaged avg ' +
    'player players team teams squad squads club clubs shooters shooter opponents tbc match matches game games played season this next year years ssn stats statistics stat line record records career finals final grand competition round test regular quarter qtr extra time half numbers season summary breakdown individual performance appearances court overall anytime accurate defender defenders attack attacking keeper keepers midcourt wing goal shooters goalers centre center defence defense set clock season series when still last across only during home away netball basketball'
  ).split(' '),
);
function unknown(s: string) {
  return /^[a-z]{2,}$/.test(s) && !grammar.has(s) && !isMetricWord(s);
}
const action =
  /^(?:shoot|score|play|assist|contribut|convert|recor|averag|manag|total|conced|defend|perform|deliver|finish|attempt|collect|commit|put|rebound|start|turn|pass|gain|grab|winn|appear|rank|tall|lead|throw|compa|earn|net|receiv|register|post|equal|steal|stand|dominat|help|struggl|rack|provide|need|take|get|have|host|wear|run|drain|drop|sink|outscor)/;

type People = ReturnType<typeof matchPlayers>;
type Teams = ReturnType<typeof matchTeams>;

// Guard against treating a partial name (eg a known surname with the wrong
// given name) or a missed lookup as a request for an unrelated leaderboard.
// Resolve the original phrase for suggestions. Never substitute a fuzzy match.
export function unresolvedName(q: string, people: People, clubs: Teams): string | undefined {
  const covered = [...people, ...clubs];
  const competition =
    /\b(?:suncorp super netball|suncorp|super netball|commonwealth games netball|commonwealth games|glasgow|constellation cup|con cup|aus v jamaica|ssn|cwg|glasgow 2026|australia v south africa)\b/g;
  const text = Array.from(q);
  for (const x of covered) for (let i = x.start; i < x.end; i++) text[i] = ' ';
  const masked = text.join('').replace(competition, (m) => ' '.repeat(m.length));
  for (const p of people) {
    if (p.word.includes(' ')) continue;
    const tokenBefore = /([a-z]+) $/.exec(masked.slice(0, p.start))?.[1];
    const tokenAfter = /^ ([a-z]+)/.exec(masked.slice(p.end))?.[1];
    const isFirst = words(p.item.name).split(' ')[0] === p.word;
    if (!isFirst && tokenBefore && unknown(tokenBefore) && !action.test(tokenBefore))
      return tokenBefore + ' ' + p.word;
    if (isFirst && tokenAfter && unknown(tokenAfter) && !action.test(tokenAfter))
      return p.word + ' ' + tokenAfter;
  }
  const t = masked.replace(/\s+/g, ' ').trim();
  const suspect = (word: string) => unknown(word) && !action.test(word);
  for (const m of t.matchAll(
    /\b(?:did|does|has|had|is|was|for|against|by|vs|versus|from|compare|and|or|than|with|show me|tell me about) ([a-z]+)(?: ([a-z]+))?/g,
  )) {
    if (suspect(m[1]) && m[2] && suspect(m[2])) return m[1] + ' ' + m[2];
    if (suspect(m[1]) && /\b(?:vs|compare|or|against|than|versus)\b/.test(m[0]) && people.length) return m[1];
  }
  if (!people.length && !clubs.length) {
    const [first, second, third] = t.split(' ');
    if (
      suspect(first) &&
      second &&
      suspect(second) &&
      third &&
      (isMetricWord(third) || /stats?|statistics|career|shooting|score|last/.test(third))
    )
      return first + ' ' + second;
    if (
      suspect(first) &&
      second &&
      /^(?:stats?|statistics|career|goals|points|assists|intercepts|impact|performance|centrepass|centerpass|cp|adjusted|plus)$/.test(
        second,
      )
    )
      return first;
  }
}

export function closestPlayers(search: string, players: Player[]) {
  if (search.length < 4 || search.length > 45) return [];
  const threshold = Math.min(3, Math.max(1, Math.floor(search.length / 4)));
  const choices = [...new Set(players.map((p) => p.name))].map((name) => {
    const normalized = words(name);
    const tokens = search.includes(' ') ? [normalized] : normalized.split(' ');
    const score = Math.min(
      ...tokens
        .filter((t) => Math.abs(t.length - search.length) <= threshold)
        .map((t) => editDistance(t, search)),
    );
    return { name, score };
  });
  return choices
    .filter((c) => c.score <= threshold)
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
    .slice(0, 4)
    .map((c) => c.name);
}
