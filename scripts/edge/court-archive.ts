import { replayCourt } from '../../src/lib/sport/court';
import type { ProviderTimeline, ReportIndex } from '../../src/lib/sport/provider';
import { seasonEstimate, type Game } from './lineup-model';

export type StartingBibs = Record<number, NonNullable<ProviderTimeline['starters']>>;
export function compileCourt(
  pack: ReportIndex,
  reports: Record<number, ProviderTimeline>,
  starts: StartingBibs,
) {
  const games: Game[] = [];
  const excluded: Record<number, string> = {};
  const court: NonNullable<ReportIndex['court']> = {};
  for (const game of pack.games) {
    if (game.status !== 'COMPLETED') continue;
    const t = reports[game.id];
    const result = replayCourt(game, { ...t, starters: t.starters ?? starts[game.id] });
    if (!result.ok) {
      excluded[game.id] = result.reason;
      continue;
    }
    games.push({ game, replay: result.replay });
    court[game.id] = result.replay.players;
  }
  const adjusted =
    pack.series === 'suncorp-super-netball' && pack.games.every((g) => g.status === 'COMPLETED')
      ? seasonEstimate(games)
      : undefined;
  return { court, adjusted, games, excluded };
}
