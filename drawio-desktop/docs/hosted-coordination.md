# Hosted coordination pilot

The unpublished pilot uses garden protocol 6, community protocol 3, contract revision 6 and the `hostedCoordination: 1`, `communityMembership: 1` and `fieldProcessing: 1` successor extensions. Use matching builds and fresh pilot registrations. Previous projects, archives and recovery data are retained without automatic migration. See [automatic setup and field synchronization](automatic-setup-and-field-sync.md) for the isolated exchange broker and production rendering boundary. <!-- CHANGE -->

## Product behavior

Community hosting is free and requested by default when creating a community. The creation form discloses readable directory processing and permits opting out. Existing communities require explicit administrator approval. During this controlled pilot, a request remains pending until the operator issues a scoped offer and an administrator approves it. Neither requesting community hosting nor approving its offer grants access to project contents. Public website listing is a separate opt-in.

Project coverage is approved by a project administrator and applies to one shared project and all its authorized collaborators. It does not require community membership. Its signed offer pins the original project trust anchor, operator, service computer, transport addresses and coverage revision. The service computer is a checkpoint attestor, not a human administrator or editing member. Renewals need an updated operator offer and administrator acceptance in the pilot. <!-- NEW -->

Hosting follows the chosen coordination strategy. Highest availability ranks all eligible sources using the existing 30-day reported uptime window and seven-day provisional period. Project-first and community-first prefer their named source, then compare the other enabled sources by availability. Community directories offer Highest availability and Administrator computers first. Reports do not replace fresh readiness proof. A healthy member incumbent stays in place; a hosted incumbent automatically offers handback after a preferred member computer remains ready for 60 seconds. <!-- NEW -->

Replication is asynchronous. Saving continues through an available authorized coordinator while hosting is unreachable. A signed hosted acknowledgement names the exact verified project position; connected transport alone cannot display Synchronized. Private-domain state must pass existing successor decryption checks. Unreplicated changes can be unavailable after device loss, and partitions still use the existing branch preservation and conflict-review flow. <!-- NEW -->

Project hosting continues for 14 days after its paid-through date. It then stops accepting new work even if no successor is available. The hosted copy remains for a further 30 days, then the service removes its own isolated scope directory. Explicitly disabling hosting begins the 30-day window at its accepted disable decision. Selection can be unchecked without ending replication; use Disable hosting to end hosting itself. Disabling an active hosted layer requires handoff first. Member-held projects and recovery data are not deleted. After purge, only minimal scoped operator authorization/revision tombstones remain; enrollment metadata, names and membership bootstraps are removed. <!-- NEW -->

## Public community directory

The public website reads opted-in listings from the existing exchange broker at `https://api.mysterylawns.org/v1/catalog`. A community can publish from an elected desktop or hosted coordinator. The broker and coordinator can share a machine with separate service accounts and data directories.

1. Point the DNS name `api.mysterylawns.org` to the broker's public ingress. Leave the website domain and its redirects unchanged. Provision a certificate for the API hostname.
2. Install the broker service and load `deploy/trellis-api.nginx.conf` in the Nginx HTTP context. Adjust the certificate paths if necessary. Verify with `nginx -t` before reloading. Only the HTTPS proxy needs public access for the API. Keep the broker on loopback port 8787.
3. Verify that `curl -fsS 'https://api.mysterylawns.org/v1/catalog?type=community'` returns JSON containing `rows` and `total`. An empty directory is valid. The supplied systemd coordinator uses this origin. For a container or direct CLI launch, supply `TRELLIS_BROKER_URL=https://api.mysterylawns.org` in its environment. Keep local qualification on its isolated broker.
4. Set `COMMUNITY_CATALOG_ORIGIN=https://api.mysterylawns.org` for a private website preview against this service. The public website uses this origin by default. Check listing, withdrawal and both open and administrator-approved joins with a compatible packaged client before enabling `COMMUNITY_JOIN_RELEASE`.

## Local operator workflow

The pilot uses signed JSON control files and a local operator CLI, rather than a public administrative port, payment integration or account service. Keep operator files private. One process owns the data directory; stop the service before running enrollment or renewal commands against it. <!-- NEW -->

1. In project collaboration, choose **Manage coverage → Copy hosting request**. For a community, open **Manage community → Community coordination → Free hosting enrollment → Prepare hosting request**. Save the JSON as `request.json`. <!-- NEW -->
2. Initialize an operator-owned data directory, then issue an offer. A project needs a future paid-through timestamp; a community does not. Use a reachable Syncthing TCP address for non-loopback deployments. <!-- NEW -->

```sh
node scripts/hosted-pilot.mjs init --data /var/lib/trellis-hosted-pilot
node scripts/hosted-pilot.mjs offer --data /var/lib/trellis-hosted-pilot --input request.json --output offer.json --paid-through 2027-01-01T00:00:00Z --address tcp://HOST:PORT
```

3. Paste `offer.json` into the matching Trellis coverage form, review the service and data-processing consent, and approve. Wait for accepted approval. Export accepted enrollment into `enrollment.json`. A new offer cannot replace another project's scope or silently enroll a service through community membership. <!-- NEW -->
4. Activate the enrollment and start the service. The worker verifies original trust dependencies and accepted administrator consent after replication before it can coordinate. Reuse the workflow for renewal. Operator revision and paid-through dates cannot regress. <!-- CHANGE -->

For mobile delivery, set `TRELLIS_BROKER_URL` in the worker environment to the same trusted HTTPS origin used by Field and desktop. Install the compatible broker first. Without that setting the worker continues ordinary coordination with mobile delivery disabled. Each elected, covered community worker registers one private delivery route and separately publishes approved previews. Preserve the operator key and worker storage across restarts. Handback or loss of coverage stops the gateway. The worker receives no personal identity credentials or conversation keys. <!-- NEW -->

```sh
node scripts/hosted-pilot.mjs enroll --data /var/lib/trellis-hosted-pilot --input enrollment.json
node scripts/hosted-pilot.mjs serve --data /var/lib/trellis-hosted-pilot
```

Each scope has an isolated profile, signing key, daemon and replica under a SHA-256 namespace. The default allowlist limit is 16 scopes; `--max-scopes` and `--max-scope-bytes` configure limits. Storage inspection runs outside save and heartbeat lanes. Crossing the storage limit stops the affected worker and reports Unavailable. Inspection is periodic; provision a filesystem quota when a strict disk allocation is required. There is no public self-service enrollment. <!-- NEW -->

## Linux service packaging and operation

Run `node scripts/package-hosted-pilot.mjs OUTPUT_DIRECTORY` with an absent destination. The script copies an explicit source/binary allowlist, complete production rendering assets and a SHA-256 source manifest. It excludes personal profiles, documents, operator secrets and test artifacts. Install dependencies including Electron using the lockfile and a compatible Node runtime (at least 22.12); `deploy/Dockerfile.hosted` supplies Electron's Linux libraries, sandbox helper and Xvfb. On Linux, preserve executable permissions or run `chmod 755 vendor/syncthing/linux-*/syncthing` before starting the service. Use `scripts/hosted-pilot.mjs` directly; the package's desktop application entry point is not the service entry point. <!-- CHANGE -->

The supplied `deploy/trellis-hosted-pilot.service` assumes `/opt/trellis-hosted-pilot`, an unprivileged `trellis` account and an existing `/var/lib/trellis-hosted-pilot` directory owned by that account. Adjust paths before installation. Use encrypted persistent storage for readable replicas and credentials. The sharing filesystem must support the existing flushed atomic publication and hard-link mechanics. No provider, public deployment, checkout or website is created by the pilot. <!-- NEW -->

The service emits state changes and scoped diagnostics to standard output/error for the service manager to collect. Monitor unavailable workers, pending dependencies, storage limits, grace/retention deadlines and unconfirmed shutdown. Private keys are never included in control files or logs. Protect the data directory and any infrastructure backups separately. A single host is not a highly available or disaster-recovery deployment. <!-- NEW -->

## Local Docker qualification on Windows

Install Docker Desktop with its WSL 2 Linux engine. Windows Virtual Machine Platform and WSL must be enabled; enabling these features can require a Windows restart. The runner never restarts Windows. Preflight requires an x64 Linux engine, Compose, at least two CPUs and 4 GiB of engine memory. Increase available memory if measured Electron workloads require it. This is a small local acceptance campaign, not a capacity claim. <!-- NEW -->

Run from the application directory: <!-- NEW -->

```powershell
node scripts/qualify-hosted-local.mjs prepare
node scripts/qualify-hosted-local.mjs config --run RUN_ID
node scripts/qualify-hosted-local.mjs qualify --run RUN_ID
```

`prepare` prints a generated `run-…` ID and writes an isolated campaign under `.test-artifacts/hosted-local`. Substitute that exact ID for `RUN_ID`. Preparation and Compose configuration validation do not require a running Linux engine. `qualify` builds digest-pinned runtime/proxy images, creates a separate qualification image from allowlisted tests, establishes local HTTPS, runs Linux and Windows acceptance, then stops services and removes the temporary CA trust. `qualify` without `--run` prepares a new campaign first. Never build the hosted Dockerfile with the repository root as its context; the generated package is its complete build context. <!-- NEW -->

The services use separate Docker volumes for hosted data, broker ciphertext, peer fixtures and runner temporary files. Three Linux scopes use distinct stable ports 23001–23003. Windows acceptance uses a separate isolated worker on 23004. Published ports bind only to Windows localhost. The HTTPS proxy publishes `https://localhost:8443`, shares the broker network namespace and forwards to its existing loopback listener. The broker cannot mount hosted data, and hosting cannot mount broker storage. No service mounts the Docker socket or the CA signing key. Docker commands explicitly target Docker Desktop's local Linux named pipe and ignore remote-context environment overrides. Local firewall or port conflicts must be resolved before accepting the run. <!-- NEW -->

The runner finds Docker Desktop in the system or per-user installation directory. Set `TRELLIS_DOCKER` for a custom CLI location. The runner deletes the temporary authority's private key after issuing the proxy certificate. Linux and Windows test clients receive its public certificate through `NODE_EXTRA_CA_CERTS`. Host probes pass the authority explicitly. The Windows root store remains unchanged. Windows fixtures set `TRELLIS_BROKER_URL` only for their disposable processes and use the production main process, renderer, secure storage and IPC. They preserve normal profiles, app configuration and installed URI associations. Installed Windows releases and physical Android devices require separate checks.

The runtime includes `util-linux` for kernel-backed `flock` ownership. This prevents live owners in different container PID namespaces from replacing one another and permits confirmed crash recovery even when PIDs are reused. Legacy PID-only locks remain conservative when their owner cannot be proved absent; do not delete an unverified lock just to start a second owner. The container supervisor lets the service finish its handoff before stopping the private authenticated Xvfb display, and removes any orphaned daemon group after service exit. Compose allows 45 seconds for graceful shutdown. Health checks establish liveness only; signed readiness, accepted remote saves and verified handback are separate required gates. <!-- NEW -->

Linux tests cover hashes, native dependencies, atomic publication/hard links, actual sandboxed production rendering, policy/expiry/quota tests, native synchronization and independent cross-container takeover/save/handback. HTTPS cases cover encryption, capabilities, exact retries, expiry, revocation, request limits and untrusted certificates. Windows fixtures perform matching-code device setup, independent community invitation approval, signed project hosting enrollment, Linux takeover, and a remote save during a broker outage. Expiry and retention use fixture clocks only; the deployed service receives no clock override. <!-- NEW -->

If Windows replaces the local proxy's certificate during HTTPS inspection, the direct probe must fail. For a local transport test, set `$env:TRELLIS_LOCAL_DOCKER_TLS = 'pipe'` before `up` or `qualify` in the test shell. The runner records that choice for the campaign. Only requests to `https://localhost:8443` use a byte stream through the local Docker Desktop engine to the proxy. The client still verifies the proxy's certificate against the campaign CA and the localhost hostname. This leaves direct Windows port access and pilot network routing unqualified. Remove the variable from the shell after testing.

The renderer containers use [a scoped seccomp profile](../deploy/hosted-renderer-seccomp.md) for Chromium's sandbox. A second bridge on the broker and Windows worker enables localhost forwarding on Docker Desktop. The bridge disables IP masquerading and inter-container communication. Replication between Linux fixtures uses the internal network.

For diagnosis, use `up`, `test` and `windows` as separate commands against a fresh prepared run. Use `down` to stop it while retaining volumes and profiles. Use `cleanup` to remove only that campaign's volumes and disposable Windows profiles as well. Cleanup retains native and service logs, preserves reports and screenshots, and deletes the campaign's private keys. Legacy campaigns that installed a certificate remove it by its exact fingerprint. Never use a global Docker prune or delete unrelated certificates. Keep failed campaigns for diagnosis and start a fresh campaign after repairs.

```powershell
node scripts/qualify-hosted-local.mjs down --run RUN_ID
node scripts/qualify-hosted-local.mjs cleanup --run RUN_ID
node scripts/qualify-hosted-local.mjs verify --run RUN_ID
```

`report.json`, source manifests and `logs/` retain each gate's result, runtime/image identities, command output and cleanup status. Verification requires every gate, zero skipped/cancelled/failed required tests, confirmed Windows client shutdown and current source bytes. A missing gate, source change, unavailable engine, renderer sandbox failure or failed cleanup leaves `accepted: false`; an exited-zero shell or healthy container is insufficient. Keep sandbox protections enabled; do not use privileged containers, `--no-sandbox` or disabled certificate verification. <!-- NEW -->

Docker Desktop stopping makes the local services unavailable. Container acceptance does not qualify systemd, public routing/TLS, physical phones, production capacity, disaster recovery or uptime. Those remain separate server/release gates. <!-- NEW -->

## Verification and release boundary

```sh
node --test test/trellis-hosting-policy.test.mjs test/trellis-hosted-pilot.test.mjs
TRELLIS_SYNCTHING_RUNTIME_TEST=1 node --test test/trellis-hosted-pilot-runtime.test.mjs
```

Run existing coordination, community current-state, scoped proof, renderer, settings and Member hub regressions after changing these boundaries. Native fixtures use disposable loopback peers and retain failed profiles for diagnosis. Linux execution, current exact-source performance campaigns, packaging checks and final release qualification remain mandatory before distribution; Windows development results do not replace them. <!-- NEW -->
