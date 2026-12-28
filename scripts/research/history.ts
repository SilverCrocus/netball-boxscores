// These inputs are research-only. They are never imported by the site or its publication index.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fetchJsonWithinLimits } from '../../src/lib/bounded-fetch';
import { replayCourt } from '../../src/lib/sport/court';
import {
  fixtureFromSource,
  readReport,
  type ProviderData,
  type ProviderMatch,
  type ProviderTimeline,
} from '../../src/lib/sport/provider';
import type { CDFixtureResponse } from '../../src/types/champion-data';

export const historyDir = '.artifacts/ssn-history';
export const editions = [
  [2024, 12438, 12439],
  [2023, 12045, 12046],
  [2022, 11665, 11666],
  [2021, 11391, 11392],
  [2020, 11108, 11109],
  [2019, 10724, 10725],
  [2018, 10393, 10394],
  [2017, 10083, 10084],
] as const;

export type History = { game: ProviderMatch; timeline: ProviderTimeline | null; reason: string | null };
export type SeasonArchive = {
  year: number;
  feeds: number[];
  games: ProviderMatch[];
  names: Record<number, string>;
};
const endpoint = 'https://mc.championdata.com/data/';
const cache = async <T>(key: string): Promise<T | undefined> => {
  try {
    return JSON.parse(await readFile(join(historyDir, key + '.json'), 'utf8')) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw e;
  }
};
async function save(key: string, data: unknown) {
  const file = join(historyDir, key + '.json');
  await writeFile(file + '.tmp', JSON.stringify(data) + '\n', { mode: 0o600 });
  await rename(file + '.tmp', file);
}
export async function getResearchReport<T>(file: string): Promise<T> {
  for (let retry = 0; ; retry++) {
    await pause([1000, 4000, 14000][retry]);
    try {
      return await fetchJsonWithinLimits<T>({
        url: endpoint + file + '.json',
        label: 'Champion Data ' + file,
        timeoutMs: 18000,
        maxBytes: 5 * 1024 * 1024,
        init: { redirect: 'error' },
      });
    } catch (e) {
      if (retry >= 2 || /error: 4\d\d/.test(String(e))) throw e;
    }
  }
}
export async function harvest() {
  await mkdir(historyDir, { recursive: true, mode: 0o700 });
  const catalogue = await getResearchReport<{
    competitionDetails: { competition: { id: number; name: string; season: number }[] };
  }>('competitions');
  for (const [year, regular, final] of editions) {
    const feeds = [regular, final];
    const games: ProviderMatch[] = [];
    const names: Record<number, string> = {};
    for (const feed of feeds) {
      const title = year + ' Super Netball' + (feed === final ? ' Finals' : '');
      if (
        !catalogue.competitionDetails.competition.some(
          (c) => c.id === feed && c.name === title && c.season === year,
        )
      )
        throw Error('Review competition ' + feed);
      const draw = (await getResearchReport<CDFixtureResponse>(feed + '/fixture')).fixture.match;
      if (draw.length !== (feed === regular ? 56 : 4))
        throw Error('Review draw ' + feed + ' count ' + draw.length);
      for (const row of draw) {
        const g = fixtureFromSource(feed, row);
        if (
          !String(g.id).startsWith(String(feed)) ||
          games.some((k) => k.id === g.id) ||
          g.status !== 'COMPLETED' ||
          Number(g.start.slice(0, 4)) !== year
        )
          throw Error('Review fixture ' + g.id + ' ' + g.status);
        games.push(g);
        names[g.home] = row.homeSquadName;
        names[g.away] = row.awaySquadName;
      }
    }
    await save('season-' + year, { year, feeds, games, names } satisfies SeasonArchive);
    let ok = 0;
    for (const [i, game] of games.entries()) {
      const key = 'match-' + game.id;
      const cached = await cache<History>(key);
      if (cached?.timeline && JSON.stringify(cached.game) === JSON.stringify(game)) {
        const court = replayCourt(game, cached.timeline);
        const reason = court.ok ? null : court.reason;
        if (court.ok) ok++;
        if (reason !== cached.reason) {
          console.log(year, game.id, 'rechecked', reason ?? 'verified');
          await save(key, { ...cached, reason });
        }
        continue;
      }
      const data = await getResearchReport<ProviderData>(game.feed + '/' + game.id);
      let timeline: ProviderTimeline | null = null;
      let reason: string | null = null;
      try {
        timeline = readReport(game, data).timeline;
        const court = replayCourt(game, timeline);
        if (court.ok) ok++;
        else reason = court.reason;
      } catch (e) {
        // One official 2023 draw recorded a result after only two periods.
        // Never convert identity, network or schema errors into missing games.
        if (
          !(e instanceof Error) ||
          e.message !== 'Unexpected number of periods' ||
          game.period == null ||
          game.period >= 4
        )
          throw e;
        reason = e.message;
      }
      if (reason) console.log(year, game.id, 'omitted', reason);
      await save(key, { game, timeline, reason } satisfies History);
      if ((i + 1) % 10 === 0) console.log(year, i + 1, 'read', ok, 'verified');
    }
    console.log(year, ok, 'of', games.length, 'court replays verified');
  }
}
