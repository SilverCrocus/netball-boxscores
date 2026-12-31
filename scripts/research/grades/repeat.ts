import assert from 'node:assert/strict';
import { logFor } from '../impact/profiles';
import { mean } from '../forecasts';
import type { Fixture } from '../sample';
import { atRound } from './before';
import type { Rates } from './prices';
import { singleChange } from './swaps';
import { letters } from './coverage';

function getCases(all: Fixture[], rates: Rates) {
  const cases = [];
  for (const year of [2020, 2021, 2022, 2023, 2024, 2025, 2026]) {
    const { assess, teams, training } = atRound(all, year, 8, rates);
    const ids = new Set(training.map((g) => g.game.id));
    const cutoff = all
      .filter((f) => f.year === year && f.regular && f.game.round === 8)
      .map((f) => f.game.start)
      .sort()[0];
    const later = all.filter((f) => f.year === year && f.regular && f.game.round >= 8 && f.verified);
    assert(later.every((f) => !ids.has(f.game.id) && f.game.start >= cutoff));
    for (const [club, t] of teams)
      for (const [id, u] of t.players) {
        if (u.games < 3 || 2 * u.seconds < t.seconds) continue;
        const { grade, extended, peers, basis, evidence } = assess(club, id);
        const backups = new Set(peers.pairs.map((x) => x.id));
        const stable = new Set(peers.pairs.filter((x) => x.stable).map((x) => x.id));
        const switches = later.flatMap((f) =>
          f.verified!.shifts.flatMap((b, i, shifts) => {
            const change = i ? singleChange(shifts[i - 1], b) : null;
            if (!change?.close || f.game[change.side] !== club) return [];
            const other = change.from === id ? change.to : change.to === id ? change.from : null;
            return other == null ? [] : [other];
          }),
        );
        const logs = logFor(later, club, id);
        assert(logs.length && logs.every((r) => r.clock));
        const both = logs.filter((l) => l.clock!.offClose > 0 && l.clock!.onClose > 0);
        cases.push({
          year,
          club,
          id,
          grade,
          extended,
          basis,
          stableFraction: peers.fraction,
          priorReserves: [...backups],
          stableReserves: [...stable],
          laterSwitches: switches,
          namedSwap: switches.some((v) => backups.has(v)),
          stableSwap: switches.some((v) => stable.has(v)),
          priorGames: t.games,
          priorShare: u.seconds / t.seconds,
          priorSwitchGames: evidence.switches,
          priorCloseOff: evidence.closeSeconds,
          laterGames: logs.length,
          laterPlayed: logs.filter((l) => l.clock!.on).length,
          laterSwitchGames: both.length,
          laterCloseOff: both.reduce((s, l) => s + l.clock!.offClose, 0),
        });
      }
  }
  return cases;
}
export function repeat(all: Fixture[], rates: Rates) {
  const cases = getCases(all, rates);
  function summarize(rows: typeof cases) {
    return {
      n: rows.length,
      namedSwap: rows.filter((r) => r.namedSwap).length,
      stableSwap: rows.filter((r) => r.stableSwap).length,
      any: rows.filter((r) => r.laterSwitchGames > 0).length,
      twice: rows.filter((r) => r.laterSwitchGames >= 2).length,
      noAppearance: rows.filter((r) => !r.laterPlayed).length,
      games: rows.reduce((v, r) => v + r.laterGames, 0),
      comparisons: rows.reduce((v, r) => v + r.laterSwitchGames, 0),
      share: rows.length ? mean(rows.map((r) => r.priorShare)) : null,
    };
  }
  const simple = (r: (typeof cases)[number]) => r.priorSwitchGames >= 2;
  const good = (r: (typeof cases)[number]) => r.grade === 'A' || r.grade === 'B';
  const extended = (r: (typeof cases)[number]) => r.extended === 'A' || r.extended === 'B';
  return {
    extendedAB: summarize(cases.filter(extended)),
    extendedCD: summarize(cases.filter((r) => !extended(r))),
    extendedLetters: letters
      .slice(0, 4)
      .map((grade) => ({ grade, ...summarize(cases.filter((r) => r.extended === grade)) })),
    added: summarize(cases.filter((r) => extended(r) && !good(r))),
    bothSwitches: summarize(cases.filter((r) => simple(r) && !extended(r))),
    cases,
    byGrade: letters
      .slice(0, 4)
      .map((grade) => ({ grade, ...summarize(cases.filter((r) => r.grade === grade)) })),
    earlyAB: summarize(cases.filter(good)),
    earlyCD: summarize(cases.filter((r) => !good(r))),
    twoSwitches: summarize(cases.filter(simple)),
    twoSwitchesCD: summarize(cases.filter((r) => simple(r) && !good(r))),
    fewer: summarize(cases.filter((r) => !simple(r))),
  };
}
