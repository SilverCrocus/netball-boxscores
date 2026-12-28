import assert from 'node:assert/strict';
import { blankTimes, sumTimes } from '../../src/lib/sport/court';
import { sides, type Checked } from './sample';

export interface Seven {
  ids: number[];
  seconds: number;
  close: number;
  games: Set<number>;
  closeGames: Set<number>;
}
export type Usage = {
  roles: number[];
  seconds: number;
  close: number;
  games: number;
  net: number;
  peak: number;
};
export type Rotation = {
  club: number;
  games: number;
  seconds: number;
  close: number;
  players: Map<number, Usage>;
  lineups: Seven[];
};

export function rotations(training: Checked[]) {
  const clubs = new Map<number, Rotation>();
  for (const match of training) {
    for (const side of sides) {
      const club = match.game[side];
      const team: Rotation = clubs.get(club) ?? {
        club,
        games: 0,
        seconds: 0,
        close: 0,
        players: new Map(),
        lineups: [],
      };
      clubs.set(club, team);
      team.games++;
      const seen = new Set<number>();
      const duration = sumTimes(match.replay.stints.map((s) => s.seconds));
      for (const shift of match.shifts) {
        if (shift.period > 4) continue;
        const { seconds, close } = shift;
        const ids = shift[side];
        assert(ids.length === 7 && new Set(ids).size === 7);
        team.seconds += seconds;
        team.close += close;
        let lineup = team.lineups.find((l) => l.ids.every((p, i) => p === ids[i]));
        if (!lineup) {
          lineup = { ids, seconds: 0, close: 0, games: new Set(), closeGames: new Set() };
          team.lineups.push(lineup);
        }
        lineup.seconds += seconds;
        lineup.close += close;
        lineup.games.add(match.game.id);
        if (close) lineup.closeGames.add(match.game.id);
        for (const [i, id] of ids.entries()) {
          const u = team.players.get(id) ?? {
            seconds: 0,
            roles: blankTimes(),
            net: 0,
            games: 0,
            close: 0,
            peak: 0,
          };
          if (!seen.has(id)) {
            u.games++;
            u.peak = Math.max(u.peak, sumTimes(match.replay.players[id].slice(1)) / duration);
            if (match.netAvailable) {
              const net = match.net.get(id);
              assert(net != null && Number.isFinite(net));
              u.net += net;
            }
            seen.add(id);
          }
          u.seconds += seconds;
          u.close += close;
          u.roles[i] += seconds;
          team.players.set(id, u);
        }
      }
    }
  }
  for (const club of clubs.values()) {
    assert(sumTimes([...club.players.values()].map((p) => p.seconds)) === 7 * club.seconds);
    assert(sumTimes(club.lineups.map((s) => s.seconds)) === club.seconds);
  }
  return clubs;
}

export type Difference = Map<number, number>;
function add(values: Difference, p: number, weight: number) {
  values.set(p, (values.get(p) ?? 0) + weight);
}

export function opening(team: Rotation, starters: number[]) {
  assert(starters.length === 7 && new Set(starters).size === 7);
  const d: Difference = new Map();
  for (const p of starters) add(d, p, 1);
  for (const [p, usage] of team.players) add(d, p, -usage.seconds / team.seconds);
  return d;
}

export function missing(team: Rotation, appeared: Set<number>, minimum: number) {
  return [...team.players]
    .filter(([p, u]) => !appeared.has(p) && u.games >= 3 && u.seconds >= minimum * team.seconds)
    .map(([p]) => p);
}

// A single coherent seven must cover every absence. In the switch sensitivity
// retain all unaffected people, then minimise how many of them change bib.
export function substitutes(
  team: Rotation,
  unavailable: number[],
  switches = false,
  competitive = false,
  cap = false,
) {
  const out = new Set(unavailable);
  const possible = team.lineups.filter(
    (seven) => !seven.ids.some((p) => out.has(p)) && (!competitive || seven.close > 0),
  );
  const weights: Difference = new Map();
  const evidence = new Set<Seven>();
  const requests: { lineup: Seven; option: Seven; incoming: number[]; absent: number[]; fraction: number }[] =
    [];
  const allocated = new Map<Seven, number>();
  const demand: Difference = new Map();
  let required = 0,
    covered = 0;
  for (const lineup of team.lineups) {
    const absent = lineup.ids.filter((p) => out.has(p));
    if (!absent.length) continue;
    required += lineup.seconds * absent.length;
    let best = switches ? 0 : 7 - absent.length;
    let choices: Seven[] = [];
    for (const candidate of possible) {
      if (lineup.ids.some((p) => !out.has(p) && !candidate.ids.includes(p))) continue;
      const same = candidate.ids.filter((p, i) => p === lineup.ids[i]).length;
      if (same < best) continue;
      if (same > best) {
        choices = [];
        best = same;
      }
      choices.push(candidate);
    }
    if (!choices.length) continue;
    const duration = (s: Seven) => (competitive ? s.close : s.seconds);
    const total = sumTimes(choices.map(duration));
    for (const option of choices) {
      const fraction = ((lineup.seconds / team.seconds) * duration(option)) / total;
      const incoming = option.ids.filter((p) => !lineup.ids.includes(p));
      assert(incoming.length === absent.length);
      for (const p of incoming) add(demand, p, fraction);
      requests.push({ lineup, option, incoming, absent, fraction });
    }
  }
  for (const { lineup, option, incoming, absent, fraction } of requests) {
    // In the workload sensitivity each incoming player can reach, at most,
    // their largest observed share of a prior regulation match. Scale a
    // simultaneous replacement together, never split a seven across slots.
    const capacity = (p: number) => {
      const u = team.players.get(p)!;
      return Math.max(0, u.peak - u.seconds / team.seconds) / demand.get(p)!;
    };
    const share = fraction * (cap ? Math.min(1, ...incoming.map(capacity)) : 1);
    if (share < 1e-12) continue;
    evidence.add(option);
    allocated.set(lineup, (allocated.get(lineup) ?? 0) + share);
    for (const p of absent) add(weights, p, share);
    for (const p of incoming) add(weights, p, -share);
    covered += share * team.seconds * absent.length;
  }
  if (Math.abs(covered - required) < 1e-7) covered = required;
  for (const [id, weight] of weights) {
    const u = team.players.get(id)!;
    const proposed = u.seconds / team.seconds - weight;
    assert(proposed >= -1e-9 && proposed <= (cap ? u.peak : 1) + 1e-9, 'Impossible court time');
  }
  assert(Math.abs(sumTimes([...weights.values()])) < 1e-8, 'Replacement changed the number on court');
  const observed = [...evidence];
  const seconds = sumTimes(observed.map((s) => s.seconds));
  const close = sumTimes(observed.map((s) => s.close));
  return {
    weights,
    allocated,
    required,
    covered,
    coverage: required ? covered / required : null,
    seconds,
    close,
    games: new Set(observed.flatMap((s) => [...s.games])).size,
    closeGames: new Set(observed.flatMap((s) => [...s.closeGames])).size,
  };
}

// A provisional overlap check, never a licence to publish a causal rating.
export function supported(cover: ReturnType<typeof substitutes>) {
  return (cover.coverage ?? 0) >= 0.7 && cover.close >= 3600 && cover.closeGames >= 3;
}
