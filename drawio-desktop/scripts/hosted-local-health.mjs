/** Health proves process liveness only; qualification separately requires signed readiness and accepted saves. */ // NEW
import fs from 'node:fs/promises'; // NEW
if (process.argv[2] === 'broker') { // NEW
    const response = await fetch('http://127.0.0.1:8787/connect', { signal: AbortSignal.timeout(2000) }); if (!response.ok) throw Error('Broker is unavailable.'); // NEW
} else if (process.argv[2] === 'hosting') { // NEW
    const owner = JSON.parse(await fs.readFile('/var/lib/trellis-hosted-pilot/owner.lock', 'utf8')); if (!Number.isSafeInteger(owner.pid) || owner.pid < 1) throw Error('Invalid process owner.'); process.kill(owner.pid, 0); // NEW
} else throw Error('Unknown health check.'); // NEW
