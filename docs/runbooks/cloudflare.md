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

[provision.ts](../../scripts/edge/provision.ts) installs private views, eight callable functions, and two small service tables. It verifies the approved Supabase project and refuses mismatched role ownership or direct table privileges. It does not replace the Prisma migration chain. Keep the login's random secret inside Hyperdrive and authorised secret storage.

For a database contract change, use the existing production target guard in a trusted shell. Supply `DATABASE_ENVIRONMENT=production`, the approved `EXPECTED_PRODUCTION_PROJECT_REF`, the distinct `REJECTED_PREVIEW_PROJECT_REF` and the guarded database URLs from secure storage. The owner connection needs trusted CA certificates. Initial installation also requires a distinct random `CENTREPASS_EDGE_PASSWORD`. Run `npm run edge:provision -- --production --check` first. It rolls back its transaction. After reviewing the checks for the intended change, use `npm run edge:provision -- --production --apply`. Never use a production owner URL as a Worker binding. Subsequent provisioning preserves the login password. Rotating a credential requires a coordinated Hyperdrive update and a readiness check.

## Google sign-in

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), configure the audience and branding for CentrePass and create a **Web application** client. Register `https://www.centrepass.io/api/auth/callback/google` as an authorized redirect URI. Use a separate client for [local development](../../README.md#start-a-local-worker). The Worker requests only `openid email`. See [Google’s OpenID Connect guide](https://developers.google.com/identity/openid-connect/openid-connect).
2. Before deploying the Worker, follow [Database access](#database-access) to install `centrepass_web.google_login` and update the session functions. The existing `User`, `Account` and `Session` tables need no Prisma migration. Keep `centrepass_web.start_session` private.
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) on `centrepass`. Keep both out of client builds and source control. Follow [Publish a release](#publish-a-release). The Worker shows the button only when both values are present on the canonical site or loopback. The readiness check then verifies access to the Google database function.
4. Check **Continue with Google** on the sign-in and registration screens. Cancel once and confirm password sign-in still works. With a test account, start from a match and confirm that Google returns you to it. For existing accounts, sign in with a password, select **Connect Google** in **My CentrePass** and choose the same email. Check that saved items survive sign-out and the next Google sign-in.

Removing Google access prevents users who signed up only with Google from signing in again. Keep the identity records when rotating credentials or rolling back a release.

## Match publication

The [ingestion script](../../scripts/edge/refresh-results.ts) lists approved feeds, source links and draw sizes. Run `npm run results:refresh` on a branch to refresh public records. An offline run can set `CP_FEED_ARCHIVE` to a trusted directory of numbered public feed JSON files. Review draw changes, identity links and any additions or removals in `data/results/` and `public/_reports/` together. Review [Performance coverage](../player-performance.md) and the list of omitted games from `npm run performance:validate`. The starting bibs in `data/results/starting-bibs.json` are offline inputs and stay outside `public/`. Run `npx vitest run src/edge` and the release checks before deploying.

The dynamic path updates only already published fixtures. A schedule addition, new finals draw, participant change or new competition needs a reviewed index update. During a reporting outage verified finals can survive in KV. A live score is provisional. Partial records and missing attempts must not become zeros. Glasgow publication and corrections still use the [governed procedures](../README.md). Never restart a second writer casually.

### Domestic leagues

- For the 2026 New Zealand archive, run `npm run results:refresh -- anz-premiership`. This selects the 30 regular and two finals reports and preserves unrelated publications. Check the six rows against the [league ladder](https://anzpremiership.co.nz/premiership/fixtures-results/ladder.html). Review the [three documented lineup cases](../../src/lib/sport/nz-lineups.ts) when a report changes. Do not carry these adjustments into another game or season.
- For the [2026 UK season](https://www.centrepass.io/competitions/netball-super-league/2026), review the [snapshot](../../data/results/nsl-2026.json) against the [round listings](https://www.netballsl.com/fixtures-and-results/?round=2026-round-1&season=2026), the report linked by each game, the [standings](https://www.netballsl.com/standings/?season=2026) and [player totals](https://www.netballsl.com/statistics/?team=all&position=all&season=2026) for 2026. Use league scores ahead of broadcaster listings. Specific checks include the Leeds 43–70 Lightning result on 6 March, the [Leeds v Forest date](https://netball.therhinos.co.uk/article/866/match-day-fan-information---nottingham-forest-friday-24th-april) on 24 April and [Thunder 54–51 Pulse](https://www.netballsl.com/fixtures/soft-gentle-grand-final/) in the Grand Final. Check extra time in rounds 4, 10 and 13. Use the venue's date and time for starts.
- Each UK player entry has a slug, name, positions and club registrations. A club code alone records a match-only player. Full registrations add appearances and the counts in [NSLCounts](../../src/lib/sport/nsl.ts). G and M are one-point makes and misses. SS and SSM cover two-point attempts. Each made SS adds one goal and two points. The Dragons filter supplies Bethan Partridge's totals without penalties. Preserve missing fields as null. A match row holds the player slug, club, one-point goals, rebounds and optional sourced details. Breaks store the period number and cumulative scores in home-away order. Retain a source for every supplement. Use `attempts` only for a known combined shot count with no split by range. Keep attempts unknown when individual misses exceed the club total. The [offline check](../../scripts/edge/uk-reconcile.ts) first removes every field listed in `calculated`, then rebuilds it from the remaining evidence. Check the cited cumulative totals against the end of the relevant round. Keep replacements with no season totals in the unallocated balance. When a newly published count replaces a calculation, remove that field from `calculated` and add the report link. The [archive tests](../../src/edge/uk-archive.test.ts) check scoring, eight ladder rows, player coverage, club transfers, team sheets, video references and query behaviour. Review any change to those counts before updating the assertions.
- Match [video references](../../data/results/nsl-2026-video.json) to the league fixture slug, date and teams. A Sky replay can be listed where viewing is restricted. Keep observations separate from listings. Timestamps are seconds into the public YouTube recording. Use `fromRound` for commentary from a different match. Record shot times only for complete player counts in the named category, and check every total against the team line. Recheck a conflicting report against the footage, include a note and preserve the official result and season table. A team sheet records selections only. Rebuild calculated fields after changing a source count and verify the [archive tests](../../src/edge/uk-archive.test.ts) before shipping.
- For the 2027 UK draw, run `npm run results:uk`. If Sky Sports publishes a separate season roundup, pass its full HTTPS article URL after `npm run results:uk --`. This command updates the checked-in draw only after every round, date, ordered pair and score reconciles. Schedule changes require a new release. Keep broadcaster scores provisional. A changed start or score needs a source check before updating the saved fixture. Keep the [conflict list and corrections](../../scripts/edge/uk-draw.ts) aligned with the matching host listings and [tests](../../src/edge/uk-draw.test.ts). Only remove a time flag after the conflict is resolved. Review the generated diff and run the checks above.
- [UK result checks](../../src/edge/uk-results.ts) use the existing `PUBLIC_MATCHES` cache on visitor requests. Checks start 90 minutes after the scheduled start, at most every 15 minutes per fresh cache entry in the first day and every six hours for the next six days. They read the public article’s structured list in the background. A subsequent request can display the score. This depends on Sky Sports adding results in the expected format. A different results article needs a reviewed source change and tests. There is no UK play-by-play feed. If a score changes, the site holds it back until a reviewed entry in the versioned draw supersedes the conflict. An outage or rate limit preserves prior scores and defers retries.
- For 2027 HCF Super Netball, the [published draw](https://netball.com.au/sites/netballnation/files/2026-10/2027_SN_Fixture_A4_201026_V3C.pdf) fills missing venues only for an exact fixture, date and pairing. For a [regular-season shootout](https://netball.com.au/news/super-netball-innovates-2027), check the official report and ladder first. Record the match ID, both provider team IDs, tied regulation score, shootout totals, awarded points and source in `reviewed` in [australia.ts](../../src/edge/australia.ts). A supplier reporting a fifth period or an altered regulation score needs separate verification of its format before publication. Leave the decider pending in the meantime.

## Search costs and privacy

A normal question does not call a language model. For unfamiliar metric wording, the current Worker uses [Gemma 4 on Workers AI](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) with a checked, four-field response. It never accepts generated SQL. The Worker permits 30 queries, three classification attempts and five account attempts per minute per client in their respective rate-limit scopes. The database permits 200 classification attempts across the site per UTC day. A failed attempt still uses a slot.

The optional `OPENAI_API_KEY` secret selects [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) instead. It is unset at launch. Before changing providers, update the visible [privacy explanation](../../src/site/about.tsx), check the provider budget and test the structured response. Never put a model key in Git, Vite client variables or the HTML.

## Rollback and containment

Use the [Cloudflare version rollback](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/) for a code or asset regression. Select a previously verified version of `centrepass` compatible with current database and KV bindings. Restore it to 100% traffic, check the observed SHA, then repeat liveness, readiness, match and sign-in checks. Keep the Custom Domains and delegation in place. Version rollback does not revert external data, secrets or schema changes.

For an incorrect competition, use the corresponding publication or correction process. For a feed-only edition, deploy the last verified archive or remove the edition from the configured list. Keep account and match history intact. If Hyperdrive or PostgreSQL is at fault, restore the scoped connection before considering an application rollback.

Restoring the old Render service would be a separate migration. It requires a healthy origin, verified database and feature flags, a single writer, the old smoke suite and valid host certificates before changing either website binding. Do not remove the active Worker domains while that service is suspended.
