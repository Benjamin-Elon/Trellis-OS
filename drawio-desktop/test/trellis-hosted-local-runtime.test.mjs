/** Prove the installed Linux image and data filesystem, not source mocks or an exited-zero shell. */ // NEW
import test from 'node:test'; // NEW
import assert from 'node:assert/strict'; // NEW
import fs from 'node:fs/promises'; // NEW
import os from 'node:os'; // NEW
import path from 'node:path'; // NEW
import { execFile, spawn } from 'node:child_process'; // NEW
import { promisify } from 'node:util'; // NEW
import { createRequire } from 'node:module'; // NEW
import { verifyPackage } from '../scripts/hosted-local-integrity.mjs'; // NEW
const external = { skip: process.env.TRELLIS_LOCAL_QUALIFICATION !== '1' }, execute = promisify(execFile), require = createRequire(import.meta.url); // NEW
test('installed Linux image is non-root, hash-verified and includes the sandbox and matching native daemon', external, async t => { // NEW
    assert.equal(process.platform, 'linux'); assert.equal(process.arch, 'x64'); assert.equal(process.getuid(), 10001); assert.equal(process.env.NODE_TLS_REJECT_UNAUTHORIZED, undefined); // NEW
    const manifest = await verifyPackage(process.cwd(), { allowInstalledFiles: true }), electron = require('electron'), sandbox = await fs.stat(path.join(path.dirname(electron), 'chrome-sandbox')); assert.equal(sandbox.uid, 0); assert.equal(sandbox.mode & 0o4777, 0o4755); // NEW
    const binary = path.resolve('vendor/syncthing/linux-x64/syncthing'), pinned = JSON.parse(await fs.readFile(path.join(path.dirname(binary), 'manifest.json'), 'utf8')), version = (await execute(binary, ['--version'])).stdout; assert.ok(version.includes('v' + pinned.version)); // NEW
    const Database = require('better-sqlite3'), database = new Database(':memory:'); try { assert.equal(database.prepare('select 1 as value').get().value, 1); } finally { database.close(); } // NEW
    t.diagnostic(JSON.stringify({ ...manifest, node: process.version, electron: require('electron/package.json').version, platform: process.platform, arch: process.arch, syncthing: version.trim(), sandbox: 'root-owned 4755; real renderer cases run separately' })); // NEW
}); // NEW
test('Linux-backed qualification storage supports flushed atomic replacement and hard links', external, async t => { // NEW
    assert.equal(os.tmpdir(), '/var/lib/trellis-qualification'); const root = await fs.mkdtemp(path.join(os.tmpdir(), 'atomic-')); t.after(() => fs.rm(root, { recursive: true, force: true })); // NEW
    const pending = path.join(root, 'pending'), accepted = path.join(root, 'accepted'), linked = path.join(root, 'linked'), handle = await fs.open(pending, 'wx', 0o600); try { await handle.writeFile('accepted bytes'); await handle.sync(); } finally { await handle.close(); } // NEW
    await fs.rename(pending, accepted); await fs.link(accepted, linked); assert.equal(await fs.readFile(linked, 'utf8'), 'accepted bytes'); assert.equal((await fs.stat(accepted)).ino, (await fs.stat(linked)).ino); // NEW
}); // NEW
test('container SIGTERM waits for the service flush before removing its private display', { ...external, timeout: 45000 }, async t => { // NEW
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'supervisor-')), marker = path.join(root, 'flushed'); let ended = false, servicePid; // NEW
    const program = 'process.on("SIGTERM",()=>setTimeout(()=>{require("node:fs").writeFileSync(process.argv[1],"flushed",{flush:true});process.exit(0)},250));console.log(JSON.stringify({pid:process.pid,display:process.env.DISPLAY}));setInterval(()=>{},1000)'; // NEW
    const child = spawn(process.execPath, ['scripts/hosted-container.mjs', '-e', program, marker], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); let diagnostic = ''; child.stderr.on('data', chunk => { diagnostic += chunk; }); // NEW
    const done = new Promise(resolve => child.once('close', (code, signal) => { ended = true; resolve({ code, signal }); })); // NEW
    t.after(async () => { if (!ended) { for (const pid of [servicePid, child.pid].filter(Number.isSafeInteger)) { try { process.kill(-pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } } await done; } assert.equal(path.dirname(root), path.resolve(os.tmpdir())); await fs.rm(root, { recursive: true, force: true }); }); // NEW
    const ready = await new Promise((resolve, reject) => { let text = ''; const timer = setTimeout(() => reject(Error('Owned service did not become ready: ' + diagnostic)), 20000); child.stdout.on('data', chunk => { text += chunk; if (text.includes('\n')) { clearTimeout(timer); try { const value = JSON.parse(text.trim()); servicePid = value.pid; resolve(value); } catch (error) { reject(error); } } }); child.once('error', error => { clearTimeout(timer); reject(error); }); child.once('close', () => { clearTimeout(timer); reject(Error('Supervisor exited before its service: ' + diagnostic)); }); }); // NEW
    assert.match(ready.display, /^:\d+$/); const socket = '/tmp/.X11-unix/X' + ready.display.slice(1); assert.ok((await fs.stat(socket)).isSocket()); child.kill('SIGTERM'); const result = await done; assert.equal(result.code, 0, diagnostic); assert.equal(result.signal, null); assert.equal(await fs.readFile(marker, 'utf8'), 'flushed'); await assert.rejects(fs.stat(socket), { code: 'ENOENT' }); // NEW
}); // NEW
