// Optional historical display labels only. No names enter any model fit.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { readReport, type ProviderData } from '../../../src/lib/sport/provider';
import { getResearchReport, historyDir } from '../history';
import { hash, loadSample } from '../sample';

async function collect() {
  const all = loadSample();
  const path = join(historyDir, 'labels.json');
  const db: Record<number, Record<number, [string, number, number]>> = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8'))
    : {};
  for (let year = 2024; year >= 2020; year--) {
    const labels = (db[year] ??= {});
    const games = all.filter((f) => f.year === year && f.verified && f.regular);
    const appearances = new Map(
      games.map((f) => [f.game.id, Object.keys(f.verified!.replay.players).map(Number)]),
    );
    const pending = new Set([...appearances.values()].flat().filter((id) => !labels[id]));
    const needed = (id: number) => appearances.get(id)!.filter((p) => pending.has(p)).length;
    while (pending.size) {
      const row = games.sort((a, b) => needed(b.game.id) - needed(a.game.id) || a.game.id - b.game.id)[0];
      const g = row.game;
      assert(needed(g.id) > 0);
      const source = await getResearchReport<ProviderData>(g.feed + '/' + g.id);
      const report = readReport(g, source);
      assert.equal(hash([g, report.timeline]), row.digest, 'The source timeline has changed');
      for (const [id, club, name] of report.athletes) if (pending.delete(id)) labels[id] = [name, g.id, club];
      assert.equal(needed(g.id), 0);
      writeFileSync(path + '.tmp', JSON.stringify(db) + '\n', { mode: 0o600 });
      renameSync(path + '.tmp', path);
    }
    console.log(year, Object.keys(labels).length, 'archived names');
  }
}
collect().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
