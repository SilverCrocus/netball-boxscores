import type { ProviderMatch } from '../lib/sport/provider';
import type { Shootout } from '../lib/sport/leagues';

// Netball Australia's 20 October draw. A later named venue always takes
// precedence. Do not transfer a venue to a rescheduled or reversed match.
// https://netball.com.au/sites/netballnation/files/2026-10/2027_SN_Fixture_A4_201026_V3C.pdf
const venues: Record<number, [number, number, string, string]> = {
  132430301: [10216, 807, '2027-04-24', 'Quaycentre'],
  132430704: [10216, 9698, '2027-05-23', 'WIN Entertainment Centre'],
  132430903: [8117, 807, '2027-06-06', 'UniSC Arena'],
};

export function australianVenue(game: ProviderMatch) {
  const slot = venues[game.id];
  return game.feed === 13243 &&
    slot &&
    game.home === slot[0] &&
    game.away === slot[1] &&
    game.start.slice(0, 10) === slot[2] &&
    /^(?:to be confirmed|tbc|tbd)?$/i.test(game.venue.trim())
    ? slot[3]
    : game.venue;
}

// The announced rules do not specify how the supplier encodes the decider.
// Until that contract is known we require reviewed, score-bound evidence.
// https://netball.com.au/news/super-netball-innovates-2027
type Decision = Shootout & { homeId: number; awayId: number; tiedAt: number; source: string };
const reviewed: Record<number, Decision> = {};

export function resolveShootout(game: ProviderMatch, decision = reviewed[game.id]) {
  if (game.feed !== 13243 || game.final) return;
  if (game.status === 'LIVE' && (game.period ?? 0) > 4) return 'pending' as const;
  if (game.status !== 'COMPLETED') return;
  if (game.hs !== game.aws && (game.period ?? 0) <= 4) return;
  if (
    !decision ||
    (game.period ?? 0) > 4 ||
    game.hs == null ||
    game.hs !== game.aws ||
    game.home !== decision.homeId ||
    game.away !== decision.awayId ||
    game.hs !== decision.tiedAt ||
    !decision.source.startsWith('https://') ||
    ![decision.home, decision.away, decision.homePoints, decision.awayPoints].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    decision.home === decision.away
  )
    return 'pending' as const;
  const { home, away, homePoints, awayPoints } = decision;
  return { home, away, homePoints, awayPoints };
}
