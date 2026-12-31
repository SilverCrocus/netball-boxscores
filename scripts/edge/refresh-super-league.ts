import { readFile, rename, writeFile } from 'node:fs/promises';
import { fetchTextWithinLimits } from '../../src/lib/bounded-fetch';
import { drawSource, type UKGame } from '../../src/edge/super-league';
import { parseDraw, reconcileDraw } from './uk-draw';
import { articleBody, parseScores } from '../../src/edge/uk-source';

const output = 'data/results/nsl-2027.json';

async function sky(url: string) {
  if (!/^https:\/\/www\.skysports\.com\/netball\/news\/\d+\/[a-z0-9-]+$/.test(url))
    throw new Error('Expected a Sky Sports netball season article');
  const html = await fetchTextWithinLimits({
    url,
    label: 'NSL fixtures',
    timeoutMs: 20_000,
    maxBytes: 4 * 1024 * 1024,
    init: { redirect: 'error' },
  });
  return articleBody(html, url, 2027);
}

async function refresh() {
  const prior = await readFile(output, 'utf8').catch((error) => {
    if (error.code === 'ENOENT') return '[]';
    throw error;
  });
  const previous: UKGame[] = JSON.parse(prior);
  const html = await sky(drawSource);
  const resultSource = process.argv[2] || drawSource;
  const scores = parseScores(resultSource === drawSource ? html : await sky(resultSource), 2027);
  if (resultSource !== drawSource && !scores.length) throw new Error('No NSL results recognised');
  const games = reconcileDraw(parseDraw(html, previous), previous, scores, resultSource);
  // Keep the last good draw if any round or score cannot be reconciled.
  const json = JSON.stringify(games, null, 2) + '\n';
  if (json !== prior) {
    await writeFile(output + '.new', json);
    await rename(output + '.new', output);
  }
  console.log(
    games.length,
    'NSL matches,',
    games.filter((g) => g.checkTime && !g.result).length,
    'starts under review,',
    games.filter((g) => g.result).length,
    'reported scores',
  );
}

refresh().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
