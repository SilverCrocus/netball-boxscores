import type { AnalyticsFact } from '../analytics/types';
import { calculateCentrePassImpact } from '../player-impact';
import { calculateTeamPowerSnapshot } from '../rankings/team-power';
import { isResult, type Directory, type Edition, type Player } from './data';
import { rankRows, type StatRow } from './metrics';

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
    })),
    d.teams,
  ).entries;
}

// Use the same position groups, weights, and shrinkage as existing profiles.
// Last-N windows apply per athlete before calculating the cohort distribution.
export function impactFacts(e: Edition, players: Player[], rows: StatRow[], last?: number) {
  const positions = new Map(players.map((p) => [p.id, p.position]));
  const facts: AnalyticsFact[] = [];
  for (const group of rankRows(rows, 'games', { last }))
    for (const r of group.rows) {
      const position = positions.get(r.id);
      if (!position || !r.player || !r.match.caps.PLAYER_BOX_SCORE) continue;
      const v = r.values;
      facts.push({
        entityType: 'PLAYER',
        entityId: r.id,
        position,
        matchId: r.match.id,
        competitionId: e.id,
        competitionSeriesId: e.series,
        competitionKind: e.kind === 'LEAGUE' ? 'LEAGUE' : 'TOURNAMENT',
        scheduledAt: new Date(r.match.start),
        status: r.match.status,
        resultQuality: r.match.quality,
        isSimulation: false,
        capabilities: { PLAYER_BOX_SCORE: r.match.caps.PLAYER_BOX_SCORE },
        stats: {
          goals: v.goals,
          attempts: v.attempts,
          minutesPlayed: v.minutes,
          goalAssists: v.assists,
          intercepts: v.intercepts,
          deflections: v.deflections,
          rebounds: v.rebounds,
          penalties: v.penalties,
          feeds: v.feeds,
          centrePassReceives: v.receives,
          turnovers: v.turnovers,
          gain: v.gains,
          pickups: v.pickups,
        },
      });
    }
  return facts;
}
export function impactFor(facts: AnalyticsFact[], p: Player) {
  return calculateCentrePassImpact(facts, p.id, p.edition, p.position);
}
