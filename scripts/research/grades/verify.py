"""Independent arithmetic, lineup, and coverage checks. Python 3 + NumPy, project root."""
from collections import Counter, defaultdict
import csv
from pathlib import Path
import runpy

import numpy as np


if not __debug__:
    raise RuntimeError("Verification requires Python assertions.")

# Uses the earlier independent fixture reader to rebuild both leagues from
# raw timelines. No generated TypeScript design matrix or fit enters NumPy.
raw = runpy.run_path("scripts/research/impact/verify.py")
read, close = raw["read"], raw["close"]
folder = Path(".artifacts/impact-grades")
summary = read(folder / "summary.json")
players = read(folder / "players.json")
scored = read(folder / "games.json")
joint = read(folder / "joint-draws.json")
verified, history = raw["verified"], raw["histories"]
training = raw["pre_round"]
assert not summary["publication"] and not summary["validation"]["screen"]["eligible"]
assert summary["digest"] == raw["report"]["ssn"]["digest"]


def key(row):
    return row["year"], row["club"], row["id"]


def index(rows):
    result = {key(r): r for r in rows}
    assert len(result) == len(rows)
    return result


source, graded = index(raw["profiles"]), index(players)
assert source.keys() == graded.keys()
games = {t["id"]: t for t in raw["trials"]["tests"]}
assert len(games) == len(scored) == len({t["id"] for t in scored})


def physical(matches):
    # Difference of the two independent augmented least-squares fits
    # recovers the marginal event coefficient at fixed match score.
    year = matches[0]["season"]
    prior, reserve = history[year]
    zero = raw["adjusted"](matches, prior, 0)
    unit = raw["adjusted"](matches, prior, 1)
    return {k: np.array([v, unit[k]-v]) for k, v in zero.items()}, reserve


def evaluate(t, rp, fit):
    f, pool = fit
    c = rp["club"]
    people = [p["id"] for p in t["people"] if p["club"] == c]
    total, exposure, *_ = raw["folds"]["SSN", t["year"], t["round"]]
    lost = sum(exposure[c, p] / total[c] * f[c, p] for p in people)
    backup = sum(-w*f[c, p] for p, w in rp["weights"] if w < 0)
    anon = raw["rate_for_unknown"](people, rp["unknown"], pool, 1)
    seen = sum(w*f[c, p][1] for p, w in rp["earlier"])
    seen_player = sum(w*f[c, p][1] for p, w in rp["earlier"] if w > 0)
    total = lost - backup - np.array([0, anon])
    return (-1 if c == t["home"] else 1)*np.array([total[0], seen, total[1]-seen,
                                                    lost[0], seen_player, lost[1]-seen_player])


components = {}
blocks = {}
dev = []
for x in scored:
    t = games[x["id"]]
    block = x["year"], x["round"]
    if block not in blocks:
        blocks[block] = physical([m for _, m in training("SSN", *block)])
    assert t["people"] == x["people"] and t["plans"] == x["plans"]
    assert t["stage"] == x["stage"] and t["actual"] == raw["margins"][x["id"]] == x["actual"]
    close(t["base"], x["base"])
    value = sum(evaluate(t, plan, blocks[block]) for plan in t["plans"])
    components[x["id"]] = value
    close(value[1], x["values"]["observed"]["signal"])
    close(value[4], x["seenPlayer"])
    if x["stage"] == "development":
        assert 2020 <= x["year"] <= 2022 and 5 <= x["round"] <= 14
        dev.append([value[1], value[2], x["actual"]-x["base"]-value[0]])

# Solve nonnegative least squares independently by enumerating active columns
# of an augmented design. Penalize by each feature's own sum of squares.
def slopes(examples):
    x, z, y = np.array(examples).T
    X = np.vstack([np.column_stack([x, z]), np.diag([np.linalg.norm(x), np.linalg.norm(z)])])
    Y = np.r_[y, 0, 0]
    candidates = [np.zeros(2)]
    for columns in [[0], [1], [0, 1]]:
        b = np.zeros(2)
        b[columns] = np.linalg.lstsq(X[:, columns], Y, rcond=None)[0]
        if b.min() >= 0:
            candidates.append(b)
    return min(candidates, key=lambda beta: np.linalg.norm(Y-X@beta))


price = slopes(dev)
close(price, [summary["rates"]["split"][k] for k in ["seen", "projected"]])
unit = np.r_[1, price]
main = []
for t in scored:
    v = components[t["id"]]
    close(t["base"] + unit @ v[:3], t["predicted"]["split"])
    close(t["base"] + unit @ v[3:], t["predicted"]["samePricePlayer"])
    close(t["predicted"]["current"], games[t["id"]]["prediction"]["revised"])
    if t["stage"] == "recent" and len(t["people"]) == 1:
        main.append(t)
assert all(t["year"] >= 2023 and 5 <= t["round"] <= 14 for t in main)
print(f"Recomputed {len(dev)} training examples, both prices and {len(scored)} forecasts.", flush=True)


def calendar(rows, losses):
    # Paired SSN resampling includes scheduled zero-observation rounds.
    years = sorted({x["year"] for x in rows})
    blocks = np.zeros((len(years), 10, 2))
    for x, delta in zip(rows, losses):
        blocks[years.index(x["year"]), x["round"]-5] += [delta, 1]
    seed = 20261227
    ns = []
    for _ in range(10000*len(years)*10):
        seed = (1664525*seed+1013904223) % (2**32)
        ns.append(10*seed//2**32)
    picks = np.array(ns).reshape(-1, len(years), 10)
    sums = blocks[np.arange(len(years))[None, :, None], picks].sum(axis=(1, 2))
    return middle([a/b for a, b in sums if b])


def middle(draws):
    ordered = np.sort(draws)
    skip = len(ordered)//40
    return [ordered[skip], ordered[-skip-1]]


for label, rows in [("test", main),
                    ("multiple", [t for t in scored if t["stage"] == "recent" and len(t["people"]) > 1]),
                    ("expanded", [t for t in scored if t["stage"] != "development" and len(t["people"]) == 1]),
                    ("first", [t for t in main if t["first"] and t["unlisted"]])]:
    target = summary["validation"][label]
    assert len(rows) == target["games"]
    split = np.array([abs(t["predicted"]["split"] - t["actual"]) for t in rows])
    for name, check in target["models"].items():
        errors = np.array([abs(t["predicted"][name] - t["actual"]) for t in rows])
        close(errors.mean(), check["mae"])
        close(np.sqrt((errors**2).mean()), check["rmse"])
        close((split-errors).mean(), check["splitVsThis"]["change"])
        if label == "test" and name in ["clubs", "current", "samePricePlayer", "time"]:
            close(calendar(rows, split-errors), check["splitVsThis"]["range"])


def shuffle(field, label):
    by_year = defaultdict(list)
    for t in main:
        h = -1 if t["people"][0]["club"] == t["home"] else 1
        weight = h*t["required"]
        by_year[t["year"]].append(((t["predicted"][field]-t["base"])/weight, weight, t["actual"]-t["base"]))
    observed = summary["validation"]["test"]["models"][field]["mae"]
    seed, result = 20261228, []
    for _ in range(10000):
        loss = 0
        for year in sorted(by_year):
            block = by_year[year]
            rates = [c[0] for c in block]
            for j in reversed(range(1, len(rates))):
                seed = (1664525*seed+1013904223) % (2**32)
                pos = seed*(j+1)//2**32
                rates[j], rates[pos] = rates[pos], rates[j]
            loss += sum(abs(a*b-c) for a, (_, b, c) in zip(rates, block))
        result.append(loss/len(main))
    ref = summary["validation"][label]
    assert sum(x <= observed for x in result) == ref["asGood"]
    close(middle(result), ref["range"])
    close(np.mean(result), ref["mean"])


shuffle("split", "sameWorkload")
shuffle("samePricePlayer", "shufflePlayer")
print("Matched all average errors, key paired ranges and both identity shuffles.", flush=True)



def supported(matches, targets):
    # Reconstruct mixture and pair contrasts by eigendecomposition for
    # regulation and close play, without imposing a minimum substitution.
    names = sorted({f"{c}/{p}" for _, g in matches for p, c in g["players"].items() if p in g["seconds"]})
    keys = {k: j for j, k in enumerate(["lead", "final-period lead", *names])}
    vectors = []
    for club, person, weights in targets:
        z = np.zeros(len(keys))
        z[keys[f"{club}/{person}"]] = 1
        total = sum(weights.values())
        for reserve, value in weights.items():
            z[keys[f"{club}/{reserve}"]] = -value / total
        vectors.append(z)
    result = []
    for mode in ("duration", "close"):
        X, w, margin, ids = raw["design"](matches, keys, mode)
        def identify(keep):
            return raw["spectral"](X[keep], w[keep], margin[keep], np.array(vectors))[0]
        ok = identify(np.ones(len(X), dtype=bool))
        stable = ok.copy()
        for match, _ in matches:
            stable &= identify(ids != match)
        result.append((ok, stable))
    return result[0][0] & result[1][0], result[0][1] & result[1][1]


def check_grades(matches, rows):
    targets, starts = [], []
    for club, p, incoming, *_ in rows:
        starts.append(len(targets))
        targets.extend([(club, p, incoming), (club, p, {q: v for q, v in incoming.items() if v >= 1/60})])
        targets.extend((club, p, {q: 1}) for q in incoming)
    joint_ok, stable = supported(matches, targets)
    for (club, p, incoming, seen, results, expected, draft), k in zip(rows, starts):
        clocks = [raw["clock"](g, club, p) for _, g in matches if club in g["teams"]]
        share = sum(r["on"] for r in clocks)/sum(r["on"]+r["off"] for r in clocks)
        assert share >= .5 and sum(r["on"] > 0 for r in clocks) >= 3
        paired = sum(v for j, v in enumerate(incoming.values()) if stable[k+2+j])
        close(paired/share, results["fraction"])
        assert [bool(stable[k+2+j]) for j in range(len(incoming))] == [r["stable"] for r in results["pairs"]]
        close_off = sum(r["offClose"] for r in clocks)
        games_both = sum(r["offClose"] > 0 and r["onClose"] > 0 for r in clocks)
        named = sum(incoming.values())
        larger = sum(w for w in incoming.values() if w >= 1/60)
        a = stable[k] and share-named < 1e-8 and close_off >= 900 and games_both >= 3 and seen >= .5*share-1e-8
        b = games_both >= 2 and ((stable[k] and named >= .9*share-1e-8) or
                                  (stable[k+1] and larger >= .9*share-1e-8))
        c = bool(joint_ok[k] or (larger and joint_ok[k+1]))
        assert draft == ("A" if a else "B" if b else "C" if c else "D")
        b = b or (games_both >= 2 and paired >= .9*share-1e-8)
        c = c or paired > 1e-8
        assert expected == ("A" if a else "B" if b else "C" if c else "D")


def changes(games, club, person, backups):
    total, close_swaps, clean = 0, 0, 0
    swapped = []
    for _, game in games:
        if club not in game["teams"]:
            continue
        shifts = game["shifts"]
        for a, b in zip(shifts, shifts[1:]):
            if a["q"] != b["q"]:
                continue
            differences = [(p, q) for team in (0, 1) for p, q in zip(a["people"][team], b["people"][team]) if p != q]
            if len(differences) != 1 or person not in differences[0]:
                continue
            other = next(n for n in differences[0] if n != person)
            if abs(b["lead"]) <= 5:
                swapped.append(other)
            if other not in backups:
                continue
            total += 1
            if abs(b["lead"]) <= 5:
                close_swaps += 1
                if a["duration"] >= 120 and b["duration"] >= 120 and abs(b["start"]-600) >= 120:
                    clean += 1
    return (total, close_swaps, clean), swapped


anchor = summary["validation"]["anchor"]["factors"]
old = raw["slope"]
for year in range(2020, 2027):
    full_games = [(i, g) for i, g in verified.items()
                  if g["league"] == "SSN" and g["season"] == year and g["block"] <= 14]
    fit, reserves = physical([m for _, m in full_games])
    checks = []
    for row_key, player in graded.items():
        if row_key[0] != year:
            continue
        p = source[row_key]
        team, person = p["club"], p["id"]
        assert player["publishedImpact"] is None
        incoming = {x["id"]: x["share"] for x in p["incoming"]}
        own = fit[team, person]*p["share"]
        backup = sum((weight*fit[team, q] for q, weight in incoming.items()), start=np.zeros(2))
        backup[1] += raw["rate_for_unknown"]([person], p["computed"]["unknown"], reserves, 1)
        known = sum(x["observed"]*fit[team, x["id"]][1] for x in p["incoming"])
        direct = p["observed"]*fit[team, person][1] - known
        expected = own - backup
        close(player["split"]["estimate"], unit @ [expected[0], direct, expected[1]-direct])
        close(player["anchor"], expected[0] + old*(own[1] - anchor["seen"]*known -
                                                 anchor["projected"]*(backup[1]-known)))
        close(player["split"]["own"]-player["split"]["bench"]-player["split"]["reference"],
              player["split"]["estimate"])
        counts, _ = changes(full_games, team, person, incoming)
        assert counts == tuple(player["swaps"][k] for k in ["switches", "close", "clean"])
        if p["checks"]["regular"]:
            checks.append((team, person, incoming, p["observed"], player["peer"], player["grade"], player["initial"]))
        else:
            assert player["grade"] == "outside"
    check_grades(full_games, checks)
    for block in range(4, 16):
        selected = [t for t in scored if t["year"] == year and t["round"] == block and len(t["people"]) == 1]
        checks = []
        for t in selected:
            plan, pre = t["plans"][0], t["pre"]
            incoming = {q: -w for q, w in plan["weights"] if w < -1e-10}
            checks.append((plan["club"], t["people"][0]["id"], incoming, t["direct"], pre["peers"],
                           pre["extended"], pre["grade"]))
        if checks:
            check_grades(training("SSN", year, block), checks)
print("Verified 691 season estimates, coverage, named swaps and all single-absence pregame grades.", flush=True)

# Check all later switches against the originally proposed named recipients.
for x in summary["mid"]["cases"]:
    year, team, person = key(x)
    later = [(i, g) for i, g in verified.items() if g["league"] == "SSN" and g["season"] == year
             and 8 <= g["block"] <= 14 and team in g["teams"]]
    times = [raw["clock"](g, team, person) for _, g in later]
    assert len(times) == x["laterGames"]
    assert sum(t["onClose"] > 0 and t["offClose"] > 0 for t in times) == x["laterSwitchGames"]
    _, swapped = changes(later, team, person, x["priorReserves"])
    assert sorted(swapped) == sorted(x["laterSwitches"])
    assert x["stableSwap"] == bool(set(swapped).intersection(x["stableReserves"]))
print("Replayed later close minutes and reserve changes for each midseason regular.", flush=True)

# Recompute family-wide maximum absolute standardized departures.
focus = [x for x in players if x["focus"]]
assert index(joint).keys() == index(focus).keys()
for method in ["split", "current"]:
    point = np.array([row[method] for row in joint])
    draws = np.array([[None if x is None else x[method] for x in row["draws"]] for row in joint], dtype=float)
    spread = np.nanstd(draws, axis=1)
    standardized = np.abs(draws-point[:, None])/spread[:, None]
    maxima = np.max(standardized[:, np.isfinite(standardized).all(axis=0)], axis=0)
    critical = np.quantile(maxima, .95, method="inverted_cdf")
    close(summary["joint"]["critical"][method], critical)
    for row, low, high in zip(joint, point-critical*spread, point+critical*spread):
        close(graded[key(row)]["joint"][method]["joint"], [low, high])

assert Counter(r["grade"] for r in players) == summary["coverage"]["grades"]
for file, expected in [("30-cases", focus), ("all-seasons", players)]:
    with (folder / (file+".csv")).open(encoding="utf8") as f:
        records = list(csv.DictReader(f))
    assert len(records) == len(expected)
    for r, x in zip(records, expected):
        assert r["player"] == x["name"] and r["grade"] == x["grade"] and not r["publishedImpact"]
        assert (int(r["season"]), int(r["clubID"]), int(r["providerID"])) == key(x)
        if x["facts"]["regular"]:
            close(float(r["revisedExperimental"]), x["split"]["estimate"])
print("Matched joint bands, cohort membership and research-only exports.")



# For the reserve-only discount the known-lineup solution is on the upper
# boundary. Check this independently with first-order optimality conditions.
X, losses = [], []
for t in scored:
    o, d, e, player_offset, player_seen, player_rest = components[t["id"]]
    b = t["base"] + o + old*(player_seen+player_rest)
    features = np.array([d-player_seen, e-player_rest])*old
    weights = np.array([anchor["seen"], anchor["projected"]])
    close(b+features@weights, t["predicted"]["anchor"])
    close(t["base"]+player_offset+old*(player_seen+player_rest), t["predicted"]["anchorPlayer"])
    if t["stage"] == "development":
        X.append(features)
        losses.append(b+features@weights-t["actual"])
assert 0 <= weights[1] <= weights[0] <= 1
gradient = np.transpose(X) @ losses
for vertex in [(0, 0), (1, 0), (1, 1)]:
    assert gradient @ (np.array(vertex)-weights) >= -1e-6

for tag, group in summary["validation"]["rotation"].items():
    errors = [r["minutes"][0] for r in main if r["pre"]["extended"] in tag]
    assert group["games"] == len(errors)
    assert sum(x["revised"] < x["spare"]-1e-9 for x in errors) == group["wins"]
    for name in ("spare", "revised"):
        close(np.mean([x[name] for x in errors]), group[name])

with (folder / "forecasts.csv").open(encoding="utf8") as f:
    export = csv.DictReader(f)
    assert len(export.fieldnames) == len(set(export.fieldnames))
    rows = list(export)
    assert len(rows) == len(scored)
    for record, t in zip(rows, scored):
        assert int(record["id"]) == t["id"]
        assert record["firstAbsence"] == str(t["first"]).lower()
        assert record["gradeBefore"] == (t["pre"]["extended"] if t["pre"] else "")
        for name, value in t["predicted"].items():
            close(float(record[name]), value)
print("Checked the constrained fit, minute totals and all exported match forecasts.")
