# Garden reference data and review workflows <!-- CHANGE -->

In **Add Garden** and the first **Garden Settings** dialog, **Start from** offers **Trellis defaults** and eligible gardens from the current project and readable, locally available Garden Library projects. Find a community, then a project, and choose a garden. Projects outside a community appear under **Independent gardens**.

Search appears at six choices, including **Trellis defaults**. Enter a community or project name to see its gardens, or a garden name to see matching gardens across projects. Filtering leaves your selection unchanged until you choose an option.

In **Reference changes → Your unsent draft**, **Receiving gardens** starts with the current garden selected. Check additional gardens to include them in the proposal. The count and project names above the results show everyone selected, even while a search hides some gardens. Use **×** beside a garden to remove it. If only some deliveries succeed, retrying skips the gardens that already received the proposal.

New garden modules embed their reusable definitions in the diagram. A template creates an empty garden through the existing module factory, retaining fresh ownership and linked module identities. Equipment starts on the wishlist. Templates carry no private irrigation counts. The new garden draws from its owner’s existing project stock. People, tasks, plantings, collaboration history, and pending proposals are omitted.

The local SQLite database supplies creation defaults only. Restoring or editing that source does not replace a garden’s accepted definitions. Trellis garden workflows require document-owned reference definitions. Older gardens without them are unsupported and are rejected when opening, replacing, or publishing a document. There is no automatic conversion and saved files are not deleted. Unfinished new gardens remain supported through their required setup flow. <!-- CHANGE -->

## Editing and review

Legacy definition editors save private **unsent drafts**; current explicit defaults and owner-workspace saves retain their own behavior. Operational inventory changes still use existing storage. Use **Reference changes** within the relevant editor or **Project → Sharing & Sync → Member Hub → Messages → Reference changes in current project** to choose receiving gardens, add a rationale, and send a proposal. Messages supports explicit page selection within the open project. Local-owner review remains available in editors without account sign-in. The old Garden References manager, its JSON import/export, and definition retirement/restoration controls are retired; accepted data, immutable history and existing pending work are preserved. <!-- CHANGE -->

Unsent work is stored in IndexedDB under the diagram, page, garden, and active user identity. It is not a reusable source catalog or an accepted-data mirror. Draft writes finish before the existing desktop close handshake completes. A storage failure preserves in-memory work: keep the project open and retry sending from Reference changes. A failed or partly completed send retains its draft and stable delivery IDs for retry. Stored drafts are restored before actions appear; unopened projects are not scanned. <!-- CHANGE -->

Proposals and item decisions appear in **Messages** and editor-hosted Reference changes. An editor, including an administrator, may propose. Only the receiving garden's current owner may accept or decline; administrator rank does not override that rule. Owners can select items, explicitly map foreign identities, choose values for overlapping fields, and preview again before accepting. Required dependencies must already exist or be included. Arrays are merged as complete values. Already decided items and stale previews are rejected. Actions refresh their host without opening another manager. <!-- CHANGE -->

Existing retirement flags and proposals retain their semantics: retired definitions stay hidden from future picker choices while immutable revisions remain available to pinned consumers. This cleanup adds no replacement retirement UI. Inventory state needed by retired, pinned equipment remains separate from reusable definitions and is omitted from templates. <!-- CHANGE -->

## Irrigation stock

Your project stock covers all your gardens. Count materials in **Supplies → Stock** or edit the on-hand quantity in the irrigation catalog or bill of materials. The quantity is the project total. The bill of materials calculates each garden’s shortage using its allocation. Only the owner can see and edit counts.

Choose **Completed** when you install parts. Trellis deducts fittings, bed materials and measured pipe lengths from tracked stock. If an installation exceeds the count, Trellis records the shortfall and makes zero available to other gardens. **Update stock** opens the affected parts. Enter the quantities left after installation. Existing installations are accounted for when you first count a material.

Choose **Disassemble** to return the installed materials and keep the layout as planned. Changes to a completed layout adjust stock by the difference in measured quantities. If Trellis cannot measure a pipe, check the route in the bill of materials. A missing measurement leaves the previous deduction in place.

**Delete** discards completed parts without adding them to stock. Disconnecting a completed pipe has the same effect. To recover the materials and remove the layout, disassemble first and then delete the planned items. Undo and redo restore the drawing and inventory together.

## Existing plantings

Plantings, saved planner crops, irrigation parts and pipes retain a manifest pin. Scheduling and nutrition use captured garden contexts rather than the currently selected garden. Accepted SQL views are read-only; definition writes use separate in-memory draft views. Missing pins, relationships, schemas, or explicit varieties fail instead of reading the local database.

An owner may optionally select unstarted plantings during an acceptance preview. Every selection must have a future planned start in the garden's timezone and no DOING/DONE task, actual work, completion, or actual harvest/yield evidence. Missing dates or timezone information exclude it. The guard is checked against both the original and proposed city definitions and again at commit.

The existing scheduler and task compiler prepare the selected schedules, yields and tasks. Acceptance, pins, layouts, and task reconciliation run in one graph transaction; failure rolls the transaction back. Occupied planting rectangles remain fixed. Unselected plantings and their linked tasks retain their saved versions. Preview details show the selected changes and generated tasks before acceptance.

## Implementation boundaries

- `js/trellis-reference-core.js` owns portable UUID identities, immutable revisions/manifests, local SQL bindings, dependency encoding, proposals, identity mapping, three-way merging, and transition validation. Layout strings and climate override keys encode their embedded relationships too.
- `Garden_References.js` orchestrates templates, captured contexts, private drafts, Messages, review, and atomic graph updates. `js/trellis-reference-drafts.js` supplies only private unsent storage.
- `src/main/trellis-reference-database.js` reads a creation source and materializes bounded in-memory SQL views. It preserves declarative primary/unique keys and the existing normalized city identity. It never writes a database file or executes schema SQL from a document.
- `src/main/trellis-reference-policy.js` validates owner decisions during signed collaboration replay, independently of general editing ranks. Library delivery uses the existing signed object journal and recovery mechanism.

## Limits and failure modes

Immutable history increases diagram size. Snapshots are compacted when creating a new template-based garden; existing consumer history is retained. There is no automatic pruning or schema migration.

Pins preserve input definitions. They do not freeze a future application's scheduler implementation; saved schedule outputs remain stored on the planting. Recalculation uses the installed scheduler and can refuse a previously feasible date when proposed definitions make it infeasible.

A library recipient must be readable, locally available, and enabled for signed collaboration. Unavailable recipients are not downloaded automatically. Concurrent signed transactions can still be rejected by the existing collaboration protocol; its recovery artifact remains the recovery path. A successful delivery receipt means the typed proposal was submitted, not accepted by its owner.

An open dialog keeps its captured version. Reopen it to see newly accepted definitions. Changing the active user or diagram invalidates its context. A review also becomes stale when the garden, selected planting, or linked tasks change.

Acceptance is append-only. Native undo cannot erase accepted shared history; propose a new change or restoration to reverse an accepted definition.

## Verification

Reference core, real SQLite projections, signed authority and library delivery:

```powershell
node --test test/trellis-references.test.mjs test/trellis-garden-library.test.mjs
```

Real mxGraph creation and settings, private drafts, captured schedulers, selected planting rollback, production catalogs, and cross-page delivery:

```powershell
node --test test/trellis-references-ui.test.mjs
```

Existing scheduler, year planner, allocation, equipment, irrigation, Users, collaboration, and desktop close tests provide the surrounding regression coverage.
