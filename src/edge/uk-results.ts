import { fetchTextWithinLimits } from '../lib/bounded-fetch';
import type { Backend, MatchCache } from './runtime';
import { drawSource, type UKGame } from './super-league';
import { articleBody, applyScores, parseScores, type Score } from './uk-source';

// The URL is fixed by the release. A separate 2027 results roundup, if
// published, must be checked against this format before switching sources.
const source = drawSource;
const key = 'public:v1:nsl:2027:' + new URL(source).pathname.split('/')[3];
const minute = 60_000;
const day = 1440 * minute;
type Bulletin = { checked: number; scores: Score[]; disputed: string[] };
const pair = (s: Score) => s.home + '-' + s.away;
const isMatch = (g: UKGame, s: Score) =>
  g.home === s.home && g.away === s.away && g.round === s.round && g.start.startsWith(s.day + 'T');

// Never let a page insert or move a fixture, a correction silently replace
// a previous score, or a partial source page delete earlier rounds.
function reconcile(draw: UKGame[], previous: Bulletin, rows: Score[], now: number) {
  // Exclude scores that could be a live update during play.
  applyScores(
    draw.map((g) => ({ ...g })),
    rows,
    source,
    now - 90 * minute,
  );
  const scores = new Map(previous.scores.map((s) => [pair(s), s]));
  const disputed = new Set(previous.disputed);
  for (const score of rows) {
    const id = pair(score);
    const old = scores.get(id);
    if (old && (old.hs !== score.hs || old.aws !== score.aws)) {
      scores.delete(id);
      disputed.add(id);
    } else if (!disputed.has(id)) scores.set(id, score);
  }
  return { checked: now, scores: [...scores.values()], disputed: [...disputed] };
}

async function check(store: MatchCache, draw: UKGame[], previous: Bulletin, now: number) {
  let next = { ...previous, checked: now };
  try {
    const init = {
      redirect: 'error' as const,
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 900, '400-599': 0 } },
    };
    const html = await fetchTextWithinLimits({
      url: source,
      label: 'NSL results',
      timeoutMs: 4000,
      maxBytes: 1_000_000,
      init,
    });
    next = reconcile(draw, previous, parseScores(articleBody(html, source, 2027), 2027), now);
  } catch {
    // Save the attempt time even on a 429 or during an outage. The website
    // serves the prior snapshot and the next visitor does not hammer the host.
    console.warn('NSL results unavailable');
  }
  await store.put(key, JSON.stringify(next)).catch(() => console.warn('NSL results cache unavailable'));
}

export async function ukResults(api: Backend, draw: UKGame[], now: number) {
  const store = api.env.PUBLIC_MATCHES;
  const eligible = draw.filter((g) => !g.result && Date.parse(g.start) + 90 * minute < now);
  if (!store || !eligible.length) return draw;
  try {
    const saved = (await store.get<Bulletin>(key, 'json')) ?? { checked: 0, scores: [], disputed: [] };
    // A reviewed file or a changed fixture supersedes all cached messages.
    const scores = saved.scores.filter(
      (s) => eligible.some((g) => isMatch(g, s)) && !saved.disputed.includes(pair(s)),
    );
    const games = applyScores(
      draw.map((g) => ({ ...g })),
      scores,
      source,
      now,
    );
    const age = now - Math.max(...eligible.map((g) => Date.parse(g.start)));
    const interval = age < day ? 15 * minute : 360 * minute;
    if (age < 7 * day && now - saved.checked >= interval)
      api.ctx.waitUntil(check(store, draw, { ...saved, scores }, now));
    return games;
  } catch {
    // A cache failure must not take down other leagues or trigger a burst
    // of uncached requests to the broadcaster.
    console.warn('Ignoring unreadable NSL results');
    return draw;
  }
}
