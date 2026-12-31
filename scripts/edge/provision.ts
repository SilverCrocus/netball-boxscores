import { readFile } from 'node:fs/promises';
import { Client } from 'pg';
import { verifyProductionTargets } from '../production-target-guard';
import { APPROVED_PRODUCTION_PROJECT_REF } from '../lib/glasgow-production-guard';

const role = 'centrepass_edge';
const schema = 'centrepass_web';
const endpoints = [
  'directory()',
  'lines(text)',
  'timeline(text)',
  'register(text,text,text)',
  'login(text,text,text)',
  'google_login(text,text,text,boolean)',
  'account(text,text,text,boolean)',
  'take_inference()',
];

async function provision() {
  const local = process.argv[2] === '--local';
  const apply = process.argv[3] === '--apply';
  if (
    (!local && process.argv[2] !== '--production') ||
    process.argv.length !== 4 ||
    (!apply && process.argv[3] !== '--check')
  ) {
    throw new Error('Use --local|--production with --check|--apply.');
  }
  const url = new URL(process.env.DIRECT_URL ?? '');
  if (local) {
    if (
      !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      !/^\/centrepass_(dev|test)$/.test(url.pathname) ||
      process.env.DATABASE_ENVIRONMENT === 'production'
    ) {
      throw new Error('Local provisioning requires a loopback CentrePass test or dev database.');
    }
  } else {
    if (
      process.env.DATABASE_ENVIRONMENT !== 'production' ||
      verifyProductionTargets().expectedProjectRef !== APPROVED_PRODUCTION_PROJECT_REF
    ) {
      throw new Error('Unexpected production target.');
    }
  }
  url.search = '';
  const client = new Client({
    connectionString: url.toString(),
    ssl: local ? false : { rejectUnauthorized: true },
    application_name: 'centrepass_provision',
    connectionTimeoutMillis: 10_000,
  });
  try {
    await client.connect();
    await client.query("begin; set local lock_timeout='3s'; set local statement_timeout='15s'");
    if (local) {
      await client.query(
        'create schema if not exists extensions; create extension if not exists pgcrypto with schema extensions',
      );
    }
    const existing = (
      await client.query(
        `
      select r.rolname, r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication
        or exists(select from pg_auth_members m where m.member=r.oid) as elevated,
        shobj_description(r.oid,'pg_authid') as marker from pg_roles r where rolname=$1`,
        [role],
      )
    ).rows[0];
    const namespace = (
      await client.query(
        "select obj_description(oid,'pg_namespace') as marker from pg_namespace where nspname=$1",
        [schema],
      )
    ).rows[0];
    const marker = 'CentrePass web v1';
    if (existing || namespace) {
      if (existing?.marker !== marker || namespace?.marker !== marker || existing.elevated) {
        throw new Error('Role or schema ownership check failed.');
      }
    } else {
      await client.query(`create schema centrepass_web;
        create role centrepass_edge login noinherit nocreatedb nocreaterole connection limit 10;
        comment on role centrepass_edge is 'CentrePass web v1';
        comment on schema centrepass_web is 'CentrePass web v1';
        alter role centrepass_edge set statement_timeout='6s';
        alter role centrepass_edge set idle_in_transaction_session_timeout='8s';
        alter role centrepass_edge set search_path=pg_catalog;`);
      // A new local cluster can require SCRAM, too. Supply its own
      // CP_LOCAL_DATABASE URL explicitly. Never reuse a production secret locally.
      const localTarget =
        local && process.env.CP_LOCAL_DATABASE ? new URL(process.env.CP_LOCAL_DATABASE) : undefined;
      if (
        localTarget &&
        (localTarget.host !== url.host ||
          localTarget.pathname !== url.pathname ||
          localTarget.username !== role)
      )
        throw Error('Local role target mismatch.');
      if (!local || localTarget) {
        const password = local ? localTarget?.password : process.env.CENTREPASS_EDGE_PASSWORD;
        if (!password || !/^[a-zA-Z0-9_-]{40,100}$/.test(password))
          throw new Error('Missing new role password.');
        // Do not interpolate a password into a Node query string, file or argument.
        await client.query(`create function pg_temp.provision_secret(secret text) returns void
          language plpgsql as $f$ begin execute format('alter role centrepass_edge password %L',secret); end $f$`);
        await client.query('select pg_temp.provision_secret($1)', [password]);
      }
    }
    await client.query(
      'revoke all on schema centrepass_web from public; grant usage on schema centrepass_web to centrepass_edge',
    );
    for (const file of ['sports.sql', 'account.sql']) {
      await client.query(await readFile(new URL(file, import.meta.url), 'utf8'));
    }
    await client.query(`revoke all on all tables in schema centrepass_web from public,centrepass_edge;
      revoke all on all functions in schema centrepass_web from public,centrepass_edge;
      grant execute on function ${endpoints.map((name) => schema + '.' + name).join(',')} to centrepass_edge`);
    const unsafe = await client.query(
      `
      select 1 from pg_class c join pg_namespace n on c.relnamespace=n.oid
      where n.nspname in ('public','analytics','centrepass_web') and c.relkind in ('r','v','m','p')
      and has_table_privilege($1::name,c.oid,'select,insert,update,delete,truncate,references,trigger') limit 1`,
      [role],
    );
    if (unsafe.rowCount) throw new Error('Unexpected table permission.');
    const {
      rows: [grants],
    } = await client.query(
      `
      select has_function_privilege($1::name,'centrepass_web.google_login(text,text,text,boolean)','EXECUTE') as google,
             has_function_privilege($1::name,'centrepass_web.start_session(text,text)','EXECUTE') as helper`,
      [role],
    );
    if (!grants.google || grants.helper) throw new Error('Unexpected account function permissions.');
    // Production roles created by Supabase's postgres may not be SET ROLE targets.
    // Exercise every public read under the owner, then verify login grants separately.
    if (local) await client.query('set local role centrepass_edge');
    const {
      rows: [check],
    } = await client.query(`
      with data as materialized (select centrepass_web.directory() d)
      select json_array_length(d->'editions') editions, json_array_length(d->'matches') matches,
        json_array_length(centrepass_web.lines(null)) lines,
        (centrepass_web.timeline('missing') is null and centrepass_web.account('missing') is null) denied
      from data`);
    if (!check.denied || (!local && (!check.editions || !check.matches || !check.lines)))
      throw new Error('Data checks failed.');
    await client.query(apply ? 'commit' : 'rollback');
    console.log(JSON.stringify({ mode: apply ? 'installed' : 'rolled back', ...check }));
  } finally {
    await client.end();
  }
}

provision().catch((e) => {
  // Postgres error contexts can include statements and parameter values.
  console.error('Web access provisioning failed.', e.code ?? e.name, e.position ?? '', e.routine ?? '');
  process.exitCode = 1;
});
