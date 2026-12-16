/** Bundle the exact shared desktop protocols, without network-hosted scripts. // NEW */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite'; // NEW
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await fs.mkdir(path.join(root, 'www', 'shared'), { recursive: true });
await fs.copyFile(path.join(root, '..', 'drawio/src/main/webapp/styles/trellis-license.css'), path.join(root, 'www/shared/trellis-license.css'));
for (const name of ['trellis-content-policy.js', 'trellis-ui-messages.js', 'trellis-permission-core.js', 'trellis-observation-photos.js', 'trellis-field-protocol.js', 'trellis-identity-protocol.js', 'trellis-exchange-protocol.js', 'trellis-sync-contract.js', 'trellis-authority-rules.js', 'trellis-field-delivery.js', 'trellis-mobile-community.js', 'trellis-personal-license.js', 'trellis-personal-profile.js', 'trellis-narration-catalog.js']) { // CHANGE: desktop and phone use the same presentation-only error wording.
    await fs.copyFile(path.join(root, '..', 'drawio', 'src', 'main', 'webapp', 'js', name), path.join(root, 'www', 'shared', name));
}
// Bundle only public city geography for offline identity setup, using the same source as desktop. // NEW
const database = new DatabaseSync(path.join(root, '..', 'trellis_database', 'Trellis_database.sqlite'), { readOnly: true });
try {
    const cities = database.prepare('SELECT city_id, city_name, country_name, region_name, latitude, longitude FROM Cities ORDER BY city_name, city_id').all().filter(city => Number.isFinite(city.latitude) && Math.abs(city.latitude) <= 90 && Number.isFinite(city.longitude) && Math.abs(city.longitude) <= 180).map(city => ({ cityId: String(city.city_id), name: city.city_name, country: city.country_name || '', region: city.region_name || '', latitude: city.latitude, longitude: city.longitude }));
    if (!cities.length) throw Error('Phone identity creation requires the desktop city catalog.');
    await fs.writeFile(path.join(root, 'www', 'cities.json'), JSON.stringify(cities));
} finally { database.close(); }
await import('../../scripts/prepare-terms.mjs');
await fs.copyFile(path.join(root, '..', 'drawio', 'src', 'main', 'webapp', 'audio', 'narration', 'clip-0001.mp3'), path.join(root, 'www', 'oath.mp3')); // NEW
