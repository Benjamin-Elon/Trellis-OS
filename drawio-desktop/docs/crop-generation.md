# Crop generation in the plant editor

Open **Add plant** or **Edit** from the scheduler's crop controls. The desktop
plant editor includes a **Crop data generator** above the existing form. A
signed-in profile needs an OpenAI key saved through **Settings → Advanced Settings → API keys…**. <!-- CHANGE -->
Generation runs in the desktop runtime; Python is not required by the app.

## Single crops and batches

For a single crop, enter its name and choose **Generate crop data** or **Update
crop data**. Generated values fill the normal editable form. Changed fields show
their previous values; restoring the previous value removes its highlight.
Additional crop fields, maturity profiles, nutrition and task templates have
structured review controls below the existing sections. For updates, the
original related records are available under **Before generation**.

In **Batch** mode, enter crop names one per line, or describe the requested set
and choose **Suggest crop list**. Review and edit the list before generating.
**Review crop list** also opens per-crop sources and notes. There is no fixed
crop-count limit; provider response-size limits still apply. Duplicate names
are collapsed and existing catalog names are excluded. Batches add new crops
only; update existing crops in single-crop mode.

Generation processes one crop at a time. Completed crops remain available when
another crop fails. Search the result list, switch between crops without losing
review edits, retry failures, and select which completed crops to save.
**Cancel generation** keeps completed results. Save becomes available after the
queue stops. Closing the editor cancels active work and discards unsaved results.
There is no persistent generation queue or automatic restart recovery.

## Sources, estimates and optional extras

Names alone are sufficient. Shared and per-crop notes and sources are optional.
Generation uses general temperate home-garden assumptions unless notes provide
regional guidance. It does not automatically use the project's city. Notes and
pasted excerpts are supplied to the model; source links are retained as
references without fetching or verifying their pages. Review the estimates and
provenance before saving.

The bundle includes crop fields, method compatibility, five deterministic
maturity profiles, harvest-form growth stages and nutrition. Nutrition follows
the seeder's raw-food matching and measured-value/estimate approach. A profile
FoodData Central key is optional; otherwise the shared demo quota is used with
a warning. Provider or estimate failures leave nutrition absent and preserve
existing nutrition. Nutrition can be retried independently.

**Include task templates** defaults off. When selected, schedules are built from
the current planting methods and the model drafts guidance only. Timing remains
editable during review. Failed instruction generation preserves an existing
template, or retains the deterministic schedule for a new crop. Instruction
retries preserve edited scheduling values.

## Save and permissions

Generation never writes crop definitions. **Save plant** or **Save selected**
validates all selected bundles, then saves them through one transaction in the
existing scoped garden reference projection. Any write failure rolls back the
entire selected set. Duplicate names and stale crop records prevent saving.
Matching related records retain their IDs; unmatched custom varieties, stages,
nutrition records and templates are retained.

The result enters the existing garden reference draft and owner review process.
Generation does not bypass permissions, publish accepted definitions, change
stock, or rewrite existing planting snapshots. Profile, document or authority
changes invalidate the editor. Provider secrets stay in the main process and
are excluded from progress events, generated bundles and provenance.

## Maintenance and verification

`scripts/export-crop-contract.py` exports response schemas, the crop field guide,
hard ranges, maturity-profile constants, nutrient metadata and deterministic
task libraries from the Python seeder into the desktop's public contract asset.
After changing those seeder rules, run:

```powershell
python scripts/export-crop-contract.py
python scripts/export-crop-contract.py --check
node --test test/trellis-crop-data.test.mjs
```

Tests cover Python parity, mocked provider calls, cancellation and identity
changes, real SQLite atomicity and portable reference capture, and the actual
plant-editor workflow. To refresh isolated visual fixtures and render them with
Electron:

```powershell
$env:TRELLIS_CROP_VISUAL = '1'
node --test --test-name-pattern='single generation supports|actual crop editor stages' test/trellis-crop-data.test.mjs
Remove-Item Env:TRELLIS_CROP_VISUAL
node_modules/electron/dist/electron.exe test/helpers/crop-generation-electron.cjs
```

Visual evidence is written under `.test-artifacts/crop-generation`; it does not
modify the open garden. Automated checks do not call live providers.
