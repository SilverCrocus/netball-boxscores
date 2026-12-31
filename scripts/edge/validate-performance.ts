import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCourt, type StartingBibs } from './court-archive';
import { publishedClocks } from './impact-clocks';
import { trainLineups, type Game } from './lineup-model';
import {
  actions,
  actionWeights,
  performanceBoard,
  priorMinutes,
  ratingMinimum,
} from '../../src/lib/sport/performance';
import { dot, solve, square } from '../../src/lib/sport/fit';
import { blankTimes, sumTimes } from '../../src/lib/sport/court';
import { sourceFields, type Directory } from '../../src/lib/sport/data';
import type { ProviderLine, ProviderTimeline, ReportIndex } from '../../src/lib/sport/provider';
import { attachReports, publications, reportLines } from '../../src/edge/reports';
import { buildRows } from '../../src/lib/sport/metrics';

// Offline, deterministic calibration. Model inputs are the published sports
// archive and its verified starting bibs. Requires no database or API key.
const starts: StartingBibs = JSON.parse(readFileSync('data/results/starting-bibs.json', 'utf8'));
assert.deepEqual(
  publishedClocks(publications, starts),
  JSON.parse(readFileSync('data/results/impact-clocks.json', 'utf8')),
  'Rebuild the public clocks with npm run impact:clocks',
);
const reports: Record<number, ProviderTimeline> = {};
const seasons = new Map<number, Game[]>();
const release: Directory = attachReports(
  { editions: [], teams: [], entries: [], players: [], matches: [], standings: [] },
  publications.map((p) => ({ ...p, linked: false })),
);
for (const pack of publications) {
  for (const game of pack.games)
    if (game.status === 'COMPLETED') {
      reports[game.id] = JSON.parse(readFileSync('public/_reports/m-' + game.id + '.json', 'utf8'));
      if (pack.linked) assert(!reports[game.id].starters);
    }
  const { court, adjusted, games, excluded } = compileCourt(pack, reports, starts);
  assert.deepEqual(court, pack.court);
  assert.deepEqual(adjusted, pack.adjusted);
  seasons.set(pack.feeds[0], games);
  const e = release.editions.find((e) => e.provider?.[0] === pack.feeds[0])!;
  const box = Object.fromEntries(games.map(({ game: g }) => [g.id, reports[g.id].lines]));
  const rows = buildRows(release, [e.id], reportLines(release, e, box), 'player');
  const board = performanceBoard(
    release.players.filter((p) => p.edition === e.id),
    rows,
  );
  const qualified = [...board.values()].filter((r) => r.performance != null);
  for (const r of board.values()) {
    assert.equal(r.performance == null, r.minutes < ratingMinimum);
    if (r.performance != null)
      assert(Number.isFinite(r.performance) && Math.abs(r.performance - 50) <= 30 * r.weight + 0.00501);
  }
  console.log(
    pack.year,
    pack.name,
    games.length,
    'verified matches,',
    qualified.length,
    'qualified players. Omitted',
    excluded,
  );
}
type Observation = { context: number[]; features: number[]; margin: number };
const clubs = [...new Set(seasons.get(12715)!.flatMap(({ game }) => [game.home, game.away]))].sort(
  (a, b) => a - b,
);
function observations({ game, replay }: Game) {
  assert(clubs.includes(game.home) && clubs.includes(game.away));
  const rows: Observation[] = [];
  for (let q = 1; q <= 4; q++) {
    const period = replay.stints.filter((s) => s.period === q);
    for (const row of reports[game.id].periods[q - 1]) {
      const [team, p] = row;
      if (!p) continue;
      const sign = team === game.home ? 1 : -1;
      const roles = blankTimes();
      let margin = 0;
      for (const stint of period) {
        const bib = (sign === 1 ? stint.home : stint.away).indexOf(p);
        if (bib < 0) continue;
        roles[bib] += stint.seconds;
        margin += sign * (stint.homePoints - stint.awayPoints);
      }
      if (sumTimes(roles) < 60) continue;
      const x = actions(Object.fromEntries(sourceFields.map((field, i) => [field, row[i + 2]])));
      assert(x);
      const hours = sumTimes(roles) / 3600;
      // Remove one redundant club column to identify the reference team.
      const context = [
        ...roles.map((t) => t / 3600),
        ...clubs.slice(1).map((c) => sign * hours * (Number(game.home === c) - Number(game.away === c))),
        sign * hours,
      ];
      const weight = 1 / Math.sqrt(hours);
      rows.push({
        context: context.map((v) => v * weight),
        features: x.map((v) => v * weight),
        margin: margin * weight,
      });
    }
  }
  return rows;
}

function calibrate(rows: Observation[], penalty: number) {
  const n = rows[0].context.length,
    p = rows[0].features.length;
  const design = square(n, 1e-9);
  const terms = Array.from({ length: p + 1 }, () => Array<number>(n).fill(0));
  for (const { context, features, margin } of rows) {
    const targets = [...features, margin];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) design[i][j] += context[i] * context[j];
      targets.forEach((v, k) => (terms[k][i] += v * context[i]));
    }
  }
  const expected = terms.map((rhs) => solve(design, rhs));
  const residual = ({ context, features, margin }: Observation) => ({
    x: features.map((v, i) => v - dot(context, expected[i])),
    y: margin - dot(context, expected[p]),
  });
  const model = square(p);
  const target = Array<number>(p).fill(0);
  for (const row of rows) {
    const { x, y } = residual(row);
    for (let i = 0; i < p; i++) {
      target[i] += x[i] * y;
      for (let j = 0; j < p; j++) model[i][j] += x[i] * x[j];
    }
  }
  // Sign restrictions live in actions(). Fit nonnegative coefficients
  // by coordinate descent after removing club, opponent, bib and home effects.
  for (let i = 0; i < p; i++) model[i][i] *= 1 + penalty;
  const beta = Array<number>(p).fill(0);
  for (let pass = 0; pass < 100; pass++)
    for (let i = 0; i < p; i++) {
      beta[i] = Math.max(0, beta[i] + (target[i] - dot(model[i], beta)) / model[i][i]);
    }
  return { beta, residual };
}
const inputs = seasons
  .get(12715)!
  .slice()
  .sort((a, b) => a.game.id - b.game.id)
  .map(observations);
const holdout = seasons.get(12949)!.flatMap(observations);
function mean(ns: number[]) {
  return ns.reduce((s, n) => s + n, 0) / ns.length;
}
const scores = [0, 0.025, 0.05, 0.1, 0.25, 0.5, 1].map((penalty) => {
  const errors: number[] = [];
  for (let fold = 0; fold < 5; fold++) {
    const inFold = (i: number) => Math.min(4, Math.floor(i / 12)) === fold;
    const fit = calibrate(inputs.filter((_, i) => !inFold(i)).flat(), penalty);
    for (const point of inputs.filter((_, i) => inFold(i)).flat()) {
      const { x, y } = fit.residual(point);
      errors.push((y - dot(fit.beta, x)) ** 2);
    }
  }
  return { penalty, error: mean(errors) };
});
const choice = scores.sort((a, b) => a.error - b.error)[0];
const model = calibrate(inputs.flat(), choice.penalty);
const beta = model.beta.map((n) => +n.toFixed(6));
console.log('2025 calibration', inputs.flat().length, 'player quarters', choice, 'weights', beta);
assert.deepEqual(beta, actionWeights);
const residuals = holdout.map(model.residual);
const baseline = mean(residuals.map((r) => r.y ** 2));
const error = mean(residuals.map((r) => (r.y - dot(r.x, beta)) ** 2));
console.log('2026 same-quarter check', holdout.length, 'weighted MSE', baseline, 'to', error);
assert(error < baseline);

// Pick the amount of shrinkage using only 2025. The target is the player's
// later unshrunk deviation in rating points. Independently build each cohort.
// Repeated cutoffs overlap. They are not independent player observations.
function reliability(feed: number) {
  const edition = release.editions.find((e) => e.provider?.[0] === feed)!;
  const roster = release.players.filter((p) => p.edition === edition.id);
  const lines = reportLines(
    release,
    edition,
    Object.fromEntries(seasons.get(feed)!.map(({ game }) => [game.id, reports[game.id].lines])),
  );
  const rows = buildRows(release, [edition.id], lines, 'player').filter((r) => !r.match.final);
  const checks: { id: string; minutes: number; later: number; earlyGap: number; lateGap: number }[] = [];
  for (const round of [2, 4, 6, 8, 10]) {
    const past = performanceBoard(
      roster,
      rows.filter((r) => r.match.round! <= round),
    );
    const future = performanceBoard(
      roster,
      rows.filter((r) => r.match.round! > round),
    );
    for (const [id, before] of past) {
      const after = future.get(id);
      if (before.gap == null || after?.gap == null) continue;
      checks.push({
        id,
        minutes: before.minutes,
        later: after.minutes,
        earlyGap: before.gap,
        lateGap: after.gap,
      });
    }
  }
  const error = (prior: number, subset = checks) => {
    const weight = subset.reduce((w, v) => w + v.later, 0);
    return Math.sqrt(
      subset.reduce(
        (s, r) => s + r.later * ((r.earlyGap * r.minutes) / (r.minutes + prior) - r.lateGap) ** 2,
        0,
      ) / weight,
    );
  };
  const short = checks.filter((r) => r.minutes < 120);
  const best = Array.from({ length: 11 }, (_, i) => i * 60).sort((a, b) => error(a) - error(b))[0];
  console.log(
    'Individual stability',
    edition.season,
    'players',
    new Set(checks.map((r) => r.id)).size,
    'checks',
    checks.length,
    'RMSE in rating points',
    {
      unweighted: error(0),
      prior120: error(120),
      published: error(priorMinutes),
      shortSamples: short.length,
      shortUnweighted: error(0, short),
      shortPublished: error(priorMinutes, short),
    },
  );
  assert(error(priorMinutes) < error(0));
  assert(error(priorMinutes, short) < error(0, short));
  return best;
}
assert.equal(reliability(12715), priorMinutes);
reliability(12949);

// Separate downstream check. Predict regulation scores using only earlier
// regular rounds and the upcoming starting seven. No future minutes or actions.
function backtest(pack: ReportIndex) {
  const feed = pack.feeds[0];
  const edition = release.editions.find((e) => e.provider?.[0] === feed)!;
  const roster = release.players
    .filter((p) => p.edition === edition.id)
    .map((p) => ({ ...p, adjusted: undefined }));
  const held = [];
  for (let round = 5; round <= 14; round++) {
    const earlier = seasons.get(feed)!.filter(({ game: g }) => !g.final && g.round < round);
    const team = trainLineups(earlier, 3, 1e9);
    const plus = trainLineups(earlier, 3, 30);
    const games: Record<number, ProviderLine[]> = {};
    for (const { game: g } of earlier) games[g.id] = reports[g.id].lines;
    const rows = buildRows(release, [edition.id], reportLines(release, edition, games), 'player');
    const ratings = performanceBoard(roster, rows);
    const past = new Map(roster.map((p) => [p.providerId, (ratings.get(p.id)?.performance ?? 50) - 50]));
    for (const g of pack.games.filter((g) => !g.final && g.round === round)) {
      assert(earlier.every((x) => Date.parse(x.game.start) < Date.parse(g.start)));
      const r = reports[g.id];
      const first = r.starters ?? starts[g.id];
      const ids = (team: number) => first.filter((x) => x[0] === team).map((x) => x[1]);
      const h = ids(g.home),
        a = ids(g.away);
      const score = (players: number[]) => players.reduce((s, n) => s + (past.get(n) ?? 0), 0);
      const actual = r.quarters.slice(0, 4).reduce((s, [, h, a]) => s + h - a, 0);
      held.push({
        actual,
        team: team.forecast(g, h, a),
        plus: plus.forecast(g, h, a),
        box: score(h) - score(a),
      });
    }
  }
  assert.equal(held.length, 40);
  return held;
}
const forecast = (id: number) => backtest(publications.find((p) => p.feeds[0] === id)!);
const test = forecast(12949);
const train = forecast(12715);
const factor = Math.max(
  0,
  mean(train.map((r) => (r.actual - r.team) * r.box)) / mean(train.map((r) => r.box * r.box)),
);
console.log('2026 forward test', test.length, 'games. Mean absolute error in points', {
  team: mean(test.map((r) => Math.abs(r.actual - r.team))),
  teamAndBox: mean(test.map((r) => Math.abs(r.actual - r.team - factor * r.box))),
  teamAndLineups: mean(test.map((r) => Math.abs(r.actual - r.plus))),
  factor,
});
