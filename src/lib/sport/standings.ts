import { nz2026, uk2026, winnerOf, UK_SUPER_LEAGUE } from './leagues';
import { pointsForResult } from '../edition-rules';
import { isResult, type Directory, type Edition, type Standing } from './data';

export function calculateStandings(d: Directory, edition: Edition): Standing[] {
  const teams = d.entries.filter((x) => x.edition === edition.id);
  const games = d.matches.filter((m) => m.edition === edition.id && !m.final).filter(isResult);
  if (!games.length) return [];
  // The prospective UK draw only has provisional broadcaster scores.
  const uk = uk2026(edition);
  if (edition.series === UK_SUPER_LEAGUE && !uk) return [];
  const nz = nz2026(edition);
  const league = edition.kind === 'LEAGUE';
  const table = teams.map(({ team }) => {
    let wins = 0,
      losses = 0,
      draws = 0,
      gf = 0,
      ga = 0,
      points = 0,
      bonus = 0;
    for (const m of games) {
      if (m.home !== team && m.away !== team) continue;
      const [f, a] = m.home === team ? [m.hs, m.aws] : [m.aws, m.hs];
      gf += f;
      ga += a;
      const winner = winnerOf(m);
      if (winner === team) wins++;
      else if (!winner) draws++;
      else losses++;
      if (nz || uk) {
        if (winner === team) points += 3;
        else if (a > f && (a - f <= 5 || (uk && m.extraTime))) bonus++;
      } else if (!league) {
        if (winner === team) points++;
      } else if (m.shootout && m.shootout !== 'pending') {
        points += m.home === team ? m.shootout.homePoints : m.shootout.awayPoints;
      } else {
        points += pointsForResult('SSN_4_2_0', winner === team ? 'WIN' : winner ? 'LOSS' : 'DRAW');
      }
    }
    return {
      edition: edition.id,
      team,
      played: wins + losses + draws,
      wins,
      losses,
      draws,
      gf,
      ga,
      pct: ga ? (100 * gf) / ga : 0,
      points: points + bonus,
      ...(nz || uk ? { bonus } : {}),
      rank: 0,
    };
  });
  // The 2025 Constellation Cup was level after four Tests. An additional
  // 12–11 decider awarded the Cup to Australia. It is not a fifth Test.
  const decider =
    edition.series === 'constellation-cup' && edition.season === 2025
      ? d.teams.find((t) => t.abbreviation === 'AUS')?.id
      : undefined;
  table.sort(
    (a, b) =>
      b.points - a.points ||
      (decider ? Number(b.team === decider) - Number(a.team === decider) : 0) ||
      b.pct - a.pct ||
      b.gf - a.gf,
  );
  return table.map((row, i) => ({ ...row, rank: i + 1, pct: Number(row.pct.toFixed(1)) }));
}

export function deciderLabel(e: Edition) {
  if (e.series === 'constellation-cup' && e.season === 2025)
    return 'Australia won the 12–11 decider after the four Tests finished 2–2. The decider is separate from the Test totals.';
}

export function champion(d: Directory, e: Edition) {
  if (e.kind === 'SERIES') {
    const games = d.matches.filter((m) => m.edition === e.id);
    if (!games.length || !games.every(isResult)) return;
    const [first, second] = d.standings.filter((row) => row.edition === e.id);
    return first && (first.wins > second?.wins || deciderLabel(e)) ? first.team : undefined;
  }
  const final = d.matches.find(
    (m) => m.edition === e.id && (m.final === 'GRAND' || m.label?.toLowerCase().includes('gold medal')),
  );
  if (final && isResult(final) && final.hs !== final.aws)
    return final.hs > final.aws ? final.home : final.away;
}
