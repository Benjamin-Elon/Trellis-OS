import fs from 'node:fs';
import path from 'node:path';

/** Use the same platform as the Gradle build that produced the classes under test. */
export function androidPlatformJar(project, env = process.env) {
    const android = path.join(project, 'android');
    let properties = '';
    try {
        properties = fs.readFileSync(path.join(android, 'local.properties'), 'utf8');
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }
    const configured = properties.match(/^[ \t]*sdk\.dir[ \t]*[=:][ \t]*(.*)$/m)?.[1].trim()
        .replace(/\\([\\:= ])/g, '$1');
    const sdk = configured ? path.resolve(android, configured)
        : env.ANDROID_HOME || env.ANDROID_SDK_ROOT || path.join(env.LOCALAPPDATA || '', 'Android', 'Sdk');
    const jar = path.join(sdk, 'platforms', 'android-36', 'android.jar');
    if (!fs.existsSync(jar)) throw new Error('Missing Android 36 platform jar at ' + jar + '. Check sdk.dir in android/local.properties or ANDROID_HOME.');
    return jar;
}
