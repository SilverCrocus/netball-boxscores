import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { asCsv, stringify } from '../impact/write';
import type { Player } from './cases';
import type { Case, audit } from './audit';
import type { repeat } from './repeat';

const path = '.artifacts/impact-grades/';
export const save = (file: string, contents: string) => writeFileSync(path + file, contents, { mode: 0o600 });
export function exportRow(r: Player) {
  const regular = r.facts.regular;
  const s = r.split;
  return {
    season: r.year,
    player: r.name,
    team: r.team,
    bib: r.role,
    grade: r.grade,
    draftGrade: r.initial,
    originalGroup: r.focus,
    providerID: r.id,
    clubID: r.club,
    appearances: r.games,
    verifiedGames: r.verified,
    usualMinutes: r.minutes,
    seenPlanMinutes: r.seen,
    projectedMinutes: r.inferred,
    unassignedMinutes: r.unassigned,
    stablePairMinutes: r.peer ? r.peer.fraction * r.minutes : null,
    stablePairShare: r.peer?.fraction,
    comparableCloseGames: r.facts.switches,
    closeBenchSeconds: r.facts.closeSeconds,
    offSeconds: r.off,
    onlyOneBibChangedClose: r.swaps.close,
    twoMinuteWindows: r.swaps.clean,
    exactStable: regular ? r.facts.exactStable : null,
    trimmedStable: regular ? r.facts.coreStable : null,
    trimmedRetained: regular ? r.facts.retained : null,
    limits: r.shortfalls.join('|'),
    previousExperimental: regular ? r.current.estimate : null,
    previousLow: regular ? r.current.range?.[0] : null,
    previousHigh: regular ? r.current.range?.[1] : null,
    previousFlags: r.oldFlags.join('|'),
    previousChecks: r.oldPass,
    playerPreservedExperimental: regular ? r.anchor : null,
    revisedExperimental: regular ? s.estimate : null,
    revisedLow: regular ? s.range?.[0] : null,
    revisedHigh: regular ? s.range?.[1] : null,
    revisedPlayer: regular ? s.own : null,
    revisedReserves: regular ? s.bench : null,
    revisedFallback: regular ? s.reference : null,
    resamples: regular ? s.usable : null,
    revisedWithoutHistory: regular ? s.withoutHistory : null,
    revisedDeletionLow: regular ? s.omissions?.[0] : null,
    revisedDeletionHigh: regular ? s.omissions?.[1] : null,
    revisedStrictChecks: r.clear,
    unshrunkAgrees: r.rules.unshrunk,
    stablePortionOnly: r.peer?.portion,
    jointLow: r.joint?.split.joint[0],
    jointHigh: r.joint?.split.joint[1],
    publishedImpact: null,
  };
}
export function writeTables(players: Player[], cases: Case[], mid: ReturnType<typeof repeat>) {
  const lookup = new Map(players.map((p) => [[p.year, p.club, p.id].join('/'), p]));
  const name = (year: number, club: number, id: number) =>
    lookup.get([year, club, id].join('/'))?.name ?? String(id);
  const group = players.filter((p) => p.focus);
  save('30-cases.csv', asCsv(group.map(exportRow)));
  save('all-seasons.csv', asCsv(players.map(exportRow)));
  save(
    'reserve-pairs.csv',
    asCsv(
      players.flatMap((p) =>
        (p.peer?.pairs ?? []).map((q) => ({
          player: p.name,
          season: p.year,
          team: p.team,
          playerID: p.id,
          reserve: name(p.year, p.club, q.id),
          reserveID: q.id,
          grade: p.grade,
          projectedMinutes: q.demand * 60,
          earlierLineups: q.seen * 60,
          full: q.full,
          close: q.close,
          criticalGames: q.leaveOut.join('|'),
          stable: q.stable,
          supportedPortionOnly: q.stable ? q.piece : null,
        })),
      ),
    ),
  );
  save(
    'forecasts.csv',
    asCsv(
      cases.map((t) => ({
        season: t.year,
        round: t.round,
        id: t.id,
        group: t.stage,
        latestInput: t.before,
        home: t.home,
        away: t.away,
        absences: t.people.length,
        regulars: t.people.map((p) => name(t.year, p.club, p.id)).join(' / '),
        listed: !t.unlisted,
        firstAbsence: t.first,
        priorMinutes: t.required * 60,
        seenPlan: t.direct * 60,
        stableBefore: t.pre?.peers.fraction,
        draftGrade: t.pre?.grade,
        gradeBefore: t.pre?.extended,
        actualHomeMargin: t.actual,
        ...t.predicted,
        onlySupported: t.portion,
        playerLessSupportedBench: t.partialBench,
        changeInError: Math.abs(t.predicted.split - t.actual) - Math.abs(t.base - t.actual),
        minuteError: t.pre ? t.minutes[0]?.revised : null,
        spareError: t.pre ? t.minutes[0]?.spare : null,
      })),
    ),
  );
  save(
    'midseason.csv',
    asCsv(
      mid.cases.map((x) => ({
        ...x,
        player: name(x.year, x.club, x.id),
        priorReserves: x.priorReserves.join('|'),
        stableReserves: x.stableReserves.join('|'),
        laterSwitches: x.laterSwitches.join('|'),
      })),
    ),
  );
}

export function render(rows: Player[], v: ReturnType<typeof audit>, clubs: Record<number, string>) {
  const compact = rows.map((r) => ({
    ...r,
    swaps: { ...r.swaps, events: undefined },
    peer: r.peer
      ? {
          ...r.peer,
          pairs: r.peer.pairs.map(({ id, demand, stable, seen }) => ({ id, demand, stable, seen })),
        }
      : null,
  }));
  const payload = stringify({ rows: compact, clubs, validation: v }).replaceAll('<', '\\u003c');
  const template = readFileSync('scripts/research/grades/review.html', 'utf8');
  assert.equal(template.split('__PAYLOAD__').length, 2);
  save(
    'CentrePass-Impact-review.html',
    template.replace('__PAYLOAD__', () => payload),
  );
}
