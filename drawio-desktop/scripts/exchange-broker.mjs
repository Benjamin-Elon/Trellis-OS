#!/usr/bin/env node
/** Run behind an HTTPS reverse proxy, as a separate unprivileged user with a private broker data directory. */ // NEW
import path from 'node:path'; // NEW
import { createExchangeBroker, createExchangeHttpServer } from '../src/main/trellis-exchange-broker.js'; // NEW
import { createPublicCatalog } from '../src/main/trellis-public-catalog.js'; // NEW
import { createPublicProofVerifier } from '../src/main/trellis-public-proof.js'; // NEW
import { createRecoveryAuthority } from '../src/main/trellis-recovery-authority.js'; // NEW
const directory = process.env.TRELLIS_BROKER_DATA; // NEW
if (!directory || !path.isAbsolute(directory)) throw Error('Set TRELLIS_BROKER_DATA to a dedicated absolute directory.'); // NEW
const broker = await createExchangeBroker({ root: directory }); // NEW
const catalog = createPublicCatalog({ root: path.join(directory, 'catalog'), authorizePublication: createPublicProofVerifier({ directory: path.join(directory, 'verification') }) }); // NEW
const recovery = process.env.TRELLIS_LOCAL_RECOVERY === '1' ? await createRecoveryAuthority({ root: path.join(directory, 'recovery') }) : null; // NEW: disabled by default during local qualification.
const server = createExchangeHttpServer({ broker, catalog, recovery, trustLoopbackProxy: process.env.TRELLIS_BROKER_TRUST_LOOPBACK_PROXY === '1' }); // CHANGE
server.listen(Number(process.env.TRELLIS_BROKER_PORT || 8787), '127.0.0.1'); // NEW
let stopping = false; // NEW
let cleaning; // NEW: an idle mailbox must also release expired ciphertext.
const cleanup = setInterval(() => {
    cleaning ||= catalog.sweep().catch(() => console.error('Community storage cleanup failed.')).finally(() => { cleaning = null; });
}, 3600000);
cleanup.unref();
async function stop() { if (stopping) return; stopping = true; clearInterval(cleanup); await new Promise(resolve => server.close(resolve)); await cleaning; await catalog.drain(); await recovery?.stop(); await broker.stop(); } // CHANGE
process.on('SIGTERM', () => { void stop(); }); process.on('SIGINT', () => { void stop(); }); // NEW
