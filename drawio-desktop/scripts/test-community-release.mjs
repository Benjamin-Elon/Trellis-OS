/** A fresh, retained report per run. Device and deployment approval are independent gates. */ // NEW
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto'; // NEW

const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const directory = path.join(cwd, '.test-artifacts/community-release', new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(directory, { recursive: true });
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
const report = { revision: git('rev-parse','HEAD'), workingTree: git('status','--short'), node: process.version, checks: {}, qualifiedForDistribution: false };
const write = () => fs.writeFileSync(path.join(directory, 'checks.json'), JSON.stringify(report, null, 2));
write();
function check(name, command, args, env = process.env, tap = false, expectedPasses) {
    const log = path.join(directory, name + '.log');
    const fd = fs.openSync(log, 'w');
    let result;
    try { result = spawnSync(command, args, { cwd, env, windowsHide: true, stdio: ['ignore', fd, fd] }); }
    finally { fs.closeSync(fd); }
    const output = fs.readFileSync(log, 'utf8');
    const passes = Number(output.match(/^# pass (\d+)$/m)?.[1]);
    let passed = result.status === 0 && (!tap || passes > 0 && (expectedPasses === undefined || passes === expectedPasses) &&
        ['fail','skipped','cancelled','todo'].every(key => new RegExp('^# ' + key + ' 0$', 'm').test(output)));
    let error = result.error?.message;
    if (passed && ['android-usb','android-hosted'].includes(name)) { // NEW: bind retained inputs to both the actual package and physical exchange evidence.
        try {
            const apk = path.join(cwd, 'android-companion/android/app/build/outputs/apk/qualification/app-qualification.apk');
            const verification = JSON.parse(fs.readFileSync(apk + '.verification.json', 'utf8'));
            const hash = createHash('sha256').update(fs.readFileSync(apk)).digest('hex');
            if (verification.variant !== 'qualification' || !verification.brokerConfigured || verification.sha256 !== hash ||
                !output.includes(' APK ' + hash + ' HTTPS ') || !output.includes('Temporary Android packages, HTTPS listener and USB mapping removed.'))
                throw Error('Missing or inconsistent physical qualification evidence.');
            if (name === 'android-usb' && (!output.includes('Fresh Android installation recovered the original identity') ||
                !output.includes('Android photo-only upload, desktop decryption'))) throw Error('Missing fresh-install recovery or photo exchange evidence.');
            if (name === 'android-hosted' && !output.includes('Android private route, admission, hosted acceptance'))
                throw Error('Missing physical hosted route evidence.');
            fs.writeFileSync(path.join(directory, 'app-qualification.apk.verification.json'), JSON.stringify(verification, null, 2));
            report.apkSha256 = hash;
        } catch (failure) { passed = false; error = failure.message; console.error(error); }
    }
    report.checks[name] = { passed, status: result.status, error, log, ...(tap ? { passes, expectedPasses } : {}) };
    write(); console.log(name, passed ? 'passed' : 'failed', log);
    if (!passed) process.exitCode = 1;
    return passed;
}
if (process.argv.includes('--usb-build')) {
    if (process.argv.length !== 3) throw Error('Run the USB build separately from physical tests.');
    check('android-build-only', process.execPath, ['--input-type=module', '-e',
        "import { verifyUsbBuild } from './test/helpers/android-community-usb.mjs'; await verifyUsbBuild();"]);
    process.exit(process.exitCode || 0);
}
if (process.argv.includes('--backup')) {
    check('backup-takeover', process.execPath, ['--test', '--test-reporter=tap',
        '--test-name-pattern=automatic community backup provisions|manual protocol delivery',
        'test/trellis-garden-communities.test.mjs'], { ...process.env, TRELLIS_COMMUNITY_DIAGNOSTIC: '1' }, true, 4);
    console.log('Backup results:', directory);
    process.exit(process.exitCode || 0);
}
if (process.argv.includes('--usb-hosted') || process.argv.includes('--hosted')) { // NEW: exercise real daemons only on explicit request.
    const physical = process.argv.includes('--usb-hosted');
    if (physical && !process.env.TRELLIS_USB_SERIAL) throw Error('Select a physical phone with TRELLIS_USB_SERIAL.');
    const env = { ...process.env, TRELLIS_SYNCTHING_RUNTIME_TEST: '1', TRELLIS_HOSTED_USB: physical ? '1' : '0' };
    check(physical ? 'android-hosted' : 'hosted-runtime', process.execPath, ['--test', '--test-reporter=tap',
        ...(physical ? ['--test-name-pattern=free hosted community'] : []), 'test/trellis-hosted-pilot-runtime.test.mjs'], env, true, physical ? 1 : 2);
    console.log('Hosted results:', directory);
    process.exit(process.exitCode || 0);
}
if (process.argv.includes('--usb')) { // NEW: make the opt-in hardware gate independent of the desktop checks.
    if (!process.env.TRELLIS_USB_SERIAL) throw Error('Select a physical phone with TRELLIS_USB_SERIAL.');
    check('android-usb', process.execPath, ['--test', '--test-reporter=tap', '--test-name-pattern=physical Android USB exchange', 'test/trellis-community-current-state.test.mjs'], process.env, true, 1);
    console.log('Physical results:', directory);
    process.exit(process.exitCode || 0);
}
const cache = path.join(cwd,'android-companion/.tool-cache');
const go = path.join(cache, 'go1.26.2-windows-amd64/go/bin/go.exe');
const env = { ...process.env, GOCACHE: path.join(cache,'go-build'), GOTOOLCHAIN: 'local' };
delete env.TRELLIS_USB_SERIAL; // NEW: the ordinary release suite must never install anything.
const binary = path.join(directory, 'signer.exe');
check('native-signatures', go, ['test','android-companion/crypto/main.go','android-companion/crypto/main_test.go'], env);
if (check('compile-signer', go, ['build','-o',binary,'android-companion/crypto/main.go'], env)) {
    env.TRELLIS_TEST_SIGNER = binary;
}
const suites = {
    mobile: ['android-companion/test/*.test.mjs','test/trellis-mobile*.test.mjs'],
    community: ['test/trellis-community-current-state.test.mjs','test/trellis-community-membership.test.mjs','test/trellis-community-proof-index.test.mjs','test/trellis-community-proof-owner.test.mjs'],
    identity: ['test/trellis-identity.test.mjs','test/trellis-member-messages.test.mjs'],
    messaging: ['test/trellis-member-hub-service.test.mjs','test/trellis-member-hub-ui.test.cjs','test/trellis-member-hub-preload.test.mjs'], // NEW: exercise the desktop consumer of phone attachments.
    transport: ['test/trellis-exchange-broker.test.mjs','test/trellis-coordinator-policy.test.mjs','test/trellis-sync-contract.test.mjs','test/trellis-hosted-pilot.test.mjs'],
    hosting: ['test/hosted-local-qualification.test.mjs','test/trellis-hosting-controller.test.mjs','test/trellis-hosting-policy.test.mjs','test/trellis-hosting-engine.test.mjs','test/trellis-hosted-mail.test.mjs'],
    field: ['test/trellis-field-protocol.test.mjs','test/trellis-field-processing.test.mjs','test/trellis-field-service.test.mjs'],
    navigation: ['test/trellis-geographic-regressions.test.mjs','test/trellis-garden-navigation.test.mjs']
};
for (const [name, files] of Object.entries(suites)) check(name, process.execPath, ['--test','--test-concurrency=2','--test-reporter=tap', ...files], env, true);
check('field-ui', process.execPath, ['-e',
    "require('./test/helpers/electron-shutdown.cjs').runElectronFixture(['test/helpers/field-work-electron.cjs'], {stdio:'inherit', timeout:140000}).then(result => { process.exitCode = result.code ?? 1 })"], env);
console.log('Automated results:', directory);
