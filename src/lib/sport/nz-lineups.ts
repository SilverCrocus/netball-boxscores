import type { ProviderMatch, ProviderTimeline, ProviderData } from './provider';

type ReviewedGame = Pick<ProviderMatch, 'home' | 'away' | 'hs' | 'aws' | 'status'> &
  Partial<Pick<ProviderMatch, 'id' | 'feed'>>;

export type LineupReview = {
  detail: string;
  source: string;
  shortHanded?: { home: boolean; bib: string; q: number; start: number; end: number };
};

// A missing bib normally invalidates a replay. These two dated reports
// confirm short-handed play. Use the actual provider exit and return clocks,
// which differ slightly from the two-minute description in the match reports.
export function reviewedVacancy(game: ReviewedGame, changes: ProviderTimeline['changes']) {
  if (game.feed !== 13022 || game.status !== 'COMPLETED') return;
  const moved = (q: number, at: number, side: number, player: number, from: string, to: string) =>
    changes.some(
      ([period, t, s, p, a, b]) =>
        period === q && t === at && s === side && p === player && a === from && b === to,
    );
  if (
    game.id === 130220201 &&
    game.home === 808 &&
    game.away === 8120 &&
    game.hs === 69 &&
    game.aws === 60 &&
    moved(3, 709, 8120, 80640, 'C', 'S') &&
    moved(3, 709, 8120, 80506, 'WD', 'C') &&
    moved(3, 827, 8120, 80640, 'S', 'C') &&
    moved(3, 827, 8120, 80506, 'C', 'WD')
  ) {
    return {
      side: 8120,
      bib: 'WD',
      q: 3,
      start: 709,
      end: 827,
      review: {
        detail:
          'Stars played with six in Q3. Wing defence was vacant from 11:49 to 13:47 on the match clock.',
        source:
          'https://www.starsnetball.co.nz/premiership/news/latest/steel-bounce-back-with-compelling-win-over-stars.html',
      },
    };
  }
  if (
    game.id === 130220202 &&
    game.home === 809 &&
    game.away === 805 &&
    game.hs === 37 &&
    game.aws === 57 &&
    moved(4, 756, 809, 994943, 'GD', 'S') &&
    moved(4, 888, 809, 994943, 'S', 'GD')
  ) {
    return {
      side: 809,
      bib: 'GD',
      q: 4,
      start: 756,
      end: 888,
      review: {
        detail:
          'Magic played with six in Q4. Goal defence was vacant from 12:36 to 14:48 on the match clock.',
        source:
          'https://anzpremiership.co.nz/premiership/news/latest/mystics-post-first-win-to-retain-hobbiton-cup.html',
      },
    };
  }
}

export function reviewNZLineup(
  game: ProviderMatch,
  report: ProviderTimeline,
  players: ProviderData['matchStats']['playerStats']['player'],
) {
  if (game.feed !== 13022 || game.status !== 'COMPLETED') return;
  const short = reviewedVacancy(game, report.changes);
  if (short) {
    const { side, bib, q, start, end, review } = short;
    report.lineupReview = { ...review, shortHanded: { home: side === game.home, bib, q, start, end } };
  }

  // The last Stars change records de Bruin leaving but omits Walsh entering.
  // Both the final GK and five minutes are in the box score. The league
  // confirms the closing spell. An amended substitution log supersedes this.
  if (
    game.id !== 130220403 ||
    game.home !== 8120 ||
    game.away !== 809 ||
    game.hs !== 56 ||
    game.aws !== 39 ||
    !players.some(
      (p) =>
        p.squadId === 8120 &&
        p.playerId === 80440 &&
        p.currentPositionCode === 'GK' &&
        p.startingPositionCode === '-' &&
        p.minutesPlayed === 5,
    ) ||
    report.changes.some(([, , , id]) => id === 80440) ||
    !report.changes.some(
      ([q, t, s, p, a, b]) => q === 4 && t === 607 && s === 8120 && p === 80057 && a === 'GK' && b === 'S',
    ) ||
    report.changes.some(([q, t, s, , , to]) => q === 4 && t >= 607 && s === 8120 && to === 'GK')
  )
    return;
  report.changes.push([4, 607, 8120, 80440, 'S', 'GK']);
  report.lineupReview = {
    detail:
      'Kate Walsh finished at goal keeper. We inferred her Q4 entry at 10:07 from Leana de Bruin’s exit, the final positions and Walsh’s five recorded minutes.',
    source:
      'https://anzpremiership.co.nz/premiership/news/latest/stars-consolidate-winning-momentum-as-veterans-take-centre-stage.html',
  };
}
