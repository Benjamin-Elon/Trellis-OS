import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { androidPlatformJar } from '../scripts/android-sdk.mjs';

function fixture(t) {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'trellis-android-sdk-'));
    t.after(() => fs.rmSync(project, { recursive: true, force: true }));
    fs.mkdirSync(path.join(project, 'android'));
    const sdk = path.join(project, 'local sdk');
    const jar = path.join(sdk, 'platforms', 'android-36', 'android.jar');
    fs.mkdirSync(path.dirname(jar), { recursive: true });
    fs.writeFileSync(jar, '');
    return { project, sdk, jar };
}

test('compiled checks use the Gradle SDK even when the environment points elsewhere', t => {
    const { project, sdk, jar } = fixture(t);
    const escaped = sdk.replaceAll('\\', '/').replaceAll(':', '\\:').replaceAll(' ', '\\ ');
    fs.writeFileSync(path.join(project, 'android/local.properties'), '# Gradle\r\nsdk.dir=' + escaped + '\r\n');
    assert.equal(androidPlatformJar(project, { ANDROID_HOME: project }), jar);
});

test('without local properties the native checks use the SDK environment and report a missing platform early', t => {
    const { project, sdk, jar } = fixture(t);
    assert.equal(androidPlatformJar(project, { ANDROID_HOME: sdk }), jar);
    assert.equal(androidPlatformJar(project, { ANDROID_SDK_ROOT: sdk }), jar);
    assert.throws(() => androidPlatformJar(project, { ANDROID_HOME: project }), /Missing Android 36 platform jar/);
});
