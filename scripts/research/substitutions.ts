import assert from 'node:assert/strict';
import { bibs, type Bib } from '../../src/lib/sport/court';
import { earlierGames, mean } from './forecasts';
import { fitPlayers } from './fit';
import { sides, type Fixture, type Shift } from './sample';

export function leadAt(shift: Shift, seconds: number) {
  assert(seconds >= 0 && seconds <= shift.seconds);
  let time = 0;
  for (const state of shift.states) {
    time += state.seconds;
    if (time > seconds) return state.lead;
  }
  return shift.lead + shift.homePoints - shift.awayPoints;
}

// Unlike a team forecast, this is a descriptive before/after comparison of
// two equal windows. Holding 13 positions fixed does not randomise a switch.
type Change = {
  year: number;
  id: number;
  period: number;
  clock: number;
  lead: number;
  club: number;
  bib: Bib;
  before: number;
  after: number;
  close: boolean;
  difference: number;
  preceding: number;
  following: number;
};
export function substitutions(records: Fixture[]) {
  const events: Change[] = [];
  const fits = new Map<string, ReturnType<typeof fitPlayers>>();
  let single = 0,
    sufficient = 0,
    sameWindow = 0;
  for (const row of records) {
    const { year, regular, game, verified } = row;
    if (!regular || year < 2023 || game.round < 5 || !verified) continue;
    const key = year + '-' + game.round;
    let model = fits.get(key);
    if (!model) {
      const first = records
        .filter((x) => x.year === year && x.regular && x.game.round === game.round)
        .map((x) => x.game.start)
        .sort()[0];
      model = fitPlayers(earlierGames(records, year, game.round, first));
      fits.set(key, model);
    }
    for (let i = 1; i < verified.shifts.length; i++) {
      const a = verified.shifts[i - 1],
        b = verified.shifts[i];
      if (a.period !== b.period || b.period > 4) continue;
      const slots = sides.flatMap((side) =>
        bibs.flatMap((bib, j) => (a[side][j] !== b[side][j] ? [{ side, bib, j }] : [])),
      );
      if (slots.length !== 1) continue;
      single++;
      const seconds = 120;
      if (a.seconds < seconds || b.seconds < seconds) continue;
      sufficient++;
      if (b.start - seconds < 600 && b.start + seconds > 600) continue;
      sameWindow++;
      const { side, bib, j } = slots[0];
      const before = a[side][j],
        after = b[side][j],
        club = game[side];
      const team = model.teams.get(club)!;
      if (!team.players.has(before) || !team.players.has(after)) continue;
      const diff = model.change(
        team,
        new Map([
          [before, -1],
          [after, 1],
        ]),
      ).net;
      const sign = side === 'home' ? 1 : -1;
      const preceding = sign * (b.lead - leadAt(a, a.seconds - seconds));
      const following = sign * (leadAt(b, seconds) - b.lead);
      events.push({
        year,
        id: game.id,
        period: b.period,
        clock: b.start,
        lead: b.lead * sign,
        club,
        bib,
        before,
        after,
        close: Math.abs(b.lead) <= 5,
        difference: diff,
        preceding,
        following,
      });
    }
  }
  const summarize = (items: typeof events) => {
    const decisive = items.filter((e) => e.difference !== 0 && e.preceding !== e.following);
    const agreeing = decisive.filter((e) => Math.sign(e.difference) === Math.sign(e.following - e.preceding));
    return {
      total: items.length,
      fixtures: new Set(items.map((x) => x.id)).size,
      changed: decisive.length,
      consistent: agreeing.length,
      agreement: decisive.length ? agreeing.length / decisive.length : null,
      meanPoints: items.length
        ? mean(items.map((e) => Math.sign(e.difference) * (e.following - e.preceding)))
        : null,
    };
  };
  return {
    events,
    summary: {
      single,
      sufficient,
      sameWindow,
      usable: summarize(events),
      close: summarize(events.filter((x) => x.close)),
    },
  };
}
