# CentrePass on Cloudflare

Active service as of 26 December 2026. The site is [www.centrepass.io](https://www.centrepass.io/). Use [architecture](../architecture.md) for data ownership and [performance](../performance.md) for limits and measurements.

## Service inventory

| Component | Current configuration |
| --- | --- |
| Registrar | Porkbun. Keep the registration and renewal there. |
| Zone | Cloudflare full setup for `centrepass.io`. Delegation goes to `harlan.ns.cloudflare.com` and `sara.ns.cloudflare.com`. Preserve the Google verification TXT record. |
| Hostnames | Cloudflare Worker Custom Domains for `centrepass.io` and `www.centrepass.io`. Cloudflare manages their proxied DNS records and certificates. HTTP upgrades to HTTPS. The Worker redirects apex page requests to www with a 308. |
| Browser analytics | The zone configuration rule `centrepass_disable_rum` disables automatic RUM script injection for the two CentrePass hostnames. Keep the Worker’s script policy restricted to its own origin. Check in a real browser with an HTML navigation request. |
| Deployment | Worker `centrepass` and Workers Static Assets. [cloudflare.config.ts](../../cloudflare.config.ts) holds public IDs and bindings. Direct deployments use the same script name. The workers.dev endpoint serves that release with indexing disabled. |
| Database | Supabase project `netpulse` in Sydney. Hyperdrive `centrepass-web` connects to the session pooler over port 5432 with certificate and hostname verification, caching disabled and five origin connections. |
| Public data | `ASSETS` for the normalised archive and `PUBLIC_MATCHES` for the rebuildable KV cache `centrepass-public-match-cache`. Never store private data there. |
| Runtime | `RELEASE` is the Git commit. `DB` supplies the scoped Hyperdrive connection. `AUTH_LIMIT`, `QUERY_LIMIT`, and `AI_LIMIT` enforce separate limits. `AI` supplies Workers AI. |
| Previous origin | The Render service was suspended at handoff. The domain has no dependency on that origin. It is not a hot standby. |

## Publish a release

1. Review the working tree and changes to [the report list](../../scripts/edge/refresh-results.ts). Run the checks below with Node 24 and a disposable local database. The full browser test needs the published 2026 Super Netball and Glasgow fixtures. Account tests use the loopback development Worker and synthetic accounts only.
2. Check the database functions only if their contract changes. A normal website deployment does not run migrations, publish competitions, alter the registrar, or provision a new database.
3. Commit the release. Use a clean checkout of that commit. If the shell defines `GITHUB_SHA`, it must match the checkout. Authenticate the Cloudflare CLI to the same account as [the config](../../cloudflare.config.ts). Check the dry run for the exact script and all bindings.
4. Deploy once, then verify the commit through both endpoints. An authorised upload of the same prebuilt Worker and versioned asset manifest through Cloudflare is also supported. CI builds both stacks. The repository does not auto-deploy this Worker from GitHub.

```sh
npm ci
npx prisma generate
npm run check
npm run performance:validate
npm audit --audit-level=moderate
npm run build:cloudflare
npx cf deploy --prebuilt --dry-run
```

After the intended release has passed its checks, publish those prebuilt assets and run the read-only probes.

```sh
npm run deploy:cloudflare -- --prebuilt
export PERF_EXPECTED_RELEASE_SHA="$(git rev-parse HEAD)"
npm run smoke:production -- --base-url https://www.centrepass.io \
  --expected-commit "$PERF_EXPECTED_RELEASE_SHA" --phase published \
  --output-dir ".artifacts/smoke-$PERF_EXPECTED_RELEASE_SHA"
CP_SITE_URL=https://www.centrepass.io npm run test:site
```

Use `npx playwright install chromium` once or set `CP_BROWSER_CHANNEL=chrome` for an installed Chrome. The account test defaults to local Chrome. Use `PW_CHROMIUM=1` to use Playwright's Chromium for that test.

## Verification and incident checks

- Compare [liveness](https://www.centrepass.io/api/health) and [readiness](https://www.centrepass.io/api/readiness). Both must report the same commit and `runtime=cloudflare`. Readiness exercises the publication, analytics and session functions. A model outage leaves deterministic answers available.
- Check `dig +short NS centrepass.io`, both HTTPS addresses and a nested path with a query string. Cloudflare proxy IPs can change. Verify the Custom Domain binding and the certificate instead of pinning IPs.
- Confirm the [2026 league](https://www.centrepass.io/competitions/suncorp-super-netball/2026), [Glasgow pools](https://www.centrepass.io/competitions/commonwealth-games-netball/glasgow-2026/pools), [Constellation Cup](https://www.centrepass.io/competitions/constellation-cup/2026) and [next draw](https://www.centrepass.io/competitions/suncorp-super-netball/2027/matches). Ask for Grace Nweke's goals in SSN 2026. The checked launch reports have 667 across 14 appearances. Open a row to verify its box score.
- In Workers observability, filter to the `centrepass` service and current version. Review errors, CPU, request counts and database timings. Use aggregate counts. Do not copy raw request bodies, cookies, database URLs or credentials to incident evidence.
- For a 503, check database readiness, pool capacity and Supabase certificate trust. Do not make private data public or serve a stale publication to bypass an outage. For a 429, check the request class, rate limit and daily inference counter. A 404 for an unavailable match or a raw `/_reports/` path is expected.
- The [navigation monitor](navigation-performance-monitoring.md) checks exact releases. Its existing GitHub workflow runs the default branch. When that branch and the deployment differ, use the deployed checkout locally and supply its SHA explicitly.

## Database access

[provision.ts](../../scripts/edge/provision.ts) installs private views, seven callable functions, and two small service tables. It verifies the approved Supabase project and refuses mismatched role ownership or direct table privileges. It does not replace the Prisma migration chain. Keep the login's random secret inside Hyperdrive and authorised secret storage.

For a database contract change, use the existing production target guard in a trusted shell. Supply `DATABASE_ENVIRONMENT=production`, the approved `EXPECTED_PRODUCTION_PROJECT_REF`, the distinct `REJECTED_PREVIEW_PROJECT_REF` and the guarded database URLs from secure storage. The owner connection needs trusted CA certificates. Initial installation also requires a distinct random `CENTREPASS_EDGE_PASSWORD`. Run `npm run edge:provision -- --production --check` first. It rolls back its transaction. After reviewing the checks for the intended change, use `npm run edge:provision -- --production --apply`. Never use a production owner URL as a Worker binding. Subsequent provisioning preserves the login password. Rotating a credential requires a coordinated Hyperdrive update and a readiness check.

## Match publication

The [ingestion script](../../scripts/edge/refresh-results.ts) lists approved feeds, source links and draw sizes. Run `npm run results:refresh` on a branch to refresh public records. An offline run can set `CP_FEED_ARCHIVE` to a trusted directory of numbered public feed JSON files. Review draw changes, identity links and any additions or removals in `data/results/` and `public/_reports/` together. Review [Performance coverage](../player-performance.md) and the list of omitted games from `npm run performance:validate`. The starting bibs in `data/results/starting-bibs.json` are offline inputs and stay outside `public/`. Run `npx vitest run src/edge` and the release checks before deploying.

The dynamic path updates only already published fixtures. A schedule addition, new finals draw, participant change or new competition needs a reviewed index update. During a reporting outage verified finals can survive in KV. A live score is provisional. Partial records and missing attempts must not become zeros. Glasgow publication and corrections still use the [governed procedures](../README.md). Never restart a second writer casually.

## Search costs and privacy

A normal question does not call a language model. For unfamiliar metric wording, the current Worker uses [Gemma 4 on Workers AI](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) with a checked, four-field response. It never accepts generated SQL. The Worker permits 30 queries, three classification attempts and five account attempts per minute per client in their respective rate-limit scopes. The database permits 200 classification attempts across the site per UTC day. A failed attempt still uses a slot.

The optional `OPENAI_API_KEY` secret selects [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) instead. It is unset at launch. Before changing providers, update the visible [privacy explanation](../../src/site/about.tsx), check the provider budget and test the structured response. Never put a model key in Git, Vite client variables or the HTML.

## Rollback and containment

Use the [Cloudflare version rollback](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/) for a code or asset regression. Select a previously verified version of `centrepass` compatible with current database and KV bindings. Restore it to 100% traffic, check the observed SHA, then repeat liveness, readiness, match and sign-in checks. Keep the Custom Domains and delegation in place. Version rollback does not revert external data, secrets or schema changes.

For an incorrect competition, use the corresponding publication or correction process. For a feed-only edition, deploy the last verified archive or remove the edition from the configured list. Keep account and match history intact. If Hyperdrive or PostgreSQL is at fault, restore the scoped connection before considering an application rollback.

Restoring the old Render service would be a separate migration. It requires a healthy origin, verified database and feature flags, a single writer, the old smoke suite and valid host certificates before changing either website binding. Do not remove the active Worker domains while that service is suspended.
