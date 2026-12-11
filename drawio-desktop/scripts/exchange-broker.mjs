#!/usr/bin/env node
/** Run behind an HTTPS reverse proxy, as a separate unprivileged user with a private broker data directory. */ // NEW
import path from 'node:path'; // NEW
import { createExchangeBroker, createExchangeHttpServer } from '../src/main/trellis-exchange-broker.js'; // NEW
import { createPublicCatalog } from '../src/main/trellis-public-catalog.js'; // NEW
import { createPublicProofVerifier } from '../src/main/trellis-public-proof.js'; // NEW
const directory = process.env.TRELLIS_BROKER_DATA; // NEW
if (!directory || !path.isAbsolute(directory)) throw Error('Set TRELLIS_BROKER_DATA to a dedicated absolute directory.'); // NEW
const broker = await createExchangeBroker({ root: directory }); // NEW
const catalog = createPublicCatalog({ root: path.join(directory, 'catalog'), authorizePublication: createPublicProofVerifier({ directory: path.join(directory, 'verification') }) }); // NEW
const server = createExchangeHttpServer({ broker, catalog, trustLoopbackProxy: process.env.TRELLIS_BROKER_TRUST_LOOPBACK_PROXY === '1' }); // CHANGE
server.listen(Number(process.env.TRELLIS_BROKER_PORT || 8787), '127.0.0.1'); // NEW
let stopping = false; // NEW
async function stop() { if (stopping) return; stopping = true; await new Promise(resolve => server.close(resolve)); await broker.stop(); } // NEW
process.on('SIGTERM', () => { void stop(); }); process.on('SIGINT', () => { void stop(); }); // NEW
