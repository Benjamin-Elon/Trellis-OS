/** Local build never publishes to a store or changes desktop release metadata. // NEW */
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pilot = process.argv.includes('--pilot'); // NEW
const localOnly = process.argv.includes('--local-only');
if (localOnly && pilot) throw Error('A pilot build requires an approved broker.');
if (pilot) {
    for (const key of ['KEYSTORE','STORE_PASSWORD','KEY_ALIAS','KEY_PASSWORD','VERSION_CODE','VERSION_NAME','CERT_SHA256']) {
        if (!process.env['TRELLIS_ANDROID_' + key]) throw Error('Pilot build requires TRELLIS_ANDROID_' + key);
    }
    if (!/^[1-9][0-9]*$/.test(process.env.TRELLIS_ANDROID_VERSION_CODE)) throw Error('Invalid Android version code.');
    if (!path.isAbsolute(process.env.TRELLIS_ANDROID_KEYSTORE)) throw Error('Use an absolute signing key path.');
    const origin = new URL(process.env.TRELLIS_BROKER_URL);
    if (origin.protocol !== 'https:' || origin.origin !== process.env.TRELLIS_BROKER_URL || ['localhost','127.0.0.1','[::1]'].includes(origin.hostname)) throw Error('Set the approved HTTPS broker origin.');
}
const run = (command, args, options = {}) => new Promise((resolve, reject) => { const child = spawn(command, args, { windowsHide: true, stdio: 'inherit', cwd: root, ...options }); child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error('Build command exited ' + code))); });
await run(process.execPath, [path.join(root, 'scripts', 'prepare-engine.mjs')]);
await run(process.execPath, [path.join(root, 'scripts', 'prepare-web.mjs')]);
await run(process.execPath, [path.join(root, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor'), 'sync', 'android']);
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
const java = process.env.JAVA_HOME || 'C:/Program Files/Android/Android Studio/jbr';
await fs.writeFile(path.join(root, 'android', 'local.properties'), 'sdk.dir=' + sdk.replace(/\\/g, '/').replace(/:/g, '\\:') + '\n');
const target = pilot ? ':app:assembleRelease' : ':app:assembleDebug'; // CHANGE
const env = { ...process.env, JAVA_HOME: java, ANDROID_HOME: sdk, GRADLE_USER_HOME: path.join(root, '.tool-cache', 'gradle') };
const gradle = ['--no-daemon', ...(localOnly ? ['-PtrellisBrokerUrl='] : []), target];
await run(process.platform === 'win32' ? 'cmd.exe' : path.join(root, 'android', 'gradlew'), process.platform === 'win32' ? ['/d','/c','gradlew.bat', ...gradle] : gradle, { cwd: path.join(root,'android'), env });
await run(process.execPath, ['scripts/verify-apk.mjs', ...(pilot ? ['--pilot'] : localOnly ? ['--local-only'] : [])], { env });
