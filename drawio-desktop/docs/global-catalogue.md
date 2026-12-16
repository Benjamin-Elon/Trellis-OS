# Global kitchen garden catalogue

[Search crop sources](crop-sources.csv) · [View all 400 illustrations](crop-art-reference.png) · [Artwork prompts](crop-art-prompts.md) · [Editing care schedules](task-recipes.md)

## Coverage on 15 December 2026

| Group | Crops | Active harvest forms | Maturity profiles | Images |
| --- | ---: | ---: | ---: | ---: |
| Original collection, including completed Garlic | 31 | 97 | 155 | 124 |
| Greens, brassicas, roots, bulbs, rhizomes and Sweet Pepper | 23 | 42 | 115 | 92 |
| Other fruiting vegetables, melons, legumes, grains and five herbs | 23 | 24 | 115 | 92 |
| Remaining herbs, perennial vegetables, berries and fruit | 23 | 23 | 115 | 92 |
| **Total** | **100** | **186** | **500** | **400** |

The packaged database contains five generic maturity profiles for each crop. Names and abbreviations are unique. Each crop has one default harvest form and one default planting method. The 128 × 128 transparent WebPs total 3,968,248 bytes. Each crop shares its seedling, growing, harvest and thumbnail files across its varieties. The full collection is available offline.

A new garden initialized from the packaged defaults materializes 1,006 editable version 2 recipes and 1,006 explicit crop, method and harvest form assignments. The scheduler reads the garden’s recipe library and default assignments. The legacy SQL task tables are unused. The set covers every method in each allowed category. The recommended method reflects the crop’s usual propagation practice. The scheduler also offers alternative methods across the category, so check suitability for the particular cultivar and growing site.

Purchased plants and plugs skip seed starting. Perennial tasks use establishment dates and seasonal checks. Trellis does not infer a fruiting date from the age of a newly planted tree. A variety inherits the crop’s recipe unless it has a separate assignment. Clear an assignment to use generic method tasks. Template copies and additional pages sharing garden references retain edits and cleared defaults. Existing gardens and personal databases are outside the scope of this release.

## Starter recipe IDs

When a garden first loads local defaults, Trellis generates each recipe ID as `starter_plant_<plant_id>_<method_id>_<stage_key>`. Its default assignment uses `default_<recipe_id>`. For example, Parsnip and Parsley can both use the abbreviation PAR and still receive separate recipes, `starter_plant_17_direct_sow.field_mature` and `starter_plant_26_direct_sow.field_mature`.

The plant number belongs to the source database. Treat the saved ID as opaque and use the garden's reference mappings to identify the crop across gardens. Opening a saved project or copying a template preserves its IDs, edits and cleared defaults. No personal database upgrade is required.

## Companion planting

The [coverage report](companion-coverage.csv) lists all 100 crops. Search either crop name in the [pair and source register](companion-sources.csv) for the conditions and citations. Each row in that register represents one source for one pair.

| Reviewed crops | With a documented benefit | Documented cautions only | Traditional advice only |
| ---: | ---: | ---: | ---: |
| 100 | 87 | 10 | 3 |

The December 2026 review covers **318 pairs** with 338 evidence records from 78 sources. Research and extension guidance account for 160 beneficial pairs and 42 cautions. Published companion charts and garden guides add 84 traditional pairings and 32 traditional cautions. **Chayote, Rutabaga and Tomatillo** have only traditional advice in this review. Unlisted combinations remain unknown.

Choose **Add companion** to see the reason for a pairing, the conditions that matter and the supporting sources. The explanation stays available offline. For example, [Maryland Extension](https://extension.umd.edu/resource/vegetable-succession-and-companion-planting) describes using the space between carrots for an early radish harvest. Pulling the radishes before they crowd the carrots is part of the recommendation.

- **Beneficial** can mean a second harvest in the same space, useful shade or support, shared watering needs, or help with pollination or pest management. A combined harvest advantage can coexist with a smaller harvest of one crop. Read the explanation for the affected crop and study conditions.
- **Caution** highlights a tradeoff such as competition, disease exposure or cross-pollination when saving seed. For example, a [white cabbage trial](https://ishs.org/ishs-article/933_44/) reported better overall land use but lower marketable cabbage yields alongside bush beans.
- **Traditional** and **Traditional caution** identify suggestions to grow crops together or apart from sources such as [ATTRA’s traditional planting chart](https://www.bothellwa.gov/DocumentCenter/View/12083/Companion-Planting---Basic-Concepts-and-Resources-PDF#page=2). Treat them as garden practices to try. The cited list alone cannot establish a benefit, a harmful effect or a safe distance.
- Among otherwise equivalent candidates, the scheduler ranks beneficial pairs first, then traditional pairings, then **Unknown**, then either kind of caution. All remain selectable and allow saving. Older custom negative ratings retain their existing restrictions.
- Dates in the scheduler are editable working dates. This review supplies no numerical timing or spacing prescriptions. A missing recommendation stays distinct from an explicit same-day recommendation.

Fresh installations and explicit restoration of the packaged database provide these defaults for newly created gardens. Restoration replaces local defaults. Existing gardens keep their accepted references, and gardens copied from a template inherit the template's records. There is no automatic update of personal databases.

### Maintaining the review

Edit [pairs](../scripts/trellis_seed/catalogue/companions.psv), [sources](../scripts/trellis_seed/catalogue/companion_sources.psv) and [unresolved crops](../scripts/trellis_seed/catalogue/companion_gaps.psv) together. Use exact catalogue names, one row per unordered pair and comma-separated source IDs. State which crop benefits, what conditions the advice assumes and what tradeoffs were observed. A recommendation for one variety, a field trial or a mixed cropping system should retain that context.

The old backup and free-text crop lists supplied leads only. The review excluded rotation-only advice, ambiguous crop identities and unsourced combinations. Check the named crops, claimed effect and growing conditions against the linked research or extension guidance. Mark sources that simply list neighbors as `traditional`, including charts distributed by universities. Prefer direct evidence when sources disagree. Remove a crop's gap entry only when it has its first `source_backed` pair.

The offline builder resolves both plant IDs and derives both crop summaries from the same records. Documented benefits have rating 1. The advisory types `caution`, `traditional` and `traditional_caution` have rating 0. The builder checks that the sources match each pair's evidence level and validates coverage before publishing. It manages the bundled pair and evidence tables exclusively. Never point it at a personal database.

## Interpreting the data

The [source index](crop-sources.csv) pairs each botanical scope with regional guides or crop-specific publications and the selected food record. It includes general guidance from [Minnesota Extension](https://extension.umn.edu/garden-and-home/yard-and-garden/gardening-in-minnesota/planting-the-vegetable-garden), [UF/IFAS](https://edis.ifas.ufl.edu/publication/VH021/pdf), [Australia’s Northern Territory](https://nt.gov.au/environment/home-gardens/growing-vegetables-at-home) and [FAO](https://www.fao.org/4/v5290e/v5290e02.htm). A general guide gives regional context. It does not establish every number in the row.

- The original growing records are inherited, with category, abbreviation, harvest label and Garlic corrections. The new records represent outdoor planning estimates. Days, yield per plant, planting depth, spacing, root and canopy dimensions, pH, water, frost thresholds and care timing vary with cultivar, soil, climate and training. Use local advice to adjust them.
- New growing-degree-day targets use days to maturity multiplied by estimated daily heat from the climate table in the builder. Long-lived crops over 365 days with a base below 10 °C use a 0.55 active-season factor. Garlic uses an estimated 1,500 degree days. These are model inputs without local field calibration. Harvest form and maturity profile ratios are planning adjustments.
- The nutrition extract uses raw edible weight per 100 g from [USDA FoodData Central, SR Legacy, April 2018](https://fdc.nal.usda.gov/download-datasets/). Of 1,000 nutrient values, 932 carry a food record ID. Eighteen fields missing from matched records use estimates. The other 50 values are low-confidence estimates for five crops, with mappings left pending. Sage uses rosemary, turmeric uses ginger, culantro uses cilantro, and oregano and tarragon use thyme. The source index identifies these proxies and individual estimated fields. Estimated values have no source food ID in SQLite.
- Artwork was generated in coordinated batches with the built-in image generator, then split and optimized for local use. The reference sheet and compact preview allow review at plan and thumbnail sizes. The build checks the files and their 400 distinct hashes. It makes no image or data generation calls.

## Offline rebuild

From `drawio-desktop` in PowerShell, with Python and the desktop dependencies installed, run the following commands.

```powershell
$env:PYTHONPATH = 'scripts'
python -m trellis_seed.build_catalogue
python -m unittest discover -s test/trellis_seed
node --test test/global-catalogue.test.mjs
node --test --test-name-pattern="global catalogue survives" test/trellis-references-ui.test.mjs
node_modules/electron/dist/electron.exe scripts/review-crop-art.cjs
node_modules/electron/dist/electron.exe scripts/review-crop-art.cjs --preview
```

The [builder](../scripts/trellis_seed/build_catalogue.py) reads [original crop notes](../scripts/trellis_seed/catalogue/original.psv), [new crop records](../scripts/trellis_seed/catalogue/crops.psv) and [nutrition](../scripts/trellis_seed/catalogue/nutrition.csv). The first method code selects the default. D indicates field planting, T indoor starting, P purchased stock and C cuttings. Dimensions are in centimetres, yield in kilograms and time intervals in days unless otherwise labeled.

The builder starts from a temporary copy of the bundled SQLite file to retain original crops, method definitions, locations and weather. Each 23-crop batch passes seeder validation before application. After nutrition, integrity, foreign key, coverage and asset checks, the builder publishes the repository database, offline crop index, starter care data and source index. The runtime builds recipes from that care data and the garden’s own method, stage and equipment definitions. Running this again preserves plant IDs. Database update timestamps may vary.

## Verification and measurements

The catalogue test checked all 1,006 assignments, version 2 rules, applicable anchors and task types. It exercised offline reference serialization and reload, template copying, inherited default selection, editing a single recipe, clearing an assignment and approval through the reference proposal and review path. These tests model the save and synchronization operations in process. Live network synchronization between two devices was not exercised.

### Companion data measurements

The native mxGraph fixture created an empty garden with equipment and irrigation enabled. Four paired runs alternated which database ran first. The baseline used the same 100 crops immediately before the companion update.

| Measurement | Baseline | With companion data | Change |
| --- | ---: | ---: | ---: |
| Embedded reference JSON | 5,520,917 bytes | 6,126,104 bytes | +605,187 bytes |
| Uncompressed diagram XML | 11,980,077 bytes | 12,863,868 bytes | +883,791 bytes (7.4%) |
| Median garden initialization | 9.30 s | 9.57 s | +0.27 s |
| Initialization range | 6.58–15.76 s | 9.03–10.41 s | |

The timing difference was small relative to the variation between runs. Initialization excludes application launch, XML encoding, disk writes and network sync. A separate save and offline reopen test disabled local database access after saving. All 100 crops, 1,006 recipe assignments, 318 pairs and 338 evidence records survived. Encoding took 226 ms and decoding with reference parsing took 806 ms in that run.

| Packaged climate | Planting example | Tasks | Schedule and task calculation, ms |
| --- | --- | ---: | ---: |
| Vancouver | Beet from seed | 4 | 71.3 |
| Sacramento | Purchased Sweet Pepper | 4 | 53.1 |
| Sydney | Bush Bean from seed in November | 4 | 49.7 |
| Honolulu | Purchased Mango, establishment only | 5 | 0.5 |
| Mumbai | Okra from seed | 4 | 42.8 |
| Singapore | Ginger rhizomes | 4 | 43.6 |

### Electron rendering

Run `node_modules/electron/dist/electron.exe test/helpers/crop-art-pilot.cjs 20 --catalogue` to cycle through all 100 crops in the [isolated renderer fixture](crop-art-pilot.md). Add `--size=1000` to isolate the largest garden. Four fresh windows contribute 40 samples per view and interaction after warmup. Each interaction pair gives median / 95th percentile in milliseconds. Cold load shows both runs in milliseconds. Private memory is in MiB.

| Plants | View | Cold load | Pan | Zoom | Selection | Drag | Private memory |
| ---: | --- | --- | --- | --- | --- | --- | ---: |
| 100 | Circles | 506 / 496 | 62.2 / 69.1 | 61.6 / 70.3 | 66.9 / 78.9 | 66.7 / 77.1 | 186.2 |
| 100 | Illustrated | 490 / 463 | 50 / 57 | 51.2 / 56.6 | 55.9 / 61.1 | 61.1 / 72.6 | 199.2 |
| 300 | Circles | 1670 / 1267 | 146.4 / 178.2 | 141.4 / 170.8 | 135.8 / 160.4 | 142.8 / 187.1 | 240.2 |
| 300 | Illustrated | 1555 / 1399 | 133 / 147.5 | 137.7 / 157.9 | 112.7 / 145.1 | 123.1 / 150.3 | 266.7 |
| 1,000 | Circles | 8436 / 4620 | 445.1 / 1179.1 | 483.1 / 600.8 | 398.2 / 497.8 | 448.2 / 519 | 401.8 |
| 1,000 | Illustrated | 4917 / 5701 | 306 / 356.3 | 304.3 / 365.9 | 350.6 / 410.7 | 377.4 / 653.1 | 428.7 |

The 100- and 300-plant fixtures met the 10% interaction threshold. The 1,000-plant run timed out during concurrent testing and was measured separately. It used 26.95 MiB more private memory, below the 32 MiB cap. The 95th percentile for dragging was 25.8% higher than circles, exceeding the 10% target. All other measured interactions met the target. The expanded catalogue retains the existing view preference and circle fallback. This run does not qualify the largest fixture for a new default rollout.
