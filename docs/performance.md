# CentrePass performance and cost

Updated 26 December 2026. The [Worker runbook](runbooks/cloudflare.md) is the operating reference. Compare only measurements from comparable deployments, devices, routes, time windows and cache states.

## What happens on a page load

The Worker serves React HTML with a public sports directory. Navigation runs in the browser. Images and bundled files use Workers Static Assets. Stats tables, account state and match details load separately. Rankings use season summaries. When a fan switches screens before a summary arrives, the browser [shares the pending read](../src/site/context.tsx) only for the exact edition and history selection. It discards it on completion or after a 15-second timeout. This avoids cancelling and reissuing the same request on fast taps. Timed shooting questions load a dedicated shot index. The browser fetches newer scores while the page is visible and a match is active or close to starting.

[The publication query](../src/edge/catalogue.ts) builds the current PostgreSQL directory in a single statement and checks its digest. When nothing has changed, the database sends only the revision and a null payload. A local rehearsal measured about 125 kB for a directory and 96 bytes for a confirmation before the additional coverage metadata. This comparison measures the database response size.

[Anonymous page reuse](../src/edge/public-response.ts) has a ten-minute upper bound. Eligibility requires the same release and a newly validated database revision on every request. The Worker bypasses reuse for credentials, cookies, arbitrary query strings, personal pages, questions, live fixtures, pending feed updates and unverified detailed reports. Calendar downloads and account actions are separate. A failed validation cannot serve the cached page. Inspect `Server-Timing` for `directory` and, when eligible, `render`. These measurements do not include all browser rendering and data requests.

[Question calculations](../src/lib/sport/questions.ts) select the relevant fixture IDs, player IDs, requested measurements and their input fields before building player rankings. They retain opponent lines for team differentials. The [coverage tests](../src/edge/answers.test.ts) compare every selectable player measure against the full match rows, including derived metrics and time-based rates. Single-quarter records across several seasons require four period reports per season. Check those separately from ordinary season searches when reviewing CPU use.

## Measurement

[The navigation monitor](runbooks/navigation-performance-monitoring.md) uses pointer, keyboard and touch. It checks 10 transition groups with one excluded warmup and 20 measured samples per group. It stops route timing at a changed URL and meaningful main heading. This measures route feedback. Check data readiness independently with `npm run test:site`. The previous Next.js stack required a React Server Components prefetch for some transitions. Cloudflare ships the Vite routes together, so the Worker gate checks for zero such requests.

```sh
PERF_BASE_URL=https://www.centrepass.io \
PERF_EXPECTED_RELEASE_SHA="$(git rev-parse HEAD)" \
PERF_SAMPLES=20 PERF_ENFORCE_BUDGETS=true npm run monitor:navigation
```

Use a checkout of the exact public release. The [workflow](../.github/workflows/navigation-performance.yml) runs from the default branch and expects its SHA unless overridden. Local browser results and one-off diagnostics cannot establish production percentiles. The thresholds in [the monitor](../src/lib/navigation-performance-monitor.ts) include a 2,000 ms route p95, 150 ms acknowledgement p95, no runtime or unexpected network errors, and complete evidence.

## Database decision

**Keep PostgreSQL for this release.** The account still needs other Supabase projects. A D1 copy beside the current project saves no compute cost. Retiring just this project's Micro instance could remove about **US$9.81 per average month** if the organisation's shared credit continues to be consumed by other projects. This calculation uses 730 hours at [US$0.01344 per hour](https://supabase.com/docs/guides/platform/manage-your-usage/compute). The [Pro plan](https://supabase.com/pricing) and its US$10 shared monthly compute credit remain. Actual invoices depend on project hours, credits, taxes and additional usage.

The launch database measured about 53.2 MiB before the small web schema. That fits the current [D1 Free per-database size limit](https://developers.cloudflare.com/d1/platform/limits/). Size alone does not settle the decision. A complete replacement also needs the account and session boundary, publication rules, PostgreSQL functions, import receipts, analytics, existing saves, migration/restore procedures and an alternative for PostgreSQL-specific tooling.

`npm run profile:d1` runs a disposable local D1 experiment with the released season summaries. It inserts 3,004 public player and team performance rows, builds indexes and verifies the answer before comparing work. No remote D1 database or account records are involved.

| Query | Table scan | With indexes | With season totals |
| --- | ---: | ---: | ---: |
| One player's season | 3,004 | 17 | — |
| Match box score | 3,004 | 23 | — |
| Top five scorers | 4,228 | 1,305 | 5 |

The values are rows read. The small experiment occupied 364,544 bytes including its indexes and summary. It is a sample of the workload. It excludes the rest of the database, network overhead, authentication and index maintenance in a live system. At 10,000 leaderboard reads per day, the indexed version would read about 13.05 million rows. The summary would read 50,000. Refreshing summaries adds write costs.

- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) includes 5 million reads per day, 100,000 writes per day and 5 GB of account storage on Free. Paid includes 25 billion reads and 50 million writes a month and 5 GB of storage. Limits are shared.
- [Workers](https://developers.cloudflare.com/workers/platform/pricing/) and [CPU limits](https://developers.cloudflare.com/workers/platform/limits/) are separate from the DNS zone's plan. Workers Paid starts at US$5 per account per month. If a new subscription were needed solely for a database migration, the illustrative saving falls to about US$4.81 before usage charges. A subscription already required for the website adds no new base cost for D1. The billing plan was not visible to the deployment integration.
- [Hyperdrive](https://developers.cloudflare.com/hyperdrive/platform/pricing/) includes 100,000 database queries per day on Free. [KV](https://developers.cloudflare.com/kv/platform/pricing/) includes 100,000 reads and 1,000 writes per day on Free. Each query or key can count separately from a website request.
- The [Workers AI allowance](https://developers.cloudflare.com/workers-ai/platform/pricing/) includes 10,000 neurons per account per day. [Gemma 4](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) lists US$0.10 per million input tokens and US$0.30 per million output tokens. The 200-attempt daily limit is a separate application cap. Other applications share the allowance. Usage beyond the available allocation depends on the account plan.

Before considering a database cutover, compare representative usage over a full billing cycle and test a private restore, read parity, identity mapping, account access, correction handling and rollback. Do not stop the original database to realise a theoretical saving.
