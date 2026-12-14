/** Opt-in physical test. Run only against a fresh test namespace and a loopback HTTPS broker. */ // NEW
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process'; // CHANGE
import { createRecoveryAuthority } from '../../src/main/trellis-recovery-authority.js'; // NEW
import { createExchangeHttpServer } from '../../src/main/trellis-exchange-broker.js'; // NEW
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const root = fileURLToPath(new URL('../../android-companion/', import.meta.url));
const sdk = process.env.ANDROID_HOME || path.join(process.env.LOCALAPPDATA, 'Android/Sdk');
const java = process.env.JAVA_HOME || 'C:/Program Files/Android/Android Studio/jbr';
const env = { ...process.env, JAVA_HOME: java, ANDROID_HOME: sdk, GRADLE_USER_HOME: path.join(root, '.tool-cache/gradle') };
const appId = 'studio.trellis.field.qualification';
const build = path.join(root, 'android/app/build');
const apk = path.join(build, 'outputs/apk/qualification/app-qualification.apk');
const testApk = path.join(build, 'outputs/apk/androidTest/qualification/app-qualification-androidTest.apk');
const adb = (...args) => run(path.join(sdk, 'platform-tools/adb.exe'), ['-s', process.env.TRELLIS_USB_SERIAL, ...args]);

async function run(file, args, options = {}) {
    const { stdout } = await execute(file, args, { cwd: root, windowsHide: true, env, timeout: 180000, maxBuffer: 4 * 1024 * 1024, ...options });
    return stdout.trim();
}

/** Generate a per-run TLS key. Only the public certificate enters the qualification APK. */ // NEW
async function certificate(directory) {
    const passphrase = randomBytes(32).toString('hex');
    const keytool = path.join(java, 'bin/keytool.exe');
    const store = path.join(directory, 'loopback.p12');
    const params = ['-alias', 'usb', '-keystore', store, '-storetype', 'PKCS12', '-storepass:env', 'USB_KEY_PASSWORD'];
    const options = { env: { ...env, USB_KEY_PASSWORD: passphrase } };
    await run(keytool, ['-genkeypair', ...params, '-keyalg', 'RSA', '-keysize', '2048', '-startdate', '-2H', '-validity', '2', // CHANGE: tolerate clock skew on a disposable loopback certificate only.
        '-dname', 'CN=127.0.0.1', '-ext', 'SAN=ip:127.0.0.1'], options);
    const pem = await run(keytool, ['-exportcert', ...params, '-rfc'], options);
    const raw = path.join(build, 'usb/res/raw');
    await fs.mkdir(raw, { recursive: true });
    await fs.writeFile(path.join(raw, 'usb_broker.pem'), pem + '\n');
    const pfx = await fs.readFile(store);
    await fs.unlink(store);
    return { pfx, passphrase };
}

/** Forward requests without translating, signing, decrypting or retrying phone operations. */ // NEW
async function listen(cleanup, directory, broker, gateway, counts) { // CHANGE
    const recovery = await createRecoveryAuthority({ root: path.join(directory, 'usb-recovery') }); // NEW
    cleanup.push(() => recovery.stop());
    const registry = createExchangeHttpServer({ recovery });
    const tls = https.createServer(await certificate(directory), (request, response) => {
        if (request.url === '/v1/recovery') return registry.emit('request', request, response); // NEW
        if (!/^\/v1\/catalog(?:[/?]|$)/.test(request.url)) return response.writeHead(404).end();
        counts[request.method] = (counts[request.method] || 0) + 1;
        if (request.method === 'POST' && request.url.includes('/blobs/')) counts.uploads = (counts.uploads || 0) + 1; // NEW
        // The third operation is the phone message. Fail before forwarding, first on upload and then on acknowledgment. // NEW
        if (['POST','DELETE'].includes(request.method) && counts[request.method] === 3) {
            request.resume();
            response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            response.end(JSON.stringify({ error: 'Temporary test outage.' }));
            return;
        }
        broker.emit('request', request, response);
    });
    await gateway.poll();
    await new Promise((resolve, reject) => {
        tls.once('error', reject);
        tls.listen(0, '127.0.0.1', resolve);
    });
    cleanup.push(() => new Promise(resolve => { tls.closeAllConnections(); tls.close(resolve); })); // CHANGE
    const port = await adb('reverse', 'tcp:0', 'tcp:' + tls.address().port);
    assert.match(port, /^\d{4,5}$/);
    cleanup.push(() => adb('reverse', '--remove', 'tcp:' + port)); // CHANGE
    return port;
}

async function assemble(port) {
    // Refresh the shared protocols from desktop source before staging the local Android WebView. // NEW
    await run(process.execPath, ['scripts/prepare-web.mjs']);
    await run(process.execPath, ['node_modules/@capacitor/cli/bin/capacitor', 'copy', 'android']);
    const args = ['--no-daemon', '-PtrellisUsbPort=' + port, ':app:assembleQualification', ':app:assembleQualificationAndroidTest'];
    try {
        await run('cmd.exe', ['/d', '/c', 'gradlew.bat', ...args], { cwd: path.join(root, 'android'), timeout: 600000 });
    } catch (error) {
        throw Error('Qualification build failed. ' + error.stderr?.slice(-1600));
    }
    console.log(await run(process.execPath, ['scripts/verify-apk.mjs', '--qualification']));
    return JSON.parse(await fs.readFile(apk + '.verification.json', 'utf8'));
}

/** Only remove packages installed by this run. Never replace or clear a pre-existing app. */ // NEW
async function install(cleanup, id, file) { // CHANGE
    const packages = (await adb('shell', 'pm', 'list', 'packages', id)).split(/\r?\n/);
    assert.ok(!packages.includes('package:' + id), 'Refusing to replace existing ' + id);
    assert.match(await adb('install', file), /Success/);
    cleanup.push(async () => assert.match(await adb('uninstall', id), /Success/)); // CHANGE
}

/** Run every cleanup even when the exchange or an earlier cleanup failed. Keep diagnostic failures together. */ // NEW
export async function androidExchange(t, options) {
    const cleanup = [], failures = [];
    try { await instrument(cleanup, options); }
    catch (error) { failures.push(error); }
    finally {
        for (const release of cleanup.reverse()) {
            try { await release(); } catch (error) { failures.push(error); }
        }
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length) throw new AggregateError(failures, failures.map(error => error.message).join('\n'));
    t.diagnostic('Temporary Android packages, HTTPS listener and USB mapping removed.');
}
async function instrument(cleanup, { directory, broker, gateway, challenge, privateAnchor }) { // CHANGE
    assert.equal(await adb('get-state'), 'device');
    const property = name => adb('shell', 'getprop', name);
    assert.notEqual(await property('ro.kernel.qemu'), '1');
    assert.match(await property('ro.product.cpu.abilist'), /arm64-v8a/);
    const model = await property('ro.product.model'), api = await property('ro.build.version.sdk');
    const counts = {};
    const port = await listen(cleanup, directory, broker, gateway, counts);
    const { sha256 } = await assemble(port);
    await install(cleanup, appId, apk);
    await install(cleanup, appId + '.test', testApk);
    const classes = ['CommunityCryptoTest', 'CommunityExchangeTest'].map(name => 'studio.trellis.field.' + name).join(',');
    let busy = false, failure;
    const poll = setInterval(async () => {
        if (busy || failure || (counts.POST || 0) - (counts.uploads || 0) <= (counts.DELETE || 0)) return; // CHANGE: blob transfers do not require mailbox acknowledgment.
        busy = true;
        try { await gateway.poll(); } catch (error) { failure = error; } finally { busy = false; }
    }, 1000); // CHANGE: preserve the production broker's rate limit.
    let result;
    try {
        if (privateAnchor) assert.match(privateAnchor, /^[a-f0-9]{64}$/); // NEW
        result = await adb('shell', 'am', 'instrument', '-w', '-e', 'class', classes, '-e', 'challenge', challenge,
            ...(privateAnchor ? ['-e', 'anchor', privateAnchor] : []),
            appId + '.test/androidx.test.runner.AndroidJUnitRunner');
    } finally {
        clearInterval(poll);
        while (busy) await new Promise(resolve => setTimeout(resolve, 50));
    }
    console.log(model, 'API', api, 'APK', sha256, 'HTTPS', counts);
    if (failure) throw failure;
    assert.match(result, /OK \(3 tests\)/); // CHANGE: native pairing, canonical signing and the physical round trip must all pass.
    assert.equal(counts.POST, privateAnchor ? 5 : 12); // CHANGE: desktop adds two blob uploads and five operations.
    assert.equal(counts.DELETE, privateAnchor ? 5 : 10); // CHANGE: no duplicate message while retrying an acknowledgment.
    if (!privateAnchor) {
        assert.equal(counts.uploads, 2);
        console.log('Android photo-only upload, desktop decryption and independently encrypted full image and thumbnail reply verified.');
    }
    console.log('Restored the original queued upload and the pending acknowledgment from Android storage after separate HTTPS outages.');
    assert.ok(counts.GET >= 6);
    if (!privateAnchor) await reinstallAndRecover(cleanup, challenge); // NEW
    console.log(privateAnchor ? 'Android private route, admission, hosted acceptance, history decryption and acknowledgments passed.' :
        'Android native signing, admission, message acceptance, desktop reply, history decryption and acknowledgments passed.'); // CHANGE
}

/** Transfer only the encrypted synthetic test file in memory, never the user's regular installation. */ // NEW
async function reinstallAndRecover(cleanup, challenge) {
    const file = 'files/usb-recovery.json';
    const backup = await adb('exec-out', 'run-as', appId, 'cat', file);
    const parsed = JSON.parse(backup);
    assert.ok(parsed.version === 1 && parsed.sealed?.data && !parsed.events && !parsed.vaultKey);
    await cleanup.pop()(); // Test runner installed last.
    await cleanup.pop()(); // Qualification installation created by this run.
    await install(cleanup, appId, apk);
    await install(cleanup, appId + '.test', testApk);
    await adb('shell', 'run-as', appId, 'mkdir', '-p', 'files');
    await new Promise((resolve, reject) => {
        const child = spawn(path.join(sdk, 'platform-tools/adb.exe'), ['-s', process.env.TRELLIS_USB_SERIAL,
            'shell', '-T', 'run-as', appId, 'tee', file], { windowsHide: true, timeout: 15000, stdio: ['pipe','ignore','ignore'] });
        child.on('error', reject);
        child.stdin.on('error', reject);
        child.once('exit', code => code === 0 ? resolve() : reject(Error('Could not transfer the encrypted test file.')));
        child.stdin.end(backup);
    });
    const result = await adb('shell', 'am', 'instrument', '-w', '-e', 'class', 'studio.trellis.field.CommunityExchangeTest',
        '-e', 'challenge', challenge, '-e', 'restore', 'true', appId + '.test/androidx.test.runner.AndroidJUnitRunner');
    assert.match(result, /OK \(1 test\)/);
    console.log('Fresh Android installation recovered the original identity with a new signer, transport and login. Old device revoked.');
}
