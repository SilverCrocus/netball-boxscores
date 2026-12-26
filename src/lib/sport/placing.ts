import { editionTitle, involves, isResult, type Directory, type Edition, type Fixture } from './data';
import type { GameAnswer, Help } from './questions';

const places = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
  'eleventh',
  'twelfth',
];
const ordinal = (n: number) => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');

export function finishPlace(q: string) {
  const token = q.match(
    /\b(?:finished|finish|placed|came|place|took|ended up|was|in) (?:in )?(?:the )?([a-z]+|\d{1,2}(?:st|nd|rd|th)?)\b(?= (?:place|position|on the ladder|on the table|in the league|in (?:the )?standings|in (?:the )?table|at|in|for|in pool|last year|this season|20\d\d)|$)/,
  )?.[1];
  if (token === 'bottom' || token === 'last') return 'last';
  if (!token || /^\d+$/.test(token)) return;
  const place = places.indexOf(token) + 1 || Number.parseInt(token, 10);
  return place > 0 && place <= 12 ? place : undefined;
}

// Use the final and classification matches for tournament places. Pool ranks
// alone cannot determine finishing order in the knockout stage.
export function placement(
  d: Directory,
  e: Edition,
  q: string,
  teams: string[],
  games: Fixture[],
): GameAnswer | Help | undefined {
  if (e.kind !== 'TOURNAMENT' || /\b(?:pool|ladder|standings|table)\b/.test(q)) return;
  const count = d.entries.filter((x) => x.edition === e.id).length;
  const wanted =
    /\bsilver(?: medal)?\b/.test(q) &&
    !q.includes('silver ferns') &&
    /\b(?:won|got|took|awarded|medal)\b/.test(q)
      ? 2
      : finishPlace(q);
  const rank = wanted === 'last' ? count : wanted;
  const askingPlace =
    teams.length === 1 &&
    /\b(?:where did .+ (?:finish|place)|what (?:place|position) did .+ (?:finish|come)|how did .+ (?:do|go))\b/.test(
      q,
    );
  if (
    !askingPlace &&
    (!rank || teams.length || !/\b(?:who|which (?:country|team|side|nation)|placed|finished|place)\b/.test(q))
  )
    return;
  const name = (id: string) => d.teams.find((t) => t.id === id)?.name ?? 'TBC';
  for (const m of games.filter(isResult)) {
    const first =
      m.phase === 'MEDAL_MATCHES'
        ? /gold/i.test(m.label ?? '')
          ? 1
          : /bronze/i.test(m.label ?? '')
            ? 3
            : undefined
        : m.phase === 'CLASSIFICATION'
          ? Number(m.label?.match(/(\d+)(?:st|nd|rd|th) v \d+/i)?.[1])
          : undefined;
    if (!first || m.hs === m.aws || (askingPlace && !involves(m, teams[0]))) continue;
    const pair = m.hs > m.aws ? [m.home, m.away] : [m.away, m.home];
    const index = askingPlace ? pair.indexOf(teams[0]) : rank! - first;
    if (index !== 0 && index !== 1) continue;
    const club = pair[index],
      position = first + index;
    return {
      type: 'games',
      editionIds: [e.id],
      scope: editionTitle(e),
      title: name(club) + ' finished ' + ordinal(position),
      subtitle: name(m.home) + ' ' + m.hs + '–' + m.aws + ' ' + name(m.away),
      club,
      matchIds: [m.id],
    };
  }
  return {
    type: 'help',
    code: 'coverage',
    title: 'That placing is unavailable',
    message: 'A completed medal or classification match is required.',
    options: ['Pool A standings', 'Who won gold at Glasgow?'],
  };
}
