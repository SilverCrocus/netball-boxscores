import { sumTimes } from '../../../src/lib/sport/court';
import type { Checked, Fixture } from '../sample';
import { rotations } from '../rotations';
import { comparisons } from './identification';

// Challenge a failure of identification with more permissive inputs. Freeze
// the actual replacement mix and change one assumption at a time. These
// additional games never enter the estimated rates or the backtest.
export function alternatives(records: Fixture[], year: number) {
  const get = (condition: (f: Fixture) => boolean) =>
    records.flatMap((f) => (f.verified && condition(f) ? [f.verified] : []));
  const regular = get((f) => f.year === year && f.regular);
  const wider = regular.map((g) => ({
    ...g,
    shifts: g.shifts.map((s) => ({
      ...s,
      close: sumTimes(s.states.filter((v) => Math.abs(v.lead) <= 10).map((v) => v.seconds)),
    })),
  }));
  const finals = get((f) => f.year === year);
  const past = get((f) => f.year >= year - 2 && f.year <= year && f.regular);
  function support(games: Checked[], close: boolean, stable = false) {
    const check = comparisons(games, rotations(games), close, stable);
    return (club: number, id: number, weights: Map<number, number>) => {
      const c = check.check(club, id, weights, false);
      let on = 0,
        off = 0,
        both = 0,
        played = 0,
        fixtures = 0;
      for (const { game, shifts } of games) {
        const side = game.home === club ? 'home' : game.away === club ? 'away' : null;
        // Historical rows with another club enter the algebra by athlete ID.
        // For displayed clocks only count the current club's games in the single-season checks.
        if (!side || stable) continue;
        let current = 0,
          bench = 0;
        for (const s of shifts)
          if (s.period <= 4) {
            const n = close ? s.close : s.seconds;
            if (s[side].includes(id)) current += n;
            else bench += n;
          }
        if (shifts.some((s) => s.period <= 4 && s[side].includes(id))) played++;
        fixtures++;
        on += current;
        off += bench;
        if (current && bench) both++;
      }
      return {
        identifiable: c.identifiable,
        effectiveMinutes: c.effectiveMinutes,
        timing: stable ? null : { on, off, both, fixtures, played },
        intervals: check.intervals,
      };
    };
  }
  const ten = support(wider, true),
    post = support(finals, true),
    postAll = support(finals, false);
  const three = support(past, true, true),
    threeAll = support(past, false, true);
  return (club: number, id: number, weights: Map<number, number>) => ({
    ten: ten(club, id, weights),
    post: post(club, id, weights),
    postAll: postAll(club, id, weights),
    three: three(club, id, weights),
    threeAll: threeAll(club, id, weights),
  });
}
