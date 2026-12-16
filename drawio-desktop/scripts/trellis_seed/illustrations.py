"""Optional, reviewable botanical artwork for the packaged catalog."""
from __future__ import annotations

import base64
import io
import json
import re
import sqlite3
from contextlib import closing
from pathlib import Path

from .paths import PROJECT_DIR

WEB = PROJECT_DIR / "drawio" / "src" / "main" / "webapp"
ROLES = ("seedling", "growing", "harvest", "thumbnail")
SPEC = json.loads((WEB / "js/trellis-crop-art-v1.json").read_text(encoding="utf-8"))


def slug(name):
    key = re.sub(r"\s+", "-", name.strip().lower())
    if not re.fullmatch(r"[\w-]{1,100}", key):
        raise ValueError("Crop name is not a supported catalog filename.")
    return key


def request_image(key, plant, role=None):
    from openai import OpenAI
    spec = dict(SPEC)
    if plant.get("perennial"):
        spec["harvest"] = spec["perennial"]
    layout = "One isolated image. " + spec[role] if role else spec["layout"].format(**spec)
    prompt = spec["prompt"].format(name=plant["plant_name"], layout=layout)
    args = {k: spec[k] for k in ("model", "size", "quality", "background", "output_format")}
    response = OpenAI(api_key=key, max_retries=0, timeout=300).images.generate(prompt=prompt, **args)
    return base64.b64decode(response.data[0].b64_json, validate=True)


def split_sheet(raw, single=False):
    from PIL import Image
    edge = 1 if single else 2
    image = Image.open(io.BytesIO(raw))
    if image.width != image.height or not 256 <= image.width <= 2048 or getattr(image, "n_frames", 1) != 1:
        raise ValueError("Unexpected sheet dimensions")
    image = image.convert("RGBA")
    size = image.width // edge
    icons = []
    for index in range(edge * edge):
        left, top = index % edge * size, index // edge * size
        cell = image.crop((left, top, left + size, top + size))
        mask = cell.getchannel("A").point(lambda value: 255 if value > 90 else 0)
        if not .025 <= mask.histogram()[255] / size ** 2 <= .88:
            raise ValueError("Check transparency and empty quadrants")
        subject = cell.crop(mask.getbbox())
        subject.thumbnail((122, 122), Image.Resampling.LANCZOS)
        icon = Image.new("RGBA", (128, 128))
        icon.alpha_composite(subject, ((128 - subject.width) // 2, (128 - subject.height) // 2))
        output = io.BytesIO()
        icon.save(output, "WEBP", quality=90)
        icons.append(output.getvalue())
    return icons


def stage(run_dir, plant, key, role=None):
    name = slug(plant["plant_name"])
    directory = run_dir / "illustrations"
    directory.mkdir(exist_ok=True)
    icons = split_sheet(request_image(key, plant, role), single=bool(role))
    for part, data in zip([role] if role else ROLES, icons, strict=True):
        (directory / f"{name}-{part}.webp").write_bytes(data)


def plants(run_dir):
    return json.loads((run_dir / "generated/Plants.json").read_text(encoding="utf-8"))


def generate_new(run_dir, db_path, key):
    with closing(sqlite3.connect(db_path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        existing = {row[0].strip().casefold() for row in db.execute("SELECT plant_name FROM Plants")}
    for plant in plants(run_dir):
        name = plant["plant_name"]
        if name.strip().casefold() in existing:
            continue
        try:
            if (run_dir / "illustrations" / f"{slug(name)}-thumbnail.webp").exists():
                continue
            print(f"Illustrating {name}…", flush=True)
            stage(run_dir, plant, key)
        except Exception as error:
            print(f"{name} artwork failed ({type(error).__name__}). Crop data retained. Retry during review.")


def review(run_dir, read_key):
    records = plants(run_dir)
    while True:
        print("Review WebP previews in", run_dir / "illustrations")
        for i, plant in enumerate(records, 1):
            print(i, plant["plant_name"])
        raw = input("Paid generation or retry by crop number, optionally followed by seedling, growing, harvest or thumbnail. Enter to finish: ").split()
        if not raw:
            return
        try:
            if not 1 <= int(raw[0]) <= len(records) or len(raw) > 2 or len(raw) == 2 and raw[1] not in ROLES:
                raise ValueError()
            plant = records[int(raw[0]) - 1]
            role = raw[1] if len(raw) == 2 else None
            if role and not all((run_dir / "illustrations" / f"{slug(plant['plant_name'])}-{r}.webp").exists() for r in ROLES):
                print("Generate the full set first.")
                continue
            stage(run_dir, plant, read_key(), role)
        except Exception as error:
            print(f"Could not generate artwork ({type(error).__name__}). Existing results retained.")


def publish(run_dir, web=WEB):
    """Publish only complete sets belonging to this confirmed seed run."""
    directory = run_dir / "illustrations"
    if not directory.exists():
        return
    from PIL import Image
    catalog = web / "js/trellis-crop-catalog.js"
    names = set(json.loads(catalog.read_text(encoding="utf-8").split("=", 1)[1].strip().rstrip(";")))
    output = web / "img/crops"
    output.mkdir(parents=True, exist_ok=True)
    for plant in plants(run_dir):
        name = slug(plant["plant_name"])
        files = [directory / f"{name}-{role}.webp" for role in ROLES]
        if not all(f.is_file() for f in files):
            continue
        for file in files:
            with Image.open(file) as image:
                if image.format != "WEBP" or image.size != (128, 128) or image.mode != "RGBA" or image.n_frames != 1:
                    raise ValueError(f"Invalid artwork for {name}")
                image.load()
        for file in files:
            dest = output / file.name
            temp = dest.with_suffix(".webp.tmp")
            temp.write_bytes(file.read_bytes())
            temp.replace(dest)
        names.add(name)
    catalog.write_text("globalThis.TrellisCropCatalog = " + json.dumps(sorted(names), separators=(",", ":")) + ";\n", encoding="utf-8")


def publish_optional(run_dir):
    try:
        publish(run_dir)
    except Exception as error:
        print(f"Crop data saved. Artwork publication failed ({type(error).__name__}). Check the staged files.")
