import assert from 'node:assert/strict';
import { earlierGames } from '../forecasts';
import type { Profile } from '../impact/profiles';
import { quality, atScale } from '../impact/quality';
import { previous } from '../impact/trials';
import { rotations } from '../rotations';
import { type Shift, type Fixture, sides } from '../sample';
import { substitutions } from '../substitutions';

export function singleChange(a: Shift, b: Shift) {
  if (a.period !== b.period || b.period > 4) return null;
  const slots = sides.flatMap((side) => a[side].flatMap((p, j) => (p === b[side][j] ? [] : [{ side, j }])));
  if (slots.length !== 1) return null;
  const { side, j } = slots[0];
  const window = a.seconds >= 120 && b.seconds >= 120 && (b.start + 120 <= 600 || b.start - 120 >= 600);
  return { side, j, from: a[side][j], to: b[side][j], window, close: Math.abs(b.lead) <= 5 };
}

// These counts do not affect grades. A same-game swap only compares a
// particular reserve. The full rotation may include several other players.
export function scan(all: Fixture[]) {
  const events = all.flatMap((f) => {
    if (!f.verified || !f.regular || f.year < 2020) return [];
    return f.verified.shifts.flatMap((b, i, shifts) => {
      const hit = i ? singleChange(shifts[i - 1], b) : null;
      return hit
        ? [
            {
              ...hit,
              game: f.game.id,
              year: f.year,
              club: f.game[hit.side],
              period: b.period,
              start: b.start,
            },
          ]
        : [];
    });
  });
  return (p: Profile) => {
    const named = new Set(p.incoming.map((q) => q.id));
    const switches = events.filter(
      (x) =>
        x.year === p.year &&
        x.club === p.club &&
        ((x.from === p.id && named.has(x.to)) || (x.to === p.id && named.has(x.from))),
    );
    const close = switches.filter((x) => x.close),
      clean = close.filter((x) => x.window);
    return {
      switches: switches.length,
      close: close.length,
      closeGames: new Set(close.map((x) => x.game)).size,
      clean: clean.length,
      cleanGames: new Set(clean.map((x) => x.game)).size,
      events: switches,
    };
  };
}

export function compareChanges(all: Fixture[], current: number, seen: number) {
  const { events, summary } = substitutions(all);
  const models = new Map<string, ReturnType<typeof quality>>();
  const byGame = new Map(all.map((f) => [f.game.id, f]));
  const records = events.map((e) => {
    const f = byGame.get(e.id)!,
      { year, game } = f;
    const k = year + '/' + game.round;
    let model = models.get(k);
    if (!model) {
      const start = all
        .filter((d) => d.year === year && d.regular && d.game.round === game.round)
        .map((d) => d.game.start)
        .sort()[0];
      const prior = earlierGames(all, year, game.round, start);
      model = quality(prior, rotations(prior), previous(all, year).prior);
      models.set(k, model);
    }
    const after = model.player(e.club, e.after),
      before = model.player(e.club, e.before);
    const change = (r: number) => atScale(after, r) - atScale(before, r);
    return {
      ...e,
      first: e.difference,
      current: change(current),
      split: change(seen),
      swing: e.following - e.preceding,
    };
  });
  function counts(rows: typeof records, model: 'first' | 'current' | 'split') {
    const decisive = rows.filter((t) => t.swing !== 0 && t[model] !== 0);
    const correct = decisive.filter((t) => t.swing * t[model] > 0).length;
    return {
      cases: rows.length,
      decisive: decisive.length,
      correct,
      games: new Set(decisive.map((t) => t.id)).size,
    };
  }
  function result(rows: typeof records) {
    return { first: counts(rows, 'first'), current: counts(rows, 'current'), split: counts(rows, 'split') };
  }
  const total = result(records);
  assert.equal(total.first.correct, summary.usable.consistent);
  return { records, total, close: result(records.filter((d) => d.close)) };
}
