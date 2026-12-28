import assert from 'node:assert/strict';
import type { Profile } from './profiles';

// These annual selections are evaluation labels only. They cannot enter a fit.
// Seven starters then attack, midcourt and defence reserves, by provider ID.
// https://netball.com.au/history/australian-netball-awards
// https://netball.com.au/news/horjus-crowned-liz-ellis-diamond
export const selections: Record<number, number[]> = {
  2020: [80826, 1001708, 994224, 991901, 991905, 80559, 80010, 1001357, 80574, 80830],
  2021: [80826, 80150, 995217, 80833, 991905, 1014130, 80343, 1001944, 80701, 80830],
  2022: [80826, 993463, 994224, 80439, 1001356, 1019205, 80830, 80150, 80575, 80343],
  2023: [1021253, 999128, 80574, 80701, 1019205, 1011747, 80830, 80475, 994224, 80343],
  2024: [80826, 1001708, 1015271, 991901, 1019205, 1014130, 80830, 1001711, 994224, 1025020],
  2025: [80826, 1001708, 994215, 80574, 1022764, 1019205, 1007299, 1014724, 994224, 1014130],
  2026: [1025203, 1019169, 1015271, 80701, 1019205, 1014234, 80830, 1010545, 1006758, 993041],
};

function pairwise(
  data: Profile[],
  measure: (p: Profile) => number,
  filter: (a: Profile, b: Profile) => boolean,
) {
  let pairs = 0,
    wins = 0;
  for (const p of data)
    if (selections[p.year].includes(p.id)) {
      for (const q of data)
        if (q.year === p.year && !selections[q.year].includes(q.id) && filter(p, q)) {
          pairs++;
          const diff = measure(p) - measure(q);
          wins += Math.abs(diff) < 1e-9 ? 0.5 : diff > 0 ? 1 : 0;
        }
    }
  return { pairs, wins, rate: pairs ? wins / pairs : null };
}
export function recognition(data: Profile[]) {
  const years = [...new Set(data.map((x) => x.year))].sort();
  const regular = data.filter((p) => p.checks.regular);
  for (const year of years) {
    const ids = selections[year];
    assert(ids.length === 10 && new Set(ids).size === 10);
    assert(
      ids.every((id) => data.some((x) => x.year === year && x.id === id)),
      'Check award labels',
    );
  }
  function check(value: (p: Profile) => number) {
    assert(regular.every((x) => Number.isFinite(value(x))));
    const seasons = years.map((year) => {
      const eligible = regular.filter((x) => x.year === year);
      const selected = (x: Profile) => selections[year].includes(x.id);
      // Split the last slot equally on an exact tie.
      const threshold = eligible.map(value).sort((a, b) => b - a)[9];
      const better = eligible.filter((x) => value(x) > threshold + 1e-9);
      const tied = eligible.filter((x) => Math.abs(value(x) - threshold) <= 1e-9);
      const hits =
        better.filter(selected).length + (tied.filter(selected).length * (10 - better.length)) / tied.length;
      return { year, hits, available: eligible.filter(selected).length, regulars: eligible.length };
    });
    return {
      seasons,
      hits: seasons.reduce((s, x) => s + x.hits, 0),
      eligible: seasons.reduce((s, x) => s + x.available, 0),
      teammates: pairwise(regular, value, (a, b) => a.club === b.club),
      similarTime: pairwise(
        regular,
        value,
        (a, b) => a.club === b.club && Math.abs(a.share - b.share) <= 0.1,
      ),
    };
  }
  return {
    slots: 10 * years.length,
    impact: check((p) => p.computed.raw),
    player: check((p) => p.computed.player),
    time: check((p) => p.share),
    unadjusted: check((p) => p.computed.noClubTerms),
  };
}
