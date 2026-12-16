import io
import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
from trellis_seed import illustrations as art


class CropIllustrations(unittest.TestCase):
    def test_new_crops_only_and_optional_failure(self):
        with tempfile.TemporaryDirectory() as temp:
            run = Path(temp)
            (run / "generated").mkdir()
            rows = [{"plant_name": name} for name in ("Tomato", "New crop", "Another")]
            (run / "generated/Plants.json").write_text(json.dumps(rows))
            path = run / "db.sqlite"
            db = sqlite3.connect(path)
            db.executescript("CREATE TABLE Plants(plant_name TEXT);INSERT INTO Plants VALUES ('Tomato');")
            db.close()
            with patch.object(art, "stage", side_effect=[ValueError(), None]) as generate:
                art.generate_new(run, path, "mock")
            self.assertEqual([call.args[1] for call in generate.call_args_list], rows[1:])
            self.assertEqual(art.plants(run), rows)

    def test_split_sheet_and_retry_one_image(self):
        from PIL import Image
        with tempfile.TemporaryDirectory() as temp:
            run = Path(temp)
            plant = {"plant_name": "Test crop"}
            sheet = Image.new("RGBA", (512, 512))
            for index, role in enumerate(art.ROLES):
                with Image.open(art.WEB / "img/crops" / f"radish-{role}.webp") as icon:
                    sheet.alpha_composite(icon, (64 + index % 2 * 256, 64 + index // 2 * 256))
            data = io.BytesIO()
            sheet.save(data, "PNG")
            with patch.object(art, "request_image", return_value=data.getvalue()):
                art.stage(run, plant, "mock")
            files = sorted((run / "illustrations").glob("*.webp"))
            self.assertEqual(len(files), 4)
            before = [f.read_bytes() for f in files]
            data = io.BytesIO()
            sheet.crop((0, 0, 256, 256)).save(data, "PNG")
            with patch.object(art, "request_image", return_value=data.getvalue()):
                art.stage(run, plant, "mock", "thumbnail")
            self.assertEqual([f.name for i, f in enumerate(files) if f.read_bytes() != before[i]], ["test-crop-thumbnail.webp"])

    def test_publish_reviewed_artwork_without_credentials(self):
        with tempfile.TemporaryDirectory() as temp:
            run = Path(temp)
            (run / "generated").mkdir()
            (run / "generated/Plants.json").write_text('[{"plant_name":"Test crop"}]')
            (run / "illustrations").mkdir()
            (run / "js").mkdir()
            catalog = run / "js/trellis-crop-catalog.js"
            catalog.write_text('globalThis.TrellisCropCatalog = ["tomato"];')
            for role in art.ROLES:
                staged = run / "illustrations" / f"test-crop-{role}.webp"
                staged.write_bytes((art.WEB / "img/crops" / f"radish-{role}.webp").read_bytes())
            art.publish(run, run)
            self.assertIn('["test-crop","tomato"]', catalog.read_text())
            self.assertEqual(len(list((run / "img/crops").glob("*.webp"))), 4)
            with self.assertRaises(ValueError):
                art.slug("../outside")
            from PIL import UnidentifiedImageError
            with self.assertRaises(UnidentifiedImageError):
                art.split_sheet(b"bad image")
