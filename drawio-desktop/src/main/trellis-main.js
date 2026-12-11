/** Packaged Electron always loads its ASAR application; a private child mode selects the restricted worker. */ // NEW
if (process.argv.includes('--trellis-field-worker')) { // NEW
    if (typeof process.send !== 'function' || !process.env.TRELLIS_FIELD_WORKER_PROFILE) throw Error('Field processing requires an owned native child channel.'); // NEW
    await import('./trellis-field-worker-main.cjs'); // NEW
} else { // NEW
    await import('./electron.js'); // NEW
} // NEW
