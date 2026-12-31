# CentrePass Performance

The [live method](https://www.centrepass.io/about#performance) describes the player ratings in the Cloudflare app. Version 2 compares recorded contributions with the mix of positions a player actually covered. It cannot measure the score a team would have achieved with a different player.

The former individual Impact rating is now CentrePass Performance. See [Impact research](impact.md) for the separate model of team changes under replacement. Previous ranking URLs, including `?stat=impact` and `?metric=centrepass_impact`, continue to show Performance.

| Figure | What it reports | Eligibility |
| --- | --- | --- |
| CentrePass Performance | Combined individual actions relative to position, on a scale centred at 50 | 30 verified minutes |
| Attack and defence | Two independently standardised components of the same actions | 30 verified minutes |
| Raw plus-minus | Team points scored minus points conceded during the player’s time on court | Any verified appearance |
| Adjusted plus-minus | Experimental association with team margin, in points per 60 | 120 verified minutes in at least three matches of a completed league with 20 verified matches and four clubs |

A five-minute spell at −8 contributes exactly −8 to raw plus-minus. Both plus-minus figures stay outside the individual rating. Short appearances still supply the actions and court time that were recorded. The player gets no rating from that appearance alone. Raw per-minute and per-60 plus-minus rates are withheld until the selected window contains at least 30 verified minutes.

Ask for “Alice Teague-Neeld time by position” or “How many minutes did Alice Teague-Neeld play at GA?” to query elapsed time. “Official minutes” requests the rounded box-score measure. The internal `courtTime` measure counts seconds. The interface displays minutes and seconds. A zero in one position is a verified absence from that position. A missing interval has no value.

## Which minutes count

[The replay](../src/lib/sport/court.ts) starts from the 14 starting bibs, applies simultaneous substitutions and position changes together and splits the clock at each change. It uses actual period lengths, including extra time. A shot on a change boundary counts against the outgoing lineup unless only the incoming lineup includes the shooter in GS or GA. At the start of a period the new lineup applies. That convention cannot resolve every ambiguous event within a second.

A valid replay requires a completed game, seven unique starting bibs per side, consistent player and team IDs, an eligible shooter on every shot and a reconciled scoreboard for every period and the match. Individual time must agree with rounded official minutes to within 60 seconds per period and for the match. Full-match participation must agree as well. A discrepancy withholds the entire match from court-time calculations. Visible box scores retain the official minutes.

The [2026 New Zealand checks](../src/lib/sport/nz-lineups.ts) allow a vacant bib only for the recorded exit and return in two documented short-handed spells, [Stars in Q3](https://www.starsnetball.co.nz/premiership/news/latest/steel-bounce-back-with-compelling-win-over-stars.html) and [Magic in Q4](https://anzpremiership.co.nz/premiership/news/latest/mystics-post-first-win-to-retain-hobbiton-cup.html). No player receives minutes for a vacant position. The [Stars v Magic report](https://anzpremiership.co.nz/premiership/news/latest/stars-consolidate-winning-momentum-as-veterans-take-centre-stage.html) records Kate Walsh finishing at goal keeper. The provider omits her entry event. Her five minutes, the final position and Leana de Bruin's departure support an inferred entry at 10:07 in Q4. The replay identifies this inference. An amended substitution log takes priority.

[Report ingestion](../scripts/edge/refresh-results.ts) keeps starting IDs for linked fixtures in the offline [starting bibs](../data/results/starting-bibs.json), outside public assets. [Compilation](../scripts/edge/court-archive.ts) stores only plus-minus and seven time totals per player in the release index, plus eligible season estimates. The server checks publication status, identities, scores and permissions before attaching these to full player lines. Raw substitutions and starters retain separate coverage rules. Team lines, quarters, shooting windows and bench-only players receive no synthetic zero. See [wire format](../src/lib/sport/data.ts) and [publication gates](../src/edge/reports.ts).

## Individual calculation

1. Use one competition edition. For a recent window, select the last N actual appearances per player before excluding unverified observations. Never fill a missing match by silently extending the window.
2. Sum the [action values](../src/lib/sport/performance.ts) and verified seconds before converting to a per-60 rate. A missing required action invalidates the observation. Misses equal attempts minus goals. Other feeds equal the positive difference between feeds and assists. A Super Shot contributes two points. Gains already include intercepts. Zero attempts incur no accuracy penalty.
3. For each component, fit a reference rate for each of the seven bibs using weighted least squares. Each row contains the player’s fraction of time in each position, weighted by total minutes. A one-minute prior at the observed role mean stabilises rare combinations. Only players meeting the minimum enter the fit. The reference rate for a player is the time-weighted mean of those fitted rates.
4. Calculate the player’s difference from that reference. Divide by the square root of the bib-weighted residual variances, with a floor of one squared unit per bib. Cap at ±3 standard deviations. Multiply by 10 for the unadjusted gap in rating points.
5. Publish **50 + gap × minutes / (minutes + 240)**, rounded to two decimal places. At 30 minutes one ninth of the gap counts. At 60 minutes one fifth counts. At 240 minutes half counts. Apply this to attack, defence and combined values separately. The overall score is calculated from the combined actions before standardisation. Filter by club or primary bib only after calculating benchmarks.

| Action | Weight | Component |
| --- | ---: | --- |
| Scoreboard point | +0.668390 | Attack |
| Miss | −0.327317 | Attack |
| Goal assist | +0.775194 | Attack |
| Other feed | +0.059439 | Attack |
| Centre pass receive | +0.020848 | Attack |
| Turnover | −0.709026 | Attack |
| Gain | +0.803938 | Defence |
| Penalty | −0.275229 | Defence |
| Rebound | +0.533749 | Split by share of time at GS or GA versus other bibs |
| Pickup | +0.355342 | Defence |

The coefficients describe associations in the historical reports. A pickup may coincide with a gain. Rebound location, marking pressure and off-ball work are incompletely observed. The same coefficients are used in international series, with local benchmarks and much smaller cohorts. Comparisons across competitions need particular care.

## Adjusted plus-minus

[The offline lineup model](../scripts/edge/lineup-model.ts) fits stint margin per 60 with duration in hours as weight. The predictor includes a home term, opposing club indicators and signed indicators for the 14 players. The implementation multiplies out the denominator before fitting. A five-minute run is never converted into a full game in the regression target. Appearance-level player indicators are scaled by the smaller of 1 and seconds played in the match divided by 900. Diagonal penalties of 1, 3 and 30 apply to the home, club and player terms respectively. They are conservative modelling choices. Only the player term is displayed.

Closely linked lineups can make players difficult to separate. The estimate excludes ambiguous games, uses a complete season fit and disappears if the publication is withdrawn or the eligible source records change. Recent windows use individual ratings and raw margins only. Newly completed eligible fixtures can gain verified time on refresh. Rebuild the archive to fit a completed season.

## Reproduce and check

Run `npm run performance:validate` from the repository root. It needs the checked-in archive and no external services. It reconstructs every included game, checks the stored metrics, refits the action coefficients and repeats the chronological checks. Use `npx vitest run src/edge` for the synthetic substitution, publication and natural language tests. The original Next.js [version 1](../src/lib/player-impact.ts) is retained for database-only consumers.

With the ANZ Premiership included, 160 of 166 completed reports with player data pass the replay checks, including all 32 New Zealand games and 57 of 60 Australian Super Netball games in 2026. The 38 Glasgow scores and UK schedule lack individual reports and stay outside this denominator. The New Zealand archive supplies time by position and plus-minus. CentrePass does not apply the Australian player performance model to it.

- **Action weights.** The fit used 3,654 player-quarters of 2025 Super Netball with at least 60 seconds of exposure. Regulation quarters only. Control for time in each bib, club, opponent and home side. Fit signed actions with non-negative coefficients after removing those effects. Choose the penalty by five match-block folds within 2025. In 3,540 player-quarters in 2026, weighted same-quarter mean squared error fell from 103.00 for those controls alone to 86.17 with actions. The match score is partly built from the scoring actions, so this is a descriptive check.
- **Stability across time.** Split each regular season after rounds 2, 4, 6, 8 and 10. Recompute the benchmarks independently on each side. Compare the earlier rating gap with later unshrunk performance, weighted by later verified minutes. Of the priors from 0 to 600 minutes in 60-minute steps, 240 minimised 2025 root mean squared error. In 2026 the error was 10.72 points without adjustment, 8.90 with 120 minutes and 8.76 with 240. For early exposures from 30 to under 120 minutes the error went from 12.54 to 9.50. The 359 checks cover 82 players with overlapping windows. The short subset contains 95 checks. These are repeated observations.
- **Future team results.** Forecast regulation margins for 40 matches in 2026 rounds 5–14 using prior regular rounds and the starting sevens. Mean absolute error was 8.48 scoreboard points for clubs and home court alone, 8.50 with the individual ratings and 8.68 with the lineup model. These results give no reason to blend adjusted plus-minus into Performance or to market the rating as a match predictor.

For changes to coverage or inputs, follow the [release runbook](runbooks/cloudflare.md). Review exclusions and unexpected role changes before accepting a new archive. A new calibration sample or a change of rating scale needs an explicit version and a new evaluation period.
