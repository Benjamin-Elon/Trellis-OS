/** Durable same-directory publication. Callers own serialization, authorization and commit policy. */ // CHANGE
import fs from 'node:fs/promises'; // CHANGE
import path from 'node:path'; // CHANGE
import crypto from 'node:crypto'; // CHANGE
import { readBounded, LIMITS } from './trellis-input-policy.js'; // CHANGE

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms)); // CHANGE
const sharingViolation = error => process.platform === 'win32' && ['EPERM', 'EBUSY', 'EACCES'].includes(error.code); // CHANGE

/** Scanner locks are transient; cleanup never retries indefinitely or masks the original failure. */ // CHANGE
async function removeTemporary(filename, failure) { // CHANGE
    for (let attempt = 0; ; attempt++) { // CHANGE
        try { await fs.rm(filename, { force: true }); return; } // CHANGE
        catch (error) { // CHANGE
            if (!sharingViolation(error) || attempt >= 4) { if (failure) { failure.cleanupError = error; return; } throw error; } // CHANGE
            await sleep(25 * (attempt + 1)); // CHANGE
        } // CHANGE
    } // CHANGE
} // CHANGE

/** Flush a private replacement before publishing it. Guards run again after each destination-lock retry. */ // CHANGE
export async function writeAtomic(filename, data, options = {}) { // CHANGE
    const { encoding, mode = 0o600, createParents = true, directoryMode, beforeCommit = () => {} } = options; // CHANGE
    if (createParents) await fs.mkdir(path.dirname(filename), { recursive: true, ...(directoryMode === undefined ? {} : { mode: directoryMode }) }); // CHANGE
    const temporary = filename + '.' + crypto.randomUUID() + '.tmp'; let failure; // CHANGE
    try { // CHANGE
        await fs.writeFile(temporary, data, { encoding, mode, flag: 'wx', flush: true }); // CHANGE
        if (options.mode !== undefined) await fs.chmod(temporary, mode); // CHANGE: replacing an existing document preserves its explicit permission bits despite umask.
        for (let attempt = 0; ; attempt++) { // CHANGE
            await beforeCommit(temporary); // CHANGE: a retired owner cannot publish after a delayed write or retry.
            try { await fs.rename(temporary, filename); break; } // CHANGE
            catch (error) { if (!sharingViolation(error) || attempt >= 8) throw error; await sleep(25 + 32 * attempt); } // CHANGE
        } // CHANGE
    } catch (error) { failure = error; throw error; } // CHANGE
    finally { await removeTemporary(temporary, failure); } // CHANGE
} // CHANGE

/** Link fully flushed immutable bytes without replacing an existing record, including competing retries. */ // CHANGE
export async function writeImmutable(filename, value, options = {}) { // CHANGE
    const { allowIdentical = true, canonicalText = false, encoding = 'utf8', mode = 0o600, createParents = true, directoryMode, beforeCommit = () => {} } = options; // CHANGE
    const serialized = canonicalText ? value : JSON.stringify(value); // CHANGE
    if (createParents) await fs.mkdir(path.dirname(filename), { recursive: true, ...(directoryMode === undefined ? {} : { mode: directoryMode }) }); // CHANGE
    const temporary = filename + '.' + crypto.randomUUID() + '.tmp'; let failure; // CHANGE
    try { // CHANGE
        await fs.writeFile(temporary, serialized, { encoding, flag: 'wx', mode, flush: true }); // CHANGE
        if (options.mode !== undefined) await fs.chmod(temporary, mode); // CHANGE
        await beforeCommit(temporary); // CHANGE
        try { await fs.link(temporary, filename); } // CHANGE
        catch (error) { if (!allowIdentical || error.code !== 'EEXIST' || !(await readBounded(filename, LIMITS.diagram, null)).equals(Buffer.from(serialized, encoding))) throw error; } // CHANGE: collision checks compare exact stored bytes for every supported encoding.
    } catch (error) { failure = error; throw error; } // CHANGE
    finally { await removeTemporary(temporary, failure); } // CHANGE
} // CHANGE

/** Replace private JSON only after flushing it. The caller retains its own queue and session checks. */
export function writeAtomicJson(filename, value, options) {
    return writeAtomic(filename, JSON.stringify(value), options);
}
