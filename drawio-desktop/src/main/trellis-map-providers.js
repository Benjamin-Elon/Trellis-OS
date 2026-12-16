/** Native, provider-specific clients. Only accepted cover keys reach these functions. */ // NEW
import '../../drawio/src/main/webapp/maps/pmtiles.js';
const limit=4*1024*1024;
export async function request(fetchMap,url,signal,options={},timeout=20000) {
    return fetchMap(url,{redirect:'error',credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)]),
        ...options,headers:{'User-Agent':'Trellis Desktop regional maps',...options.headers}});
}
export async function bounded(response,maximum=limit) {
    const parts=[];let size=0;
    for await(const data of response.body) {
        size+=data.length;
        if(size>maximum) throw Error('Regional map response is too large.');
        parts.push(data);
    }
    return Buffer.concat(parts);
}

/** Use the supplied PMTiles reader for directory traversal and range requests, never fetch the whole planet. */
export async function vectorSource(signal,now=Date.now(),fetchMap=fetch) {
    for(let age=1;age<=5;age++) {
        const date=new Date(now-age*86400000).toISOString().slice(0,10).replaceAll('-','');
        const url='https://build.protomaps.com/'+date+'.pmtiles';
        const archive=new globalThis.TrellisPMTiles.PMTiles({
            getKey:()=>url,
            async getBytes(offset,length) {
                if(length>limit) throw Error('Oversized map range.');
                const result=await request(fetchMap,url,signal,{headers:{Range:'bytes='+offset+'-'+(offset+length-1)}});
                if(result.status!==206) {await result.body?.cancel();throw Error('Map range unavailable.');}
                const data=await bounded(result,length);
                return {data:Uint8Array.from(data).buffer};
            }
        });
        try {
            const header=await archive.getHeader();
            if(header.tileType!==1) continue;
            return {credit:'Protomaps · © OpenStreetMap contributors (ODbL)',max:Math.min(header.maxZoom,15),
                async tile(xyz){const tile=await archive.getZxy(...xyz);return tile?Buffer.from(tile.data):Buffer.alloc(0);}};
        } catch(error) {if(signal.aborted || age===5) throw error;}
    }
    throw Error('No compatible regional street map.');
}

/** Select a redistributable individual image covering the garden, with an attributable source. */
export async function aerialSource(point,signal,zoom=18,fetchMap=fetch) {
    // Query the containing tile. Providers do not need the garden's precise anchor. // NEW
    const n=2**zoom, x=Math.floor((point.lng+180)/360*n)%n;
    const y=Math.max(0,Math.min(n-1,Math.floor((1-Math.asinh(Math.tan(point.lat*Math.PI/180))/Math.PI)/2*n)));
    const lat=row=>Math.atan(Math.sinh(Math.PI*(1-2*row/n)))*180/Math.PI;
    const bbox=[x/n*360-180,lat(y+1),(x+1)/n*360-180,lat(y)];
    const result=await request(fetchMap,'https://api.imagery.hotosm.org/stac/search',signal,{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({collections:['openaerialmap'],limit:50,
            bbox})});
    if(!result.ok) throw Error('OpenAerialMap catalogue unavailable.');
    const items=JSON.parse((await bounded(result)).toString()).features;
    const image=items.filter(i=>/^[\w-]{1,96}$/.test(i.id) && ['cc-by-4.0','cc0-1.0','pddl-1.0'].includes(i.properties?.license?.toLowerCase()) &&
        (i.properties.license.toLowerCase()!=='cc-by-4.0' || i.properties.providers?.[0]?.name || i.properties.attribution))
        .sort((a,b)=>(a.properties.gsd??Infinity)-(b.properties.gsd??Infinity) || String(b.properties.datetime).localeCompare(String(a.properties.datetime)))[0];
    if(!image) return null;
    const props=image.properties;
    const credit=['OpenAerialMap',props.attribution || props.providers?.[0]?.name,props.license,image.id].filter(Boolean).join(' · ');
    return {id:'oam',credit,max:24,year:props.datetime?.slice(0,4),resolution:props.gsd,async tile(xyz) {
        const url='https://tiles.imagery.hotosm.org/raster/collections/openaerialmap/items/'+image.id+'/tiles/WebMercatorQuad/'+xyz.join('/')+'.png?assets=visual';
        const response=await request(fetchMap,url,signal);
        if ([204,404].includes(response.status)) return Buffer.alloc(0);
        if(!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw Error('Regional image unavailable.');
        const data=await bounded(response);
        if(data.length<24 || data.readUInt32BE(0)!==0x89504e47 || data.readUInt32BE(16)>1024 || data.readUInt32BE(20)>1024) throw Error('Invalid regional image.');
        return data;
    }};
}
