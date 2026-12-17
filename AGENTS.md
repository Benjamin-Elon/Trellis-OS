# Electron previews in Trellis-OS

Run temporary Electron previews, screenshots, and visual checks through
`node drawio-desktop/scripts/run-electron-preview.cjs "<script>" [args...]`
from the repository root. This includes scripts generated in external Codex
visualization directories. Use an absolute launcher path when the script
needs another working directory. Do not launch Electron directly.

For generated CommonJS scripts, run the launcher with `--print-guard` and
put the printed line first so the script also handles broken console pipes
if opened directly. Use `.catch(preview.fail)` for the main promise. Leave
the launcher's private profile in place. Keep generated images outside it.

Use the shared fixture APIs for automated tests. See
[Electron test and preview guidance](drawio-desktop/docs/electron-test-processes.md).
