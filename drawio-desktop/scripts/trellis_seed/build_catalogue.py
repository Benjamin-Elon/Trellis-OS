"""Rebuild the bundled kitchen garden from reviewed records, without credentials.

Run from drawio-desktop with python -m trellis_seed.build_catalogue (PYTHONPATH=scripts).
Only the packaged database is replaced. Never open a user's live database here.
"""
import csv
import hashlib
import json
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path
from shutil import copyfile

from .db import apply_run
from .companions import seed_companions, write_reports
from .generic_varieties import generic_maturity_varieties_for_plant
from .seed_packaged_nutrition import seed_packaged_nutrition
from .validator import validate_run

PROJECT = Path(__file__).resolve().parents[2]
WEB = PROJECT / "drawio/src/main/webapp"
DATA = Path(__file__).parent / "catalogue"
DB = PROJECT / "trellis_database/Trellis_database.sqlite"
UMN = "https://extension.umn.edu/garden-and-home/yard-and-garden/gardening-in-minnesota/"
FL = "https://edis.ifas.ufl.edu/publication/"
NT = "https://nt.gov.au/environment/home-gardens/growing-vegetables-at-home"
MANUAL = "https://industry.nt.gov.au/__data/assets/pdf_file/0019/228007/ntg-vegetable-growing-manual.pdf"
FAO = "https://www.fao.org/4/v5290e/v5290e02.htm"
ICRISAT = "https://oar.icrisat.org/"
WORLDVEG = "https://avrdc.org/download/v4pp/training-farmers/1-6-other-gap/1-6-1-production-guides/Grow_Amaranthus.pdf"
SPECIAL = {
    "Vegetable Amaranth": WORLDVEG,
    "Water Spinach": "https://plant-directory.ifas.ufl.edu/plant-directory/ipomoea-aquatica/",
    "Culantro": "https://gardeningsolutions.ifas.ufl.edu/plants/edibles/vegetables/culantro/",
    "Sweet Corn": UMN + "growing-sweet-corn",
    "Apple": UMN + "growing-apples",
    "Garlic": UMN + "growing-garlic",
    "Asparagus": UMN + "growing-asparagus",
    "Artichoke": "https://extension.usu.edu/yardandgarden/research/artichoke-in-the-garden",
    "Chickpea": ICRISAT + "10276/1/ChickpeaManual_full.pdf",
    "Lemon": FL + "HS402/pdf",
    "Avocado": FL + "MG213/pdf",
    "Grape": UMN + "growing-grapes-in-the-home-garden",
    "Peanut": ICRISAT + "7385/1/GroundnutProuction_1-42_2013.pdf",
    "Pigeon Pea": ICRISAT + "2422/1/Pigeonpea-Botany-Production-Practices.pdf",
    "Yardlong Bean": FL + "HS1268/pdf",
    "Fig": "https://site.extension.uga.edu/colquittag/files/2023/10/Figs.pdf",
    **dict.fromkeys(["Ginger", "Turmeric"], FL + "EP618/pdf"),
    **dict.fromkeys(["Cassava", "Taro", "Yam", "Sweet Potato"], FAO),
    **dict.fromkeys(["Bitter Melon", "Bottle Gourd", "Chayote", "Malabar Spinach"], FL + "CV123/pdf"),
    **dict.fromkeys(["Bush Bean", "Pole Bean", "Edamame"], UMN + "growing-beans"),
}


def sources(row):
    group = row["category"]
    if row.get("climate") in {"sub", "tropictree", "warmtree"}:
        urls = [FL + "MG373/pdf", NT]
    elif group in {"Fruit trees", "Berries", "Vining fruit"}:
        urls = [UMN + "fruit"]
    elif group == "Herbs":
        urls = [UMN + "growing-herbs"]
    elif row.get("climate") in {"hot", "tropic"}:
        urls = [MANUAL, FL + "VH021/pdf"]
    else:
        urls = [UMN + "planting-the-vegetable-garden", FL + "VH021/pdf"]
    if row["name"] in SPECIAL:
        urls.insert(0, SPECIAL[row["name"]])
    return urls


# Planning envelopes in Celsius. These are estimates for outdoor cultivation.
# base, minimum, optimum low/high, maximum, minimum soil, cold damage, effective heat/day
CLIMATE = {
    "cool": (4, 5, 12, 20, 30, 7, -4, 11),
    "mild": (5, 7, 15, 23, 32, 10, -2, 13),
    "warm": (10, 12, 20, 28, 36, 16, 0, 13),
    "hot": (12, 15, 23, 31, 39, 20, 3, 14),
    "tropic": (15, 17, 24, 32, 40, 22, 8, 12),
    "warmtree": (8, 10, 19, 30, 40, 14, -8, 11),
    "sub": (10, 12, 21, 29, 38, 16, -2, 12),
    "tropictree": (14, 16, 24, 31, 39, 20, 6, 12),
}
HARDINESS = {"Apple": -28, "Pear": -24, "Peach": -19, "Grape": -15, "Blueberry": -25,
             "Raspberry": -25, "Strawberry": -12, "Rhubarb": -25, "Asparagus": -25,
             "Chives": -20, "Mint": -12, "Oregano": -12, "Thyme": -12, "Tarragon": -16,
             "Rosemary": -6, "Artichoke": -5}
PLANTING_STOCK = {
    "Shallot": "bulb sets", "Cassava": "healthy stem sections", "Yam": "seed yam pieces",
    "Taro": "corms", "Ginger": "rhizome pieces", "Turmeric": "rhizome pieces",
    "Sweet Potato": "rooted slips", "Garlic": "cloves", "Potato": "seed potatoes",
    "Chayote": "sprouted fruit", "Lemongrass": "rooted divisions", "Mint": "rooted cuttings",
    "Tarragon": "rooted divisions", "Rosemary": "rooted cuttings", "Asparagus": "crowns",
    "Rhubarb": "crown divisions", "Strawberry": "rooted runners", "Banana": "suckers",
    "Pineapple": "rooted crowns",
}
METHOD = {"D": "direct_sow.field", "T": "transplant.indoor", "P": "transplant.purchased",
          "C": "transplant.cutting"}


def records(filename):
    with (DATA / filename).open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream, delimiter="|"))


def plant(row):
    name, category, methods = row["name"], row["category"], row["methods"]
    years, days, width, height, depth, x, y = (int(row[key]) for key in
        ("years", "days", "width", "height", "root_depth", "in_row", "between"))
    base, lo, opt, high, hi, soil, frost, heat = CLIMATE[row["climate"]]
    perennial = years > 2
    shade = name in {"Ginger", "Turmeric", "Taro", "Culantro", "Mint"}
    dry = name in {"Rosemary", "Thyme", "Oregano", "Tarragon", "Chickpea", "Fig", "Pomegranate"}
    root = category in {"Roots and tubers", "Rhizomes"}
    woody = category in {"Fruit trees", "Berries", "Vining fruit"}
    ph = 5.0 if name == "Blueberry" else 6.0 if root or name in {"Pineapple", "Strawberry"} else 6.5
    method = METHOD[methods[0]]
    stock = PLANTING_STOCK.get(name, "nursery stock" if methods[0] == "P" else "seed")
    pest, disease = row["risk"].split(" and ", 1)
    yield_note = f"Allow {x} cm within the row and {y} cm between rows. Watch for {pest}."
    if name == "Blueberry":
        yield_note = "Match cultivars with overlapping flowering times and maintain an acidic root zone."
    elif name in {"Apple", "Pear"}:
        yield_note = "Check pollination partners before planting and thin crowded fruit after natural drop."
    elif methods[0] == "D" and name not in PLANTING_STOCK:
        yield_note = f"Keep the seedbed moist for emergence, then thin to {x} cm in the row."
    soil_type = "Acidic humus-rich soil" if name == "Blueberry" else (
        "Free-draining sandy loam" if root or dry else "Moisture-retentive, well drained loam")
    water = "Let the topsoil dry between deep waterings" if dry else "Keep the root zone evenly moist"
    harvest = row["harvest"] + "."
    store = "Cool promptly after picking."
    if name in {"Shallot", "Winter Squash", "Sweet Potato", "Peanut", "Chickpea", "Yam"}:
        store = "Cure or dry sound produce before storing in a ventilated place."
    elif row["climate"] in {"hot", "tropic", "tropictree", "sub"}:
        store = "Keep out of direct sun and use promptly. Avoid chilling sensitive produce."
    elif category in {"Leafy greens", "Herbs", "Stem vegetables"}:
        store = "Refrigerate loosely wrapped and keep leaves from wilting."
    return dict(plant_name=name, abbr=row["abbr"], family=row["family"], genus=row["species"].split()[0],
        crop_category=category, preferred_soil=soil_type, organic_matter="Add mature compost before planting",
        soil_ph_range=ph, ideal_NPK="Adjust to soil test", known_companions="See companion guidance.",
        incompatible_with="See companion guidance.", default_planting_method_category=method.split(".")[0],
        default_planting_method=method, annual=int(years == 1), biennial=int(years == 2), perennial=int(perennial),
        lifespan_years=years, sun_hours="4-6" if shade else "6-8", water=water, temp_range=f"{opt}-{high} C",
        root_type="Storage organ" if root else "Spreading" if woody else "Fibrous" if depth < 50 else "Deep branching",
        root_depth_cm=depth, root_diam_cm=max(x, width), veg_height_cm=height, veg_diameter_cm=width,
        spacing_cm=x, spacing_x_cm=x, spacing_y_cm=y, nutrients="Moderate demand" if dry else "Balanced nutrition",
        fertilizer_notes="Avoid excess nitrogen" if category == "Legumes" else "Check soil fertility before feeding",
        planting_depth=f"{row['depth']} cm" if float(row["depth"]) else ("At nursery depth" if methods[0]=="P" else "Surface sow"),
        improve_yield=yield_note, maintenance_pruning_thinning=row["care"], harvest_notes=harvest,
        amount_shade_provides="High" if height > 150 else "Moderate" if height > 45 else "Low",
        general_care=f"{row['species']}. {water}. {row['care']}.", propagation=stock, storage=store,
        diseases=disease, pests=pest, tmax_c=hi, topt_high_c=high, topt_low_c=opt, tmin_c=lo,
        tbase_c=base, yield_unit="kg/plant", yield_per_plant_kg=float(row["yield_kg"]),
        soil_temp_min_plant_c=soil, harvest_window_days=int(row["window"]), days_maturity=days,
        days_transplant=int(row["lead"]), days_germ=int(row["germ"]),
        gdd_to_maturity=round(days * heat * (0.55 if perennial and days > 365 and base < 10 else 1)),
        direct_sow=int("D" in methods), transplant=int(any(k in methods for k in "TCP")),
        succession=int(not perennial and days <= 85), overwinter_ok=0,
        start_cooling_threshold_c=high, killtemp_c=HARDINESS.get(name, frost))

FORMS = {
    "mature": ("Mature", 1, 1, 1),
    "baby": ("Baby harvest", .62, .65, .34),
    "greens": ("Leaf harvest", .5, .55, .25),
    "tips": ("Tender tips", .65, .85, .4),
    "early": ("Early harvest", .74, .9, .53),
    "green": ("Green fruit", .82, 1, .83),
}


def stages(row):
    for index, key in enumerate(dict.fromkeys(["mature", *row["forms"].split()])):
        label, timing, size, weight = FORMS[key]
        if key == "baby" and row["category"] == "Leafy greens":
            label = "Baby leaves"
        yield dict(plant_name=row["name"], stage_key=key, stage_label=label, gdd_ratio=timing,
                   spacing_ratio=size, plant_diameter_ratio=size, plant_height_ratio=size,
                   yield_ratio=weight, sort_order=index, active=1, is_default=int(index == 0))


def write_batch(directory, rows, db):
    generated = directory / "generated"
    generated.mkdir(parents=True)
    plants = [plant(row) for row in rows]
    tables = {
        "Plants": plants,
        "PlantVarieties": [v for p in plants for v in generic_maturity_varieties_for_plant(p)],
        "PlantGrowthStages": [s for row in rows for s in stages(row)],
        "PlantAllowedMethodCategories": [
            {"plant_name": row["name"], "method_category_id": category} for row in rows
            for category in sorted({METHOD[m].split(".")[0] for m in row["methods"]})
        ],
    }
    for table, values in tables.items():
        (generated / f"{table}.json").write_text(json.dumps(values), encoding="utf-8")
    result = validate_run(directory, db)
    if not result["ok"]:
        raise ValueError(result["errors"][:12])
    apply_run(directory, db)
    print(directory.name, len(rows), "plants,", len(tables["PlantGrowthStages"]), "harvest forms")


def audit(db, names):
    with closing(sqlite3.connect(db)) as conn:
        if conn.execute("PRAGMA integrity_check").fetchone() != ("ok",) or conn.execute("PRAGMA foreign_key_check").fetchall():
            raise ValueError("Invalid SQLite catalogue")
        actual = {name for name, in conn.execute("SELECT plant_name FROM Plants")}
        if not names <= actual:
            raise ValueError(names - actual)
        bad = conn.execute("""
            SELECT plant_name FROM Plants p WHERE
                NOT (days_maturity>0 AND gdd_to_maturity>0 AND spacing_cm>0 AND yield_per_plant_kg>0
                     AND tmin_c<=topt_low_c AND topt_low_c<=topt_high_c AND topt_high_c<=tmax_c)
                OR gdd_to_maturity IS NULL
                OR (SELECT count(*) FROM PlantVarieties WHERE plant_id=p.plant_id) != 5
                OR (SELECT count(*) FROM PlantGrowthStages WHERE plant_id=p.plant_id AND active AND is_default) != 1
                OR (SELECT count(*) FROM PlantNutritionValues WHERE plant_id=p.plant_id) != 10
                OR NOT EXISTS (SELECT 1 FROM PlantAllowedMethodCategories a JOIN PlantingMethods m USING(method_category_id)
                               WHERE a.plant_id=p.plant_id AND m.method_id=p.default_planting_method)
        """).fetchall()
        if bad or actual != names or len(set(conn.execute("SELECT lower(abbr) FROM Plants"))) != len(names):
            raise ValueError((bad, actual ^ names, "check abbreviations"))
        print("Validated", len(names), "crops")


def prepare_db(db, old, new):
    # Retain city, method and climate data. Never use the generic replace-catalogue command.
    with closing(sqlite3.connect(db)) as conn, conn:
        for r in old:
            conn.execute("UPDATE Plants SET crop_category=?,abbr=upper(abbr) WHERE plant_name=?", (r["category"], r["name"]))
        conn.execute("UPDATE Plants SET abbr='PSN' WHERE plant_name='Parsnip'")
        conn.execute("""UPDATE PlantGrowthStages SET stage_label='Full head'
                        WHERE plant_id=(SELECT plant_id FROM Plants WHERE plant_name='Cauliflower')
                        AND stage_key='mature_head'""")
        garlic = next(r for r in old if r["name"] == "Garlic")
        conn.execute("""UPDATE Plants SET gdd_to_maturity=1500, improve_yield=?, maintenance_pruning_thinning=?,
                      harvest_notes=? WHERE plant_name='Garlic'""", (garlic["care"], garlic["care"], garlic["harvest"]))
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        with closing(sqlite3.connect(db)) as conn:
            conn.row_factory = sqlite3.Row
            garlic = dict(conn.execute("SELECT * FROM Plants WHERE plant_name='Garlic'").fetchone())
        generated = root / "garlic/generated"
        generated.mkdir(parents=True)
        (generated / "PlantVarieties.json").write_text(json.dumps(generic_maturity_varieties_for_plant(garlic)))
        apply_run(generated.parent, db)
        for i in range(3):
            rows = new[i * 23:(i + 1) * 23]
            write_batch(root / f"batch-{i + 1}", rows, db)
    seed_packaged_nutrition(db)
    with closing(sqlite3.connect(db)) as conn, conn:
        seed_companions(conn)
    audit(db, {r["name"] for r in old + new})


def package(rows):
    write_reports({r["name"] for r in rows}, PROJECT / "docs")
    keys = sorted(row["name"].lower().replace(" ", "-") for row in rows)
    digests = set()
    for key in keys:
        for role in ("seedling", "growing", "harvest", "thumbnail"):
            raw = (WEB / "img/crops" / f"{key}-{role}.webp").read_bytes()
            if raw[8:12] != b"WEBP" or not (b"ALPH" in raw or b"VP8L" in raw):
                raise ValueError(f"Invalid artwork for {key}")
            digests.add(hashlib.sha256(raw).digest())
    if len(digests) != 400:
        raise ValueError("Missing or repeated illustration")
    care_types = json.loads((DATA / "care_tasks.json").read_text(encoding="utf-8"))
    if set(care_types) != {row["name"] for row in rows}:
        raise ValueError("Every packaged crop needs one reviewed care task type")
    care = {r["name"]: {"taskTypeId": care_types[r["name"]], "care": r["care"], "harvest": r["harvest"],
                          "stock": PLANTING_STOCK.get(r["name"], ""), "url": sources(r)[0]}
            for r in rows}
    (WEB / "js/trellis-crop-catalog.js").write_text(
        "globalThis.TrellisCropCatalog = " + json.dumps(keys, separators=(",", ":")) + ";\n", encoding="utf-8")
    (WEB / "js/trellis-starter-care.js").write_text(
        "globalThis.TrellisStarterCare = " + json.dumps(care, indent=2) + ";\n", encoding="utf-8")
    nutrition = {}
    with (DATA / "nutrition.csv").open(encoding="utf-8-sig") as stream:
        for item in csv.DictReader(stream):
            nutrition[item["name"]] = item
    with (PROJECT / "docs/crop-sources.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(["crop", "category", "botanical scope", "growing references", "raw food or proxy",
                         "USDA record", "estimated nutrients"])
        for r in sorted(rows, key=lambda x: x["name"]):
            n = nutrition[r["name"]]
            writer.writerow([r["name"], r["category"], r["species"],
                             " ".join(sources(r)), n["description"],
                             f"https://fdc.nal.usda.gov/food-details/{n['fdc_id']}/nutrients",
                             "all (proxy)" if n["proxy"] == "1" else n["estimated_fields"]])


def build():
    old, new = records("original.psv"), records("crops.psv")
    if len(old) != 31 or len(new) != 69 or len({r["name"].casefold() for r in old + new}) != 100:
        raise ValueError("Expected 100 different crops")
    with tempfile.TemporaryDirectory(dir=DB.parent) as temp:
        db = Path(temp) / DB.name
        copyfile(DB, db)
        prepare_db(db, old, new)
        package(old + new)
        db.replace(DB)


if __name__ == "__main__":
    build()
