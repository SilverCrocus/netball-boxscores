import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { attachReports, publications, reportLines } from '../../src/edge/reports';
import { bibs, blankTimes, primaryBib, sumTimes } from '../../src/lib/sport/court';
import { buildRows } from '../../src/lib/sport/metrics';
import { performanceBoard } from '../../src/lib/sport/performance';
import { rotations, substitutes, supported } from './rotations';
import { type Fixture } from './sample';

export function seasonAudit(records: Fixture[]) {
  return [...new Set(records.map((f) => f.year))].map((year) => {
    const games = records.filter((x) => x.year === year);
    const passed = games.filter((x) => x.verified);
    const stints = passed.flatMap((x) => x.verified!.shifts);
    const failures = games.filter((x) => !x.verified).map((x) => x.reason);
    return {
      year,
      games: games.length,
      regulationScores: games.filter((f) => f.margin != null).length,
      verified: passed.length,
      regular: passed.filter((x) => x.regular).length,
      finals: passed.filter((x) => !x.regular).length,
      shifts: stints.length,
      midPeriod: stints.filter((s) => s.start > 0 && s.period <= 4).length,
      extraTime: passed.filter((x) => x.periods.length > 4).length,
      unusualClocks: passed.filter((x) => x.periods.slice(0, 4).some((t) => Math.abs(t - 900) > 30)).length,
      netPoints: passed.filter((x) => x.verified!.netAvailable).length,
      minutes: failures.filter((x) => x === 'minutes').length,
      shooter: failures.filter((x) => x === 'shooter').length,
      lineup: failures.filter((x) => x === 'lineup').length,
      other: failures.filter((x) => !['minutes', 'shooter', 'lineup'].includes(x!)).length,
    };
  });
}

function published() {
  const pack = publications.find((x) => x.feeds[0] === 12949)!;
  const d = attachReports({ editions: [], teams: [], entries: [], players: [], matches: [], standings: [] }, [
    { ...pack, linked: false },
  ]);
  const edition = d.editions[0];
  const source = JSON.parse(readFileSync('public/_reports/s-12949.json', 'utf8'));
  const rows = buildRows(d, [edition.id], reportLines(d, edition, source), 'player');
  const board = performanceBoard(d.players, rows);
  const people = new Map(
    d.players.map((p) => [p.providerId!, { name: p.name, score: board.get(p.id)?.performance ?? null }]),
  );
  return people;
}

// Descriptive only. The full-season support audit can use finals, but is
// never called by an earlier-round forecast. Raw clocks include overtime.
// Candidate lineups and caps use only regulation, even on a finals day.
export function availability(records: Fixture[]) {
  const publicPlayers = published();
  const items = [];
  for (const year of [2021, 2022, 2023, 2024, 2025, 2026]) {
    const season = records.filter((f) => f.year === year);
    const games = season.flatMap((f) => (f.verified ? [f.verified] : []));
    const groups = rotations(games);
    for (const [club, team] of groups)
      for (const [id, u] of team.players) {
        if (year !== 2026 && id !== 1019205) continue;
        const involved = games.filter((x) => x.game.home === club || x.game.away === club);
        const roles = blankTimes();
        let off = 0,
          closeOff = 0,
          wellAhead = 0,
          closeMatches = 0,
          played = 0,
          missing = 0;
        for (const m of involved) {
          const side = m.game.home === club ? 'home' : 'away';
          const sign = side === 'home' ? 1 : -1;
          const priorClose = closeOff;
          let seconds = 0;
          for (const s of m.shifts) {
            const i = s[side].indexOf(id);
            if (i >= 0) {
              roles[i] += s.seconds;
              seconds += s.seconds;
              continue;
            }
            off += s.seconds;
            closeOff += s.close;
            for (const v of s.states) if (sign * v.lead >= 16) wellAhead += v.seconds;
          }
          if (seconds) played++;
          else missing++;
          if (closeOff > priorClose) closeMatches++;
        }
        const exact = substitutes(team, [id]);
        const flexible = substitutes(team, [id], true);
        const limited = substitutes(team, [id], true, false, true);
        const name = publicPlayers.get(id)?.name ?? String(id);
        const label = (p: number) => publicPlayers.get(p)?.name ?? String(p);
        const options = [...limited.weights]
          .filter(([, w]) => w < 0)
          .sort((a, b) => a[1] - b[1])
          .map(([p, w]) => ({ id: p, name: label(p), minutes: -60 * w }));
        const regular = u.seconds >= team.seconds * 0.5 && u.games >= 3;
        const direct = supported(limited);
        const base = {
          year,
          club,
          id,
          name,
          performance: year === 2026 ? (publicPlayers.get(id)?.score ?? null) : null,
          position: primaryBib(roles),
          scheduled: season.filter((x) => x.game.home === club || x.game.away === club).length,
          games: involved.length,
          played,
          missing,
          on: sumTimes(roles),
          off,
          closeOff,
          closeMatches,
          wellAhead,
          ...Object.fromEntries(bibs.map((bib, i) => [bib, roles[i]])),
          regulation: u.seconds,
          clubRegulation: team.seconds,
          regular,
          exact: exact.coverage,
          flexible: flexible.coverage,
          capped: limited.coverage,
          eligibleClose: limited.close,
          eligibleGames: limited.closeGames,
          direct,
          options,
        };
        assert(base.on + off === sumTimes(involved.flatMap((x) => x.shifts.map((s) => s.seconds))));
        items.push(base);
      }
  }
  return items.sort((a, b) => a.year - b.year || a.id - b.id);
}
