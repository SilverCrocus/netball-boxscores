# Analytics and Ask CentrePass database roles

> **Earlier Node and Render service.** Use [the Cloudflare runbook](cloudflare.md) for the live site. The instructions below cover the previous service and its recovery checks.

CentrePass analytics live in the private `analytics` Postgres schema. A
Supabase project may be configured to expose `public` through the Data API, but
schema exposure, PostgreSQL grants, and RLS are separate controls. New tables
also must not be assumed to receive automatic Data API access. Verify the
project's actual exposed schemas and effective privileges instead of relying on
a platform default.

Do not add `analytics` to the exposed-schema setting. The migration revokes
implicit `PUBLIC`, `anon`, `authenticated`, and `service_role` access. Any
future Data API route must receive an explicit, reviewed grant alongside its
RLS policy.

The reviewed views use PostgreSQL's owner-run view behavior inside that private schema. This lets the server-side analytics login query a deliberately small surface without receiving `SELECT` on source tables. If a view is ever moved into an exposed schema, redesign its access policy and use `security_invoker = true` before release.

Two separate server credentials are required:

- `centrepass_analytics` / `ANALYTICS_DATABASE_URL`: `SELECT` only on the explicit view allowlist in `scripts/provision-analytics-role.sql`.
- `centrepass_stats_operations` / `STATS_OPERATIONS_DATABASE_URL`: no relation privileges and `EXECUTE` only on the rate-limit reservation and telemetry functions.

Do not reuse `DATABASE_URL`, `DIRECT_URL`, or either scoped credential for the other responsibility.

Both scoped runtime URLs must use the Supavisor **transaction pooler** endpoint (normally port `6543`) and store the exact Prisma compatibility settings: `pgbouncer=true`, `connection_limit=5` for analytics or `2` for operations, and `pool_timeout=5`. The application reapplies the same values when constructing each client; the production guard rejects a stored mismatch rather than relying on the override. This avoids prepared-statement collisions and prevents either public feature from opening an unbounded process-local pool. `DIRECT_URL`, Prisma migrations, both provisioning scripts, and owner-level verification must use Supabase's direct connection or Supavisor session mode instead; never run DDL or role administration through transaction mode.

## Provision or rotate

1. Generate two independent random passwords in the deployment secret manager. Do not put them in shell history, `.env`, a migration, or this repository.
2. Connect to the direct Supabase Postgres endpoint (or Supavisor session mode) as the database owner. Do not use the transaction pooler for migrations or role administration.
3. Configure the protected owner libpq service/password files in
   [`production-environment.md`](production-environment.md). Have the secret
   manager materialize two additional mode-`0600` psql variable files: one
   containing only the safely quoted `analytics_password` variable and one
   containing only the safely quoted `operations_password` variable. Do not
   construct either file in shell history. Run the provisioning scripts in the
   same psql session as their matching variable file:

   ```bash
   PGSERVICE=centrepass-production-direct psql --no-psqlrc \
     --file "$ANALYTICS_PSQL_VARIABLE_FILE" \
     --file scripts/provision-analytics-role.sql

   PGSERVICE=centrepass-production-direct psql --no-psqlrc \
     --file "$OPERATIONS_PSQL_VARIABLE_FILE" \
     --file scripts/provision-stats-operations-role.sql
   ```

   File paths are non-secret arguments; database URLs and password values never
   enter the process argument list. The secret-manager lifecycle must remove
   both variable files after provisioning, and they must never enter release
   evidence.

4. Store the two dedicated Supavisor transaction-pooler connection strings in the server-side deployment secret manager. Never expose either through a `NEXT_PUBLIC_` variable or browser bundle. The runtime adds the required Prisma pool parameters without logging the resulting URLs.
5. Generate an independent `STATS_RATE_LIMIT_SECRET` of at least 32 random characters. It is used for domain-separated HMACs and must not be reused as a database password.
6. Keep `ANALYTICS_FEATURES_ENABLED=false` and `ASK_CENTREPASS_ENABLED=false` until both role checks and readiness probes pass. Ask CentrePass requires analytics.
7. Restart the web service, verify readiness, enable analytics, verify again, then enable Ask CentrePass and verify again.

Both scripts are idempotent for password rotation. The analytics script enforces `NOINHERIT`, `NOBYPASSRLS`, read-only transactions, a two-second statement timeout, an `analytics`-only search path, and an exact view allowlist. The operations script enforces `NOINHERIT`, `NOBYPASSRLS`, a two-second statement timeout, an empty search path, no relation privileges, and an exact two-function allowlist.

The migration also removes existing and future `public`-schema privileges for `PUBLIC`, `anon`, `authenticated`, and `service_role`. Prisma migrations run as `postgres`, so that owner's current grants and default privileges are repaired directly. Hosted Supabase manages `supabase_admin`; `postgres` is not expected to be a member and this migration deliberately does not try to alter that role's defaults. Audit those provider-owned defaults and object ownership separately. Provider defaults alone are not a release blocker because they affect only objects created by that owner. Block release if a CentrePass application object is unexpectedly owned by `supabase_admin`, if a current application object has an effective broad grant, or if Prisma migrations are not running as `postgres`. The existing trigger functions continue to run as triggers; callers do not need direct `EXECUTE` on them.

## Verification

As the database owner, verify neither current nor `postgres`-owned future Data API privileges remain broad:

```sql
SELECT table_schema, table_name, grantee, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
ORDER BY table_name, grantee, privilege_type;

SELECT namespace.nspname AS schema_name, relation.relname AS sequence_name,
       CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(acl.grantee) END AS grantee,
       acl.privilege_type
FROM pg_catalog.pg_class relation
JOIN pg_catalog.pg_namespace namespace ON namespace.oid = relation.relnamespace
CROSS JOIN LATERAL pg_catalog.aclexplode(
  COALESCE(relation.relacl, pg_catalog.acldefault('S', relation.relowner))
) acl
WHERE namespace.nspname = 'public'
  AND relation.relkind = 'S'
  AND (
    acl.grantee = 0
    OR pg_catalog.pg_get_userbyid(acl.grantee) IN ('anon', 'authenticated', 'service_role')
  )
ORDER BY sequence_name, grantee, acl.privilege_type;

SELECT
  defaults.defaclrole::regrole AS owner,
  defaults.defaclobjtype,
  CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(acl.grantee) END AS grantee,
  acl.privilege_type
FROM pg_catalog.pg_default_acl defaults
CROSS JOIN LATERAL pg_catalog.aclexplode(defaults.defaclacl) acl
WHERE defaults.defaclnamespace = 'public'::regnamespace
  AND defaults.defaclrole = 'postgres'::regrole
  AND (
    acl.grantee = 0
    OR pg_catalog.pg_get_userbyid(acl.grantee) IN ('anon', 'authenticated', 'service_role')
  )
ORDER BY owner, defaults.defaclobjtype, grantee, acl.privilege_type;

SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
ORDER BY routine_name, grantee;

-- Read-only audit of provider-owned defaults. Record the result; do not try to
-- mutate the hosted provider role from a Prisma migration.
SELECT
  defaults.defaclrole::regrole AS owner,
  defaults.defaclobjtype,
  CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(acl.grantee) END AS grantee,
  acl.privilege_type
FROM pg_catalog.pg_default_acl defaults
CROSS JOIN LATERAL pg_catalog.aclexplode(defaults.defaclacl) acl
WHERE defaults.defaclnamespace = 'public'::regnamespace
  AND defaults.defaclrole = pg_catalog.to_regrole('supabase_admin')
  AND (
    acl.grantee = 0
    OR pg_catalog.pg_get_userbyid(acl.grantee) IN ('anon', 'authenticated', 'service_role')
  )
ORDER BY defaults.defaclobjtype, grantee, acl.privilege_type;

SELECT namespace.nspname AS schema_name, relation.relname AS object_name,
       relation.relkind, owner.rolname AS owner
FROM pg_catalog.pg_class relation
JOIN pg_catalog.pg_namespace namespace ON namespace.oid = relation.relnamespace
JOIN pg_catalog.pg_roles owner ON owner.oid = relation.relowner
WHERE namespace.nspname IN ('public', 'analytics')
  AND owner.rolname = 'supabase_admin'
ORDER BY schema_name, object_name;
```

The first four queries must return no effective grants to the Data API roles. The provider-default query is evidence only; the ownership query must return no CentrePass application objects. In particular, verify `cp_prepare_legacy_match_write`, `cp_sync_legacy_match_foundation`, and `cp_validate_competition_topology` have no direct Data API execution grant. Do not enable either feature flag if the effective-grant or ownership audit fails.

Connect as the analytics login and verify:

```sql
SHOW default_transaction_read_only;
SHOW statement_timeout;
SHOW search_path;

SELECT count(*) FROM analytics.competition_directory;
SELECT count(*) FROM analytics.player_match_read;

-- Both statements must fail.
SELECT count(*) FROM public."Match";
DELETE FROM analytics.ranking_snapshot WHERE false;
```

Connect as the operations login and verify:

```sql
SHOW statement_timeout;
SHOW search_path;

-- Must succeed with a 64-character hexadecimal HMAC.
SELECT * FROM analytics.reserve_stat_query_rate_limit(repeat('a', 64));

-- Both statements must fail.
SELECT count(*) FROM analytics.query_rate_limit_bucket;
SELECT count(*) FROM analytics.player_match_fact;
```

Run query-plan checks through a separate protected libpq service/password-file
entry for the same allowlisted analytics login used by the application, with
known fixture IDs:

```bash
PGSERVICE=centrepass-production-analytics psql --no-psqlrc \
  --set=competition_id='COMPETITION_ID' \
  --set=position='GA' \
  --file scripts/check-analytics-query-plans.sql
```

Record execution time, buffers, and row estimates. Add materialized views only after these plans show a measured need.

## Rotation and rollback

- Rotate either database credential by re-running only its provisioning script, updating only its deployment secret, and restarting the connection pool.
- Rotate `STATS_RATE_LIMIT_SECRET` independently. Rotation changes future HMACs and intentionally resets the effective rate-limit identity.
- Revoke immediately with `ALTER ROLE centrepass_analytics NOLOGIN;` or `ALTER ROLE centrepass_stats_operations NOLOGIN;` if a credential is suspected to be exposed.
- `ASK_CENTREPASS_ENABLED=false` disables Ask CentrePass while leaving other analytics available. `ANALYTICS_FEATURES_ENABLED=false` disables the complete analytics surface and implicitly disables Ask CentrePass.
- Neither kill switch removes snapshots, record history, telemetry, or invalidation state.

References:

- [Supabase Data API security](https://supabase.com/docs/guides/database/secure-data)
- [Supabase Prisma troubleshooting and pooler guidance](https://supabase.com/docs/guides/database/prisma/prisma-troubleshooting)
- [Supabase custom schemas](https://supabase.com/docs/guides/api/using-custom-schemas)
- [Supabase 2026 Data API exposure change](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)
