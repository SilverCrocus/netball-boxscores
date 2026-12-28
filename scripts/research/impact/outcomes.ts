import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { bibs } from '../../../src/lib/sport/court';
import { fields } from '../../../src/lib/sport/data';
import type { ProviderMatch, ProviderTimeline } from '../../../src/lib/sport/provider';
import type { StartingBibs } from '../../edge/court-archive';
import { historyDir, type History } from '../history';
import { hash, inspect, type Fixture } from '../sample';
import { competitions, externalDir } from './external';

const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8'));
const index = fields.indexOf('minutes') + 2;

export function loadExternal() {
  const records: Fixture[] = [];
  for (const [year, feed] of competitions) {
    const meta = join(externalDir, 'season-' + year + '.json');
    if (!existsSync(meta))
      throw Error('Complete the independent rotation archive first with npm run impact:rotations.');
    const manifest = read<{ year: number; feed: number; games: ProviderMatch[] }>(meta);
    assert(manifest.year === year && manifest.feed === feed);
    for (const game of manifest.games) {
      if (game.status !== 'COMPLETED') continue;
      assert(game.feed === feed && !game.final);
      const row = read<History>(join(externalDir, 'match-' + game.id + '.json'));
      assert.deepEqual(row.game, game);
      const f = inspect(year, true, row, 'rotations');
      assert.equal(f.reason, row.reason);
      records.push(f);
    }
  }
  assert(new Set(records.map((f) => f.game.id)).size === records.length);
  return records.sort((a, b) => Date.parse(a.game.start) - Date.parse(b.game.start) || a.game.id - b.game.id);
}

export type Participation = { home: Set<number>; away: Set<number>; named: Set<number> };
export type Decision = { usable: Participation; reason: null } | { usable: null; reason: string };
const same = (a: Set<number>, b: Set<number>) => a.size === b.size && [...a].every((id) => b.has(id));

// Certify a weaker fact than a stint. No event, lineup, player statistic or second
// from a rejected replay can enter a fit, even when participation is conclusive.
export function recoverParticipation(g: ProviderMatch, t: ProviderTimeline | null): Decision {
  const fail = (reason: string): Decision => ({ usable: null, reason });
  if (!t || g.status !== 'COMPLETED' || t.periods.length < 4 || t.quarters.length !== t.periods.length)
    return fail('Incomplete periods');
  if (!t.starters || t.starters.length !== 14) return fail('Missing starting seven');
  const club = new Map<number, number>(),
    minutes = new Set<number>(),
    qSeen = new Set<number>(),
    reg = new Set<number>();
  for (const row of t.lines) {
    const [team, p] = row;
    if (p === null) continue;
    const n = row[index];
    if (club.has(p) || ![g.home, g.away].includes(team) || n == null || !Number.isFinite(n) || n < 0)
      return fail('Incomplete minutes');
    club.set(p, team);
    if (n > 0) minutes.add(p);
  }
  for (const [i, q] of t.periods.entries()) {
    const seen = new Set<number>();
    for (const row of q) {
      const [team, p] = row;
      if (p === null) continue;
      const n = row[index];
      if (seen.has(p) || club.get(p) !== team || n == null || !Number.isFinite(n) || n < 0)
        return fail('Unverified quarter minutes');
      seen.add(p);
      if (n > 0) {
        qSeen.add(p);
        if (i < 4) reg.add(p);
      }
    }
  }
  if (!same(minutes, qSeen)) return fail('Quarter and total participation disagree');
  const subs = new Set<number>();
  for (const team of [g.home, g.away]) {
    const starters = t.starters.filter(([id]) => id === team);
    if (starters.length !== 7 || !bibs.every((b) => starters.some((r) => r[2] === b)))
      return fail('Invalid starters');
    for (const [, p] of starters) {
      if (club.get(p) !== team || subs.has(p)) return fail('Invalid starter identity');
      subs.add(p);
    }
    const side = team === g.home ? 1 : 2;
    let final = 0;
    for (const [q, quarter] of t.quarters.entries()) {
      const score = quarter[side];
      const totals = t.periods[q].filter((r) => r[0] === team && r[1] === null);
      if (
        totals.length !== 1 ||
        quarter[0] !== q + 1 ||
        !Number.isSafeInteger(score) ||
        score < 0 ||
        t.shots.filter((s) => s[0] === q + 1 && s[2] === team).reduce((n, s) => n + s[4], 0) !== score ||
        totals[0][4] !== score
      )
        return fail('Score not confirmed');
      final += score;
    }
    if (final !== (side === 1 ? g.hs : g.aws)) return fail('Result not confirmed');
  }
  for (const [q, , team, p, , to] of t.changes) {
    if (club.get(p) !== team) return fail('Substitution identity');
    if (q <= 4 && to !== 'S') subs.add(p);
  }
  if (!same(reg, subs)) return fail('Minutes and substitutions disagree');
  const members = (t: number) => new Set([...reg].filter((p) => club.get(p) === t));
  return {
    usable: { home: members(g.home), away: members(g.away), named: new Set(club.keys()) },
    reason: null,
  };
}

function rejectedTimeline(f: Fixture, bibs: StartingBibs) {
  const id = f.game.id;
  const t =
    f.year < 2025
      ? read<History>(join(historyDir, 'match-' + id + '.json')).timeline
      : read<ProviderTimeline>('public/_reports/m-' + id + '.json');
  if (t && f.year >= 2025) t.starters ??= bibs[id];
  assert.equal(hash([f.game, t]), f.digest);
  return t;
}

// A separate cross-check of a player's full match appearance. A bib switch
// isn't a trip to the bench. Require all four 15s, 60 in total, a starting
// bib and a consistent personal change log, independent of the other 13.
// A failed full replay stays excluded even if this check succeeds.
export function continuousPlayer(t: ProviderTimeline, p: number, club: number) {
  if (t.lengths.length !== 4 || t.lengths.some((n) => n !== 900) || t.periods.length !== 4) return null;
  const start = t.starters?.filter((r) => r[1] === p);
  if (start?.length !== 1 || start[0][0] !== club || !bibs.some((b) => b === start[0][2])) return null;
  for (const [i, rows] of [t.lines, ...t.periods].entries()) {
    const one = rows.filter((r) => r[1] === p);
    if (one.length !== 1 || one[0][0] !== club || one[0][index] !== (i === 0 ? 60 : 15)) return null;
  }
  let bib = start[0][2];
  const changes = t.changes.filter((r) => r[3] === p).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [q, time, team, , from, to] of changes) {
    if (
      team !== club ||
      !Number.isInteger(q) ||
      q < 1 ||
      q > 4 ||
      !Number.isInteger(time) ||
      time < 0 ||
      time > 900 ||
      from !== bib ||
      !bibs.some((b) => b === to)
    )
      return null;
    bib = to;
  }
  return { start: start[0][2], moves: changes.map(([q, s, , , , to]) => [q, s, to]), minutes: 60 };
}

export function fullAppearances(records: Fixture[]) {
  const bibs = read<StartingBibs>('data/results/starting-bibs.json');
  const confirmed = new Map<string, NonNullable<ReturnType<typeof continuousPlayer>>>();
  for (const f of records)
    if (!f.verified && f.regular) {
      const t = rejectedTimeline(f, bibs);
      if (!t) continue;
      for (const [club, id] of t.starters ?? []) {
        const clock = continuousPlayer(t, id, club);
        if (clock) confirmed.set([f.game.id, club, id].join('/'), clock);
      }
    }
  return confirmed;
}

export function rejectedOutcomes(records: Fixture[]) {
  const bibs = read<StartingBibs>('data/results/starting-bibs.json');
  const out = new Map<number, Decision>();
  for (const f of records)
    if (!f.verified) {
      const id = f.game.id;
      const t = rejectedTimeline(f, bibs);
      out.set(id, recoverParticipation(f.game, t));
    }
  return out;
}
