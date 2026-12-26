// Offline experiment. Runs against an in-memory workerd D1 binding. The source
// is the published sports feed only, with no connection to Supabase or accounts.
import { readFile } from 'node:fs/promises';
import { Miniflare } from 'miniflare';
import { fields } from '../../src/lib/sport/data';
import type { ProviderSummary, ReportIndex } from '../../src/lib/sport/provider';

async function run() {
  const mf = new Miniflare({
    cf: false,
    telemetry: { enabled: false },
    workers: [
      {
        config: {
          name: 'profile',
          compatibilityDate: '2026-12-15',
          manifest: {
            mainModule: 'profile.mjs',
            modules: { 'profile.mjs': { type: 'esm', contents: 'export default {}' } },
          },
          env: { BENCH: { type: 'd1', id: 'BENCH' } },
        },
      },
    ],
  });
  try {
    const db = await mf.getD1Database('BENCH');
    const publications = JSON.parse(await readFile('data/results/index.json', 'utf8')) as ReportIndex[];
    const rows = [];
    let target: number | undefined;
    for (const e of publications) {
      if (!e.games.some((m) => m.status === 'COMPLETED')) continue;
      const reports: ProviderSummary = JSON.parse(
        await readFile('public/_reports/s-' + e.feeds[0] + '.json', 'utf8'),
      );
      if (e.feeds[0] === 12949) target = e.athletes.find((a) => a[2].endsWith('van der Berg'))?.[0];
      for (const [game, lines] of Object.entries(reports))
        for (const line of lines) {
          rows.push([e.feeds[0], Number(game), ...line]);
        }
    }
    if (!target) throw new Error('No benchmark player');
    const columns = fields.map((field) => '"' + field + '" numeric').join(',');
    await db.exec('CREATE TABLE fact (season int, game int, squad int, player int, ' + columns + ')');
    const insert = db.prepare('insert into fact values (' + rows[0].map(() => '?').join(',') + ')');
    let writes = 0;
    for (let i = 0; i < rows.length; i += 100) {
      const batch = await db.batch(rows.slice(i, i + 100).map((r) => insert.bind(...r)));
      writes += batch.reduce((sum, r) => sum + r.meta.rows_written, 0);
    }
    const player =
      'select sum(goals) goals,sum(points) points,count(*) played from fact where player=? and season=12949 and minutes>0';
    const ranking =
      'select player,sum(goals) goals from fact where season=12949 and player is not null and minutes>0 group by player order by goals desc limit 5';
    const sample = async () => {
      const lookup = await db.prepare(player).bind(target).all();
      const list = await db.prepare(ranking).all();
      const box = await db.prepare('select * from fact where game=?').bind(129500301).all();
      const result = lookup.results[0];
      if (
        result.goals !== 810 ||
        result.points !== 830 ||
        result.played !== 16 ||
        list.results[0].goals !== 810 ||
        box.results.length !== 22
      ) {
        throw new Error('Benchmark disagrees with the verified match reports.');
      }
      return {
        result,
        lookup: lookup.meta.rows_read,
        leaders: list.meta.rows_read,
        match: box.meta.rows_read,
        bytes: lookup.meta.size_after,
      };
    };
    const scan = await sample();
    await db.exec('CREATE INDEX player_season ON fact (season,player,minutes,goals,points)');
    await db.exec('CREATE INDEX by_match ON fact (game)');
    const indexed = await sample();
    await db.exec(
      'CREATE TABLE totals AS SELECT season,player,sum(goals) goals FROM fact WHERE player is not null AND minutes>0 GROUP BY season,player',
    );
    await db.exec('CREATE INDEX leaderboard ON totals(season, goals DESC, player)');
    const summary = await db
      .prepare('select player, goals from totals where season=? order by goals desc limit 5')
      .bind(12949)
      .all();
    if (summary.results[0].player !== target || summary.results[0].goals !== 810)
      throw new Error('Incorrect summary');
    console.log(
      JSON.stringify(
        {
          runtime: 'local D1',
          rows: rows.length,
          writes,
          scan,
          indexed,
          summary: { leaders: summary.meta.rows_read, bytes: summary.meta.size_after },
        },
        null,
        2,
      ),
    );
  } finally {
    await mf.dispose();
  }
}
void run();
