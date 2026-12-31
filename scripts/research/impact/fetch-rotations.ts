import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixtureFromSource, readReport, type ProviderData } from '../../../src/lib/sport/provider';
import { sevenThroughout } from '../sample';
import type { CDFixtureResponse } from '../../../src/types/champion-data';
import { getResearchReport, type History } from '../history';
import { competitions, externalDir } from './external';
import { clockSource } from './supplement';

const at = (name: string) => join(externalDir, name + '.json');
function store(file: string, value: unknown) {
  writeFileSync(file + '.tmp', JSON.stringify(value) + '\n', { mode: 0o600 });
  renameSync(file + '.tmp', file);
}
async function run() {
  mkdirSync(externalDir, { recursive: true, mode: 0o700 });
  const catalogue = await getResearchReport<{
    competitionDetails: { competition: { id: number; name: string; season: number }[] };
  }>('competitions');
  for (const [year, feed] of [...competitions].reverse()) {
    assert(
      catalogue.competitionDetails.competition.some(
        (x) => x.id === feed && x.season === year && x.name === year + ' ANZ Premiership',
      ),
    );
    const draw = (await getResearchReport<CDFixtureResponse>(feed + '/fixture')).fixture.match;
    const games = draw.map((row) => fixtureFromSource(feed, row));
    assert(games.length > 0 && new Set(games.map((m) => m.id)).size === games.length);
    let verified = 0;
    for (const game of games) {
      assert(String(game.id).startsWith(String(feed)) && Number(game.start.slice(0, 4)) === year);
      if (game.status !== 'COMPLETED') continue;
      const file = at('match-' + game.id);
      const clockFile = at('clock-' + game.id);
      if (existsSync(file)) {
        const old: History = JSON.parse(readFileSync(file, 'utf8'));
        assert.deepEqual(old.game, game);
        if (old.reason === 'Unusable shot' && !existsSync(clockFile)) {
          store(
            clockFile,
            clockSource(game, await getResearchReport<ProviderData>(game.feed + '/' + game.id)),
          );
        }
        if (old.timeline && sevenThroughout(game, old.timeline).ok) verified++;
        continue;
      }
      const report = await getResearchReport<ProviderData>(feed + '/' + game.id);
      // No raw athlete biography, contact or name data is retained.
      let timeline;
      try {
        timeline = readReport(game, report).timeline;
      } catch (error) {
        // Preserve specific provider inconsistencies. Never turn a request or identity failure into an exclusion.
        if (
          !(error instanceof Error) ||
          ![
            'Unusable shot',
            'Player shot totals disagree',
            'Unexpected number of periods',
            'Period points disagree',
            'The draw, scoreboard, player and shot totals disagree',
          ].includes(error.message)
        )
          throw error;
        console.log(year, game.id, error.message);
        if (error.message === 'Unusable shot') store(clockFile, clockSource(game, report));
        store(file, { game, timeline: null, reason: error.message } satisfies History);
        continue;
      }
      const court = sevenThroughout(game, timeline);
      if (court.ok) verified++;
      store(file, { game, timeline, reason: court.ok ? null : court.reason } satisfies History);
    }
    store(at('season-' + year), { year, feed, games });
    console.log(
      year,
      games.length,
      'drawn',
      games.filter((g) => g.status === 'COMPLETED').length,
      'completed',
      verified,
      'verified',
    );
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
