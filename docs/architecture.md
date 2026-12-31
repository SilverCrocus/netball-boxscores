# CentrePass architecture

Updated 28 December 2026. [Operations and recovery](runbooks/cloudflare.md) covers the live service. The repository also retains the previous Node application and the governed import tools.

## Website and request path

[www.centrepass.io](https://www.centrepass.io/) runs on the Cloudflare Worker `centrepass`. Porkbun holds the registration. The authoritative zone and both website hostnames are on Cloudflare. Requests for pages on the apex go to the canonical HTTPS host with their path and query string preserved.

```text
Browser
  Cloudflare DNS and TLS
    Workers Static Assets                    bundled scripts, styles, fonts, media
    centrepass Worker                        pages, JSON, calendar, sign-in
      Vite + React                           HTML and browser navigation
      Hyperdrive -> Supabase PostgreSQL      publication state, accounts, saved matches
      Workers Static Assets                  verified match reports
      Champion Data -> Workers KV            active draw and final reports
      Sky Sports -> Workers KV               provisional UK results
      Workers AI                             optional metric classification
```

- [Cloudflare config](../cloudflare.config.ts) binds the Worker, domains, static assets, Hyperdrive, KV, AI, rate limits, release ID and sampled logs. [Vite](../vite.config.mts) builds client and server bundles. The Worker owns HTML and API routes and denies direct access to `/_reports/`.
- [Worker routing](../src/edge/worker.ts) applies origin redirects, request limits, response headers, [health](https://www.centrepass.io/api/health), [readiness](https://www.centrepass.io/api/readiness), robots and sitemap behaviour. The public HTML contains an escaped sports directory, never a signed-in user. [React](../src/site/client.tsx) hydrates that page. Account and report requests use separate endpoints.
- [Routes](../src/lib/sport/routes.ts) resolve the series and edition before a deep link. A match selects its own edition. Changing season retains a player or team when the target roster supports it. The default is the most recent Super Netball season that has started.
- Scores, draws, medal rounds and pool tables, profiles, rankings, records, comparisons, match reports and replays share the components in [src/site](../src/site/). A calendar download includes a 30-minute reminder. Account reminders are saved selections. The service sends no reminder email.

- [CentrePass Performance](player-performance.md) uses full-match, verified time by position for player ratings. The online app calculates the same benchmark for profiles, search, comparisons and rankings. The experimental adjusted plus-minus fit runs offline on the completed league archive.

## Publication and provenance

The [Prisma schema](../prisma/schema.prisma) and [migration ledger](../prisma/migrations/) own the relational data. A `CompetitionSeries` has editions. Each edition has rules, stages, groups, standings, entries and rosters. Match slots resolve teams. Periods, box scores, scoring events and coverage attach to each match. A roster can include a reserve who never played.

The [sports access functions](../scripts/edge/sports.sql) filter published editions, active entries, published stages and real fixtures. The Glasgow gate also checks its 12 teams, 38 fixtures, 76 slots, four stages, stage topology and successful applied import receipt. A per-match coverage record takes precedence over a season default. A missing statistic stays unavailable.

[Report ingestion](../scripts/edge/refresh-results.ts) accepts a fixed list of public draws. It checks counts, IDs, teams, scores, time periods, shots and individual scoring totals. [The index](../data/results/index.json) contains teams, player references and match metadata. [Report assets](../public/_reports/) provide per-match events and separate season, period and clock summaries. They contain public sports data. The archive is versioned with the Worker.

- For 2026 Super Netball, a report can fill a legacy season-wide gap only when the published match ID, source feed, home and away teams, official quality and scores agree. A withdrawn match, specific partial override, corrected result, or missing field blocks supplementation. The database remains the fallback for its permitted fields. Starters and substitutions need their own coverage.
- The other Super Netball seasons and international series have independent, explicitly configured publications. They use provider IDs and reviewed [roster links](../src/edge/rosters.ts). Uncertain names stay separate. A new database edition takes precedence over a duplicate feed edition.
- The 2026 [ANZ Premiership](https://anzpremiership.co.nz/premiership/fixtures-results/ladder.html) combines 30 league games and two finals from feeds `13022` and `13023`. The ladder awards three points for a win and one for a loss by up to five. The top seed hosts the winner of the elimination final. A player can represent two clubs under one athlete ID. Each box score retains the club for that match. [Replay exceptions](../src/lib/sport/nz-lineups.ts) record two short-handed spells and one inferred substitution, with links to the match accounts. This season has neither Net Points nor an Australian-trained performance rating.
- The [2026 UK archive](../data/results/nsl-2026.json) covers all 56 regular-season games and four finals in the [NSL results](https://www.netballsl.com/fixtures-and-results/?round=2026-round-1&season=2026). The [adapter](../src/edge/uk-archive.ts) shares eight clubs with the 2027 draw. Its reviewed identity links retain the correct club for each game. The [table](https://www.netballsl.com/standings/?season=2026) awards three points for a win and one for a loss by up to five points or after extra time. Finals have distinct keys so a repeat pairing cannot overwrite an earlier result.
- UK coverage has three levels. The team lines cover every match. [Player totals](https://www.netballsl.com/statistics/?team=all&position=all&season=2026) cover rounds 1–14, with 90 club registrations for 88 players. The [metrics](../src/lib/sport/nsl.ts) combine each player's clubs before dividing by appearances or attempts. The league publishes match leaders in single-point goals and rebounds. Match reports link to sources for additional figures, scores at breaks and team sheets. The [video index](../data/results/nsl-2026-video.json) maps fixture slugs to public YouTube links. Only the individual match response carries those links and the timestamps for observations. A replay link alone does not establish any player figure. Regional playback restrictions apply. The [offline reconciliation](../scripts/edge/uk-reconcile.ts) fills a count only when published totals force one answer. Match and player pages mark those fields with an asterisk. A player’s points require both shooting ranges. The fraction of points attributed to shooters counts each verified range separately. Even a fully attributed score can lack attempts and defensive stats. A named substitute may have remained on the bench. The Worker keeps these partial rows out of appearance counts, ratings, career totals and time-based queries.
- [The UK schedule](../data/results/nsl-2027.json) is a separate, versioned snapshot. [The importer](../scripts/edge/uk-draw.ts) checks 14 rounds of [Sky Sports fixtures](https://www.skysports.com/netball/news/13594826/netball-super-league-fixtures-set-for-2027-season-with-netball-super-cup-heading-to-nottinghams-motorpoint-arena) against the eight clubs and a set of host listings. Ordered team pairs identify the 56 regular-season matches. A disputed start is marked for review and blocks reminders and calendar downloads. [Request-driven score checks](../src/edge/uk-results.ts) read an allowlisted public season article after matches. They may attach a provisional score only to the published round, date and pairing. Broadcaster results are excluded from official results, tables and player statistics.
- The Australian series keeps the `suncorp-super-netball` URL through the [2027 HCF name change](https://netball.com.au/news/hcf-super-netball-na-unveils-new-naming-rights-partner). [Venue and shootout checks](../src/edge/australia.ts) apply only to the 2027 regular season. A pending shootout cannot award a draw or enter a table. A verified decider changes the winner and the published competition points without adding attempts to regulation goals.
- [The league calendar](../src/lib/sport/calendar.ts) groups fixtures by the selected time zone before calculating the Monday of each week. Match pages retain venue-local times. Published UTC start times supply calendar exports.
- Glasgow uses the governed [source bundle](../data/glasgow-2026/v1/) and production results in PostgreSQL. It has 38 final scores, pool tables and 12 squads. [Selection lists](../src/edge/glasgow.ts) use the four verified final lists from the v1 sidecar that lacked complete primary positions. [Team England](https://teamengland.org/news/clark-ready-to-seize-her-commonwealth-chance) confirmed one late replacement. The original profile stays accessible as a withdrawal. The Worker keeps unverified positions blank and counts only active selections. Player minutes, shooting and detailed plays require individual reports. Existing import, correction and unpublish procedures remain in [the index](README.md).
- [Season refresh](../src/edge/season.ts) checks eligible fixture lists on demand from seven days before a published fixture. It verifies the feed, match and both sides before accepting a live update. It stores completed, reconciled public reports in KV. In-progress numbers are provisional. Traffic drives the refresh. There is no permanent poller or guarantee of instant delivery.

## Questions and statistics

The browser sends a JSON POST to `/api/stats/query` with `question` and an optional `editionId`. The shared link uses a URL fragment. Anyone with the link can read the question.

1. [The planner](../src/lib/sport/questions.ts) resolves a competition, subject, player or team, metric, time period and filters. It can ask for clarification when names conflict or coverage is missing.
2. [The classifier](../src/edge/ask.ts) may help only when a metric is missing. The server replaces recognised entities, rejects private-looking inputs and validates the proposed field, subject, calculation and evidence phrase. The default binding uses Workers AI. The optional OpenAI path requires a server secret. Neither path sends the account, database contents or match reports to a model.
3. [The statistics code](../src/lib/sport/metrics.ts) computes values from published rows, including separate player and team totals. Every made shot counts once. A Super Shot counts twice on the scoreboard. Accuracy divides makes by attempts across the selection. An appearance requires playing time. [Timed splits](../src/lib/sport/segments.ts) use the match clock. [Thresholds and streaks](../src/lib/sport/conditions.ts) operate on the selected matches. Scores and answers include links to their evidence.
4. Only the application issues fixed, parameterised database calls. Model output cannot execute a query or supply a statistical answer. The classifier has separate per-minute and daily budgets. Rules still work during a model outage.

A question about a **single quarter** ranks individual Q1–Q4 lines. A question **by quarter** returns four independent answers. Fans can inspect the match log under each result. A combined match score adds both teams’ points. A combined goal count adds made shots. A league average per match divides by the number of fixtures, while a per-team average uses the number of participating sides. These averages require both reports for every selected match. [Medal and classification results](../src/lib/sport/placing.ts) determine tournament placings after the pool stage.

## Security and state

Hyperdrive uses verified TLS and a dedicated, non-inheriting PostgreSQL role with execute rights on eight scoped functions. [Provisioning](../scripts/edge/provision.ts) checks role ownership, refuses unexpected privileges, installs the private schema in a transaction and checks public reads. The role has no direct table grants. Owner credentials stay out of Cloudflare application code.

[Authentication](../src/edge/auth.ts) supports email and password and optional [Google sign-in](../src/edge/google.ts). Both methods use the same [account functions](../scripts/edge/account.sql) and 30-day sessions. PostgreSQL stores bcrypt password hashes and digests of session tokens. The browser uses a secure, HTTP-only, host-scoped SameSite cookie. Account POST and DELETE requests require a matching origin. Session reads and preferences bypass public caches.

The Worker starts Google’s authorization code flow with PKCE. A ten-minute HTTP-only cookie holds the verifier, state, nonce and internal return path. The Worker checks the callback state, verifies the signed ID token and requires a verified email. A Google identity is keyed by its stable subject in the existing `Account` table. The Worker discards Google tokens. A matching email cannot sign someone into an unlinked account. Connecting Google requires an explicit request from the same signed-in session and a matching email.

Supabase retains application and account data. The cache contains only public match information. The [directory cache](../src/edge/catalogue.ts) revalidates the published data with PostgreSQL on each read. A database failure cannot authorise serving a stale edition. See [performance](performance.md) for measurements and limits.

## Retained Node application

`server.ts`, `src/app/`, `src/components/`, Prisma, NextAuth, Socket.IO and `render.yaml` describe the earlier application. Its ingestion and simulation tools remain available for controlled testing. They do not serve the Cloudflare domains. Running the old ingestion process would introduce a separate writer. Keep it disabled during ordinary local development. The [Cloudflare runbook](runbooks/cloudflare.md) explains rollback and the separate requirements for restoring that stack.
