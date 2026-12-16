// NEW: Native map storage. No renderer-supplied filesystem paths, SQL or network URLs.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const WEEK = 7 * 86400000, MAX = 4194304;
const sha = value => createHash('sha256').update(value).digest('hex');
const validTile = t => Array.isArray(t) && t.length === 3 && t.every(Number.isInteger) &&
    t[0] >= 0 && t[0] <= 24 && t.slice(1).every(i => i >= 0 && i < 2**t[0]);

/** Fail closed for malformed coordinates and prevent cache lookups outside the current identity and document. */
export function tileKey(tile) {
    if (!validTile(tile)) throw Error('Invalid XYZ coordinate.');
    return sha(tile.join('/')) + '.png';
}
async function available(dir, bytes) {
    const disk = await fs.statfs(dir);
    if (disk.bavail * disk.bsize < bytes + 256*1024*1024) throw Error('Downloads paused. Low disk space.');
}
async function atomic(target, fill) {
    const temp = target + '.' + randomUUID() + '.part';
    try { await fill(temp); await fs.rename(temp,target); }
    finally { await fs.rm(temp,{force:true}); }
}
function mb(file, tile) {
    // Inspect local vector and raster metadata without executing archive-defined application code.
    const Database = require('better-sqlite3');
    const db = new Database(file, {readonly:true,fileMustExist:true});
    try {
        db.pragma('trusted_schema = OFF');
        if (!tile) {
            const metadata = Object.fromEntries(db.prepare("SELECT name,value FROM metadata WHERE name IN ('format','maxzoom') LIMIT 2").all().map(r=>[r.name,r.value]));
            if (!['png','jpg','jpeg','webp','pbf','mvt'].includes(metadata.format)) throw Error('Unsupported MBTiles format.');
            return {maxZoom:Math.min(24,Math.max(0,Number(metadata.maxzoom)||19)), vector:['pbf','mvt'].includes(metadata.format)};
        }
        const [z,x,y] = tile;
        return db.prepare('SELECT tile_data FROM tiles WHERE zoom_level=? AND tile_column=? AND tile_row=? AND length(tile_data)<=? LIMIT 1')
            .get(z,x,2**z-1-y,MAX)?.tile_data || null;
    } finally { db.close(); }
}
async function importPack(dir, choose, current) {
    const picked = await choose();
    const [source] = picked?.filePaths || picked || [];
    if (!source || !current()) return;
    const ext = path.extname(source).toLowerCase();
    if (!['.mbtiles','.pmtiles'].includes(ext)) throw Error('Choose a PMTiles or MBTiles file.');
    const info = await fs.stat(source);
    if (!info.isFile()) throw Error('Choose a regular file.');
    await available(dir,info.size);
    const hash = createHash('sha256');
    for await (const buffer of createReadStream(source)) hash.update(buffer);
    const file = path.join(dir,hash.digest('hex') + ext);
    if (await fs.stat(file).catch(()=>null)) return;
    // NEW: archives with the same digest may share physical bytes inside one identity's cache.
    for(const folder of await fs.readdir(path.dirname(dir),{withFileTypes:true})) {
        if(!folder.isDirectory() || !/^[a-f0-9]{64}$/.test(folder.name) || folder.name===path.basename(dir)) continue;
        if(!current()) throw Error('Map session expired.');
        const existing=path.join(path.dirname(dir),folder.name,path.basename(file));
        if(await fs.link(existing,file).then(()=>true).catch(()=>false)) return;
    }
    await atomic(file,async temp => {
        await fs.copyFile(source,temp);
        if (ext === '.mbtiles') mb(temp);
        else {
            const header = await range(temp,0,127);
            if (header.subarray(0,7).toString() !== 'PMTiles' || header[7] !== 3 || ![1,2,3,4].includes(header[99]) || header[101]>24)
                throw Error('Choose a supported PMTiles v3 archive.');
        }
        if (!current()) throw Error('Project changed.');
    });
}
async function range(file,offset,length) {
    if (![offset,length].every(Number.isSafeInteger) || offset<0 || length<=0 || length>MAX) throw Error('Invalid archive range.');
    const handle = await fs.open(file,'r');
    try {
        const buf = Buffer.alloc(length);
        const {bytesRead} = await handle.read(buf,0,length,offset);
        return buf.subarray(0,bytesRead);
    } finally { await handle.close(); }
}
async function download(file,tile,current) {
    const saved = await fs.stat(file).catch(()=>null);
    if (saved && Date.now()-saved.mtimeMs < WEEK) return false;
    await available(path.dirname(file),MAX);
    if (!current()) return false;
    const response = await fetch('https://global.imagery.hotosm.org/'+tile.join('/')+'.png',
        {redirect:'error',signal:AbortSignal.timeout(15000),headers:{'User-Agent':'TrellisOS desktop map cache'}});
    if (response.status === 404 || response.status === 204) {
        await atomic(file, temp=>fs.writeFile(temp,'')); return true;
    }
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw Error('Imagery unavailable. Downloads paused.');
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size>MAX) throw Error('Unexpected imagery tile size.');
        chunks.push(chunk);
    }
    if (!current()) return false;
    const data = Buffer.concat(chunks);
    if (data.length < 24 || data.readUInt32BE(0)!==0x89504e47 || data.readUInt32BE(16)>1024 || data.readUInt32BE(20)>1024)
        throw Error('Invalid imagery tile.');
    await atomic(file,temp=>fs.writeFile(temp,data));
    return true;
}

/** The browser process supplies the authenticated scope. Access checks run again after asynchronous reads. */
export async function mapStorage({base,scope,current,choose,inventory},method,input={}) {
    if (!scope || !current()) throw Error('Open a saved project to use regional maps.');
    const dir = path.join(base,sha(scope));
    await fs.mkdir(dir,{recursive:true});
    const pack = /^[a-f0-9]{64}\.(pmtiles|mbtiles)$/.test(input.id) ? path.join(dir,input.id) : null;
    switch (method) {
        case 'import': await importPack(dir,choose,current); break;
        case 'list': {
            const packs = [];
            let bytes=0;
            for (const id of await fs.readdir(dir)) {
                if (!/^[a-f0-9]{64}\.(png|pbf|pmtiles|mbtiles)$/.test(id)) continue;
                const file=path.join(dir,id), info=inventory?.get(id)??await fs.stat(file);
                bytes += info.size;
                if (id.endsWith('.png') || id.endsWith('.pbf')) continue; // CHANGE
                const header=id.endsWith('.pmtiles') ? await range(file,99,3) : null;
                const meta=header ? {vector:header[0]===1,maxZoom:header[2]} : mb(file);
                packs.push({id,size:info.size,mtime:info.mtimeMs,...meta});
            }
            return {bytes,packs:packs.sort((a,b)=>b.mtime-a.mtime)};
        }
        case 'clear':
            for (const id of await fs.readdir(dir)) if (/^[a-f0-9]{64}\.(png|pbf|pmtiles|mbtiles)$/.test(id)) await fs.unlink(path.join(dir,id));
            break;
        case 'remove': // NEW: hashed project copy only. The user's source archive remains intact.
        if (!pack) throw Error('Unknown archive.');
        await fs.unlink(pack); break;
    case 'range':
            if (!pack?.endsWith('.pmtiles')) throw Error('Unknown archive.');
            return range(pack,input.offset,input.length);
        case 'tile': {
            const file = path.join(dir,tileKey(input.tile));
            if (pack?.endsWith('.mbtiles')) return mb(pack,input.tile);
            const data = await fs.readFile(file).catch(()=>null);
            return data?.length ? data : null;
        }
        case 'download': return download(path.join(dir,tileKey(input.tile)),input.tile,current);
        default: throw Error('Unsupported regional map operation.');
    }
    return true;
}
