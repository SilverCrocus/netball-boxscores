# CentrePass Impact research

**Status on 28 December 2026** — keep individual Impact and wins added unpublished. [CentrePass Performance](player-performance.md) is the unchanged, position-adjusted individual rating. Old rankings and comparison URLs still open that rating. Search explains the decision with verified playing time and the team forecast test. It can also rerun a shared question under the new name.

Impact asks how a club’s expected regulation scoring margin would change if teammates covered a missing player’s minutes. A backup who can cover most of the job should reduce the estimate, even for a highly rated player. Identical Performance scores can therefore imply different losses on different clubs. A change in ladder position also depends on opponents, other clubs’ results and tie breaks.

## Reproduce the original study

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

## Replacement experiment and evidence explorer

Run the following after the original history download. The two additional fetch commands cache a minimal record of each external match and optional older display names. The analysis itself runs offline. Omitting the New Zealand cache skips its independent check. A partial cache must be completed before analysis. Python verification needs NumPy.

```sh
npm run impact:labels
npm run impact:rotations
npm run impact:evidence
python3 scripts/research/impact/verify.py
```

Open `.artifacts/impact-evidence/CentrePass-Impact-evidence.html` locally. The directory also contains the following evidence.

| File | What it lets you check |
| --- | --- |
| `players.csv`, `match-ledger.csv`, `replacements.csv` | Each player, club, season, match, time on the bench and projected replacement. Match clocks use seconds. Plans use minutes in a 60-minute game. The published Impact column is deliberately empty. |
| `profiles.json` | Individual and reserve components, every inferred seven, interval counts, exact alternative solutions, omitted matches, model sensitivity and reasons for caution. |
| `archive.csv` | Each source, content digest, replay failure and separate participation decision. |
| `absences.csv`, `rotation-check.csv`, `realised-minutes.csv`, `extra-minutes.csv` | Recorded outcomes, forecasts using earlier matches, calibration group, expected and actual minutes. Negative error changes favour the revised model. |
| `tests.json`, `assessment.json` | Signed inputs, recipients, omitted time, projection errors, exclusions, comparison groups, paired intervals, model checks and recognition benchmarks. |

### Definition and data boundaries

The estimate is the player’s rate at her usual share of regulation time, less the value of the teammates taking extra time and the positional reserve estimate for unfilled minutes. A positive estimate means a smaller expected scoring margin without the player. The estimand is conditional on the proposed rotation. Coaching decisions, availability and player interactions are not random. Neither a high Performance score nor a strong team identifies a replacement effect.

1. [Plan the minutes](../scripts/research/impact/cover.ts) with the observed seven and workload rules from the earlier study. Fill remaining gaps using only players already seen on that club’s court. Retain the other six for a single absence and find a valid one-to-one assignment to seven bibs. Prefer fewer bib changes. Weight the remaining choices by the geometric mean of one plus role minutes for new or moved players. The previous two seasons add half and one quarter of their minutes by provider ID. Cap total workload at the highest share previously played in any match in that window or this season. Allocate simultaneous requests together. An opening in one bib can require a teammate to move first.
2. [Price the minutes](../scripts/research/impact/quality.ts) by regressing player-game Net Points per hour on fractions at all seven bibs, own club, opponent and player, weighted by hours. Club terms get a seven-player-hour penalty, player terms four hours toward the athlete’s own history. The two previous seasons contribute by duration with the newest weighted twice as heavily. The second fit centres both sevens, the starting lead and the last-quarter lead within each match. It adjusts the scoreboard toward the event model with a 30-hour penalty. These design choices are assumptions. A full-game player has no independent within-game variation. Shrinkage can produce a number even when the data alone cannot.
3. Price unnamed time with the historical same-position average of players below half their team’s available time, excluding the absent players. Show the size of the pool. Fail if a needed reference is missing. Do not assign this time to an invented teammate.
4. [Evaluate absences](../scripts/research/impact/trials.ts) under the original pre-round cutoff, three-hour buffer, regular definition, home adjustment and club penalty. Fit separate nonnegative conversions on the 59 development games in 2020–22. The revised coefficient is 0.23536. Resampling whole development rounds within season 10,000 times puts the middle 95% between zero and 0.610. 349 draws hit zero. The actual identities of missing regulars are supplied after the game. Actual minutes only score the allocation after it is made.
5. The main comparison is one missing regular across both clubs in 2023–26, rounds 5–14. Keep the original 0.25-point improvement hurdle against clubs. Require the paired 95% ranges for error against clubs and against the revised player-only adjustment to be below zero, then repeat on a genuinely new season. These years had already been examined in prior development. Failing this test does not establish zero value. Even a successful forecast would still require an individual evidence check.

### What the scores show

| Test | Games | Club error | Revised error | Change | Paired 95% range |
| --- | ---: | ---: | ---: | ---: | ---: |
| Single absence | 51 | 8.424 | 8.587 | +0.163 | −0.306 to +0.608 |
| First absence in the group, off the list | 23 | 10.477 | 10.947 | +0.471 | −0.285 to +1.153 |
| Usually plays at least 90% | 7 | 11.430 | 10.898 | −0.532 | −2.013 to +1.204 |
| Expanded single absences | 62 | 8.718 | 8.891 | +0.173 | −0.219 to +0.555 |
| Multiple absences | 29 | 7.997 | 7.117 | −0.880 | −1.654 to −0.105 |

The revised adjustment beat clubs in 26 of 51 games and got the direction right in 27. The player-only adjustment missed by 8.446 points. Adding replacements changed its error by +0.142 with a range of −0.112 to +0.398. The previous workload model missed by 8.344. An improvement when several regulars sit out cannot be assigned to any one player. Ranges pair forecasts on each fixture and resample full rounds within season, including rounds with no absences. The comparisons overlap. They do not cover all uncertainty about selection of the method.

The expanded sample adds eight games in round four or finals and three with verified participation but a rejected full replay. [Participation recovery](../scripts/research/impact/outcomes.ts) independently compares the starting sevens and substitutions with quarter and total participation, and reconciles team and shot scoring. 48 of 61 rejected games met that weaker standard across the archive. None entered training. The single-absence comparison has no future anonymous player guessed from the target team sheet.

A separate [recognition check](../scripts/research/impact/recognition.ts) uses the seven starters and three reserves from Netball Australia’s [awards history](https://netball.com.au/history/australian-netball-awards) and [2026 awards](https://netball.com.au/news/horjus-crowned-liz-ellis-diamond). Of 70 selections, 69 met the regular rule. The top tens matched 36 selections with the revised estimate, 39 with the individual term alone and 33 with time alone. Against unselected teammates within ten percentage points of playing time, the revised estimate favoured the honouree in 109 of 142 pairs. Pairs reuse athletes. The selections were already known and never enter either fit. Awards do not tell us how a team would perform without a player.

### What the minutes show

The distance from the actual rotation is half the sum of absolute differences across players, including unnamed minutes. Multiply game fractions by 60. A value of 50 means 50 of the team’s 420 player-minutes must move. The capped plan leaves gaps, so filling them can only help this comparison. A second benchmark distributes all available time across the same prior squad in proportion to unused capacity, without a role model.

| Rotation test | Games | Old plan | Spare capacity | Revised | Change vs spare capacity and paired 95% range |
| --- | ---: | ---: | ---: | ---: | ---: |
| Australian Super Netball, 2023–26 | 51 | 60.92 | 64.07 | 52.84 | −11.24 [−15.17, −7.43] |
| New Zealand ANZ Premiership, 2020–26 | 46 | 65.51 | 66.02 | 56.63 | −9.39 [−12.98, −5.73] |

Australia’s projected recipients accounted for 1,545 of 2,222 displaced minutes of realised additional time, up from 1,133. The revised plan used earlier sevens for 65.4% of demand, inferred a further 30.9% and left 3.7% unmatched. It beat the spare-capacity benchmark in 42 Australian and 39 New Zealand matches. Neither the score forecasts nor calibration use New Zealand players. Only 212 of 280 completed New Zealand fixtures passed the complete replay check. Exclude reviewed vacancies and inferred substitutions from this seven-person benchmark even if the public site can present them with an explanation.

Extra checks followed the first results. Artificially hiding every earlier spell played without the missing regular also removes off-only players from the prior squad. Among players usually on court at least 90% of the time, this masked test moved error from 70.24 to 67.49 minutes in seven Australian cases and from 75.63 to 83.97 in six New Zealand cases. A separate [minutes-only check](../scripts/research/impact/supplement.ts) investigated 39 rejected New Zealand shot clocks. Keep the original period lengths, require four quarters, team and player identity, valid simultaneous substitutions, seven occupied bibs, and agreement with official quarter and match minutes within one minute. Of 34 usable outcomes, 14 were early, 15 had no missing regular, two had multiple absences and three had a single missing regular. All three played over 94% before their absence. Revised error was higher in all three, averaging 68.89 minutes versus 51.26 for spare capacity. These cases enter no calibration, training or primary result.

### How to verify an individual finding

[Identify the contrast](../scripts/research/impact/identification.ts) between a player and the exact named replacement mix normalised to one hour. Remove game means and test the unpenalised design with all regulation shifts and again with time within five points. Use the close subset for support only. Conditioning score outcomes on remaining close would distort the comparison. If a contrast is not identified, the report supplies a vector of changes to the coefficients that moves the comparison by one point per hour and leaves every centred fitted value unchanged to within 0.000001. This proves ambiguity under this design. Large coefficients can mean the practical effect is tiny. If identifiable, equivalent minutes are 60 divided by the variance factor of the contrast in the hours-weighted design. They measure information rather than elapsed time.

The 691 club and season records cover 212 distinct players in 2020–26. Of 401 regulars, 315 have a separable full-game comparison, 157 also have a close comparison and 30 keep both when every match is removed in turn. Dropping projected entrants under a minute raises the last count to 90. Of the 244 missing a close comparison, 73 recover it at ten points and 145 recover it if ability is assumed constant across three seasons. Those checks answer different questions and overlap.

[Player checks](../scripts/research/impact/profiles.ts) also report unmatched minutes, loss of identification on deletion, disagreement with the unshrunk fit and changes of sign on deletion or removal of history. Resample complete season matches 2,000 times, refitting rates and the proposed cover, using a new draw of the points conversion each time. Earlier seasons stay fixed. Withhold a direction if fewer than 97.5% of refits exist or the central 95% touch zero. These are sensitivity ranges rather than causal confidence intervals. Only Jess Anstiss in 2020 and Steph Fretwell in 2024 cleared every individual check. This strict screening rule is exploratory. A failure does not mean the player is unimportant. A pass does not override the league forecast test.

In the 2026 regular season Latanya Wilson was off for 41:05 in 13 verified Adelaide games, including 40:53 while leading by at least 16. The remaining 12 seconds were at +6. No time was within five. Including finals adds 13 close seconds. Full regulation comparisons lose identification if match 129490502 is dropped, but this dependency disappears after omitting entrants projected under one minute. Jamie-Lee Price played every regulation second in 13 verified games. For both players the four 15-minute entries, starting bib and personal change log in the other fixture also indicate a full game. Those rejected team replays remain excluded.

### Public boundary

`npm run impact:clocks` derives only the 2025 and 2026 regular-season bench times, margin contexts and counts of games with both close on and off time. `npm run performance:validate` checks those facts against the published archive. [Search](../src/lib/sport/impact-evidence.ts) requires one player, the right club and the exact verified matches with scoring and on-court coverage. It falls back to the aggregate historical test if coverage changes. The private report, estimated rates, substitute names, raw game replays and resampling results are outside the public build.
