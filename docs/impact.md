# CentrePass Impact research

**Status on 27 December 2026** — keep individual Impact and wins added unpublished. [CentrePass Performance](player-performance.md) is the unchanged, position-adjusted individual rating. Old rankings and comparison URLs still open that rating. Search explains the change and offers to rerun a shared CentrePass Impact question using the new name.

Impact asks how a club’s expected regulation scoring margin would change if teammates covered a missing player’s minutes. A backup who can cover most of the job should reduce the estimate, even for a highly rated player. Identical Performance scores can therefore imply different losses on different clubs. A change in ladder position also depends on opponents, other clubs’ results and tie breaks.

## Reproduce the study

Run the following from the repository root with Node 24 and the project dependencies installed.

```sh
npm run impact:history
npm run impact:backtest
npx vitest run src/edge/impact-research.test.ts
npm run performance:validate
```

The [fetcher](../scripts/research/history.ts) checks the [Champion Data catalogue](https://mc.championdata.com/data/competitions.json), identifiers, 56 regular matches and four finals per season for 2017–24. It fetches serially and resumes a cache under `.artifacts/ssn-history/`. It rechecks cached timelines against the draw. A fresh directory is needed to fetch corrections to an unchanged fixture. The 2025 and 2026 inputs use the repository’s normalised reports and starting bibs. The backtest runs offline. Neither command accesses a customer database, publishes a competition or deploys a Worker.

Open `.artifacts/impact-study/CentrePass-Impact.html` locally. The same directory has the results below.

| Output | Contents |
| --- | --- |
| `archive.csv`, `coverage.csv` | Fixture identifiers, input digests, period lengths, exclusion reasons and counts by season |
| `forecasts.csv` | Regulation home margin, cutoff, sample size, club, lineup and opening-seven estimates. Block 15 groups all finals after round 14 |
| `absences.csv` | Conditional forecasts, absent provider IDs and covered player-seconds. An empty support flag means the fixture involved multiple absences |
| `player-evidence.csv` | Verified time in seconds, role coverage and possible additional minutes per typical match. Includes 2026 and Wilson’s earlier seasons |
| `substitutions.csv` | Single changes with comparable two-minute windows and prior player observations |
| `validation.json` | Parameters, error, uncertainty, support checks and sensitivities |

## Which records count

[Replay](../src/lib/sport/court.ts) reconciles scores, shooters, simultaneous bib changes and player minutes. The first run verified **539 of 600** fixtures, including 424 of 480 fetched from 2017–24. It excluded 33 for minutes, 21 for shooters, six for lineups and one with only two periods. Twelve verified games before 2020 have at least one regulation period more than 30 seconds from 15 minutes. Keep the recorded clocks. The 2017 Net Points values were uniformly zero, so omit those observations from Net Points models.

The study treats 2017–19 as a separate stress test because [rolling substitutions](https://act.netball.com.au/news/suncorp-super-netball-rule-changes) and the [Super Shot](https://vic.netball.com.au/news/deep-dive-progression-suncorp-super-shot) arrived in 2020. It selects parameters on 2020–22 and tests them on 2023–24. Previously examined 2025–26 seasons are a separate recheck. Training and absence labels require verified replays. The opening comparison can still use independently reconciled starting sevens and four-quarter scores. Of 400 regular fixtures in rounds 5–14, 358 passed replay.

## Forecast and replacement

1. [Freeze the fit](../scripts/research/forecasts.ts) at the start of each round. Use earlier verified regular rounds of the same season with a three-hour buffer. The club model regresses regulation margin on a home term and signed club indicators. The ridge penalties are 1 for home and 10 for clubs, with the latter chosen using the development seasons.
2. Compare a regularised [within-match model](../scripts/research/fit.ts), share of team minutes and Net Points above a role benchmark. The within-match fit removes each match’s mean, adjusts for the lead at the start of a spell and allows a separate final-period effect. Full-match players have no within-match variation. The exposure adjustment discounts appearances shorter than a quarter.
3. The selected input is the difference between regulation Net Points and expected Net Points for the observed time in all seven positions, divided by hours played plus four. The league role rates use weighted least squares on earlier players’ time by position. This calculation uses provider Net Points independently of the public Performance weights.
4. A regular played at least three earlier games and at least half the club’s verified regulation seconds. A target with zero regulation seconds identifies an absence retrospectively. This supplies only the missing IDs to the conditional forecast. It cannot distinguish an unavailable player from a coaching choice. Measure the error once per game.
5. [Rebuild prior sevens](../scripts/research/rotations.ts) using only the same club’s earlier lineups. Retain every unaffected player. Initially require their original bibs, then test observed permutations with the fewest changes. Divide the time among ties by prior seconds. The workload version limits each entrant to their prior maximum share of a match and scales simultaneous replacements together. Uncovered minutes make no adjustment to the club forecast. Their actual effect remains unknown.
6. Multiply the absent-minus-incoming rate by the fraction of a typical match covered. Sum across the rotation and convert to scoreboard points. Subtract the home club’s loss and add the away club’s loss. The original multiplier was 0.01990 using the opening seven versus the usual rotation. The [exploratory workload model](../scripts/research/absence.ts) instead fitted a nonnegative slope of 0.34947 on 59 development games with absences.

## Evidence and decision

The first test reduced mean absolute error from 8.026 to 8.003 points over 38 affected games in 2023–24. Its paired range included zero. It missed the provisional 0.25-point gain, despite enough fixtures, lower root mean squared error and a small improvement in 2025–26. The following results are exploratory because the workload variant was investigated after seeing that test.

| Workload comparison | Games | Clubs only | With replacements | Change in error | 95% range |
| --- | ---: | ---: | ---: | ---: | ---: |
| One missing regular | 51 | 8.424 | 8.344 | −0.081 | −0.349 to +0.169 |
| At least two missing | 29 | 7.997 | 6.917 | −1.080 | −1.655 to −0.506 |
| Both groups, 2023–26 | 80 | 8.270 | 7.827 | −0.443 | −0.755 to −0.130 |
| Round four and finals, all single | 8 | 9.138 | 9.572 | +0.433 | −0.159 to +0.858 |

Changes use unrounded values. Lower error is better. The [paired bootstrap](../scripts/research/evaluate.ts) resamples whole rounds within each season 10,000 times with seed 20261227. Each year’s finals are one block. Repeated players and overlapping training sets limit independence. The ranges omit the uncertainty of model selection.

Among the 51 single absences, only 17 had at least 70% workload coverage and 60 comparable close minutes across three games before the target. Error fell by 0.342 points, with a range from −0.936 to +0.199. Only 16 of 60 regulars passed those provisional overlap checks at the end of 2026. A [separate check](../scripts/research/substitutions.ts) held the other 13 positions fixed and avoided crossing a Super Shot boundary. Higher prior adjusted Net Points agreed with the direction of the change in scoring margin in 72 of 145 decisive two-minute comparisons. Coaches select the timing.

For Wilson, 15 of 16 Adelaide games passed in 2026. She was off for 41:18, including just 0:13 with the teams within five points. Match 129490102 has 60 official minutes for Wilson but a conflicting shooter record, so the study omits it. Observed cover for 85% of her minutes with fixed bibs rose to 95% with switches and fell to 67% with workload limits. These percentages measure how much of her time has an observed alternative. They cannot tell us how well the replacement would perform.

For a future test, freeze the workload model before observing results. Use confirmed availability before the match if independently recorded. Evaluate individual absences separately from multiple absences and retain a club-only baseline. Recheck rule changes before applying the model to a new season. Do not infer wins or rank changes from an unsupported margin estimate.
