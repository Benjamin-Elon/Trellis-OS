from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

from .migrations import apply_migrations, pending_migrations
from .nutrition import NUTRIENTS, REQUIREMENTS

def packaged_rows(plant_ids, now):
    """The checked-in extract is sufficient for a fully offline build."""
    import csv

    with (Path(__file__).parent / "catalogue/nutrition.csv").open(encoding="utf-8-sig", newline="") as stream:
        records = {row["name"]: row for row in csv.DictReader(stream)}
    mappings, amounts = [], []
    for name, plant_id in plant_ids.items():
        if name not in records:
            continue  # Preserve any locally added crops.
        row = records[name]
        proxy = row["proxy"] == "1"
        missing = row["estimated_fields"].split()
        food = int(row["fdc_id"])
        url = f"https://fdc.nal.usda.gov/food-details/{food}/nutrients"
        note = "USDA SR Legacy, April 2018. Raw weights per 100 g for planning."
        if proxy:
            note += f" All fields estimated using {row['description']} as a proxy."
        if missing:
            note += " Missing USDA fields estimated separately: " + ", ".join(missing) + "."
        mappings.append((plant_id, None if proxy else food, row["description"], "Proxy estimate" if proxy else "SR Legacy",
                         "raw", "low" if proxy else "high", "pending" if proxy else "reviewed", url, note, now))
        for key, *_ in NUTRIENTS:
            source_id = None if proxy or key in missing else food
            amounts.append((plant_id, key, float(row[key]), source_id, now))
    return mappings, amounts


def seed_packaged_nutrition(db_path: Path) -> None:
    now = "2026-12-15T00:00:00+00:00"
    with closing(sqlite3.connect(db_path)) as conn:
        with conn:
            apply_migrations(conn)
            conn.executemany(
                "INSERT INTO NutritionNutrients(nutrient_key,nutrient_name,unit,sort_order) VALUES(?,?,?,?) "
                "ON CONFLICT(nutrient_key) DO UPDATE SET nutrient_name=excluded.nutrient_name, unit=excluded.unit, sort_order=excluded.sort_order",
                NUTRIENTS,
            )
            units = {key: unit for key, _name, unit, _order in NUTRIENTS}
            requirement_rows = [
                (persona, key, amount, units[key], "https://www.nal.usda.gov/human-nutrition-and-food-safety/dri-calculator", "Averaged planning persona requirement; not dietary advice.", now)
                for persona, values in REQUIREMENTS.items()
                for key, amount in values.items()
            ]
            conn.executemany(
                "INSERT INTO NutritionRequirements(persona_key,nutrient_key,amount_per_day,unit,source_url,source_note,updated_at) VALUES(?,?,?,?,?,?,?) "
                "ON CONFLICT(persona_key,nutrient_key) DO UPDATE SET amount_per_day=excluded.amount_per_day, unit=excluded.unit, source_url=excluded.source_url, source_note=excluded.source_note, updated_at=excluded.updated_at",
                requirement_rows,
            )
            plant_ids = {name: plant_id for plant_id, name in conn.execute("SELECT plant_id, plant_name FROM Plants")}
            mapping_rows, value_rows = packaged_rows(plant_ids, now)
            conn.executemany(
                "INSERT INTO PlantNutritionMappings(plant_id,fdc_id,fdc_description,fdc_data_type,food_form,match_confidence,match_status,source_url,source_note,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?) "
                "ON CONFLICT(plant_id,food_form) DO UPDATE SET fdc_id=excluded.fdc_id, fdc_description=excluded.fdc_description, fdc_data_type=excluded.fdc_data_type, match_confidence=excluded.match_confidence, match_status=excluded.match_status, source_url=excluded.source_url, source_note=excluded.source_note, updated_at=excluded.updated_at",
                mapping_rows,
            )
            conn.executemany(
                "INSERT INTO PlantNutritionValues(plant_id,nutrient_key,amount_per_100g,source_fdc_id,updated_at) VALUES(?,?,?,?,?) "
                "ON CONFLICT(plant_id,nutrient_key) DO UPDATE SET amount_per_100g=excluded.amount_per_100g, source_fdc_id=excluded.source_fdc_id, updated_at=excluded.updated_at",
                value_rows,
            )
        remaining = pending_migrations(conn)
        if remaining:
            raise RuntimeError(f"Pending migrations after nutrition seed: {remaining}")


if __name__ == "__main__":
    seed_packaged_nutrition(Path(__file__).resolve().parents[2] / "trellis_database" / "Trellis_database.sqlite")
