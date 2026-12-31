// Only these descriptive aggregates are available to search. No historical
// experiments, individual estimates or inferred substitutions are published.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ProviderTimeline, ReportIndex } from '../../src/lib/sport/provider';
import { contextualize, sides } from '../research/sample';
import { compileCourt, type StartingBibs } from './court-archive';

export type ClockSummary = {
  club: number;
  off: number;
  close: number;
  wellAhead: number;
  farBehind: number;
  changes: number;
};
export type SeasonClock = { matches: number[]; players: Record<number, ClockSummary> };

export function publishedClocks(packs: ReportIndex[], starts: StartingBibs) {
  const seasons: Record<number, SeasonClock> = {};
  for (const pack of packs) {
    if (pack.series !== 'suncorp-super-netball' || ![2025, 2026].includes(pack.year)) continue;
    const games = pack.games.filter((g) => g.feed === pack.feeds[0] && !g.final);
    assert(games.length === 56 && games.every((g) => g.status === 'COMPLETED'));
    const timelines: Record<number, ProviderTimeline> = {};
    for (const g of games)
      timelines[g.id] = JSON.parse(readFileSync('public/_reports/m-' + g.id + '.json', 'utf8'));
    const verified = compileCourt({ ...pack, games }, timelines, starts).games;
    const players: Record<number, ClockSummary> = {};
    const records = verified.map((row) => {
      const { game, replay } = row;
      assert.deepEqual(replay.players, pack.court?.[game.id]);
      const shifts = contextualize(row, timelines[game.id]).filter((s) => s.period <= 4);
      for (const s of shifts)
        for (const side of sides)
          for (const id of s[side]) {
            const club = game[side];
            players[id] ??= { club, off: 0, close: 0, wellAhead: 0, farBehind: 0, changes: 0 };
            assert.equal(players[id].club, club, 'A mid-season transfer requires a separate club key');
          }
      return { game, shifts };
    });
    for (const [id, x] of Object.entries(players)) {
      for (const { game, shifts } of records) {
        const side = sides.find((s) => game[s] === x.club);
        if (!side) continue;
        let onClose = 0,
          offClose = 0;
        for (const s of shifts) {
          if (s[side].includes(Number(id))) {
            onClose += s.close;
            continue;
          }
          x.off += s.seconds;
          offClose += s.close;
          for (const state of s.states) {
            const lead = (side === 'home' ? 1 : -1) * state.lead;
            if (lead >= 16) x.wellAhead += state.seconds;
            if (lead <= -16) x.farBehind += state.seconds;
          }
        }
        if (onClose && offClose) x.changes++;
        x.close += offClose;
      }
      assert(x.close + x.wellAhead + x.farBehind <= x.off);
    }
    seasons[pack.year] = { matches: records.map((r) => r.game.id).sort((a, b) => a - b), players };
  }
  return seasons;
}
