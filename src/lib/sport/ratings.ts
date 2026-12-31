import { calculateTeamPowerSnapshot } from '../rankings/team-power';
import { isResult, type Directory, type Edition } from './data';

export function teamRatings(d: Directory, e: Edition) {
  const matches = d.matches.filter((m) => m.edition === e.id).filter(isResult);
  return calculateTeamPowerSnapshot(
    e.id,
    matches.map((m) => ({
      id: m.id,
      competitionId: e.id,
      competitionSeriesId: e.series,
      competitionKind: e.kind === 'LEAGUE' ? 'LEAGUE' : 'TOURNAMENT',
      scheduledAt: new Date(m.start),
      sourceUpdatedAt: m.updated ? new Date(m.updated) : null,
      neutralVenue: e.kind !== 'LEAGUE',
      homeTeamId: m.home,
      awayTeamId: m.away,
      homeScore: m.hs,
      awayScore: m.aws,
      shootoutWinner:
        m.shootout && m.shootout !== 'pending'
          ? m.shootout.home > m.shootout.away
            ? 'home'
            : 'away'
          : undefined,
    })),
    d.teams,
  ).entries;
}
