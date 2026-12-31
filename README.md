# CentrePass

[CentrePass](https://www.centrepass.io) is a netball results and statistics site. Follow a competition, check how a match unfolded or [ask a question about the published reports](https://www.centrepass.io/explore#q=How%20many%20goals%20did%20Grace%20Nweke%20score%20in%20SSN%202026%3F).

Cloudflare Workers serves the React application, APIs and static assets. Cloudflare also hosts DNS. Registration remains at Porkbun. Supabase PostgreSQL holds accounts and the governed sports data. The Worker reaches it through Hyperdrive. [Start with the docs](docs/README.md) or open the [Cloudflare runbook](docs/runbooks/cloudflare.md) for deployment and recovery.

## Start a local Worker

Use Node.js 24 and a **new disposable PostgreSQL 17 cluster** listening only on loopback. The commands below assume an empty database named `centrepass_dev`, an owner named `postgres`, port 56409 and a local owner password you set. Change the port in both URLs together. Use URL encoding for the password. Keep all production secrets out of a development checkout.

Run once in the project root. The first step verifies the empty schema and creates the three minimal compatibility roles. The second rehearses the historical baseline and retained migrations. Provisioning installs the restricted application role and functions.

```sh
npm ci
npx prisma generate
export DATABASE_ENVIRONMENT=local
export DATABASE_URL="postgresql://postgres:${LOCAL_POSTGRES_PASSWORD}@127.0.0.1:56409/centrepass_dev"
export DIRECT_URL="$DATABASE_URL"
export FRESH_MIGRATION_REHEARSAL=true
export CP_LOCAL_DATABASE="postgresql://centrepass_edge:$(openssl rand -hex 24)@127.0.0.1:56409/centrepass_dev"
npx tsx scripts/verify-fresh-prisma-migration-target.ts
npx tsx scripts/rehearse-complete-prisma-migrations.ts
npm run edge:provision -- --local --check
npm run edge:provision -- --local --apply
unset FRESH_MIGRATION_REHEARSAL DIRECT_URL DATABASE_URL
npm run dev
```

Open [127.0.0.1:4174](http://127.0.0.1:4174). Retain the generated `CP_LOCAL_DATABASE` in your private local environment. For another session, export that **same** URL and run `npm run dev`. Provisioning preserves the login on repeat runs. A local cluster with trust authentication can omit this variable on the default port.

An empty install can browse six editions and 130 fixtures from the checked-in reports. The two editions linked to published database records require local sports data. The production readiness probe intentionally reports degraded until it can read published matches and analytics rows. Keep background polling disabled for development. Remote AI is disabled in Vite. The rules engine works offline.

Email and password work without Google credentials. To test [Google sign-in](docs/runbooks/cloudflare.md#google-sign-in), register `http://127.0.0.1:4174/api/auth/callback/google` on a development Google OAuth web client. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the ignored `.dev.vars` file and restart Vite. If you already have a local database, rerun the local provisioning check and apply steps above to install the Google account function.

## Test and release

| Command | Purpose |
| --- | --- |
| `npm run check` | ESLint, TypeScript and Vitest |
| `npm run build:cloudflare` | Build client assets and the Worker |
| `npx cf deploy --prebuilt --dry-run` | Inspect prebuilt bindings and bundle size without publishing |
| `npm run test:site` | Check anonymous desktop and phone journeys against local published 2026 data |
| `npm run test:account` | Check synthetic accounts on the loopback Worker with local 2026 Super Netball data |
| `npm run profile:d1` | Measure D1 reads for sample public facts locally |
| `npm run results:refresh` | Rebuild the public archive on a review branch |
| `npm run smoke:production` | Run public release probes with the [documented target and SHA](docs/runbooks/cloudflare.md) |
| `npm run monitor:navigation` | Measure [public navigation](docs/runbooks/navigation-performance-monitoring.md) |

No database migration runs during a Worker deployment. Use [the release instructions](docs/runbooks/cloudflare.md) for the application, [architecture](docs/architecture.md) for publication gates, and [performance](docs/performance.md) for budgets and database costs.

## Code map

- [src/site](src/site/) contains the responsive interface, server rendering and browser navigation.
- [src/edge](src/edge/) contains the Worker, authorisation, match archive, live updates and question API.
- [src/lib/sport](src/lib/sport/) resolves competitions and names, defines statistics and calculates answers. Models can classify phrasing. Only application code calculates results.
- [scripts/edge](scripts/edge/) has provisioning, archive validation and checks. [prisma](prisma/) owns the original schema history.
- [cloudflare.config.ts](cloudflare.config.ts) and [vite.config.mts](vite.config.mts) define the active build.
- The earlier [Express server](server.ts), [Next.js routes](src/app/), Socket.IO and [Render settings](render.yaml) are retained for recovery. Their commands are `npm run dev:node`, `npm run build`, `npm start` and `npm run smoke:server-startup`. Their simulation and credential settings in [.env.example](.env.example) apply only to that stack.
