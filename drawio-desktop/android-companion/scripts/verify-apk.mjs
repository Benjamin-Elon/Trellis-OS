/** Independently verify the assembled artifact, including packaged executable bytes. */ // NEW
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import yauzl from 'yauzl';
import { verifySharedAssets } from './shared-assets.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pilot = process.argv.includes('--pilot'), variant = pilot ? 'release' : process.argv.includes('--qualification') ? 'qualification' : 'debug'; // CHANGE
const app = path.join(root, 'android/app');
const apk = path.join(app, 'build/outputs/apk', variant, 'app-' + variant + '.apk');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const expected = new Map(), www = path.join(root, 'www');
const html = await fs.readFile(path.join(www, 'index.html'), 'utf8');
for (const name of await fs.readdir(www, { recursive: true })) {
    const file = path.join(www, name);
    if (!(await fs.stat(file)).isFile()) continue; // CHANGE
    const relative = name.split(path.sep).join('/');
    const content = hash(await fs.readFile(file));
    expected.set('assets/public/' + relative, content);
}
await verifySharedAssets(html, expected, path.resolve(root, '../drawio/src/main/webapp'));
for (const name of ['libtrelliscrypto.so','libsyncthing.so']) {
    expected.set('lib/arm64-v8a/' + name, hash(await fs.readFile(path.join(app, 'src/main/jniLibs/arm64-v8a', name))));
}
// Validate both qualification inputs and keep test trust material out of normal builds. // NEW
const usbInputs = new Map([
    ['assets/public/community-exchange.js', 'src/qualification/assets/public/community-exchange.js'],
    ['res/raw/usb_broker.pem', 'build/usb/res/raw/usb_broker.pem']
]);
if (variant === 'qualification') {
    for (const [name, source] of usbInputs) expected.set(name, hash(await fs.readFile(path.join(app, source))));
}
const checked = new Set();
await new Promise((resolve, reject) => yauzl.open(apk, { lazyEntries: true }, (error, zip) => {
    if (error) return reject(error);
    zip.on('error', reject);
    zip.on('end', resolve);
    zip.on('entry', entry => {
        const name = entry.fileName;
        if (variant !== 'qualification' && usbInputs.has(name)) return reject(Error('USB test input in a normal build: ' + name)); // NEW
        if (!expected.has(name) && name.startsWith('assets/public/shared/') && !name.endsWith('/')) return reject(Error('Obsolete shared asset ' + name)); // NEW
        if (!expected.has(name)) return zip.readEntry();
        if (checked.has(name)) return reject(Error('Duplicate asset ' + name));
        zip.openReadStream(entry, (failure, stream) => {
            if (failure) return reject(failure);
            const h = crypto.createHash('sha256');
            stream.on('error', reject).on('data', bytes => h.update(bytes)).on('end', () => {
                if (h.digest('hex') !== expected.get(name)) return reject(Error('Stale asset ' + name));
                checked.add(name); zip.readEntry();
            });
        });
    });
    zip.readEntry();
}));
for (const key of expected.keys()) if (!checked.has(key)) throw Error('Missing asset ' + key);
const config = await fs.readFile(path.join(app, 'build/generated/source/buildConfig', variant, 'studio/trellis/field/BuildConfig.java'), 'utf8');
const origin = config.match(/TRELLIS_BROKER_URL = "([^"]*)"/)?.[1];
if (process.argv.includes('--local-only') && (variant !== 'debug' || origin !== '')) throw Error('Expected a debug build with no broker configured.');
if (variant === 'qualification' && (!/^https:\/\/127\.0\.0\.1:\d+$/.test(origin) || !config.includes('APPLICATION_ID = "studio.trellis.field.qualification"'))) throw Error('Expected isolated USB test build.'); // NEW
if (pilot) {
    if (!origin || origin !== process.env.TRELLIS_BROKER_URL || new URL(origin).protocol !== 'https:') throw Error('Pilot origin mismatch.');
    const tools = path.join(process.env.ANDROID_HOME, 'build-tools');
    const versions = (await fs.readdir(tools)).filter(name => /^\d+\.\d+\.\d+$/.test(name)).sort((a,b) => b.localeCompare(a, 'en', { numeric: true }));
    const output = execFileSync(path.join(process.env.JAVA_HOME, 'bin/java'), ['-jar', path.join(tools,versions[0],'lib/apksigner.jar'),'verify','--print-certs',apk], { encoding: 'utf8' });
    const certs = [...output.matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})/gi)];
    if (certs.length !== 1 || certs[0][1].toLowerCase() !== process.env.TRELLIS_ANDROID_CERT_SHA256?.toLowerCase()) throw Error('Pilot signing certificate mismatch.');
}
const report = { variant, sha256: hash(await fs.readFile(apk)), brokerConfigured: !!origin, inputs: Object.fromEntries(expected) };
await fs.writeFile(apk + '.verification.json', JSON.stringify(report, null, 2));
console.log('Verified', variant, checked.size, 'inputs', report.sha256);
