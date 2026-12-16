import {Worker} from 'node:worker_threads';
import {PNG} from 'pngjs';
import {naipEndpoint,imageOptions,worldCoverRoot} from './trellis-map-network.js';
import {aerialSource,bounded,request} from './trellis-map-providers.js';

const half=20037508.342789244;
const latitude=y=>Math.atan(Math.sinh(Math.PI*(1-2*y)))*180/Math.PI;
function bounds([z,x,y]) {
    const n=2**z;
    return [x/n*360-180,latitude((y+1)/n),(x+1)/n*360-180,latitude(y/n)];
}
export function naipEligible(xyz) {
    const [west,south,east,north]=bounds(xyz);
    return east>=-124.693 && west<=-66.838 && north>=24.434 && south<=49.472;
}
export function naipSource(fetchMap,signal) {
    return {id:'naip',credit:'USDA National Agriculture Imagery Program (NAIP)',resolution:'0.3–0.6 m',
        async tile([z,x,y]) {
            const size=2*half/2**z;
            const box=[x*size-half,half-(y+1)*size,(x+1)*size-half,half-y*size].map(v=>v.toFixed(4));
            const response=await request(fetchMap,naipEndpoint+'?bbox='+box.join(',')+imageOptions,signal);
            if([204,404].includes(response.status)) return Buffer.alloc(0);
            if(!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw Error('NAIP imagery unavailable');
            return bounded(response);
        }};
}

export function satelliteCells(xyz) {
    const [w,s,e,n]=bounds(xyz), cells=[];
    for(let west=Math.floor(w);west<e;west++) for(let south=Math.floor(s);south<n;south++) {
        const lat=(south<0?'S':'N')+String(Math.abs(south)).padStart(2,'0');
        const lon=(west<0?'W':'E')+String(Math.abs(west)).padStart(3,'0');
        cells.push({west,south,key:lat+'/ESA_WorldCover_10m_2021_v200_'+lat+lon+'_S2RGBNIR.tif'});
    }
    return cells;
}
async function readBlock(fetchMap,signal,key,offset,length) {
    if(!Number.isSafeInteger(offset) || offset<0 || !Number.isSafeInteger(length) || length<=0 ||
        length>9*1024*1024 || offset+length>2**32) throw Error('Invalid satellite block');
    const result=new Uint8Array(length);
    for(let pos=0;pos<length;) {
        const size=Math.min(4194304,length-pos), start=offset+pos, end=start+size-1;
        const response=await request(fetchMap,worldCoverRoot+key,signal,{headers:{Range:'bytes='+start+'-'+end}},60000);
        if(offset===0 && response.status===404) {
            await response.body?.cancel();
            return null;
        }
        const range=response.headers.get('content-range')||'';
        if(response.status!==206 || !range.startsWith('bytes '+start+'-'+end+'/') || !(Number(range.split('/')[1])>end)) {
            await response.body?.cancel();
            throw Error('Invalid satellite range response');
        }
        const bytes=await bounded(response,size);
        if(bytes.length!==size) throw Error('Short satellite block');
        result.set(bytes,pos);
        pos+=size;
    }
    return result.buffer;
}

// The manager runs one job at a time per project. Only serve ranges for its current XYZ.
export function satelliteSource(fetchMap,signal) {
    let worker,current;
    function close() {
        if(worker) void worker.terminate();
        worker=null;
        current?.reject(Error('Satellite task stopped'));
        current=null;
        signal.removeEventListener('abort',close);
    }
    function start() {
        const child=worker=new Worker(new URL('./trellis-satellite-worker.js',import.meta.url),{
            execArgv:[],resourceLimits:{maxOldGenerationSizeMb:192}});
        signal.addEventListener('abort',close,{once:true});
        child.on('error',error=>{if(child===worker){current?.reject(error);close();}});
        child.on('exit',()=>{if(child===worker) close();});
        child.on('message',async msg=>{
            if(child!==worker || !current) return;
            if(!msg.id) {
                if(msg.error) current.reject(Error(msg.error));
                else current.resolve(Buffer.from(msg.bytes));
                current=null;
                return;
            }
            try {
                if(!current.keys.has(msg.key)) throw Error('Unexpected satellite cell');
                const data=await readBlock(fetchMap,signal,msg.key,msg.offset,msg.length);
                child.postMessage({id:msg.id,data},data?[data]:[]);
            } catch(error) {
                if(worker===child) child.postMessage({id:msg.id,error:error.message});
            }
        });
    }
    return {id:'sentinel',year:2021,resolution:10,close,
        credit:'Sentinel-2 · © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium · Reprojected and color adjusted by Trellis · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/',
        async tile(xyz) {
            signal.throwIfAborted();
            if(current || xyz[0]<11 || xyz[0]>14) throw Error('Invalid satellite task');
            if(!worker) start();
            const cells=satelliteCells(xyz);
            return new Promise((resolve,reject)=>{
                current={resolve,reject,keys:new Set(cells.map(c=>c.key))};
                worker.postMessage({xyz,cells});
            });
        }};
}

export function decodeTile(bytes) {
    if(!bytes?.length) return null;
    if(bytes.length<33 || bytes.readUInt32BE(16)!==256 || bytes.readUInt32BE(20)!==256)
        throw Error('Invalid raster dimensions');
    const image=PNG.sync.read(bytes);
    let visible=false,partial=false;
    for(let i=3;i<image.data.length;i+=4) {
        if(image.data[i]) visible=true;
        if(image.data[i]<255) partial=true;
    }
    return visible?{bytes,image,partial}:null;
}
function fill(front,back) {
    if(!front) return back;
    const pixels=front.image.data, bg=back.image.data;
    for(let i=0;i<pixels.length;i+=4) {
        const a=pixels[i+3]/255,b=bg[i+3]/255*(1-a);
        if(!b) continue;
        for(let j=i;j<i+3;j++) pixels[j]=Math.round((pixels[j]*a+bg[j]*b)/(a+b));
        pixels[i+3]=Math.round((a+b)*255);
    }
    return decodeTile(PNG.sync.write(front.image));
}

// Keep licensing and availability separate from transport failures. Avoid repeating a
// failed catalogue lookup for every zoom, and bound retries for an unavailable host.
export function imagerySession(fetchMap,signal) {
    const naip=naipSource(fetchMap,signal), satellite=satelliteSource(fetchMap,signal);
    const catalogs=new Map(), failures=new Map();
    async function resolve({garden,xyz,zoom},isSatellite=false) {
        const providers=[], errors=[];
        let result=null;
        async function add(source) {
            if(!source || (result && !result.partial)) return;
            const {id,year,resolution,credit}=source;
            if(failures.get(id)>=5) {errors.push(id);return;}
            try {
                const decoded=decodeTile(await source.tile(xyz));
                if(decoded) {
                    result=fill(result,decoded);
                    providers.push({id,year,resolution,credit});
                }
            } catch(error) {
                signal.throwIfAborted();
                if(error.revoked || error.changed) throw error;
                failures.set(id,(failures.get(id)||0)+1);
                errors.push(id);
            }
        }
        if(isSatellite) await add(satellite);
        else {
            if(naipEligible(xyz)) await add(naip);
            if(!result || result.partial) {
                if(!catalogs.has(garden)) catalogs.set(garden,aerialSource(garden.a,signal,zoom,fetchMap));
                try {await add(await catalogs.get(garden));}
                catch(error) {
                    signal.throwIfAborted();
                    if(error.revoked || error.changed) throw error;
                    errors.push('oam');
                }
            }
        }
        return {bytes:result?.bytes,partial:!!result?.partial,providers,errors};
    }
    return {resolve,close:satellite.close};
}
