// Use Chromium's own storage API, preserving unrelated localStorage settings.
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.setPath('userData', path.join(process.env.APPDATA, 'draw.io'));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'local-garden-cleanup-manifest.json'), 'utf8'));
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: details.resourceType === 'script' || !/^(file:|data:|blob:)/.test(details.url) })); // CHANGE: block application scripts while permitting the storage inspection.
  const window = new BrowserWindow({ show: false, webPreferences: { javascript: true, nodeIntegration: false, contextIsolation: true } }); // CHANGE
  window.webContents.on('console-message', (_event, level, message) => { if (level >= 2) console.error(message); }); // CHANGE: capture syntax or context failures.
  await window.loadFile(path.resolve(__dirname, '../drawio/src/main/webapp/index.html'));
  const result = await window.webContents.executeJavaScript(`(() => { try { // CHANGE: expose storage errors without printing stored credentials.
    const manifest = ${JSON.stringify(manifest)};
    const normalize = value => String(value).replace(/\\\\/g, '/').toLowerCase();
    const roots = manifest.targets.map(normalize), managed = manifest.managedPaths.map(normalize);
    const removed = [], before = new Map(Object.keys(localStorage).map(key => [key, localStorage.getItem(key)])); // CHANGE: verify unrelated storage values remain intact.
    const isDeleted = filename => typeof filename === 'string' && (managed.includes(normalize(filename)) || roots.some(root => normalize(filename) === root || normalize(filename).startsWith(root + '/')));
    if (${JSON.stringify(process.argv.includes('--clear'))}) {
      const recent = JSON.parse(localStorage.getItem('.recent') || '[]');
      if (!Array.isArray(recent)) throw new Error('Recent-file storage is malformed.');
      const retained = recent.filter(entry => !isDeleted(entry.id));
      if (retained.length !== recent.length) { localStorage.setItem('.recent', JSON.stringify(retained)); removed.push({ key: '.recent', count: recent.length - retained.length }); }
      for (const key of Object.keys(localStorage)) if (key.startsWith('trellis') && manifest.identifiers.some(id => key.includes(id))) { localStorage.removeItem(key); removed.push({ key, count: 1 }); } // CHANGE: remove only caches scoped to registered projects.
    }
    return { origin: location.origin, preservedStorageKeysUnchanged: [...before].filter(([key]) => !removed.some(item => item.key === key)).every(([key, value]) => localStorage.getItem(key) === value), keys: Object.keys(localStorage).map(key => ({ key, length: localStorage.getItem(key).length })), recent: JSON.parse(localStorage.getItem('.recent') || '[]').map(entry => ({ id: entry.id, mode: entry.mode })), removed }; // CHANGE
  } catch (error) { return { error: error.message, stack: error.stack }; } })()`); // CHANGE
  await session.defaultSession.flushStorageData();
  fs.writeFileSync(path.join(__dirname, 'garden-recents-result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ error: result.error, recentCount: result.recent?.length, removedKeys: result.removed?.length, preservedStorageKeysUnchanged: result.preservedStorageKeysUnchanged })); window.destroy(); app.quit(); // CHANGE: keep output concise and free of stored data.
}).catch(error => { console.error(error); app.exit(1); });
