# Shared architecture in TrellisOS

Use the owners below for new consumers. Keep platform I/O, current-session checks, user preferences and feature-specific rendering in their adapters. These changes require no diagram conversion, migration of user preferences or rewriting of accepted records.

## Where to make a change

| Domain | Owner | Consumer responsibilities |
| --- | --- | --- |
| Desktop plugin IDs, legacy aliases, defaults, dependency order and exports | [Plugin manifest](../scripts/trellis-plugins.cjs) and [generator](../scripts/update-trellis-plugins.mjs) | The source App owns the loader implementation. Settings, App and both shipped bundles receive generated registrations. ElectronApp also receives desktop-only IDs and ordered profile migrations. The Scheduler loads its cores in the active reference view. |
| Calendar dates, climate calculations, sowing window classification and harvest rules | [Scheduler shared core](../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Scheduler_Shared_Core.js) | Annual and perennial engines compute their own schedules. The dialog normalizes form data, renders warnings, translates sowing labels for transplant mode and preserves saved dates. |
| Garden and bed markers, ancestor traversal and physical scale | [Spatial helpers](../drawio/src/main/webapp/js/trellis-spatial.js) | Use `garden`, `bed` and `gardenAncestor` for graph cells. Use `gardenFrom` and `bedFrom` with another attribute reader for projected cells. Permission rules still require an authorized project snapshot. |
| Task date ranges, card ordering, lane presentation and link geometry | [Task overlay](../drawio/src/main/webapp/js/trellis-task-overlay.js) | Create helpers per graph. Linking and Planting own commands, UI state, drawing and cleanup. |
| Contributor registration and editor dialog stacking | [Plugin UI](../drawio/src/main/webapp/js/trellis-plugin-ui.js) | Contribute menu actions with their existing availability checks. The context menu owns ordering. Every command must check authorization at execution. |
| Field transfer sizes | [Field protocol](../drawio/src/main/webapp/js/trellis-field-protocol.js) | Count UTF-8 bytes in serialized payloads. Transfers allow 32 MiB in at most 64 chunks of 512 KiB. The native plugin checks the same limit on storage and network operations. Pending operations stay durable across multiple transfers. |
| File replacement and publication | [File persistence](../src/main/trellis-file-persistence.js) | Use `writeAtomic` or `writeAtomicJson` for replacements and `writeImmutable` for publication. Supply `beforeCommit` for late session or authorization checks. The default immutable policy accepts byte-identical replays. Use `allowIdentical: false` for strict creation or a domain-specific comparison after a collision. |
| Hosted process ownership | [Hosting lock](../src/main/trellis-hosting-lock.js) | Acquire once per owned directory and release on shutdown or failed initialization. Broker, mail and recovery import the lock directly. |
| Exchange identity and authority | [Garden references](../src/main/trellis-garden-reference.js) and [garden evidence](../src/main/trellis-garden-evidence.js) | Validate IDs and proof authority separately. Persist the ordered diagram, page and garden tuple. A missing page maps to the empty string. Community re-exports keep older imports working. |
| Android shared scripts and styles | [Phone entry point](../android-companion/www/index.html) and [shared asset staging](../android-companion/scripts/shared-assets.mjs) | Declare each shared path once. Stage from the desktop sources and verify hashes against those sources when checking an APK. |

## Updating and verifying the build

Run these commands from `drawio-desktop` after installing desktop and Android companion dependencies.

```sh
npm run plugins:sync
npm run plugins:check
npm run test:architecture
```

Review and ship the manifest, generator outputs and referenced scripts together. The generator replaces selected syntax nodes in the two committed draw.io bundles. It preserves unrelated draw.io registrations and rejects missing files, ambiguous targets and ID collisions. Use the legacy update entry points only for compatibility with older build jobs.

The [CI workflow](../../.github/workflows/trellis-architecture.yml) checks registration parity, exercises the actual dependency scripts, walks local static main-process imports and re-exports, checks selected domain owners and stages Android assets in a temporary directory. The checks cover important contracts. They cannot detect every semantic duplicate or dynamic import. Use [the shared fixture API](../test/helpers/fixture-source.cjs) when a test bypasses the desktop entry point. See [Electron process guidance](electron-test-processes.md) for native tests.

## Rollout and rollback

1. Deploy plugin registrations with the desktop entry point and shared scripts. Check new profiles, saved selections, legacy aliases, delayed loads, failed dependencies and retries. Revert the manifest and regenerate the registrations together when rolling back.
2. Release Scheduler, spatial and overlay consumers with their respective helpers. Check historical drawings, warning dates and undo behavior. Each consumer can revert independently while its shared owner stays available.
3. Ship persistence and service changes one service at a time. Run permission, publication, crash recovery and coordinator replay tests before deployment. Stop the current owner before replacing a service. Revert service code without deleting a lock, rolling back accepted records or copying a temporary file over a published one.
4. Verify the Field protocol with desktop publication, offline edits, Android storage and a newly built APK. Retain the existing wire schema and pending queue during rollback. A local debug build does not exercise physical Android network callbacks or hosted production deployment.
