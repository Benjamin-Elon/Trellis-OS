/** Bounded, non-mutating readers shared by all received-data channels. */
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import '../../drawio/src/main/webapp/js/trellis-content-policy.js'; // NEW
export const policy = globalThis.TrellisContentPolicy; // NEW
export const { // NEW
  LIMITS, // NEW
  REVISION, // NEW
  json: parseJson, // NEW
  jsonValue: validateJson, // NEW
  textLimit, // NEW
  fail // NEW
} = policy; // NEW
/** Read through one open handle, limiting actual bytes even if a file grows after stat. */
export async function readBounded(filename, maximum = LIMITS.metadata, encoding = 'utf8', budget = null) { // NEW
  let file; // CHANGE
  for (let attempt = 0; ; attempt++) { // CHANGE: Windows replacement/scanner locks can briefly deny a new handle; retain one handle for all byte checks after acquisition.
    try { file = await fs.open(filename, 'r'); break; } // CHANGE
    catch (error) { // CHANGE
      if (process.platform !== 'win32' || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || attempt >= 8) throw error; // CHANGE: permanent denial and unrelated I/O failures remain errors.
      await new Promise(resolve => setTimeout(resolve, 25 + 32 * attempt)); // CHANGE: reuse publication's finite sharing-violation backoff, totaling at most 1096 ms.
    } // CHANGE
  } // CHANGE
  try { // NEW
    const stat = await file.stat(); // NEW
    if (!stat.isFile() || stat.size > maximum) fail('INPUT_LIMIT', 'File exceeds its input limit.'); // NEW
    const blockSize = Math.max(65536, Math.min(1024 * 1024, stat.size + 1)); // NEW: reduce repeated filesystem calls without trusting stat as the byte boundary.
    const chunks = []; // NEW
    let bytes = 0; // NEW
    for (;;) { // NEW
      const capacity = Math.min(blockSize, maximum - bytes + 1, budget ? Math.max(1, budget.maximum - budget.used - (budget.pending || 0) + 1) : Infinity), buffer = Buffer.allocUnsafe(capacity); // NEW
      if (budget) budget.pending = (budget.pending || 0) + capacity; // NEW: account for concurrent reads before scheduling them.
      let bytesRead; // NEW
      try { ({ bytesRead } = await file.read(buffer, 0, buffer.length, null)); } finally { if (budget) budget.pending -= capacity; } // NEW
      if (!bytesRead) break; // NEW
      bytes += bytesRead; // NEW
      if (budget) { // NEW
        budget.used += bytesRead; // NEW
        if (budget.used > budget.maximum) fail('REPLAY_LIMIT', 'Received input exceeds its combined byte limit.'); // NEW
      } // NEW
      if (bytes > maximum) fail('INPUT_LIMIT', 'File exceeds its input limit.'); // NEW
      chunks.push(buffer.subarray(0, bytesRead)); // NEW
    } // NEW
    const result = Buffer.concat(chunks, bytes); // NEW
    return encoding ? result.toString(encoding) : result; // NEW
  } finally { // NEW
    await file.close(); // NEW
  } // NEW
} // NEW
/** Read a picker photo without applying the document reader's narrower JPEG signature check. */
export async function readPhoto(filename, appBaseDir) {
  const absolute = path.resolve(filename);
  if (absolute.startsWith(appBaseDir)) fail('IMAGE_ACCESS', 'Cannot open a photo inside the application folder.');
  if (!policy.photoExtensions.includes(path.extname(absolute).slice(1).toLowerCase())) fail('INVALID_IMAGE', 'Unsupported photo extension.');
  const bytes = await readBounded(absolute, LIMITS.raster, null);
  const mime = policy.photoMime(bytes);
  return 'data:' + mime + ';base64,' + bytes.toString('base64');
}

export async function readJson(filename, maximum = LIMITS.metadata, budget = null) { // NEW
  return parseJson(await readBounded(filename, maximum, 'utf8', budget), maximum); // NEW
} // NEW
/** Bound directory enumeration and total observed bytes before collecting received records. */
export async function listBounded(directory, options = {}) { // NEW
  const names = [], // NEW
    entries = await fs.opendir(directory); // NEW
  let bytes = 0; // NEW
  for await (const entry of entries) { // NEW
    if (names.length >= LIMITS.records) fail('REPLAY_LIMIT', 'Received directory exceeds its record limit.'); // NEW
    names.push(options.withFileTypes ? entry : entry.name); // NEW
    if (entry.isFile() || entry.isSymbolicLink()) { // NEW
      const stat = await fs.stat(path.join(directory, entry.name)); // NEW
      if (stat.isFile()) bytes += stat.size; // NEW
      if (bytes > LIMITS.replay) fail('REPLAY_LIMIT', 'Received directory exceeds its combined byte limit.'); // NEW
    } // NEW
  } // NEW
  return names; // NEW
} // NEW
/** Stable, payload-free diagnostics are safe to cross the renderer bridge. */
export function diagnostic(error, recordId) { // NEW
  const known = /^(?:INPUT_LIMIT|DEPTH_LIMIT|INVALID_(?:XML|JSON|IMAGE|SCHEMA|REFERENCE|MODEL|NUMBER|KEY|STRUCTURE)|PARENT_CYCLE|UNSAFE_CODEC|IMAGE_LIMIT|ASSET_(?:HASH|CONTEXT)|REPLAY_(?:LIMIT|TIMEOUT)|ERR_WORKER_OUT_OF_MEMORY)$/.test(error?.code || ''); // NEW
  return { // NEW
    code: known ? error.code : 'INVALID_INPUT', // NEW
    reason: known ? String(error.message).slice(0, 240) : 'Input could not be verified or processed.', // NEW
    ...(recordId && /^[A-Za-z0-9_.-]{1,180}$/.test(recordId) ? { // NEW
      recordId // NEW
    } : {}) // NEW
  }; // NEW
} // NEW
