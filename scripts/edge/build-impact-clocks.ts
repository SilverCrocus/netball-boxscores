import { readFileSync, writeFileSync } from 'node:fs';
import { publishedClocks } from './impact-clocks';

const results = publishedClocks(
  JSON.parse(readFileSync('data/results/index.json', 'utf8')),
  JSON.parse(readFileSync('data/results/starting-bibs.json', 'utf8')),
);
writeFileSync('data/results/impact-clocks.json', JSON.stringify(results) + '\n');
