import { resolveShootout } from '../../src/edge/australia';
import { NZ_PREMIERSHIP } from '../../src/lib/sport/leagues';
import { compileCourt, type StartingBibs } from './court-archive';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fetchJsonWithinLimits } from '../../src/lib/bounded-fetch';
import type { ShotIndex } from '../../src/lib/sport/segments';
import type { CDFixtureResponse } from '../../src/types/champion-data';
import {
  fixtureFromSource,
  readReport,
  type ProviderData,
  type ProviderEdition,
  type ProviderSummary,
  type ProviderTimeline,
  type ReportIndex,
  type ProviderAthlete,
} from '../../src/lib/sport/provider';

// Explicit publication list. A feed ID is never accepted from a visitor.
const ssn = {
  series: 'suncorp-super-netball',
  name: 'Suncorp Super Netball',
  kind: 'LEAGUE',
  source: 'https://supernetball.com.au/fixture',
} as const;
const cup = {
  series: 'constellation-cup',
  name: 'Constellation Cup',
  kind: 'SERIES',
  source: 'https://netball.com.au/diamonds/con-cup',
} as const;
const editions: ProviderEdition[] = [
  { ...ssn, year: 2026, feeds: [12949, 12950], linked: true },
  {
    ...ssn,
    year: 2027,
    name: 'HCF Super Netball',
    feeds: [13243],
    source: 'https://netball.com.au/news/2027-super-netball-fixture-released',
  },
  { ...ssn, year: 2025, feeds: [12715, 12716] },
  {
    series: NZ_PREMIERSHIP,
    name: 'ANZ Premiership',
    year: 2026,
    kind: 'LEAGUE',
    feeds: [13022, 13023],
    source: 'https://anzpremiership.co.nz/premiership/fixtures-results/seasons.html',
  },
  { ...cup, year: 2026, feeds: [13179] },
  {
    ...cup,
    year: 2025,
    feeds: [12918],
    source:
      'https://www.silverferns.co.nz/silver-ferns/news/latest-news/gallant-silver-ferns-pipped-at-the-post-in-series-decider.html',
  },
  {
    series: 'australia-jamaica',
    name: 'Australia v Jamaica',
    kind: 'SERIES',
    year: 2026,
    feeds: [12971],
    source: 'https://netball.com.au/news/diamonds-seal-jamaica-series-milestone-wins',
  },
  {
    series: 'australia-south-africa',
    name: 'Australia v South Africa',
    kind: 'SERIES',
    year: 2025,
    feeds: [12919],
    source: 'https://netball.com.au/news/diamonds-claim-sa-series-clean-sweep',
  },
];

async function get<T>(feed: number, game?: number): Promise<T> {
  if (process.env.CP_FEED_ARCHIVE) {
    return JSON.parse(await readFile(join(process.env.CP_FEED_ARCHIVE, (game ?? feed) + '.json'), 'utf8'));
  }
  await pause(900);
  return fetchJsonWithinLimits<T>({
    url: 'https://mc.championdata.com/data/' + feed + '/' + (game ?? 'fixture') + '.json',
    label: 'Champion Data ' + (game ?? feed),
    maxBytes: 5 * 1024 * 1024,
    timeoutMs: 15_000,
    init: { redirect: 'error' },
  });
}

async function refresh() {
  // Update one complete edition (including its finals) without polling
  // unrelated historical fixtures. Reject unknown, partial and duplicate draws.
  const selected = process.argv[2];
  if (selected && !editions.some((e) => e.series === selected))
    throw new Error('Expected a known series slug');
  const previous: ReportIndex[] = selected
    ? JSON.parse(await readFile('data/results/index.json', 'utf8'))
    : [];
  const indexes: ReportIndex[] = [];
  const starts: StartingBibs = selected
    ? JSON.parse(await readFile('data/results/starting-bibs.json', 'utf8'))
    : {};
  const files: Record<string, unknown> = {};
  const ids = new Set<number>();
  for (const config of editions) {
    if (selected && config.series !== selected) {
      const prior = previous.find((p) => p.series === config.series && p.year === config.year);
      if (!prior) throw new Error('Missing previous edition, run a full refresh');
      indexes.push(prior);
      for (const game of prior.games) ids.add(game.id);
      continue;
    }
    const games = [];
    const squad = new Map<string, ProviderAthlete>();
    const lastTeam = new Map<number, number>();
    const positionCounts = new Map<number, Map<string, number>>();
    const timelines: Record<number, ProviderTimeline> = {};
    const lines: ProviderSummary = {};
    const shots: ShotIndex = {};
    const periods: ProviderSummary[] = Array.from({ length: 6 }, () => ({}));
    for (const feed of config.feeds) {
      const draw = (await get<CDFixtureResponse>(feed)).fixture.match;
      if (
        draw.length !==
        (
          {
            12949: 56,
            12950: 4,
            13243: 56,
            13022: 30,
            13023: 2,
            12715: 56,
            12716: 4,
            13179: 4,
            12918: 4,
            12971: 3,
            12919: 3,
          } as Record<number, number>
        )[feed]
      ) {
        throw new Error('Draw size changed. Review before publication.');
      }
      for (const row of draw) {
        const game = fixtureFromSource(feed, row, config.kind === 'SERIES');
        if (ids.has(game.id) || !String(game.id).startsWith(String(feed)))
          throw new Error('Unexpected match identity');
        ids.add(game.id);
        games.push(game);
        if (game.status !== 'COMPLETED') {
          if (config.year < 2027) throw new Error('Final result missing');
          continue;
        }
        if (resolveShootout(game) === 'pending')
          throw new Error('Review shootout before archiving match ' + game.id);
        const report = readReport(game, await get<ProviderData>(feed, game.id));
        for (const athlete of report.athletes) {
          const [id, team, , position] = athlete;
          // Skylah Tainui-Takerei played for Pulse and later Steel. Keep both
          // registrations. Each report identifies the actual side that day.
          const previousTeam = lastTeam.get(id);
          if (
            previousTeam !== undefined &&
            previousTeam !== team &&
            !(
              config.series === NZ_PREMIERSHIP &&
              id === 1042635 &&
              ((team === 803 && previousTeam === 808) || (team === 808 && previousTeam === 803))
            )
          )
            throw new Error('Cross-team identity requires a match-scoped mapping');
          lastTeam.set(id, team);
          if (!positionCounts.has(id)) positionCounts.set(id, new Map());
          const counts = positionCounts.get(id)!;
          if (position) counts.set(position, (counts.get(position) ?? 0) + 1);
          squad.set(id + ':' + team, athlete);
        }
        lines[game.id] = report.lines;
        shots[game.id] = report.timeline.shots;
        for (const [i, rows] of report.timeline.periods.entries()) {
          if (periods[i]) periods[i][game.id] = rows;
        }
        // Retain starting bibs only in the offline model inputs on linked
        // seasons. Match reports respect the separate LINEUPS capability.
        if (config.linked && report.timeline.starters) {
          starts[game.id] = report.timeline.starters;
          delete report.timeline.starters;
        }
        timelines[game.id] = report.timeline;
        files['m-' + game.id] = report.timeline;
      }
    }
    const athletes = [...squad.values()].map(
      ([id, t, name]): ProviderAthlete => [
        id,
        t,
        name,
        [...positionCounts.get(id)!.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '',
      ],
    );
    if (config.series === NZ_PREMIERSHIP) {
      const pairs = games.filter((g) => g.feed === 13022 && !g.final).map((g) => g.home + ':' + g.away);
      const finals = games
        .filter((g) => g.feed === 13023)
        .map((g) => g.final)
        .sort();
      if (new Set(pairs).size !== 30 || finals.join() !== 'ELIM,GRAND')
        throw new Error('Unexpected ANZ Premiership draw');
      // Set primary registration from the last game, even if draw order changes.
      const latest = new Map<string, number>();
      for (const g of games)
        for (const [team, id] of lines[g.id]) {
          if (id === null) continue;
          const key = id + ':' + team;
          latest.set(key, Math.max(latest.get(key) ?? 0, Date.parse(g.start)));
        }
      athletes.sort(([a, t], [b, u]) => a - b || latest.get(a + ':' + t)! - latest.get(b + ':' + u)!);
    }
    const pack: ReportIndex = { ...config, games, athletes };
    const { court, adjusted, excluded } = compileCourt(pack, timelines, starts);
    if (Object.keys(excluded).length) console.warn('No court metrics for', excluded);
    indexes.push({ ...pack, court, adjusted });
    if (Object.keys(lines).length) {
      files['s-' + config.feeds[0]] = lines;
      files['s-' + config.feeds[0] + '-shots'] = shots;
    }
    if (Object.keys(lines).length)
      periods.forEach((games, index) => {
        files['s-' + config.feeds[0] + '-q' + (index + 1)] = games;
      });
    console.log(
      config.name,
      config.year,
      games.length,
      'games,',
      new Set(athletes.map(([id]) => id)).size,
      'players',
    );
  }
  await mkdir('public/_reports', { recursive: true });
  await mkdir('data/results', { recursive: true });
  // Never persist full provider responses. Write only after every match reconciles.
  async function save(file: string, data: unknown) {
    const json = JSON.stringify(data) + '\n';
    if ((await readFile(file, 'utf8').catch(() => null)) === json) return;
    await writeFile(file + '.new', json);
    await rename(file + '.new', file);
  }
  for (const [name, payload] of Object.entries(files))
    await save('public/_reports/' + name + '.json', payload);
  await save('data/results/starting-bibs.json', starts);
  await save('data/results/index.json', indexes);
  console.log(ids.size, 'checked fixtures');
}
refresh().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
