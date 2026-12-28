"""Independent check from fixture clocks, scores and substitutions. Python 3 + NumPy.

Run from the project root after npm run impact:evidence, or from the offline kit.
Builds lineup designs directly from source events. Uses spectral decomposition,
not the TypeScript solver, and tests every exported non-identification witness.
"""
import csv
import json
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

import numpy as np

if not __debug__:
    raise RuntimeError("Enable Python assertions to check the evidence.")

base = Path(".artifacts")
out = base / "impact-evidence"


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


profiles = read(out / "profiles.json")
report = read(out / "assessment.json")
trials = read(out / "tests.json")
archive = list(csv.DictReader((out / "archive.csv").open(encoding="utf-8")))
bibs = "GS GA WA C WD GD GK".split()
starting = read("data/results/starting-bibs.json")
games = {g["id"]: g for s in read("data/results/index.json")
         if s["year"] in [2025, 2026] and s["series"] == "suncorp-super-netball" for g in s["games"]}
verified = {}
fixtures = {}
margins = {}
all_clocks = Counter()
assignments = defaultdict(set)
checked_witnesses = 0


def close(a, b, tol=1e-7):
    np.testing.assert_allclose(a, b, rtol=tol, atol=tol)


def source(row):
    i = int(row["match"])
    if i in games:
        t = read(f"public/_reports/m-{i}.json")
        if "starters" not in t:
            t["starters"] = starting[str(i)]
        return games[i], t
    folder = "ssn-history" if row["league"] == "SSN" else "anz-rotations"
    data = read(base / folder / f"match-{i}.json")
    return data["game"], data["timeline"]


def replay(row):
    g, t = source(row)
    i = int(row["match"])
    assert g["id"] == i and i not in fixtures
    leagues = row["league"]
    y = int(row["season"])
    block = int(row["round"]) if row["finals"] == "false" else 15
    fixtures[i] = (leagues, y, block, datetime.fromisoformat(g["start"]))
    if not t:
        assert row["verified"] == "false"
        return
    teams = [g["home"], g["away"]]
    assert sum(q[1] for q in t["quarters"]) == g["hs"]
    assert sum(q[2] for q in t["quarters"]) == g["aws"]
    margins[i] = sum(q[1] - q[2] for q in t["quarters"][:4])
    if row["verified"] != "true":
        return
    players = {p: c for c, p, *_ in t["lines"] if p}
    active = {p: b for c, p, b in t["starters"]}
    total, regulation, roles, rates = Counter(), Counter(), defaultdict(lambda: np.zeros(7)), Counter()
    shifts = []
    lead = 0
    for q, length in enumerate(t["lengths"], 1):
        subs, quarter, seconds = defaultdict(list), [], Counter()
        for period, stamp, team, p, src, dst in t["changes"]:
            if period == q:
                subs[stamp].append((team, p, src, dst))
        # A separate second-by-second scoreboard, independent of scorer attribution.
        difference = np.zeros(length + 1, dtype=int)
        for period, stamp, club, p, pts, *_ in t["shots"]:
            if period == q:
                difference[stamp] += pts if club == teams[0] else -pts
        score = lead + np.cumsum(difference)
        times = sorted({0, length, *subs})
        for j, stamp in enumerate(times):
            for team, p, src, dst in subs[stamp]:
                assert players[p] == team and active.get(p, "S") == src
                if dst == "S":
                    active.pop(p)
                else:
                    active[p] = dst
            if stamp == length:
                break
            end = times[j + 1]
            line = []
            for team in teams:
                squad = {role: p for p, role in active.items() if players[p] == team}
                seven = [squad[r] for r in bibs]
                for k, p in enumerate(seven):
                    total[p] += end - stamp
                    seconds[p] += end - stamp
                    if q <= 4:
                        regulation[p] += end - stamp
                        roles[p][k] += end - stamp
                        if leagues == "SSN" and block <= 14:
                            assignments[y, team, p].add(k)
                line.append(seven)
            assert len(active) == len(set(line[0] + line[1])) == 14
            section = score[stamp:end]
            quarter.append(dict(game=i, clubs=teams, people=line, q=q, start=stamp, end=end,
                                duration=end-stamp, close=int((abs(section) <= 5).sum()),
                                ten=int((abs(section) <= 10).sum()), high=int((section >= 16).sum()),
                                low=int((section <= -16).sum()), points=0))
        for period, stamp, club, p, pts, *_ in t["shots"]:
            if period == q:
                s = next(s for s in quarter if s["start"] <= stamp <= s["end"]
                         and p in s["people"][teams.index(club)][:2])
                s["points"] += pts if club == teams[0] else -pts
        for s in quarter:
            s["lead"] = lead
            lead += s["points"]
        assert lead == score[-1]
        if q <= 4:
            shifts.extend(quarter)
        for line in t["periods"][q-1]:
            p = line[1]
            if not p:
                continue
            assert abs(seconds[p] - 60 * line[25]) <= 60
            if q <= 4 and leagues == "SSN":
                rates[p] += line[17]
    assert lead == g["hs"] - g["aws"] and sum(total.values()) == 14 * sum(t["lengths"])
    for line in t["lines"]:
        if line[1]:
            p = line[1]
            assert abs(total[p] - 60 * line[25]) <= 60 and bool(total[p]) == bool(line[25])
    assert sum(s["points"] for s in shifts) == margins[i]
    verified[i] = dict(teams=teams, shifts=shifts, roles=roles, seconds=regulation, stats=rates,
                       duration=sum(t["lengths"][:4]), players=players, season=y, league=leagues, block=block)


for row in archive:
    replay(row)
assert len(verified) == report["ssn"]["verified"] + report["anz"]["verified"]
print(f"Rebuilt {len(verified)} verified replays from {len(fixtures)} source fixtures.", flush=True)


def clock(game, club, p):
    side = game["teams"].index(club)
    shifts = game["shifts"]
    off = [s for s in shifts if p not in s["people"][side]]
    return dict(on=game["seconds"][p] if game["players"].get(p) == club else 0, off=sum(s["duration"] for s in off),
                onClose=sum(s["close"] for s in shifts) - sum(s["close"] for s in off),
                offClose=sum(s["close"] for s in off), ahead=sum(s["low" if side else "high"] for s in off),
                behind=sum(s["high" if side else "low"] for s in off))


for p in profiles:
    club, person, season = p["club"], p["id"], p["year"]
    for d in p["details"]:
        if d["id"] in verified:
            assert clock(verified[d["id"]], club, person) == d["clock"]
        else:
            assert d["clock"] is None
    close(p["computed"]["raw"], p["computed"]["player"]-p["computed"]["bench"]-p["computed"]["reference"])
    close(p["computed"]["bench"], sum(a["rate"] * a["share"] for a in p["incoming"]))
    close(p["share"], p["observed"] + p["inferred"] + p["checks"]["gap"])
    close(p["share"], sum(a["share"] for a in p["incoming"]) + p["checks"]["gap"])
    assert p["publishedImpact"] is None
    for a in p["incoming"]:
        assert a["id"] != person and a["prior"]+a["share"] <= max(a["peak"], a["earlierPeak"] or 0)+1e-8
    close(sum(a["share"] for a in p["scenarios"]), p["inferred"])
    for s in p["scenarios"]:
        assert person in s["original"] and person not in s["seven"] and len(set(s["seven"])) == 7
        assert len(set(s["original"]) & set(s["seven"])) == 6
        for k, athlete in enumerate(s["seven"]):
            assert assignments[season, club, athlete]
            assert k in assignments[season, club, athlete] or any(
                k in assignments[y, t, ident] for y, t, ident in assignments
                if y in [season - 1, season - 2] and ident == athlete)
print(f'All {len(profiles)} player records agree on court time, margin context and replacement constraints.', flush=True)


def design(rows, keys, mode):
    x, weights, margins_raw, game_ids = [], [], [], []
    for i, game in rows:
        current, duration = [], []
        for shift in game["shifts"]:
            if not shift[mode]:
                continue
            row = np.zeros(len(keys))
            row[0] = shift["lead"] / 10
            row[1] = row[0] if shift["q"] == 4 else 0
            for side, club in enumerate(game["teams"]):
                for p in shift["people"][side]:
                    row[keys[f"{club}/{p}"]] = 1 - 2*side
            current.append(row)
            duration.append(shift[mode]/3600)
            margins_raw.append(shift["points"])
            game_ids.append(i)
        if current:
            x.extend(current - np.average(current, axis=0, weights=duration))
            weights.extend(duration)
    return np.array(x), np.array(weights), np.array(margins_raw), np.array(game_ids)


def spectral(x, weights, margin, targets):
    # Feature order is independent of TypeScript. Project contrasts directly
    # onto the measured column space of the weighted Gram matrix.
    eig, vec = np.linalg.eigh((x.T * weights) @ x)
    positive = eig > max(1, eig[-1]) * 1e-11
    basis = vec[:, positive]
    projection = targets @ basis
    missing = np.linalg.norm(targets - projection @ basis.T, axis=1)
    supported = missing < 1e-7
    variance = np.sum(projection**2 / eig[positive], axis=1)
    effective = np.zeros(len(targets))
    effective[supported] = 60 / variance[supported]
    fit = projection @ ((basis.T @ (x.T @ margin)) / eig[positive])
    return supported, effective, fit


def check_witness(proof, x, z, keys):
    global checked_witnesses
    v = np.zeros(len(keys))
    for name, value in proof["terms"]:
        v[keys[name]] = value
    close(z @ v, 1, 1e-6)
    assert np.abs(x @ v).max() < 1e-6
    checked_witnesses += 1


def check_design(year, mode, field):
    people = [p for p in profiles if p["year"] == year]
    games_here = [(i, g) for i, g in verified.items() if g["season"] == year and
                  g["league"] == "SSN" and g["block"] <= 14]
    names = sorted(f'{p["club"]}/{p["id"]}' for p in people)
    keys = {k: j for j, k in enumerate(["lead", "final-period lead", *names])}
    x, w, margins_raw, game_ids = design(games_here, keys, mode)
    targets = np.zeros((len(people), len(keys)))
    for j, p in enumerate(people):
        team = p["club"]
        targets[j, keys[f'{team}/{p["id"]}']] = 1
        total = sum(a["share"] for a in p["incoming"])
        for a in p["incoming"]:
            targets[j, keys[f'{team}/{a["id"]}']] = -a["share"]/total
    ok, mins, estimate = spectral(x, w, margins_raw, targets)
    critical = defaultdict(list)
    for i, _ in games_here:
        keep = game_ids != i
        survive = spectral(x[keep], w[keep], margins_raw[keep], targets)[0]
        for j in np.flatnonzero(ok & ~survive):
            critical[j].append(i)
    for j, p in enumerate(people):
        result = p[field]
        assert result["identifiable"] == ok[j], (year, field, p["id"])
        close(result["effectiveMinutes"], mins[j])
        if not ok[j]:
            assert result["direct"] is None
            check_witness(result["witness"], x, targets[j], keys)
        elif mode == "duration":
            close(result["direct"], estimate[j], 1e-6)
        if p["checks"]["regular"]:
            assert sorted(result["critical"]) == sorted(critical[j]), (year, p["id"], field)
            first = result["firstLoss"]
            if first:
                check_witness(first["witness"], x[game_ids != first["id"]], targets[j], keys)


for season in sorted({p["year"] for p in profiles}):
    check_design(season, "duration", "allTime")
    check_design(season, "close", "competitive")
print(f"Both designs and all single-game deletions agree. Verified {checked_witnesses} exact ambiguity examples.", flush=True)


def club_model(matches):
    teams = sorted({team for g in matches for team in g["teams"]})
    z = np.zeros((len(matches), 1+len(teams)))
    response = []
    for j, g in enumerate(matches):
        z[j, 0] = 1
        z[j, 1+teams.index(g["teams"][0])] = 1
        z[j, 1+teams.index(g["teams"][1])] = -1
        response.append(sum(s["points"] for s in g["shifts"]))
    beta = np.linalg.solve(z.T @ z + np.diag([1]+[10]*len(teams)), z.T @ response)
    return lambda h, a: beta[0]+beta[1+teams.index(h)]-beta[1+teams.index(a)]


def roster(matches):
    total, exposure, positions = Counter(), Counter(), defaultdict(lambda: np.zeros(7))
    for m in matches:
        for team in m["teams"]:
            total[team] += m["duration"]
        for p, sec in m["seconds"].items():
            k = (m["players"][p], p)
            exposure[k] += sec
            positions[k] += m["roles"][p]
    return total, exposure, positions


def event_model(matches, history):
    total, exposure, _ = roster(matches)
    terms = list(bibs) + [("club", c) for c in total] + [("opp", c) for c in total] + sorted(exposure)
    x, y = [], []
    penalty = np.diag(np.sqrt([1e-6]*7 + [7]*2*len(total) + [4]*len(exposure)))
    prior = np.array([0]* (7+2*len(total)) + [history[p] for team, p in sorted(exposure)])
    for m in matches:
        for p, seconds in m["seconds"].items():
            team = m["players"][p]
            opp = next(t for t in m["teams"] if t != team)
            hours = seconds/3600
            z = np.zeros(len(terms))
            z[:7] = m["roles"][p]/seconds
            for k in [(team, p), ("club", team), ("opp", opp)]:
                z[terms.index(k)] = 1
            x.append(z*np.sqrt(hours))
            y.append(m["stats"][p]/np.sqrt(hours))
    # Direct weighted least squares including prior rows, not normal equations.
    solution = np.linalg.lstsq(np.vstack([x, penalty]), np.r_[y, penalty @ prior], rcond=None)[0]
    return {k: solution[terms.index(k)] for k in exposure}


def history_models(y):
    prior, seconds = Counter(), Counter()
    reserves = []
    for age in [1, 2]:
        old = [g for g in verified.values() if g["league"] == "SSN" and g["season"] == y-age and g["block"] <= 14]
        rates = event_model(old, Counter())
        total, exposure, roles = roster(old)
        for (team, p), score in rates.items():
            duration = exposure[team, p]
            mass = duration/2**age
            prior[p] += score*mass
            seconds[p] += mass
            if 2*duration < total[team]:
                reserves.append((p, score, roles[team, p]/2**age))
    for p in prior:
        prior[p] /= seconds[p]
    return prior, reserves


def adjusted(matches, history, scale):
    events = event_model(matches, history)
    keys = {f"{c}/{p}": j+2 for j, (c, p) in enumerate(sorted(events))}
    keys.update({"lead": 0, "final-period lead": 1})
    x, w, y, _ = design(list(enumerate(matches)), keys, "duration")
    prior = [0, 0] + [events[e]*scale for e in sorted(events)]
    penalty = np.diag(np.sqrt([1, 1] + [30]*len(events)))
    solution = np.linalg.lstsq(np.vstack([x*np.sqrt(w[:, None]), penalty]),
                               np.r_[y/np.sqrt(w), penalty @ prior], rcond=None)[0]
    return {(c, p): solution[keys[f"{c}/{p}"]] for c, p in events}


def rate_for_unknown(missing, unknown, reserve, conversion):
    value = 0
    for k, fraction in enumerate(unknown):
        if not fraction:
            continue
        pool = [(v, w[k]) for p, v, w in reserve if p not in missing and w[k] > 0]
        assert pool
        v, w = zip(*pool)
        value += np.average(v, weights=w)*fraction*conversion
    return value


def pre_round(league, season, block):
    kickoff = min(d for tag, y, n, d in fixtures.values() if tag == league and y == season and n == block)
    return [(i, verified[i]) for i, (tag, y, n, d) in fixtures.items()
            if tag == league and y == season and n < block and
            (d-kickoff).total_seconds() < -10800 and i in verified and verified[i]["block"] < 15]


def check_minutes(row, target, exposure, total):
    c = row["club"]
    side = target["teams"].index(c)
    observed = Counter()
    for s in target["shifts"]:
        for player in s["people"][side]:
            observed[player] += s["duration"]/target["duration"]
    rows = {m["id"]: m for m in row["perPlayer"]}
    assert set(rows) == set(observed) | {p for t, p in exposure if t == c}
    for p, m in rows.items():
        close(m["prior"], exposure[c, p]/total[c])
        close(m["actual"], observed[p])
    for key in ["original", "revised", "spare"]:
        # Equivalently count the minutes in the two rotations that coincide.
        matched = sum(min(observed[p], m[key]) for p, m in rows.items())
        close(row[key], 60*(7-matched))


histories = {year: history_models(year) for year in range(2020, 2027)}
v = report["validation"]
slope = v["scale"]["revised"]
for season, (prior, pool) in histories.items():
    matches = [g for g in verified.values() if g["league"] == "SSN" and g["season"] == season and g["block"] <= 14]
    rates = adjusted(matches, prior, slope)
    for p in profiles:
        if p["year"] == season:
            close(p["computed"]["rate"], rates[p["club"], p["id"]])
            close(p["computed"]["reference"], rate_for_unknown([p["id"]], p["computed"]["unknown"], pool, slope))
print("Independent player and reserve rates agree across all seven seasons.", flush=True)

folds = {}
training = []
errors = []
matched_games = 0
for record in trials["tests"] + trials["external"]:
    i = record["id"]
    league, year, block, _ = fixtures[i]
    if league == "SSN" and block == 15:
        assert record["round"] == 15
    train_key = league, year, block
    if train_key not in folds:
        previous = pre_round(*train_key)
        matches = [m for _, m in previous]
        total, exposure, _ = roster(matches)
        apps = Counter((m["players"][p], p) for m in matches for p in m["seconds"])
        latest = max(fixtures[k][-1] for k, _ in previous)
        models = None
        if league == "SSN":
            prior, pool = histories[year]
            models = club_model(matches), adjusted(matches, prior, slope), pool
        folds[train_key] = total, exposure, apps, latest, models
    total, exposure, apps, latest, models = folds[train_key]
    assert record["actual"] == margins[i] and datetime.fromisoformat(record["before"]) == latest
    if i in verified:
        target = verified[i]
        missing = {(c, p) for (c, p), sec in exposure.items() if c in target["teams"] and
                   apps[c, p] >= 3 and sec*2 >= total[c] and
                   (target["players"].get(p) != c or p not in target["seconds"])}
        assert missing == {(p["club"], p["id"]) for p in record["people"]}
        for m in record["minutes"]:
            check_minutes(m, target, exposure, total)
        matched_games += 1
    if not models:
        continue
    baseline, player_rates, pool = models
    home, away = record["home"], record["away"]
    forecast = baseline(home, away)
    close(forecast, record["base"])
    for rotation in record["plans"]:
        c = rotation["club"]
        out_players = [p["id"] for p in record["people"] if p["club"] == c]
        incoming = [(p, -w) for p, w in rotation["weights"] if w < 0]
        usual = sum(exposure[c, p]/total[c] * player_rates[c, p] for p in out_players)
        cover = sum(w * player_rates[c, p] for p, w in incoming)
        fallback = rate_for_unknown(out_players, rotation["unknown"], pool, slope)
        forecast += (-1 if c == home else 1)*(usual-cover-fallback)
    close(forecast, record["prediction"]["revised"])
    if record["stage"] == "development":
        component = record["values"]["revised"]
        training.append((component["signal"], margins[i]-record["base"]-component["offset"]))
    if record["stage"] == "recent" and len(record["people"]) == 1:
        errors.append((year, block, abs(forecast-margins[i]), abs(record["base"]-margins[i])))
signal, residual = np.array(training).T
close(slope, max(0, (signal @ residual) / (signal @ signal)))
assert len(errors) == v["main"]["games"]
new, old = np.mean(np.array(errors)[:, 2:], axis=0)
close([new, old], [v["main"]["mae"]["revised"], v["main"]["mae"]["clubs"]])
print(f"Rechecked {matched_games} rotation tests and {len(trials['tests'])} score forecasts. "
      f"Primary MAE {new:.5f} vs {old:.5f} for clubs.", flush=True)


# Check the paired range using complete calendar blocks, not player rows.
seed, draws = 20261227, []
groups = defaultdict(list)
for year, block, revised, club in errors:
    groups[year, block].append(revised-club)
for _ in range(10_000):
    sample = []
    for year in sorted({e[0] for e in errors}):
        for j in range(10):
            seed = (1664525*seed+1013904223) % (2**32)
            sample.extend(groups[year, 5+(10*seed)//2**32])
    if sample:
        draws.append(sum(sample)/len(sample))
draws.sort()
assert len(draws) == 10_000
close([draws[250], draws[9749]], v["main"]["comparison"]["clubs"]["range"])
assert not v["gates"]["eligible"] and v["gates"]["prospective"] is None
print(f"Paired error range reproduced [{draws[250]:+.5f}, {draws[9749]:+.5f}]. No public score.")

# Reconstruct the additional New Zealand outcomes without assigning any score.
extra = v.get("lateShots")
if extra:
    for case in extra["cases"]:
        i = case["id"]
        assert i not in verified
        raw = read(base / "anz-rotations" / f"clock-{i}.json")
        club = {p["id"]: p["club"] for p in raw["roster"]}
        bib = {p["id"]: p["bib"] for p in raw["roster"] if p.get("bib") in bibs}
        seconds = Counter()
        for q, length in enumerate(raw["lengths"], 1):
            changes = defaultdict(list)
            for m in raw["subs"]:
                if m["q"] == q:
                    changes[m["s"]].append(m)
            for t in range(length+1):
                for c in changes.get(t, []):
                    player = c["id"]
                    assert bib.get(player, "S") == c["from"]
                    if c["to"] == "S":
                        del bib[player]
                    else:
                        bib[player] = c["to"]
                if t < length:
                    assert len(bib) == len({(club[p], b) for p, b in bib.items()}) == 14
                    seconds.update(bib.keys())
        assert seconds[case["p"]] == 0
        total, exposure, _ = roster([m for _, m in pre_round("ANZ", case["year"], case["round"])])
        side = case["errors"]["club"]
        close(exposure[side, case["p"]]/total[side], case["required"])
        for row in case["errors"]["perPlayer"]:
            close(seconds[row["id"]]/sum(raw["lengths"]), row["actual"])
        for key in ["spare", "revised"]:
            cost = 60*(7-sum(min(m[key], m["actual"]) for m in case["errors"]["perPlayer"]))
            close(cost, case["errors"][key])
    print(f"Checked {len(extra['cases'])} supplemental minutes-only absences without using any disputed shot.")
public = read("data/results/impact-clocks.json")
for p in profiles:
    if str(p["year"]) not in public:
        continue
    season = public[str(p["year"])]
    facts = season["players"][str(p["id"])]
    assert facts["club"] == p["club"]
    assert facts["off"] == p["checks"]["off"]
    assert facts["close"] == p["checks"]["closeOff"]
    assert facts["changes"] == p["checks"]["withAndWithout"]
    assert facts["wellAhead"] == sum(d["clock"]["ahead"] for d in p["details"] if d["clock"])
    assert facts["farBehind"] == sum(d["clock"]["behind"] for d in p["details"] if d["clock"])
    for d in p["details"]:
        if not d["clock"]:
            continue
        assert sum(s["end"]-s["start"] for s in d["spells"]) == d["clock"]["off"]
        assert sum(s["close"] for s in d["spells"]) == d["clock"]["offClose"]
print("Public time summaries agree with the independent match ledger.")
