// Offline check for the reviewed 2026 snapshot. Never distribute partial
// totals by averages, court position or time played. Work in integer counts.
import assert from 'node:assert/strict';
import type { Game, Participant } from '../../src/edge/uk-archive';
import type { Club } from '../../src/edge/super-league';
import type { CalculatedFigure } from '../../src/lib/sport/nsl';

type Row = Game['players'][number];
const index = { singles: 0, singleMisses: 1, twos: 2, rebounds: 6 } as const;
type Count = keyof typeof index;

function get(row: Row, field: CalculatedFigure | 'singleMisses') {
  if (field === 'singleMisses')
    return row[4]?.oneAttempts != null && row[2] != null ? row[4].oneAttempts - row[2] : undefined;
  return field === 'singles' ? row[2] : field === 'rebounds' ? row[3] : row[4]?.[field];
}

function set(row: Row, field: CalculatedFigure, value: number) {
  assert(Number.isSafeInteger(value) && value >= 0, row[0] + ' ' + field);
  const details = (row[4] ??= {});
  if (get(row, field) != null) {
    assert.equal(get(row, field), value, row[0] + ' ' + field);
    return;
  }
  if (field === 'singles') row[2] = value;
  else if (field === 'rebounds') row[3] = value;
  else details[field] = value;
  (details.calculated ??= []).push(field);
}

// Rebuild from reports only, including when the input already contains results.
function removeCalculations(row: Row) {
  const details = row[4];
  if (!details?.calculated) return true;
  for (const key of details.calculated) {
    if (key === 'singles') row[2] = null;
    else if (key === 'rebounds') row[3] = null;
    else delete details[key];
  }
  delete details.calculated;
  if (!Object.keys(details).length) row.pop();
  return row[2] !== null || row[3] !== null || !!row[4];
}

// Each checkpoint is a cumulative number published in a linked article.
// A difference belongs to one match only when every other term is known.
function runningTotals(games: Game[], players: Participant[]) {
  const between = (
    id: string,
    key: 'twos' | 'intercepts' | 'feeds' | 'oneAttempts',
    start: number,
    end: number,
    delta: number,
  ) => {
    const player = players.find(([slug]) => slug === id);
    assert(player?.length === 4, 'Cumulative figures require one club for ' + id);
    const club = player[3][0];
    const matches = games.filter(
      (g) => g.round && g.round >= start && g.round <= end && (g.home === club || g.away === club),
    );
    assert.equal(matches.length, end - start + 1);
    const find = (g: Game) => g.players.find(([slug]) => slug === id);
    const missing = matches.filter((g) => {
      const row = find(g);
      return !row || get(row, key) == null;
    });
    assert(missing.length <= 1);
    const remainder =
      delta -
      matches.reduce((n, g) => {
        const row = find(g);
        return n + (row ? (get(row, key) ?? 0) : 0);
      }, 0);
    if (!missing.length) return assert.equal(remainder, 0);
    let row = find(missing[0]);
    if (!row) {
      assert(remainder > 0);
      row = [id, club, null, null];
      missing[0].players.push(row);
    }
    set(row, key, remainder);
  };
  // World Netball (rounds 2, 3 and 9), Trinidad Guardian (round 4),
  // NSL's halfway review (round 7) and round 5 preview.
  const wallace = 'samantha-wallace-joseph';
  between(wallace, 'twos', 1, 2, 19);
  // Sky Sports' round 3 broadcast at 8:24 gives 63/68 from one point
  // through two rounds. The first report accounts for 34/36.
  between(wallace, 'oneAttempts', 1, 2, 68);
  between(wallace, 'twos', 3, 4, 37 - 19);
  between(wallace, 'twos', 5, 7, 65 - 37);
  between(wallace, 'twos', 8, 9, 83 - 65);
  between('rolene-streutker', 'twos', 1, 3, 31);
  between('jacqueline-newton', 'intercepts', 4, 4, 10 - 8);

  // NSL's 11 March profile counts 52 made goals after two matches.
  // With 38 singles, the only split consistent with the team totals,
  // her round 1 line and her 32 Super Shots after round 4 is 6 then 9.
  const mccall = 'niamh-mccall';
  const singles = games
    .filter((g) => g.round && g.round <= 2)
    .flatMap((g) => g.players.filter((p) => p[0] === mccall).map((p) => p[2]));
  assert.deepEqual(singles, [23, 15]);
  const firstTwo = 52 - singles[0]! - singles[1]!;
  between(mccall, 'twos', 1, 2, firstTwo);
  between(mccall, 'twos', 3, 4, 32 - firstTwo);
  // NSL's 15 April review gives 50 at halfway. Off the Court provides
  // the split for rounds 5 and 6, leaving one unknown in round 7.
  between(mccall, 'twos', 5, 7, 50 - 32);

  // World Netball after rounds 5 and 9, Centre Pass Media after round 6
  // and the league's own halfway figures after round 7.
  between('suzie-liverseidge', 'feeds', 6, 6, 194 - 161);
  between('suzie-liverseidge', 'feeds', 7, 7, 213 - 194);
  between('hannah-joseph', 'feeds', 8, 9, 276 - 210);

  // Sky's round 12 commentary identifies Inger's fifth Super Shot of
  // the season. Her 13 positive match lines use all 13 appearances.
  const inger = 'georgina-fisher';
  const stint = players.find((p) => p[0] === inger)?.[3];
  const scored = games.filter((g) => g.round && g.players.some((p) => p[0] === inger && p[2]));
  assert(stint && stint[0] === 'LMA' && stint.length > 1 && scored.length === stint[1]);
  const after = scored.filter((g) => g.round! > 12);
  assert.deepEqual(
    after.map((g) => g.round),
    [14],
  );
  between(inger, 'twos', 14, 14, stint[4]! - 5);

  // Centre Pass Media's final preview records Fawns on 181 singles and
  // 53 Super Shots after Thunder's only play-off game to that point.
  const id = 'sophie-fawns';
  const season = players.find((p) => p[0] === id)?.[3];
  const semi = games.find((g) => g.final === 'major')?.players.find((p) => p[0] === id);
  assert(season && season[0] === 'AOT' && season.length > 1 && semi);
  assert.equal(season[2]! + semi[2]!, 181);
  set(semi, 'twos', 53 - season[4]!);

  // Off the Court's Grand Final review at 23:07 and 23:45 gives Kelly
  // 16 points. With eight league-recorded singles, she made four twos.
  const kelly = games.find((g) => g.final === 'grand')?.players.find((p) => p[0] === 'sophie-kelly');
  assert(kelly && kelly[1] === 'LPU' && kelly[2] === 8);
  set(kelly, 'twos', (16 - kelly[2]) / 2);
}

function reconcileClub(games: Game[], players: Participant[], team: Club, key: Count) {
  const stat = index[key];
  const matches = games.filter((g) => g.round && (g.home === team || g.away === team));
  assert.equal(matches.length, 14);
  const amounts = new Map(matches.map((g) => [g, (g.home === team ? g.homeStats : g.awayStats)[stat]]));
  const pool = new Map<string, number>();
  const appearances = new Map<string, number>();
  for (const [id, , , ...clubs] of players) {
    const club = clubs.find((t) => t[0] === team);
    if (club?.[1] != null) {
      const [, , ...counts] = club;
      pool.set(id, counts[stat]!);
      appearances.set(id, club[1]);
    }
  }
  const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);
  // All replacements without totals share a single unknown balance.
  // It can absorb a remainder but can never produce a named player.
  const other = '*';
  pool.set(other, sum(amounts.values()) - sum(pool.values()));
  assert(pool.get(other)! >= 0, team + ' ' + key);
  const deduct = (g: Game, id: string, value: number) => {
    amounts.set(g, amounts.get(g)! - value);
    pool.set(id, pool.get(id)! - value);
    assert(amounts.get(g)! >= 0 && pool.get(id)! >= 0, g.report + ' ' + id + ' ' + key);
  };
  for (const g of matches)
    for (const row of g.players) {
      const v = get(row, key);
      if (row[1] === team && v != null) deduct(g, pool.has(row[0]) ? row[0] : other, v);
    }
  const find = (g: Game, id: string) => g.players.find((p) => p[0] === id && p[1] === team);
  const sheets = new Set(
    matches.filter((g) => g.players.filter((p) => p[1] === team && p[4]?.selection).length === 10),
  );
  const hasFigure = (row?: Row) =>
    row && (row[2] || row[3] || Object.values(row[4] ?? {}).some((v) => typeof v === 'number' && v > 0));
  // The report names the four leaders across both teams. An omitted
  // player can tie fourth place. A group of replacements has no such cap.
  const ceiling = new Map(
    matches.map((g) => {
      const leaders = g.players.flatMap((p) => (p[3] == null ? [] : [p[3]])).sort((a, b) => b - a);
      return [g, key === 'rebounds' ? (leaders[3] ?? Infinity) : Infinity] as const;
    }),
  );
  const capacity = (g: Game, id: string): number => {
    const balance = pool.get(id)!;
    const left = amounts.get(g)!;
    if (id === other) return Math.min(balance, left);
    const row = find(g, id);
    if (!balance || !left || (row && get(row, key) != null)) return 0;
    if (sheets.has(g) && !row?.[4]?.selection) return 0;
    if (!hasFigure(row)) {
      // Never infer a non-appearance from absence on a leaderboard. Use
      // only a verified appearance limit and positive match figures. A
      // bench listing alone does not count against the appearance limit.
      const played = matches.filter((m) => hasFigure(find(m, id)));
      const spare = appearances.get(id)! - played.length;
      assert(spare >= 0);
      if (!spare) return 0;
      if (spare === 1 && balance > left + sum(played.map((m) => capacity(m, id)))) return 0;
    }
    return Math.min(left, balance, ceiling.get(g)!);
  };
  const assign = (g: Game, id: string, value: number) => {
    deduct(g, id, value);
    if (id === other) return;
    let row = find(g, id);
    if (!row) {
      row = [id, team, null, null];
      g.players.push(row);
    }
    if (key === 'singleMisses') {
      assert(row[2] != null);
      set(row, 'oneAttempts', row[2] + value);
    } else set(row, key, value);
  };

  // Either there is one candidate, or all candidates must contribute
  // their entire remaining balances. Iterate in both directions.
  let previous;
  do {
    previous = sum(amounts.values());
    for (const [g, needed] of amounts) {
      if (!needed) continue;
      const candidates = [...pool.keys()]
        .map((id) => [id, capacity(g, id)] as const)
        .filter(([, max]) => max > 0);
      const limit = sum(candidates.map(([, max]) => max));
      assert(limit >= needed, g.report + ' ' + key);
      if (limit === needed) for (const [id, max] of candidates) assign(g, id, max);
    }
    for (const [id, needed] of pool) {
      if (!needed) continue;
      const candidates = matches.map((g) => [g, capacity(g, id)] as const).filter(([, max]) => max > 0);
      const limit = sum(candidates.map(([, max]) => max));
      assert(limit >= needed, id + ' ' + key);
      if (limit === needed) for (const [g, max] of candidates) assign(g, id, max);
    }
  } while (sum(amounts.values()) < previous);

  // A scorer may have used up a whole season's makes in one range
  // even when the rest of the team's split is still unknown.
  if (key === 'twos' || key === 'singles') {
    const otherRange = key === 'twos' ? 'singles' : 'twos';
    for (const g of matches)
      for (const row of g.players)
        if (row[1] === team && pool.get(row[0]) === 0 && get(row, otherRange) && get(row, key) == null)
          set(row, key, 0);
  }
}

// A zero is useful only for a confirmed scorer and only if that team's
// entire total for that range is accounted for. A missing player is never
// introduced by a zero. Apply the same check to missed attempts.
function shooting(g: Game, team: Club) {
  const stats = team === g.home ? g.homeStats : g.awayStats;
  const rows = g.players.filter((r) => r[1] === team);
  for (const [key, attempts, other] of [
    ['singles', 'oneAttempts', 'twos'],
    ['twos', 'twoAttempts', 'singles'],
  ] as const) {
    const scored = rows.reduce((n, r) => n + (get(r, key) ?? 0), 0);
    const misses = rows.reduce((n, r) => {
      const taken = get(r, attempts);
      if (taken == null) return n + (key === 'twos' ? (r[4]?.twoMisses ?? 0) : 0);
      const hit = get(r, key);
      assert(hit != null && taken >= hit);
      return n + taken - hit;
    }, 0);
    const made = stats[index[key]],
      missed = stats[index[key] + 1]!;
    assert(made >= scored && missed >= misses, g.report + ' ' + key);
    for (const r of rows) {
      if (made === scored && get(r, other) && get(r, key) == null) set(r, key, 0);
      const hits = get(r, key);
      if (key === 'twos' && hits != null && r[4]?.twoMisses != null) set(r, attempts, hits + r[4].twoMisses);
      else if (hits != null && (hits > 0 || get(r, other)) && missed === misses && get(r, attempts) == null)
        set(r, attempts, hits);
    }
  }
}

export function reconcileUKArchive(source: { players: Participant[]; games: Game[] }) {
  const games = structuredClone(source.games);
  for (const game of games) game.players = game.players.filter(removeCalculations);
  runningTotals(games, source.players);
  const teams = new Set(games.map((g) => g.home));
  for (const team of teams) reconcileClub(games, source.players, team, 'singles');
  // Sky confirmed no misses by Neil through round 2. Once her singles
  // are known, account for both games before reconciling other misses.
  for (const g of games) {
    const neil = g.players.find((p) => p[0] === 'berri-neil');
    if (g.round && g.round <= 2 && neil && neil[2] != null) set(neil, 'oneAttempts', neil[2]);
  }
  // A positive rebound can establish a player's last appearance and
  // rule them out of another game's unallocated Super Shots (and vice versa).
  // Each pass can only fill previously unknown values.
  const count = () =>
    games.reduce((n, g) => n + g.players.reduce((s, p) => s + (p[4]?.calculated?.length ?? 0), 0), 0);
  let previous;
  do {
    previous = count();
    for (const team of teams)
      for (const key of ['singles', 'rebounds', 'twos', 'singleMisses'] as const)
        reconcileClub(games, source.players, team, key);
  } while (count() > previous);
  for (const g of games) for (const t of [g.home, g.away]) shooting(g, t);
  return games;
}
