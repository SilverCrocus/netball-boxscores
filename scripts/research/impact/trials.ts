import assert from 'node:assert/strict';
import { blankTimes, sumTimes, type CourtGame } from '../../../src/lib/sport/court';
import { pairedRange } from '../evaluate';
import { clubsOnly, fitPlayers } from '../fit';
import { earlierGames, mean } from '../forecasts';
import { missing, rotations, type Rotation } from '../rotations';
import { sides, type Checked, type Fixture, type Side } from '../sample';
import { cover, type Plan } from './cover';
import { atScale, contributions, pastSeasons, quality, type Terms } from './quality';
import { type Decision } from './outcomes';

export const variants = [
  'revised',
  'clubs',
  'player',
  'events',
  'observed',
  'original',
  'oldPlayer',
  'usualShare',
] as const;
export type Variant = (typeof variants)[number];
type Predictions = Record<Variant, Terms>;
type Scores = Record<Variant, number>;
const zeros = <T>(fn: (k: Variant) => T) =>
  Object.fromEntries(variants.map((k) => [k, fn(k)])) as Record<Variant, T>;
type Pool = 'development' | 'recent' | 'extra' | 'recovered' | 'external';
export type Trial = {
  year: number;
  round: number;
  id: number;
  stage: Pool;
  home: number;
  away: number;
  before: string;
  people: { club: number; id: number }[];
  unlisted: boolean;
  first: boolean;
  required: number;
  direct: number;
  inferred: number;
  reference: number;
  unpriced: number;
  plans: { club: number; weights: [number, number][]; unknown: number[]; earlier: [number, number][] }[];
  actual: number;
  base: number;
  values: Predictions;
  minutes: ReturnType<typeof minuteErrors>[];
  masked?: ReturnType<typeof minuteErrors> & { share: number; roster: number; unknown: number };
};

// Artificial scarcity test. Remove all earlier spells without this player,
// including any teammate observed only in those spells. No full-game totals,
// unused team sheet entries or original workload peaks may survive the mask.
export function mask(games: Checked[], club: number, person: number) {
  const shadow: Checked[] = [];
  for (const row of games) {
    const side = sides.find((s) => row.game[s] === club);
    if (!side) continue;
    const shifts = row.shifts.filter((s) => s.period <= 4 && s[side].includes(person));
    if (!shifts.length) continue;
    const players: CourtGame = {};
    for (const s of shifts)
      for (const position of sides)
        for (const [i, p] of s[position].entries()) {
          const entry = players[p] ?? (players[p] = [0, ...blankTimes()]);
          entry[i + 1] += s.seconds;
        }
    shadow.push({
      game: row.game,
      shifts,
      replay: { players, stints: shifts },
      net: new Map(),
      named: new Set(),
      netAvailable: false,
    });
  }
  const t = rotations(shadow).get(club)!;
  assert(t.players.get(person)!.seconds === t.seconds);
  return t;
}

export function previous(records: Fixture[], year: number, score = true) {
  return pastSeasons(
    [year - 1, year - 2].map((y) =>
      records.flatMap((f) => (f.year === y && f.regular && f.verified ? [f.verified] : [])),
    ),
    score,
  );
}

// A competing forecast gets the same missing IDs, and spreads the additional
// minutes across the remaining players in proportion to available court time.
export function minuteErrors(team: Rotation, out: number[], plan: Plan, side: Side, target: Checked) {
  const d = sumTimes(target.replay.stints.map((s) => s.seconds));
  const actual = new Map<number, number>();
  for (const s of target.replay.stints)
    for (const p of s[side]) actual.set(p, (actual.get(p) ?? 0) + s.seconds / d);
  return minuteErrorsFromShares(team, out, plan, actual);
}
export function minuteErrorsFromShares(
  team: Rotation,
  out: number[],
  plan: Plan,
  actual: Map<number, number>,
) {
  assert(Math.abs(sumTimes([...actual.values()]) - 7) < 1e-8 && out.every((p) => !actual.get(p)));
  const prior = new Map<number, number>(),
    generic = new Map<number, number>();
  for (const [p, u] of team.players) prior.set(p, u.seconds / team.seconds);
  const spare = sumTimes([...prior].map(([p, v]) => (out.includes(p) ? 0 : 1 - v)));
  for (const [p, v] of prior)
    generic.set(p, out.includes(p) ? v : -(1 - v) * Math.min(1, plan.required / (spare || 1)));
  const distance = (weights: Map<number, number>, anonymous = 0) => {
    let sum = anonymous;
    for (const id of new Set([...prior.keys(), ...actual.keys()]))
      sum += Math.abs((prior.get(id) ?? 0) - (weights.get(id) ?? 0) - (actual.get(id) ?? 0));
    return sum * 30;
  };
  const allocate = (weights: Map<number, number>) => {
    const moves = new Map(weights);
    let unplaced = 0;
    for (const p of out) {
      unplaced += prior.get(p)! - (moves.get(p) ?? 0);
      moves.set(p, prior.get(p)!);
    }
    return distance(moves, Math.max(0, unplaced));
  };
  const overlap = (counts: Map<number, number>) =>
    sumTimes(
      [...counts]
        .filter(([, w]) => w < 0)
        .map(([id, w]) => Math.min(-w, Math.max(0, (actual.get(id) ?? 0) - (prior.get(id) ?? 0)))),
    ) * 60;
  // Attach realised minutes only after both plans have been constructed.
  // Actual minutes are for auditing errors and never determine the forecast.
  const perPlayer = [...new Set([...prior.keys(), ...actual.keys()])].map((p) => {
    const start = prior.get(p) ?? 0;
    const expected = (changes: Map<number, number>) => (out.includes(p) ? 0 : start - (changes.get(p) ?? 0));
    return {
      id: p,
      prior: start,
      spare: expected(generic),
      original: expected(plan.direct.weights),
      revised: expected(plan.weights),
      actual: actual.get(p) ?? 0,
    };
  });
  return {
    club: team.club,
    perPlayer,
    usual: distance(new Map()),
    spare: allocate(generic),
    original: allocate(plan.direct.weights),
    revised: allocate(plan.weights),
    transferred: 60 * (plan.observed + plan.additional),
    matched: overlap(plan.weights),
    previouslyMatched: overlap(plan.direct.weights),
  };
}

export function trials(records: Fixture[], recovery: Map<number, Decision>, external = false) {
  const data: Trial[] = [],
    seen = new Set<string>();
  for (const year of [...new Set(records.map((f) => f.year))].filter((y) => y >= 2020).sort()) {
    const past = previous(records, year, !external);
    const games = records.filter((f) => f.year === year);
    const rounds = [
      ...new Set(
        games
          .filter(
            (f) => f.regular && (f.game.round >= 5 || (!external && year >= 2023 && f.game.round === 4)),
          )
          .map((f) => f.game.round),
      ),
    ].sort((a, b) => a - b);
    if (!external && year >= 2023) rounds.push(15);
    for (const round of rounds) {
      const finals = !external && round === 15;
      const reserve = !external && (round === 4 || finals);
      const group = games.filter((f) => (finals ? !f.regular : f.regular && f.game.round === round));
      const kickoff = group.map((f) => f.game.start).sort()[0];
      const training = earlierGames(games, year, round, kickoff);
      const before = training
        .map((t) => t.game.start)
        .sort()
        .at(-1);
      assert(before && Date.parse(before) + 3 * 3600000 < Date.parse(kickoff));
      const teams = rotations(training);
      const priorFit = external ? null : fitPlayers(training);
      const model = external ? null : quality(training, teams, past.prior);
      const club = external ? null : clubsOnly(training, 10);
      for (const f of group) {
        const { home, away, id } = f.game;
        const checked = f.verified;
        const recovered = recovery.get(id)?.usable;
        if (!checked && !recovered) continue;
        if (!checked && (reserve || year < 2023 || external)) continue;
        if (!teams.has(home) || !teams.has(away)) {
          assert(external, 'Missing SSN club history');
          continue;
        }
        assert(f.margin != null);
        const stage: Pool = external
          ? 'external'
          : !checked
            ? 'recovered'
            : reserve
              ? 'extra'
              : year <= 2022
                ? 'development'
                : 'recent';
        const x: Trial = {
          year,
          round,
          id,
          stage,
          home,
          away,
          before,
          people: [],
          plans: [],
          unlisted: true,
          first: true,
          required: 0,
          direct: 0,
          inferred: 0,
          reference: 0,
          unpriced: 0,
          actual: f.margin,
          base: club?.(home, away) ?? 0,
          minutes: [],
          values: zeros(() => ({ offset: 0, signal: 0 })),
        };
        for (const side of sides) {
          const team = teams.get(f.game[side])!;
          const played = checked ? new Set(checked.replay.stints.flatMap((s) => s[side])) : recovered![side];
          const named = checked?.named ?? recovered!.named;
          const out = missing(team, played, 0.5);
          if (!out.length) continue;
          const sign = side === 'home' ? -1 : 1;
          for (const p of out) {
            const k = [year, stage, team.club, p].join('/');
            if (seen.has(k)) x.first = false;
            seen.add(k);
            x.people.push({ club: team.club, id: p });
            if (named.has(p)) x.unlisted = false;
          }
          const plan = cover(team, out, past.memory);
          x.plans.push({
            club: team.club,
            weights: [...plan.weights],
            unknown: plan.unknown,
            earlier: [...plan.direct.weights],
          });
          x.required += plan.required;
          x.direct += plan.observed;
          x.inferred += plan.additional;
          x.reference += plan.fallback;
          if (checked) x.minutes.push(minuteErrors(team, out, plan, side, checked));
          if (!model || !priorFit) continue;
          const c = contributions(model, team, out, plan, past);
          assert(c.unpriced < 1e-8, 'A missing position benchmark cannot be treated as zero');
          const only = new Map([...plan.direct.weights].filter(([, w]) => w > 0));
          const regular = new Map(out.map((p) => [p, team.players.get(p)!.seconds / team.seconds]));
          x.unpriced += c.unpriced;
          const add = (name: Variant, t: Terms) => {
            x.values[name].signal += sign * t.signal;
            x.values[name].offset += sign * t.offset;
          };
          add('revised', c.total);
          add('player', c.individual);
          add('observed', c.direct);
          add('events', { signal: c.eventOnly, offset: 0 });
          add('original', { signal: priorFit.change(team, plan.direct.weights).net, offset: 0 });
          add('oldPlayer', { signal: priorFit.change(team, only).net, offset: 0 });
          add('usualShare', { signal: priorFit.change(team, regular).net, offset: 0 });
        }
        if (x.people.length === 1 && checked && (stage === 'recent' || stage === 'external')) {
          const person = x.people[0];
          const team = mask(training, person.club, person.id);
          const plan = cover(team, [person.id], past.memory);
          const actual = teams.get(person.club)!;
          assert(plan.observed === 0 && Math.abs(plan.required - 1) < 1e-9);
          x.masked = {
            ...minuteErrors(team, [person.id], plan, person.club === home ? 'home' : 'away', checked),
            share: actual.players.get(person.id)!.seconds / actual.seconds,
            roster: team.players.size,
            unknown: plan.fallback,
          };
        }
        if (x.people.length) data.push(x);
      }
    }
  }
  return data;
}

export function calibration(data: Trial[]) {
  const development = data.filter((x) => x.stage === 'development');
  assert(
    development.length > 0 &&
      development.every((x) => x.year >= 2020 && x.year <= 2022 && x.round >= 5 && x.round <= 14),
  );
  return zeros((k) => {
    let xx = 0,
      xy = 0;
    for (const { actual, base, values } of development) {
      const { offset, signal } = values[k];
      xx += signal ** 2;
      xy += signal * (actual - base - offset);
    }
    return xx ? Math.max(0, xy / xx) : 0;
  });
}
export const score = (x: Trial, scale: Scores) => zeros((k) => x.base + atScale(x.values[k], scale[k]));
export const blocks = (group: Trial[], loss: (x: Trial) => number) =>
  group.map((x) => ({ year: x.year, round: x.round, delta: loss(x) }));
export function evaluate(data: Trial[], scale: Scores) {
  if (!data.length) return null;
  assert(data.every((r) => r.stage !== 'external'));
  const estimates = new Map(data.map((d) => [d, score(d, scale)]));
  const error = (x: Trial, k: Variant) => Math.abs(estimates.get(x)![k] - x.actual);
  const mae = zeros((k) => mean(data.map((x) => error(x, k))));
  const comparison = zeros((k) => {
    const paired = blocks(data, (x) => error(x, 'revised') - error(x, k));
    return {
      delta: mae.revised - mae[k],
      range: pairedRange(paired),
      improved: paired.filter((d) => d.delta < -1e-9).length,
      worse: paired.filter((d) => d.delta > 1e-9).length,
    };
  });
  const signed = data.filter(
    (x) => Math.abs(estimates.get(x)!.revised - x.base) > 1e-8 && Math.abs(x.actual - x.base) > 1e-8,
  );
  const correct = signed.filter((x) => (estimates.get(x)!.revised - x.base) * (x.actual - x.base) > 0);
  const lower = signed.filter(
    (x) =>
      x.people.length === 1 &&
      (x.people[0].club === x.home ? 1 : -1) * (estimates.get(x)!.revised - x.base) < 0,
  );
  return {
    games: data.length,
    mae,
    comparison,
    direction: {
      calls: signed.length,
      right: correct.length,
      expectedWorse: lower.length,
      correctWorse: lower.filter((x) => correct.includes(x)).length,
    },
  };
}

export function auditMinutes(data: Trial[]) {
  assert(data.every((x) => x.minutes.length === 1 && x.people.length === 1));
  const minutes = data.flatMap((r) => r.minutes);
  if (!minutes.length) return null;
  const total = sumTimes(data.map((d) => d.required));
  return {
    games: data.length,
    teams: minutes.length,
    usual: mean(minutes.map((x) => x.usual)),
    spare: mean(minutes.map((x) => x.spare)),
    original: mean(minutes.map((x) => x.original)),
    revised: mean(minutes.map((x) => x.revised)),
    direct: sumTimes(data.map((d) => d.direct)) / total,
    inferred: sumTimes(data.map((d) => d.inferred)) / total,
    anonymous: sumTimes(data.map((d) => d.reference)) / total,
    assigned: sumTimes(minutes.map((x) => x.transferred)),
    matched: sumTimes(minutes.map((x) => x.matched)),
    priorMatched: sumTimes(minutes.map((x) => x.previouslyMatched)),
    required: total * 60,
  };
}
