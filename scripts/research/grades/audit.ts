import assert from 'node:assert/strict';
import { anchorStudy } from './anchor';
import { mean } from '../forecasts';
import { pairedRange } from '../evaluate';
import { central, generator } from '../impact/resample';
import { calibration, type Trial } from '../impact/trials';
import type { pregame } from './before';
import { letters } from './coverage';
import {
  development,
  estimates,
  pairedRates,
  predictions,
  primary,
  price,
  rates,
  single,
  signedLoad,
  type Model,
} from './prices';

const imbalance = (t: Trial) => t.people.reduce((v, p) => v + (p.club === t.home ? -1 : 1), 0);
export function forecast(data: Trial[], earlier: ReturnType<typeof pregame>) {
  const train = development(data),
    fitted = estimates(data),
    old = calibration(data);
  const anchored = anchorStudy(data, old.revised, earlier.seenPlayer);
  const flat = rates(
    train.map((t) => ({ x: imbalance(t), y: t.actual - t.base, z: 0 })),
    0,
  ).seen;
  return data.map((t) => {
    const own = t.values.player;
    const seen = earlier.seenPlayer.get(t.id);
    assert(seen != null);
    const pre = earlier.entries.get(t.id);
    assert.equal(!!pre, single(t));
    const predicted = {
      ...predictions(t, fitted, old),
      ...anchored.forecast(t),
      flat: t.base + flat * imbalance(t),
      samePricePlayer: t.base + price(fitted.split, own.offset, seen, own.signal),
    };
    const sign = t.people[0].club === t.home ? -1 : 1;
    const portion = pre ? t.base + sign * (pre.peers.portion ?? 0) : null;
    const partialBench = pre ? predicted.samePricePlayer - sign * (pre.peers.supportedBench ?? 0) : null;
    return { ...t, predicted, pre: pre ?? null, seenPlayer: seen, portion, partialBench };
  });
}
export type Case = ReturnType<typeof forecast>[number];
type Method = keyof Case['predicted'];
const error = (t: Case, m: Method) => Math.abs(t.actual - t.predicted[m]);
function metric(group: Case[], m: Method) {
  assert(group.length > 0);
  const errors = group.map((t) => error(t, m));
  return { mae: mean(errors), rmse: Math.sqrt(mean(errors.map((x) => x * x))) };
}
function paired(group: Case[], baseline: Method, candidate: Method = 'split') {
  const difference = group.map((t) => ({
    year: t.year,
    round: t.round,
    delta: error(t, candidate) - error(t, baseline),
  }));
  return {
    change: mean(difference.map((x) => x.delta)),
    range: pairedRange(difference),
    better: difference.filter((x) => x.delta < -1e-9).length,
    worse: difference.filter((x) => x.delta > 1e-9).length,
  };
}
function score(group: Case[], intervals = true) {
  assert(group.length);
  const methods = Object.keys(group[0].predicted) as Method[];
  const result = methods.map(
    (m) =>
      [
        m,
        {
          ...metric(group, m),
          ...(intervals ? { versusClubs: paired(group, 'clubs', m), splitVsThis: paired(group, m) } : {}),
        },
      ] as const,
  );
  return {
    games: group.length,
    people: new Set(group.flatMap((x) => x.people.map((p) => p.id))).size,
    direction: group.filter((t) => (t.actual - t.base) * (t.predicted.split - t.base) > 0).length,
    models: Object.fromEntries(result) as Record<Method, (typeof result)[number][1]>,
  };
}
function byGrade(data: Case[]) {
  return letters.slice(0, 4).map((grade) => {
    const subset = data.filter((t) => t.pre?.grade === grade);
    const minutes = subset.flatMap((t) => t.minutes);
    return {
      grade,
      games: subset.length,
      minutes: minutes.length,
      reallocated: minutes.length ? mean(minutes.map((x) => x.revised)) : null,
      spare: minutes.length ? mean(minutes.map((x) => x.spare)) : null,
      performance: subset.length ? score(subset, false) : null,
    };
  });
}
function coverTests(group: Case[]) {
  assert(group.every(primary));
  const check = (data: Case[]) => {
    if (!data.length) return null;
    function compare(method: 'portion' | 'partialBench', base: Method) {
      const delta = data.map((t) => ({
        year: t.year,
        round: t.round,
        delta: Math.abs(t[method]! - t.actual) - error(t, base),
      }));
      return {
        change: mean(delta.map((x) => x.delta)),
        range: pairedRange(delta),
        better: delta.filter((x) => x.delta < -1e-9).length,
        worse: delta.filter((x) => x.delta > 1e-9).length,
      };
    }
    const evaluate = (k: 'portion' | 'partialBench') => ({
      mae: mean(data.map((t) => Math.abs(t[k]! - t.actual))),
      rmse: Math.sqrt(mean(data.map((t) => (t[k]! - t.actual) ** 2))),
      clubs: compare(k, 'clubs'),
      player: compare(k, 'samePricePlayer'),
      split: compare(k, 'split'),
    });
    return { games: data.length, portion: evaluate('portion'), partialBench: evaluate('partialBench') };
  };
  return {
    complete: check(group),
    changed: check(group.filter((t) => t.pre!.peers.fraction > 1e-8)),
    most: check(group.filter((t) => t.pre!.peers.fraction >= 0.9 - 1e-8)),
  };
}
function rotation(group: Case[]) {
  if (!group.length) return null;
  const gaps = group.map((t) => ({
    year: t.year,
    round: t.round,
    delta: t.minutes[0].revised - t.minutes[0].spare,
  }));
  return {
    games: group.length,
    revised: mean(group.map((t) => t.minutes[0].revised)),
    spare: mean(group.map((t) => t.minutes[0].spare)),
    wins: gaps.filter((x) => x.delta < -1e-9).length,
    range: pairedRange(gaps),
  };
}
function leaveOut(group: Case[], key: (r: Case) => number) {
  return [...new Set(group.map(key))].map((id) => {
    const kept = group.filter((t) => key(t) !== id);
    return { id, games: kept.length, delta: mean(kept.map((t) => error(t, 'split') - error(t, 'clubs'))) };
  });
}
function shuffle(group: Case[], method: Method) {
  assert(group.every(primary));
  const pick = generator(20261228);
  const blocks = [...new Set(group.map((t) => t.year))].map((y) => group.filter((t) => t.year === y));
  const observed = metric(group, method).mae;
  const losses = Array.from({ length: 10000 }, () => {
    let total = 0;
    for (const season of blocks) {
      const perHour = season.map((t) => (t.predicted[method] - t.base) / signedLoad(t));
      for (let i = perHour.length - 1; i > 0; i--) {
        const j = pick(i + 1);
        [perHour[i], perHour[j]] = [perHour[j], perHour[i]];
      }
      for (const [i, t] of season.entries())
        total += Math.abs(t.base + perHour[i] * signedLoad(t) - t.actual);
    }
    return total / group.length;
  });
  return {
    observed,
    mean: mean(losses),
    range: central(losses),
    draws: losses.length,
    asGood: losses.filter((x) => x <= observed).length,
  };
}
const lower = (g: ReturnType<typeof score>, m: Model | 'flat' | 'samePricePlayer') =>
  (g.models[m].splitVsThis?.range?.[1] ?? Infinity) < 0;
export function audit(data: Case[]) {
  const main = data.filter(primary),
    multi = data.filter((t) => t.stage === 'recent' && !single(t));
  const test = score(main);
  const extra = (rows: Case[]) => (rows.length ? score(rows) : null);
  const draws = pairedRates(data, 10000);
  const trained = development(data);
  const slopes = (term: 'seen' | 'projected') => {
    const values = draws.map((d) => d.split[term]);
    return { zero: values.filter((x) => x === 0).length, range: central(values) };
  };
  return {
    development: {
      games: trained.length,
      singles: trained.filter(single).length,
      draws: draws.length,
      seen: slopes('seen'),
      projected: slopes('projected'),
    },
    anchor: {
      factors: anchorStudy(data, calibration(data).revised, new Map(data.map((t) => [t.id, t.seenPlayer])))
        .factors,
      againstPlayer: paired(main, 'anchorPlayer', 'anchor'),
      shuffle: shuffle(main, 'anchor'),
    },
    test,
    first: extra(main.filter((t) => t.unlisted && t.first)),
    highMinutes: extra(main.filter((t) => t.required >= 0.9)),
    expanded: extra(data.filter((t) => t.stage !== 'development' && single(t))),
    multiple: extra(multi),
    years: [...new Set(main.map((t) => t.year))].map((year) => ({
      year,
      ...score(
        main.filter((t) => t.year === year),
        false,
      ),
    })),
    partial: coverTests(main),
    rotation: {
      AB: rotation(main.filter((t) => ['A', 'B'].includes(t.pre!.extended))),
      CD: rotation(main.filter((t) => ['C', 'D'].includes(t.pre!.extended))),
    },
    byGrade: byGrade(main),
    extendedGrades: byGrade(main.map((t) => ({ ...t, pre: { ...t.pre!, grade: t.pre!.extended } }))),
    withoutYear: leaveOut(main, (t) => t.year),
    withoutPlayer: leaveOut(main, (t) => t.people[0].id),
    withoutClub: leaveOut(main, (t) => t.people[0].club),
    sameWorkload: shuffle(main, 'split'),
    shufflePlayer: shuffle(main, 'samePricePlayer'),
    screen: {
      practical: test.models.clubs.splitVsThis!.change <= -0.25,
      beatsClub: lower(test, 'clubs'),
      beatsIncumbentPlayer: lower(test, 'currentPlayer'),
      beatsPlayer: lower(test, 'player'),
      beatsSamePricePlayer: lower(test, 'samePricePlayer'),
      beatsMinutes: lower(test, 'time'),
      prospective: null,
      eligible: false,
    },
  };
}
