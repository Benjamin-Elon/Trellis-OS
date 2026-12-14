#!/usr/bin/env node
/** Local operator interface. Signed files keep pilot enrollment independent of a public account system. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
import { setTimeout as delay } from 'node:timers/promises'; // NEW
import { createHostedPilot } from '../src/main/trellis-hosted-pilot.js'; // NEW
import { readJson, LIMITS } from '../src/main/trellis-input-policy.js'; // NEW
import { createRequire } from 'node:module'; // NEW
import { createFieldWorker } from '../src/main/trellis-field-worker.js'; // NEW

const [command, ...args] = process.argv.slice(2), options = {}; // NEW
for (let index = 0; index < args.length; index += 2) { if (!args[index].startsWith('--') || !args[index + 1] || args[index + 1].startsWith('--')) throw new Error('Options require a value.'); const key = args[index].slice(2); if (!['data', 'input', 'output', 'paid-through', 'address', 'binary-root', 'max-scopes', 'max-scope-bytes'].includes(key)) throw new Error('Unknown hosting option: ' + key); options[key] = args[index + 1]; } // NEW
if (!options.data || !['init', 'offer', 'enroll', 'serve'].includes(command)) { console.error('Usage: node scripts/hosted-pilot.mjs init|offer|enroll|serve --data DIRECTORY [--input FILE] [--output FILE] [--paid-through ISO_DATE] [--address tcp://HOST:PORT]'); process.exitCode = 1; } // NEW
else { // NEW
    const fieldWorker = command === 'serve' ? createFieldWorker({ executable: process.env.TRELLIS_FIELD_ELECTRON || createRequire(import.meta.url)('electron') }) : null; // NEW
    const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), pilot = createHostedPilot({ root: options.data, fieldWorker, brokerUrl: process.env.TRELLIS_BROKER_URL || '', binaryRoot: options['binary-root'] || path.join(projectRoot, 'vendor', 'syncthing'), ...(options['max-scopes'] ? { maxScopes: Number(options['max-scopes']) } : {}), ...(options['max-scope-bytes'] ? { maxScopeBytes: Number(options['max-scope-bytes']) } : {}), onDiagnostic: event => console.error(JSON.stringify({ scope: event.scope, code: event.code || null, reason: event.reason })) }); // CHANGE
    let stopping = false; const abort = new AbortController(); // NEW
    const stop = () => { stopping = true; abort.abort(); void fieldWorker?.stop(); }; process.once('SIGTERM', stop); process.once('SIGINT', stop); // CHANGE
    try { // NEW
        await pilot.initialize(); // NEW
        if (command === 'offer') { // NEW
            if (!options.input || !options.output) throw new Error('Offer requires --input and --output.'); // NEW
            const paidThrough = options['paid-through'] ? Date.parse(options['paid-through']) : null; // NEW
            const result = await pilot.offer(await readJson(path.resolve(options.input), LIMITS.metadata), { paidThrough, addresses: options.address ? [options.address] : [] }); // NEW
            await fs.writeFile(path.resolve(options.output), JSON.stringify(result, null, 2), { flag: 'wx', mode: 0o600, flush: true }); console.log('Scoped offer written. Have an administrator approve it in Trellis.'); // NEW
        } else if (command === 'enroll') { // NEW
            if (!options.input) throw new Error('Enrollment requires --input.'); await pilot.activate(await readJson(path.resolve(options.input), LIMITS.metadata)); console.log('Pilot enrollment activated.'); // NEW
        } else if (command === 'serve') { // NEW
            let previous = ''; while (!stopping) { const status = JSON.stringify(await pilot.tick()); if (status !== previous) { console.log(status); previous = status; } if (!stopping) await delay(2000, undefined, { signal: abort.signal }).catch(error => { if (error.name !== 'AbortError') throw error; }); } // NEW
        } else console.log('Hosted pilot initialized. Private operator credentials remain in its data directory.'); // NEW
    } finally { await fieldWorker?.stop(); await pilot.close(); process.removeListener('SIGTERM', stop); process.removeListener('SIGINT', stop); } // CHANGE
} // NEW
