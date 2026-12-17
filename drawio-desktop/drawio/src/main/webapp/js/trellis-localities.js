// Shared by the offline index builder and the map. Only displayed coordinates enter this lookup.
(function(root) {
    'use strict';
    const unit=10000, rad=Math.PI/180;
    function contains(ring,x,y) {
        let inside=false;
        for (let i=0,j=ring.length-2;i<ring.length;j=i,i+=2) {
            const a=ring[i+1], b=ring[j+1];
            if ((a>y)!==(b>y) && x<ring[i]+(y-a)*(ring[j]-ring[i])/(b-a)) inside=!inside;
        }
        return inside;
    }
    // Bucket polygon parts separately, especially for islands and the date line.
    function index(rows) {
        const grid=new Map(), bucket=n=>Math.floor(n/(2*unit));
        for (const row of rows) for (const rings of row.polygons) {
            const outer=rings[0];
            let w=Infinity,e=-Infinity,s=Infinity,n=-Infinity;
            for (let i=0;i<outer.length;i+=2) {
                w=Math.min(w,outer[i]);e=Math.max(e,outer[i]);
                s=Math.min(s,outer[i+1]);n=Math.max(n,outer[i+1]);
            }
            const part={w,e,s,n,rings,row};
            for(let x=bucket(w);x<=bucket(e);x++) for(let y=bucket(s);y<=bucket(n);y++) {
                const k=x*100+y;
                if (!grid.has(k)) grid.set(k,[]);
                grid.get(k).push(part);
            }
        }
        return (lng,lat)=>{
            const x=lng*unit,y=lat*unit;
            for (const p of grid.get(bucket(x)*100+bucket(y))||[]) {
                if (x<p.w||x>p.e||y<p.s||y>p.n||!contains(p.rings[0],x,y)) continue;
                if (!p.rings.some((r,i)=>i && contains(r,x,y))) return p.row;
            }
        };
    }
    function resolver(rows) {
        const find=index(rows), countries=new Map(), regions=new Map();
        for (const row of rows) {
            if (row.region) regions.set(row.region.id,row);
            else countries.set(row.country.id,row);
        }
        function locate(lng,lat) {
            const area=find(lng,lat);
            if (!area) return {};
            let nearest,distance=Infinity;
            for (const [id,name,x,y] of area.places) {
                const d=Math.sin((y-lat)*rad/2)**2+Math.cos(lat*rad)*Math.cos(y*rad)*Math.sin((x-lng)*rad/2)**2;
                if (d<distance) {distance=d;nearest={id,name};}
            }
            return {country:area.country,region:area.region,city:nearest};
        }
        // Decode only the selected outline. Include every island, but holes
        // cannot extend the visible bounds of their containing polygon.
        locate.boundary=(kind,id)=>{
            const row=(kind==='country'?countries:regions).get(id);
            const points=[];
            for (const [ring] of row?.polygons || []) {
                for (let i=0;i<ring.length;i+=2) points.push([ring[i]/unit,ring[i+1]/unit]);
            }
            return points;
        };
        return locate;
    }
    let pending;
    function load() {
        if (!pending) pending=new Promise((resolve,reject)=>{
            const request=new XMLHttpRequest();
            request.open('GET',new URL('maps/localities.json.gz',document.baseURI));
            request.responseType='blob';
            request.onerror=request.onabort=()=>reject(Error('Offline place index unavailable'));
            request.onload=async()=>{
                try {
                    const stream=request.response.stream().pipeThrough(new DecompressionStream('gzip'));
                    resolve(resolver(await new Response(stream).json()));
                } catch(error) {reject(error);}
            };
            request.send();
        }).catch(error=>{pending=null;throw error;});
        return pending;
    }
    root.TrellisLocalities={index,resolver,load};
})(typeof window==='undefined'?globalThis:window);
