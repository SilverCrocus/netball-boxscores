import { clubs, type Club, type UKGame } from './super-league';

const roundNames = [
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
];
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function identify(name: string) {
  const result = (Object.keys(clubs) as Club[]).find((code) => {
    const [title, , , ...aliases] = clubs[code];
    return [title, ...aliases].some((s) => s.toLowerCase() === name.trim().toLowerCase());
  });
  if (!result) throw new Error('Unrecognised NSL club');
  return result;
}

// The publisher supplies the same list as a small NewsArticle in JSON-LD.
// Ignore scripts, ads and other lists. Never execute or render source markup.
export function articleBody(html: string, url: string, year: number) {
  const opening = '<script type="application/ld+json">';
  const start = html.indexOf(opening);
  const end = html.indexOf('</script>', start + opening.length);
  if (start < 0 || end < 0 || end - start > 128_000) throw new Error('No supported NSL article');
  const item = JSON.parse(html.slice(start + opening.length, end));
  if (
    item?.['@type'] !== 'NewsArticle' ||
    typeof item.articleBody !== 'string' ||
    typeof item.headline !== 'string' ||
    !item.headline.includes(String(year)) ||
    !/Netball Super League/i.test(item.headline) ||
    item.mainEntityOfPage?.url !== new URL(url).pathname
  )
    throw new Error('Unexpected NSL article or year');
  return item.articleBody as string;
}

export function* rows(html: string, year: number) {
  let round = 0;
  for (const [, tag, content] of html.matchAll(/<(h[234]|p|li)>([\s\S]*?)<\/\1>/gi)) {
    if (content.length > 1000) continue;
    const text = content
      .replace(/<[^>]*>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;|&#160;/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[–—]/g, '-')
      .trim();
    const heading = /^round\s+(\w+)$/i.exec(text);
    if (heading) {
      round = Number(heading[1]) || roundNames.indexOf(heading[1].toLowerCase()) + 1;
      if (round < 1 || round > 14) throw new Error('Unexpected NSL round');
      continue;
    }
    if (tag === 'h2' || /^(?:the )?(?:grand final|play-offs|semi-finals|finals|super cup)/i.test(text))
      round = 0;
    if (!round || tag !== 'li') continue;
    const parts = /^(\w+day),? ([a-zA-Z]+) (\d{1,2}): (.+)$/.exec(text);
    if (!parts) continue;
    const [, weekday, month, date, details] = parts;
    const i = months.indexOf(month.slice(0, 3));
    const utc = new Date(Date.UTC(year, i, Number(date)));
    if (i < 0 || utc.getUTCMonth() !== i || days[utc.getUTCDay()] !== weekday)
      throw new Error('NSL date and weekday disagree');
    yield { round, day: utc.toISOString().slice(0, 10), details };
  }
}

export function parseScores(html: string, year: number) {
  const scores = [];
  for (const { round, day, details } of rows(html, year)) {
    const m =
      /^(.+?) (\d{1,3})\s*-\s*(\d{1,3})(?: \((\d+)-(\d+) OT\))? (.+?)(?: \((?:overtime|\d+(?:[.:]\d+)?[ap]m)\))?$/i.exec(
        details,
      );
    if (!m) continue;
    const home = identify(m[1]),
      away = identify(m[6]);
    if (m[4] && Number(m[2]) !== Number(m[3])) throw new Error('Unexpected NSL overtime');
    const hs = Number(m[2]) + Number(m[4] ?? 0);
    const aws = Number(m[3]) + Number(m[5] ?? 0);
    if (!hs || !aws || hs === aws || hs > 200 || aws > 200 || home === away)
      throw new Error('Unresolved NSL result');
    scores.push({ round, day, home, away, hs, aws });
  }
  return scores;
}

export type Score = ReturnType<typeof parseScores>[number];

export function applyScores(games: UKGame[], scores: Score[], source: string, now: number) {
  const seen = new Set<UKGame>();
  for (const row of scores) {
    const g = games.find(
      (x) =>
        x.home === row.home &&
        x.away === row.away &&
        x.round === row.round &&
        x.start.startsWith(row.day + 'T'),
    );
    if (
      !g ||
      Date.parse(g.start) >= now ||
      seen.has(g) ||
      ![row.hs, row.aws].every((v) => Number.isInteger(v) && v > 0 && v <= 200) ||
      row.hs === row.aws ||
      (g.result && (g.result.home !== row.hs || g.result.away !== row.aws))
    )
      throw new Error('Unmatched, future, duplicate or conflicting NSL result');
    seen.add(g);
    g.result ??= { home: row.hs, away: row.aws, source };
  }
  return games;
}
