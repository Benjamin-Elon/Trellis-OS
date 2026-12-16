/** Decode only requested WorldCover windows. All I/O goes through the main map session. */
import {parentPort,Worker} from 'node:worker_threads';
import {PNG} from 'pngjs';

// GeoTIFF's web-worker shim otherwise tries to bootstrap this native worker a second time.
globalThis.Worker=Worker;
const {GeoTIFF}=await import('geotiff');

const pending=new Map(), images=new Map(), blocks=new Map();
let sequence=0;
function range(key,offset,length) {
    return new Promise((resolve,reject)=>{
        const id=++sequence;
        pending.set(id,{resolve,reject});
        parentPort.postMessage({id,key,offset,length});
    });
}
async function open(key,west,south) {
    const header=await range(key,0,16384);
    if(!header) return null;
    const source={fetch:slices=>Promise.all(slices.map(({offset,length})=>{
        if(!Number.isSafeInteger(offset) || offset<0 || !Number.isSafeInteger(length) || length<0 || length>9*1024*1024)
            throw Error('Invalid satellite block');
        if(offset+length<=header.byteLength) return header.slice(offset,offset+length);
        // GeoTIFF requests compressed data even when it has the decoded block cached.
        const id=[key,offset,length].join(':');
        if(!blocks.has(id)) {
            if(blocks.size>=6) blocks.delete(blocks.keys().next().value);
            blocks.set(id,range(key,offset,length));
        }
        return blocks.get(id);
    }))};
    const tiff=await GeoTIFF.fromSource(source,{cache:true});
    const image=await tiff.getImage();
    const [x,y]=image.getOrigin(), [dx,dy]=image.getResolution();
    if(image.getWidth()!==12000 || image.getHeight()!==12000 || image.getSamplesPerPixel()!==4 ||
        image.getTileWidth()!==1024 || image.getTileHeight()!==1024 ||
        x!==west || y!==south+1 || Math.abs(dx-1/12000)>1e-9 || Math.abs(dy+1/12000)>1e-9)
        throw Error('Unexpected WorldCover grid');
    return image;
}

// Use the same reflectance stretch across scenes and tile edges. Zero is nodata.
const color=v=>Math.round(255*Math.pow(Math.min(1,v/3200),0.65));
async function render([z,x,y],cells) {
    const n=2**z;
    const lon=i=>(x+(i+.5)/256)/n*360-180;
    const lat=j=>Math.atan(Math.sinh(Math.PI*(1-2*(y+(j+.5)/256)/n)))*180/Math.PI;
    const dst=new PNG({width:256,height:256,fill:true});
    let visible=false;
    for(const {key,west,south} of cells) {
        if(!images.has(key)) {
            if(images.size>=4) images.delete(images.keys().next().value);
            images.set(key,await open(key,west,south));
        }
        const image=images.get(key);
        if(!image) continue;
        const cols=Array.from({length:256},(_,i)=>Math.floor((lon(i)-west)*12000));
        const rows=Array.from({length:256},(_,j)=>Math.floor((south+1-lat(j))*12000));
        const left=Math.max(0,cols[0]), top=Math.max(0,rows[0]);
        const right=Math.min(12000,cols[255]+1), bottom=Math.min(12000,rows[255]+1);
        if(left>=right || top>=bottom) continue;
        const rgb=await image.readRasters({window:[left,top,right,bottom],samples:[0,1,2],interleave:true});
        for(let j=0;j<256;j++) for(let i=0;i<256;i++) {
            if(cols[i]<left || cols[i]>=right || rows[j]<top || rows[j]>=bottom) continue;
            const k=3*((rows[j]-top)*(right-left)+cols[i]-left), out=4*(j*256+i);
            if(!(rgb[k] || rgb[k+1] || rgb[k+2])) continue;
            for(let band=0;band<3;band++) dst.data[out+band]=color(rgb[k+band]);
            dst.data[out+3]=255;
            visible=true;
        }
    }
    // Bound the decoded block cache even across many gardens in the same degree.
    if(++render.count>=6) {images.clear();render.count=0;}
    return visible?PNG.sync.write(dst):new Uint8Array();
}
render.count=0;
parentPort.on('message',async msg=>{
    if(msg.id) {
        const item=pending.get(msg.id);
        pending.delete(msg.id);
        if(msg.error) item.reject(Error(msg.error)); else item.resolve(msg.data);
        return;
    }
    try {parentPort.postMessage({bytes:await render(msg.xyz,msg.cells)});}
    catch(error) {images.clear();blocks.clear();parentPort.postMessage({error:error.message});}
});
