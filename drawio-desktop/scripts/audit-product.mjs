/** Focused product audits. Keep each campaign's evidence separate from full release qualification. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceManifest } from './test-full-suite.mjs';
import { runCli } from './test-report-runner.mjs';

const script = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(script), '..');
export const campaigns = {
    A: [
        'trellis-native-file-writer.test.mjs', 'trellis-publication-crash.test.mjs',
        'trellis-sync-persistence.test.mjs', 'trellis-background-saving.test.cjs',
        'trellis-close-renderer.test.cjs', 'trellis-editor-commits.test.cjs',
        'trellis-save-cache.test.mjs', 'trellis-portable-save.test.cjs',
        'trellis-project-registry.test.mjs', 'trellis-project-trash.test.mjs',
        'trellis-journal-stop-queue.test.mjs', 'trellis-journal-outbox-budget.test.mjs',
        'trellis-journal.test.mjs', 'trellis-current-state.test.mjs',
        'trellis-publication.test.mjs', 'trellis-permissions.test.mjs',
        'trellis-community-access.test.mjs', 'trellis-community-membership.test.mjs',
        'trellis-coordinator-policy.test.mjs', 'trellis-peer-submissions.test.mjs',
        'trellis-sync-contract.test.mjs', 'trellis-draft-conflicts.test.mjs',
        'trellis-content-security.test.mjs', 'trellis-map-directory.test.mjs',
        'trellis-map-manager.test.mjs', 'trellis-personal-profile.test.cjs',
        'trellis-identity.test.mjs', 'trellis-identity-gate.test.cjs',
        'trellis-linked-device-revocations.test.mjs', 'trellis-project-revocations.test.mjs',
        'trellis-project-proof-authority.test.mjs', 'trellis-garden-join.test.mjs',
        'trellis-preload-document-requests.test.cjs', 'trellis-community-current-state.test.mjs',
        'trellis-proof-replay.test.mjs', 'trellis-proof-backup.test.mjs',
        'trellis-proof-store.test.mjs', 'trellis-collaboration.test.mjs',
    ],
    B: [
        'garden-dashboard-toolbar.test.cjs', 'fitted-planting-geometry.test.cjs',
        'global-catalogue.test.mjs', 'planting-independence.test.cjs',
        'allocate-planner.test.cjs', 'bed-succession-navigator.test.cjs',
        'scheduler-calculation-audit.test.cjs', 'year-planner-date-sources.test.cjs',
        'year-planner.test.cjs', 'year-plan-recovery.test.cjs',
        'garden-structure-lengths.test.cjs', 'garden-beds.test.cjs',
        'trellis-geographic.test.mjs', 'trellis-geographic-regressions.test.mjs', 'trellis-map-hierarchy.test.mjs',
        'scheduler-yield-percentage.test.cjs', 'scheduler-city-inheritance.test.cjs',
        'scheduler-creation-save.test.cjs', 'allocation-overlap-relationships.test.cjs',
        'task-recipe-defaults.test.mjs', 'task-recipe-methods.test.cjs',
        'trellis-session-history-reliability.test.cjs', 'trellis-session-history.test.cjs',
        'trellis-change-reviews.test.mjs', 'trellis-history.test.mjs',
        'trellis-inventories.test.mjs', 'trellis-seed-effects.test.mjs',
        'trellis-inventory-authority.test.mjs', 'trellis-exchange-core.test.mjs',
        'trellis-exchange-rates.test.mjs', 'trellis-exchange-owner-trading.test.mjs',
        'trellis-csa-owner.test.mjs', 'trellis-csa-projection.test.mjs',
        'trellis-phase5-recovery.test.mjs', 'trellis-procurement-projection.test.mjs',
    ],
    C: [
        'trellis-garden-home.test.cjs',
        'trellis-performance.test.cjs', 'autosave-benchmark-clock.test.cjs',
        'responsiveness-sources.test.cjs', 'trellis-service-work.test.mjs',
        'trellis-lifecycle.test.mjs', 'runtime-lifecycle.test.mjs',
        'electron-shutdown.test.cjs', 'file-watch-registry.test.mjs',
        'trellis-startup-opening.test.cjs', 'trellis-file-opening.test.cjs',
        'trellis-onboarding-ui.test.cjs', 'trellis-garden-library.test.mjs',
        'trellis-field-service.test.mjs', 'trellis-field-protocol.test.mjs',
        'trellis-field-candidates.test.mjs', 'trellis-field-task-locations.test.cjs',
        'trellis-field-processing.test.mjs', 'trellis-observation-transfer.test.mjs',
        'trellis-mobile-community.test.mjs', 'trellis-mobile-inquiries.test.mjs',
        'trellis-mobile-recovery.test.mjs', 'trellis-mobile-release.test.mjs',
    ],
    D: [
        'garden-quickstart.test.cjs', 'trellis-mobile-ui-language.test.mjs',
        'trellis-ui-messages.test.cjs', 'trellis-popup.test.cjs',
        'trellis-button-contract.test.cjs', 'trellis-dialog-theme.test.cjs',
        'trellis-ui-cleanup-renderer.test.cjs', 'trellis-startup-ui.test.cjs',
        'trellis-live-preferences.test.cjs', 'trellis-events-ui.test.mjs',
        'canvas-view-options.test.cjs', 'trellis-context-menu.test.cjs',
        'trellis-member-hub-ui.test.cjs', 'trellis-exchange-workspace.test.mjs',
    ],
    E: [
        'audit-product.test.mjs',
        'test-report-runner.test.mjs', 'test-full-suite.test.mjs',
        'linux-qualification.test.cjs', 'electron-builder-config.test.cjs',
        'release-prepare.test.mjs', 'trellis-project-license.test.mjs',
        'trellis-syncthing-packaging.test.cjs', 'trellis-updates-links.test.cjs',
        'bundled-update-menu.test.cjs', 'saving-redesign-qualification.test.cjs',
        'collaboration-qualification.test.cjs', 'coordinator-qualification.test.cjs',
    ],
    N: [
        'trellis-native-save-electron.test.cjs', 'trellis-content-security-electron.test.cjs',
        'trellis-permissions-electron.test.cjs', 'garden-editor-recovery-electron.test.cjs',
        'session-history-audit-electron.test.cjs',
    ],
};

export function validateEvidence(files, report) {
    const incomplete = [];
    for (const file of files) {
        const results = report.files.filter(entry => entry.file === 'test/' + file);
        const counts = results[0]?.counts;
        if (results.length !== 1 || !counts?.tests || counts.passed !== counts.tests ||
            counts.failed || counts.cancelled || counts.skipped || counts.todo) incomplete.push(file);
    }
    return { incomplete, passed: report.status === 'passed' && !incomplete.length };
}

async function snapshot() {
    const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    const files = await sourceManifest();
    files['yarn.lock'] = createHash('sha256').update(await fs.readFile('yarn.lock')).digest('hex');
    return { revision, files };
}

async function main(ids) {
    if (!ids.length) ids = Object.keys(campaigns);
    if (new Set(ids).size !== ids.length || ids.some(id => !Object.hasOwn(campaigns, id))) {
        throw Error('Select distinct campaigns from A B C D E N, or omit arguments for all.');
    }
    process.chdir(root);
    if (ids.includes('C')) process.env.TRELLIS_DIALOG_BENCHMARK = '1';
    const output = path.join('.test-artifacts', 'product-risk');
    await fs.mkdir(output, { recursive: true });
    const folder = await fs.mkdtemp(path.join(output, new Date().toISOString().replace(/[:.]/g, '-') + '-'));
    console.log('Audit reports in', folder);
    const save = (file, value) => fs.writeFile(path.join(folder, file), JSON.stringify(value, null, 2) + '\n');
    const before = await snapshot();
    await save('before.json', before);
    const results = {};
    for (const id of ids) {
        const dir = path.join(folder, id), files = campaigns[id];
        try {
            const code = await runCli(['--out-dir', dir, '--', ...files.map(file => 'test/' + file)]);
            const report = JSON.parse(await fs.readFile(path.join(dir, 'latest.json'), 'utf8'));
            const { passed, incomplete } = validateEvidence(files, report);
            results[id] = { passed: code === 0 && passed, incomplete, counts: report.counts };
        } catch (error) {
            results[id] = { passed: false, error: error.message };
        }
        console.log(id, results[id]);
    }
    const after = await snapshot();
    const changed = [...new Set([...Object.keys(before.files), ...Object.keys(after.files)])]
        .filter(file => before.files[file] !== after.files[file]);
    const stable = before.revision === after.revision && !changed.length;
    const passed = stable && Object.values(results).every(result => result.passed);
    await save('summary.json', { passed, stable, changed, revision: after.revision, results });
    if (!stable) console.error('Source changed during the audit. See summary.json in', folder);
    if (!passed) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === script) await main(process.argv.slice(2));
