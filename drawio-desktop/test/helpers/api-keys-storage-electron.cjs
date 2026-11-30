// NEW: Isolated real OS encryption check; never loads the user's profile or credentials.
const { app, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const [mode, root, syntheticVault] = process.argv.slice(2); // CHANGE: the parent provides the same disposable vault to both processes.
app.setPath('userData', path.join(root, 'electron-profile'));
app.whenReady().then(async () => {
    if (!safeStorage.isEncryptionAvailable() || process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') throw new Error('OS encryption unavailable.');
    const { createApiKeyStore } = await import(pathToFileURL(path.resolve(__dirname, '../../src/main/trellis-api-key-store.js')).href);
    await import(pathToFileURL(path.resolve(__dirname, '../../drawio/src/main/webapp/js/trellis-identity-protocol.js')).href); // NEW
    const protocol = globalThis.TrellisIdentityProtocol, vaultKey = Buffer.from(syntheticVault, 'base64'); // NEW
    const store = createApiKeyStore({ root, // CHANGE: exercise the production vault primitives with actual OS protection.
        protect: async (text, context) => safeStorage.encryptString(JSON.stringify(await protocol.seal(text, vaultKey, context))).toString('base64'), // NEW
        unprotect: async (text, context) => protocol.open(JSON.parse(safeStorage.decryptString(Buffer.from(text, 'base64'))), vaultKey, context) // NEW
    }); // CHANGE
    if (mode === 'write') await store.save('synthetic-profile', 'openai', 'synthetic-electron-api-key');
    if (await store.read('synthetic-profile', 'openai') !== 'synthetic-electron-api-key') throw new Error('Round trip failed.');
    const disk = await fs.readFile(path.join(root, 'synthetic-profile/api-keys/openai.json'), 'utf8');
    if (disk.includes('synthetic-electron-api-key')) throw new Error('Plaintext found on disk.');
    const envelope = JSON.parse(disk), inner = safeStorage.decryptString(Buffer.from(envelope.encrypted, 'base64')); // NEW
    if (envelope.schema !== 2 || inner.includes('synthetic-electron-api-key') || !JSON.parse(inner).data) throw new Error('Vault encryption missing.'); // NEW
    vaultKey.fill(0); // NEW
    console.log('OS encrypted profile key verified: ' + mode);
    app.exit(0);
}).catch(() => { console.error('OS encrypted profile key check failed.'); app.exit(1); });
