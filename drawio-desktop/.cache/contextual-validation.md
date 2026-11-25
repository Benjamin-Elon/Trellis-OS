# Contextual-control validation

Implemented the eight remediation items. Product behavior is documented in `docs/contextual-controls.md`.

## Passing checks

| Check | Result | Log |
| --- | --- | --- |
| Menus, dashboard, linking, recipes, planner holds, and hidden Chromium | 111 passed | `contextual-final-core.tap` |
| Latest planner authority, recovery, stale target, and public opening checks | 21 passed | `contextual-final-planner-access.tap` |
| Latest menu adapters | 20 passed | `contextual-final-menus.tap` |
| Project Duplicate and reference-preview prerequisites | 3 passed | `contextual-final-prerequisites.tap` |
| Owner-workspace services/runtime and button contract | 15 passed, 1 existing skip | `contextual-authority-checks.tap` |

These runs overlap; their counts should not be added. All edited plugins parse, and the scoped `git diff --check` passes.

The Chromium fixture uses a separate temporary profile and no live projects or accounts. It verifies Enter activation, desktop/narrow layouts, a single-row year navigation group, closing hidden inventory menus through the DOM fixture, and focus preservation. Screenshots are under `.test-artifacts/contextual-controls/`.

The existing skipped test is the native approved-owner peer-acceptance/restart/handoff scenario. Other owner-workspace runtime checks passed.

## Broader-suite limits

The initial broad planner run passed 172 of 175 tests. Two new regressions were fixed and verified in targeted reruns: restoring the original diagram object in the fixture after replacing it with another object with the same ID, and preserving the established editing-hold recovery Close behavior. The remaining harvest-source tooltip assertion also fails with the saved pre-change planner source (`contextual-baseline-tooltip.tap`).

A broader reference/UI run did not complete and was stopped through its own execution session. Seven failures observed before stopping also reproduce with saved pre-change plugin sources:

- Recipe creation/duplication while adapting to another crop, and immediate explicit recipe saves (`contextual-baseline-recipes.tap`).
- Scoped plant defaults, scoped variety defaults, and garden/project holds during immediate recipe saves (`contextual-baseline-allocation.tap`).
- Creation-dropdown settings copying and template creation without source geometry (`contextual-baseline-creation.tap`).

No claim is made that the full repository suite passes. The broad and baseline TAP logs remain available alongside this report.

Concurrent edits to Home appeared during validation. Those edits were preserved. The project Duplicate regression now exercises the current production row builder independently of unrelated project-browser navigation; its test-only exposure is injected in memory, without adding a production API.

## Change review

Pre-change snapshots for the initially targeted files are in `contextual-before/`. Changes preserve native permission/domain validation, existing transactions and undo, private owner-workspace boundaries, and the first-share setup path. No IPC or storage schema changes were introduced.
