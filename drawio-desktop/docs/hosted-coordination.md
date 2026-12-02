# Hosted coordination pilot

The unpublished pilot uses garden protocol 6, community protocol 3, contract revision 5 and the `hostedCoordination: 1` successor extension. Use matching builds and fresh pilot registrations. Previous projects, archives and recovery data are retained without automatic migration. <!-- NEW -->

## Product behavior

Community hosting is free and requested by default when creating a community. The creation form discloses readable directory processing and permits opting out. Existing communities require explicit administrator approval. During this controlled pilot, a request remains pending until the operator issues a scoped offer and an administrator approves it. Neither requesting community hosting nor approving its offer grants access to project contents. Public website listing is a separate, deferred opt-in. <!-- NEW -->

Project coverage is approved by a project administrator and applies to one shared project and all its authorized collaborators. It does not require community membership. Its signed offer pins the original project trust anchor, operator, service computer, transport addresses and coverage revision. The service computer is a checkpoint attestor, not a human administrator or editing member. Renewals need an updated operator offer and administrator acceptance in the pilot. <!-- NEW -->

Hosting follows the chosen coordination strategy. Highest availability ranks all eligible sources using the existing 30-day reported uptime window and seven-day provisional period. Project-first and community-first prefer their named source, then compare the other enabled sources by availability. Community directories offer Highest availability and Administrator computers first. Reports do not replace fresh readiness proof. A healthy member incumbent stays in place; a hosted incumbent automatically offers handback after a preferred member computer remains ready for 60 seconds. <!-- NEW -->

Replication is asynchronous. Saving continues through an available authorized coordinator while hosting is unreachable. A signed hosted acknowledgement names the exact verified project position; connected transport alone cannot display Synchronized. Private-domain state must pass existing successor decryption checks. Unreplicated changes can be unavailable after device loss, and partitions still use the existing branch preservation and conflict-review flow. <!-- NEW -->

Project hosting continues for 14 days after its paid-through date. It then stops accepting new work even if no successor is available. The hosted copy remains for a further 30 days, then the service removes its own isolated scope directory. Explicitly disabling hosting begins the 30-day window at its accepted disable decision. Selection can be unchecked without ending replication; use Disable hosting to end hosting itself. Disabling an active hosted layer requires handoff first. Member-held projects and recovery data are not deleted. After purge, only minimal scoped operator authorization/revision tombstones remain; enrollment metadata, names and membership bootstraps are removed. <!-- NEW -->

## Local operator workflow

The pilot uses signed JSON control files and a local operator CLI, rather than a public administrative port, payment integration or account service. Keep operator files private. One process owns the data directory; stop the service before running enrollment or renewal commands against it. <!-- NEW -->

1. In project collaboration, choose **Manage coverage → Copy hosting request**. For a community, open **Manage community → Community coordination → Free hosting enrollment → Prepare hosting request**. Save the JSON as `request.json`. <!-- NEW -->
2. Initialize an operator-owned data directory, then issue an offer. A project needs a future paid-through timestamp; a community does not. Use a reachable Syncthing TCP address for non-loopback deployments. <!-- NEW -->

```sh
node scripts/hosted-pilot.mjs init --data /var/lib/trellis-hosted-pilot
node scripts/hosted-pilot.mjs offer --data /var/lib/trellis-hosted-pilot --input request.json --output offer.json --paid-through 2027-01-01T00:00:00Z --address tcp://HOST:PORT
```

3. Paste `offer.json` into the matching Trellis coverage form, review the service and data-processing consent, and approve. Wait for accepted approval. Export accepted enrollment into `enrollment.json`. A new offer cannot replace another project's scope or silently enroll a service through community membership. <!-- NEW -->
4. Activate the enrollment and start the service. The worker verifies original trust dependencies and accepted administrator consent after replication before it can coordinate. Reuse the workflow for renewal; operator revision and paid-through dates cannot regress. <!-- NEW -->

```sh
node scripts/hosted-pilot.mjs enroll --data /var/lib/trellis-hosted-pilot --input enrollment.json
node scripts/hosted-pilot.mjs serve --data /var/lib/trellis-hosted-pilot
```

Each scope has an isolated profile, signing key, daemon and replica under a SHA-256 namespace. The default allowlist limit is 16 scopes; `--max-scopes` and `--max-scope-bytes` configure limits. Storage inspection runs outside save and heartbeat lanes. Crossing the storage limit stops the affected worker and reports Unavailable. Inspection is periodic; provision a filesystem quota when a strict disk allocation is required. There is no public self-service enrollment. <!-- NEW -->

## Linux service packaging and operation

Run `node scripts/package-hosted-pilot.mjs OUTPUT_DIRECTORY` with an absent destination. The script copies an explicit source/binary allowlist and writes a SHA-256 source manifest. It excludes personal profiles, documents, operator secrets and test artifacts. Install the package's production dependencies using its lockfile and a compatible Node runtime (at least 22.12). On Linux, preserve executable permissions or run `chmod 755 vendor/syncthing/linux-*/syncthing` before starting the service. Use `scripts/hosted-pilot.mjs` directly; the package's desktop application entry point is not the service entry point. <!-- NEW -->

The supplied `deploy/trellis-hosted-pilot.service` assumes `/opt/trellis-hosted-pilot`, an unprivileged `trellis` account and an existing `/var/lib/trellis-hosted-pilot` directory owned by that account. Adjust paths before installation. Use encrypted persistent storage for readable replicas and credentials. The sharing filesystem must support the existing flushed atomic publication and hard-link mechanics. No provider, public deployment, checkout or website is created by the pilot. <!-- NEW -->

The service emits state changes and scoped diagnostics to standard output/error for the service manager to collect. Monitor unavailable workers, pending dependencies, storage limits, grace/retention deadlines and unconfirmed shutdown. Private keys are never included in control files or logs. Protect the data directory and any infrastructure backups separately. A single host is not a highly available or disaster-recovery deployment. <!-- NEW -->

## Verification and release boundary

```sh
node --test test/trellis-hosting-policy.test.mjs test/trellis-hosted-pilot.test.mjs
TRELLIS_SYNCTHING_RUNTIME_TEST=1 node --test test/trellis-hosted-pilot-runtime.test.mjs
```

Run existing coordination, community current-state, scoped proof, renderer, settings and Member hub regressions after changing these boundaries. Native fixtures use disposable loopback peers and retain failed profiles for diagnosis. Linux execution, current exact-source performance campaigns, packaging checks and final release qualification remain mandatory before distribution; Windows development results do not replace them. <!-- NEW -->
