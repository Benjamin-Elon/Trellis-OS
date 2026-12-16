"""Reviewed, offline companion data for the packaged catalogue only."""
import csv
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlsplit

DATA = Path(__file__).parent / "catalogue"
REVIEWED = "2026-12-15T00:00:00+00:00"
BENEFITS = {"growth", "pests", "space", "support", "shade", "pollination", "nutrient", "moisture"}
TRADITIONAL = {"traditional", "traditional_caution"}
TYPES = BENEFITS | TRADITIONAL | {"caution"}


def records(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        for line, row in enumerate(csv.DictReader(stream, delimiter="|"), 2):
            if None in row or not all(value and value.strip() == value for value in row.values()):
                raise ValueError(f"{path.name}:{line}: incomplete or untrimmed record")
            yield row


def read_catalogue(names, data=DATA):
    sources, pairs, gaps = {}, {}, {}
    for row in records(data / "companion_sources.psv"):
        key = row["id"]
        url = urlsplit(row["url"])
        if key in sources or url.scheme != "https" or not url.hostname or url.username is not None:
            raise ValueError(f"Bad companion source: {key}")
        sources[key] = row

    covered = set()
    for row in records(data / "companions.psv"):
        a, b = sorted((row["crop"], row["partner"]))
        refs = row["sources"].split(",")
        if a == b or not {a, b} <= names or (a, b) in pairs or row["type"] not in TYPES:
            raise ValueError(f"Invalid or repeated companion pair: {a}, {b}")
        if not set(refs) <= sources.keys() or len(set(refs)) != len(refs):
            raise ValueError(f"Bad companion evidence: {a}, {b}")
        level = "traditional" if row["type"] in TRADITIONAL else "source_backed"
        if any(sources[key]["evidence_level"] != level for key in refs):
            raise ValueError(f"Companion evidence level mismatch: {a}, {b}")
        pairs[a, b] = row["type"], row["guidance"], [sources[key] for key in refs]
        if level == "source_backed":
            covered.update((a, b))

    for row in records(data / "companion_gaps.psv"):
        name = row["crop"]
        if name in gaps or name in covered:
            raise ValueError(f"Conflicting review status: {name}")
        gaps[name] = row["gap"]
    if not pairs or names != covered | gaps.keys():
        raise ValueError(f"Companion review mismatch: {names ^ (covered | gaps.keys())}")
    return pairs, gaps


def coverage(names, pairs):
    groups = defaultdict(lambda: defaultdict(list))
    for (a, b), (kind, _, _) in sorted(pairs.items()):
        for crop, partner in ((a, b), (b, a)):
            if kind in BENEFITS:
                groups[crop]["benefit"].append(f"{partner} ({kind})")
            else:
                groups[crop][kind].append(partner)
    for name in sorted(names):
        yield (name, *(", ".join(groups[name][key]) for key in
                       ("benefit", "caution", "traditional", "traditional_caution")))


def summaries(names, pairs, gaps):
    for name, good, cautions, tradition, warnings in coverage(names, pairs):
        benefits = good or gaps.get(name, "No documented benefit in this review.")
        advice = ("Use caution with " + cautions + ". See pair guidance." if cautions
                  else "No documented caution in this review.")
        if tradition:
            benefits = benefits.rstrip(".") + ". Traditional pairings include " + tradition + "."
        if warnings:
            advice = (advice + " " if cautions else "") + "Traditional cautions apply to " + warnings + "."
        yield name, benefits, advice


def seed_companions(conn, data=DATA):
    """Synchronize the bundled pair tables inside the builder's transaction."""
    ids = dict(conn.execute("SELECT plant_name, plant_id FROM Plants"))
    pairs, gaps = read_catalogue(set(ids), data)
    existing = {(a, b): key for key, a, b in conn.execute("SELECT relation_id, p1, p2 FROM Companions")}
    types = dict(conn.execute("SELECT companion_type, companion_type_id FROM Companion_types"))
    for pair in existing.keys() - pairs.keys():
        conn.execute("DELETE FROM CompanionEvidence WHERE relation_id=?", (existing[pair],))
        conn.execute("DELETE FROM Companions WHERE relation_id=?", (existing[pair],))

    for (a, b), (kind, guidance, refs) in sorted(pairs.items()):
        params = (ids[a], ids[b], int(kind in BENEFITS), kind, types.get(kind), a, b)
        key = existing.get((a, b))
        if key is None:
            key = conn.execute("""INSERT INTO Companions
                (source_plant_id, companion_plant_id, rating, companion_type, companion_type_id, p1, p2)
                VALUES (?, ?, ?, ?, ?, ?, ?)""", params).lastrowid
        else:
            conn.execute("""UPDATE Companions SET source_plant_id=?, companion_plant_id=?, rating=?,
                companion_type=?, companion_type_id=? WHERE p1=? AND p2=?""", params)
        old = {url: eid for eid, url in conn.execute(
            "SELECT evidence_id, source_url FROM CompanionEvidence WHERE relation_id=?", (key,))}
        for ref in refs:
            eid = old.pop(ref["url"], None)
            conn.execute("""INSERT INTO CompanionEvidence
                (evidence_id, relation_id, evidence_level, review_status, source_url, source_note, summary, created_at)
                VALUES (?, ?, ?, 'reviewed', ?, ?, ?, ?)
                ON CONFLICT(evidence_id) DO UPDATE SET source_note=excluded.source_note, summary=excluded.summary,
                review_status=excluded.review_status, evidence_level=excluded.evidence_level""",
                         (eid, key, ref["evidence_level"], ref["url"], ref["source"], guidance, REVIEWED))
        conn.executemany("DELETE FROM CompanionEvidence WHERE evidence_id=?", [(eid,) for eid in old.values()])

    conn.executemany("UPDATE Plants SET known_companions=?, incompatible_with=? WHERE plant_name=?",
                     [(good, caution, name) for name, good, caution in summaries(ids, pairs, gaps)])
    expected = sum(len(refs) for _, _, refs in pairs.values())
    if conn.execute("SELECT count(*) FROM CompanionEvidence").fetchone()[0] != expected:
        raise ValueError("Unexpected evidence count in bundled catalogue")
    print(f"{len(pairs)} pairs, {expected} evidence records, {len(gaps)} crops without a supported pair")


def write_reports(names, docs):
    pairs, gaps = read_catalogue(names)
    citations = defaultdict(set)
    with (docs / "companion-sources.csv").open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(["crop", "partner", "type", "evidence level", "guidance", "source id", "source", "url"])
        for (a, b), (kind, guidance, refs) in sorted(pairs.items()):
            for ref in refs:
                writer.writerow([a, b, kind, ref["evidence_level"], guidance, ref["id"], ref["source"], ref["url"]])
                citations[a].add(ref["id"])
                citations[b].add(ref["id"])
    with (docs / "companion-coverage.csv").open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(["crop", "benefits", "cautions", "traditional pairings", "traditional cautions",
                         "source ids", "research gaps"])
        for name, good, caution, tradition, warnings in coverage(names, pairs):
            writer.writerow([name, good, caution, tradition, warnings, ", ".join(sorted(citations[name])),
                             gaps.get(name, "Unlisted combinations remain unknown.")])
