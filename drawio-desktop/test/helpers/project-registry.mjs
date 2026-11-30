/** Read exact persisted registration payloads for transport fixtures, including deliberately invalid legacy records. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
export async function readRegistrations(filename) { // NEW
    const index = JSON.parse(await fs.readFile(filename, 'utf8')); // NEW
    if (Array.isArray(index)) return index; // NEW
    return Promise.all(index.entries.map(async entry => JSON.parse(await fs.readFile(path.join(path.dirname(filename), 'project-registrations', entry.registrationRef), 'utf8')).registration)); // NEW
} // NEW
