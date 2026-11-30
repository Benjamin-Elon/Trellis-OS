/** Native document/export writes own one resolved destination through backup and atomic publication. */ // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import { constants } from 'node:fs'; // CHANGE
import path from 'node:path'; // CHANGE
import { writeAtomic } from './trellis-file-persistence.js'; // CHANGE
import { readBounded, LIMITS } from './trellis-input-policy.js'; // CHANGE

const statOrMissing = filename => fs.stat(filename).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
const versionFields = ['dev', 'ino', 'size', 'mtimeMs']; // CHANGE: adding a hard link changes ctime without changing the opened document's bytes or identity.
const sameVersion = (left, right) => left === null || right === null ? left === right : [...versionFields, 'ctimeMs'].every(key => left[key] === right[key]); // CHANGE
const conflict = () => new Error('conflict'); // CHANGE

/** Follow symbolic links, including an aliased parent, without creating missing directories. */ // CHANGE
async function resolvedTarget(filename) { // CHANGE
    try { return await fs.realpath(filename); } // CHANGE
    catch (error) { if (error.code !== 'ENOENT') throw error; return path.join(await fs.realpath(path.dirname(path.resolve(filename))), path.basename(filename)); } // CHANGE
} // CHANGE

export function createNativeFileWriter({ assertAllowed = async () => {}, backupsEnabled = () => true, hideBackup = () => {}, onWarning = () => {} } = {}) { // CHANGE
    const writes = new Map(); // CHANGE
    /** One main-process queue prevents two windows from passing the same version check concurrently. */ // CHANGE
    async function withTarget(filename, action) { // CHANGE
        const target = await resolvedTarget(filename), key = process.platform === 'win32' ? target.toLowerCase() : target; // CHANGE
        const previous = writes.get(key) || Promise.resolve(); // CHANGE
        const task = previous.catch(() => {}).then(async () => { await assertAllowed(filename); await assertAllowed(target); return action(target); }); // CHANGE
        writes.set(key, task); // CHANGE
        try { return await task; } finally { if (writes.get(key) === task) writes.delete(key); } // CHANGE
    } // CHANGE
    function guard(filename, target, expected) { // CHANGE
        return async () => { // CHANGE
            await assertAllowed(filename); await assertAllowed(target); // CHANGE
            if (await resolvedTarget(filename) !== target || !sameVersion(expected, await statOrMissing(target))) throw conflict(); // CHANGE
        }; // CHANGE
    } // CHANGE
    /** Verify the staged bytes, never a partially overwritten public destination. */ // CHANGE
    async function publish(filename, bytes, mode, beforeCommit) { // CHANGE
        for (let attempt = 0; attempt < 3; attempt++) { // CHANGE
            try { // CHANGE
                await writeAtomic(filename, bytes, { createParents: false, mode, beforeCommit: async temporary => { // CHANGE
                    if (!(await readBounded(temporary, Math.max(LIMITS.diagram, bytes.length), null)).equals(bytes)) throw Object.assign(new Error('Written file verification failed.'), { code: 'NATIVE_SAVE_VERIFY' }); // CHANGE
                    await beforeCommit(); // CHANGE
                } }); // CHANGE
                return; // CHANGE
            } catch (error) { if (error.code !== 'NATIVE_SAVE_VERIFY' || attempt === 2) throw error; } // CHANGE
        } // CHANGE
    } // CHANGE
    async function writable(filename, stat) { if (stat) { if (!stat.isFile()) throw new Error('The save destination is not a file.'); await fs.access(filename, constants.W_OK); } } // CHANGE
    async function save(fileObject, data, origStat, overwrite, encoding) { // CHANGE
        const bytes = typeof data === 'string' ? Buffer.from(data, encoding || fileObject.encoding || 'utf8') : Buffer.from(data); // CHANGE
        return withTarget(fileObject.path, async target => { // CHANGE
            const before = await statOrMissing(target); await writable(target, before); // CHANGE
            if (!overwrite && before && origStat && versionFields.some(key => origStat[key] !== undefined && before[key] !== origStat[key])) throw conflict(); // CHANGE: equal timestamps cannot conceal a replacement; legacy timestamp-only callers remain supported.
            const beforeCommit = guard(fileObject.path, target, before); // CHANGE
            if (backupsEnabled() && before) { // CHANGE
                const backup = path.join(path.dirname(target), '.$' + path.basename(target) + '.bkp'), backupStat = await statOrMissing(backup); // CHANGE
                await writable(backup, backupStat); // CHANGE
                const previousBytes = await readBounded(target, LIMITS.diagram, null); await beforeCommit(); // CHANGE
                await publish(backup, previousBytes, backupStat ? backupStat.mode & 0o777 : 0o600, beforeCommit); // CHANGE: failure preserves both old files and prevents primary publication.
                try { await hideBackup(backup); } catch (error) { try { onWarning(error); } catch (_) {} } // CHANGE
            } // CHANGE
            await publish(target, bytes, before ? before.mode & 0o777 : 0o666 & ~process.umask(), beforeCommit); // CHANGE: new documents retain the native creation mask.
            return fs.stat(target); // CHANGE
        }); // CHANGE
    } // CHANGE
    async function write(filename, data, encoding) { // CHANGE
        const bytes = typeof data === 'string' ? Buffer.from(data, encoding || 'utf8') : Buffer.from(data); // CHANGE
        return withTarget(filename, async target => { // CHANGE
            const before = await statOrMissing(target); await writable(target, before); // CHANGE
            await publish(target, bytes, before ? before.mode & 0o777 : 0o666 & ~process.umask(), guard(filename, target, before)); // CHANGE
        }); // CHANGE
    } // CHANGE
    return { save, write }; // CHANGE
} // CHANGE
