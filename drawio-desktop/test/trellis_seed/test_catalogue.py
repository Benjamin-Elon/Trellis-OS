import json
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from shutil import copyfile

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from trellis_seed import build_catalogue as catalog
from trellis_seed import companions
from trellis_seed.validator import validate_row


class CatalogueTests(unittest.TestCase):
    def test_reviewed_pairs_match_packaged_catalogue(self):
        with closing(sqlite3.connect(catalog.DB.as_uri() + "?mode=ro", uri=True)) as db:
            ids = dict(db.execute("SELECT plant_name, plant_id FROM Plants"))
            pairs, gaps = companions.read_catalogue(set(ids))
            self.assertEqual(len(pairs), 318)
            self.assertEqual(set(gaps), {"Rutabaga", "Chayote", "Tomatillo"})
            self.assertEqual({crop for pair in pairs for crop in pair}, set(ids))
            self.assertEqual(sum(kind in companions.TRADITIONAL for kind, *_ in pairs.values()), 116)
            actual = list(db.execute("""SELECT plant_name, known_companions, incompatible_with
                                       FROM Plants ORDER BY plant_name"""))
            self.assertEqual(actual, list(companions.summaries(ids, pairs, gaps)))
            self.assertEqual(db.execute("SELECT count(*) FROM Companions").fetchone()[0], len(pairs))
            for key, a, b, first, second, kind, rating, offset, layout in db.execute("""
                    SELECT relation_id, p1, p2, source_plant_id, companion_plant_id, companion_type,
                           rating, start_offset_days, layout_template FROM Companions"""):
                expected, summary, refs = pairs[a, b]
                traditional = expected in ("traditional", "traditional_caution")
                self.assertEqual((first, second, kind, rating),
                                 (ids[a], ids[b], expected, int(not traditional and expected != "caution")))
                self.assertEqual((offset, layout), (None, None))
                evidence = list(db.execute("""SELECT source_url, source_note, summary, review_status, evidence_level
                                              FROM CompanionEvidence WHERE relation_id=?""", (key,)))
                level = "traditional" if traditional else "source_backed"
                self.assertCountEqual(evidence, [(s["url"], s["source"], summary, "reviewed", level) for s in refs])
        with tempfile.TemporaryDirectory() as temp:
            companions.write_reports(set(ids), Path(temp))
            for name in ("companion-coverage.csv", "companion-sources.csv"):
                self.assertEqual((Path(temp) / name).read_text(encoding="utf-8"),
                                 (catalog.PROJECT / "docs" / name).read_text(encoding="utf-8"))

    def test_reject_unresolvable_conflicting_and_unsourced_pairs(self):
        with tempfile.TemporaryDirectory() as temp:
            data = Path(temp)
            for name in ("companion_sources.psv", "companion_gaps.psv"):
                copyfile(companions.DATA / name, data / name)
            names = {r["name"] for f in ("original.psv", "crops.psv") for r in catalog.records(f)}
            rows = (companions.DATA / "companions.psv").read_text(encoding="utf-8")
            for pair in ("Carrot|Carrot|space|umn", "Radish|Carrot|caution|umn",
                         "Tomato|Ghost|space|umn", "Tomato|Tomatillo|space|missing",
                         "Tomato|Tomatillo|space|attra", "Tomato|Tomatillo|traditional|umn"):
                (data / "companions.psv").write_text(rows.rstrip() + "\n" + pair + "|Test", encoding="utf-8")
                with self.subTest(pair=pair), self.assertRaises(ValueError):
                    companions.read_catalogue(names, data)

    def test_source_rows_and_maturity_fields(self):
        rows = catalog.records("crops.psv")
        self.assertEqual(len(rows), 69)
        for raw in rows:
            row = catalog.plant(raw)
            self.assertEqual(validate_row("Plants", row)["errors"], [])
            self.assertTrue(catalog.sources(raw))
            self.assertLessEqual(row["tmin_c"], row["topt_low_c"])
            self.assertLess(row["topt_low_c"], row["topt_high_c"])
            self.assertLessEqual(row["topt_high_c"], row["tmax_c"])
            self.assertEqual(sum(row[k] for k in ("annual", "biennial", "perennial")), 1)
            self.assertTrue(row["yield_per_plant_kg"] > 0)
            for form in catalog.stages(raw):
                self.assertEqual(validate_row("PlantGrowthStages", form)["errors"], [])
                self.assertGreater(form["yield_ratio"], 0)

    def test_offline_rebuild_keeps_ids_and_distinguishes_nutrition_estimates(self):
        with tempfile.TemporaryDirectory() as temp:
            db = Path(temp) / "garden.sqlite"
            copyfile(catalog.DB, db)
            with closing(sqlite3.connect(db)) as current:
                before = current.execute("SELECT plant_id, plant_name FROM Plants ORDER BY plant_id").fetchall()
                originals = {table: current.execute(f"SELECT * FROM {table} ORDER BY rowid").fetchall()
                             for table in ("Companions", "CompanionEvidence")}
            catalog.prepare_db(db, catalog.records("original.psv"), catalog.records("crops.psv"))
            with closing(sqlite3.connect(db)) as rebuilt:
                for table, rows in originals.items():
                    self.assertEqual(rebuilt.execute(f"SELECT * FROM {table} ORDER BY rowid").fetchall(), rows)
                self.assertEqual(rebuilt.execute("PRAGMA foreign_key_check").fetchall(), [])
                self.assertEqual(rebuilt.execute("SELECT plant_id, plant_name FROM Plants ORDER BY plant_id").fetchall(), before)
                self.assertEqual(len(before), 100)
                self.assertEqual(rebuilt.execute("SELECT count(*) FROM PlantNutritionValues").fetchone(), (1000,))
                for row in rebuilt.execute("SELECT plant_name, fdc_id, match_status FROM Plants JOIN PlantNutritionMappings USING(plant_id)"):
                    name, fdc_id, status = row
                    if name in {"Culantro", "Turmeric", "Oregano", "Tarragon", "Sage"}:
                        self.assertEqual((fdc_id, status), (None, "pending"))
                    else:
                        self.assertEqual(status, "reviewed")
                        self.assertGreater(fdc_id, 0)
                ids = rebuilt.execute("""SELECT source_fdc_id FROM Plants JOIN PlantNutritionValues USING(plant_id)
                                         WHERE plant_name='Dill' AND nutrient_key='vitamin_k_mcg'""").fetchone()
                self.assertEqual(ids, (None,))
                self.assertEqual(rebuilt.execute("SELECT count(*) FROM PlantVarieties WHERE plant_id=31").fetchone(), (5,))
                for value, in rebuilt.execute("SELECT overrides_json FROM PlantVarieties"):
                    self.assertIsInstance(json.loads(value), dict)
