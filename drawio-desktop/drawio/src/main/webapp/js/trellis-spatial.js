// NEW: Shared physical scale and pure geographic operations for the desktop editor.
(function (root) {
    'use strict';
    const metresPerUnit = 0.01, circumference = 2 * Math.PI * 6378137;
    const radians = Math.PI / 180, wrap = x => ((x + 180) % 360 + 360) % 360 - 180;
    const ground = lat => circumference * Math.cos(lat * radians);
    const zoom = (lat, scale) => Math.log2(ground(lat) * scale / (512 * metresPerUnit));
    const scale = (lat, z) => 512 * 2 ** z * metresPerUnit / ground(lat);
    const key = 'trellis_geographic_anchor';
    const attribute = (cell, name) => cell?.getAttribute?.(name) ?? cell?.value?.getAttribute?.(name);
    const gardenFrom = (c, read) => read(c, 'garden_module') === '1' || read(c, 'trellis_garden_module') === '1' || read(c, 'module_type') === 'garden';
    const garden = cell => gardenFrom(cell, attribute);
    const bedFrom = (c, read) => ['garden_bed', 'gardenBed', 'is_garden_bed'].some(name => read(c, name) === '1');
    const bed = cell => bedFrom(cell, attribute);

    // Geometry and navigation only. Authorization uses the permission snapshot.
    function gardenAncestor(model, cell, matches = garden) {
        const seen = new Set();
        while (cell && !seen.has(cell)) {
            seen.add(cell);
            if (matches(cell)) return cell;
            cell = model?.getParent ? model.getParent(cell) : cell.parent;
        }
        return null;
    }
    // Folding swaps the display rectangle with the expanded footprint. Never mutate either on read.
    function gardenBounds(cell, geometry=cell?.geometry) {
        return cell?.collapsed && geometry?.alternateBounds || geometry;
    }

    /** Anchor the centre of the garden. Bearing is clockwise from geographic north. */
    function anchor(input) {
        try {
            const a = typeof input === 'string' ? JSON.parse(input) : input;
            if (a?.v !== 1 || ![a.lat,a.lng,a.bearing].every(Number.isFinite) ||
                Math.abs(a.lat) > 85.05112878 || Math.abs(a.lng) > 180) return null;
            return { v:1, lat:a.lat, lng:a.lng, bearing:wrap(a.bearing) };
        } catch { return null; }
    }

    /** Rotate a local offset into the tangent plane, using the same Mercator scale as MapLibre. */
    function forward(a, x, y) {
        const b = a.bearing * radians, k = metresPerUnit * 2 * Math.PI / ground(a.lat);
        const north = Math.asinh(Math.tan(a.lat * radians)) - k * (x * Math.sin(b) + y * Math.cos(b));
        return [wrap(a.lng + k * (x * Math.cos(b) - y * Math.sin(b)) / radians), Math.atan(Math.sinh(north)) / radians];
    }
    function inverse(a, lng, lat) {
        const b = a.bearing * radians, k = ground(a.lat) / (metresPerUnit * 2 * Math.PI);
        const x = wrap(lng - a.lng) * radians * k;
        const y = (Math.asinh(Math.tan(a.lat * radians)) - Math.asinh(Math.tan(lat * radians))) * k;
        return [x * Math.cos(b) + y * Math.sin(b), y * Math.cos(b) - x * Math.sin(b)];
    }

    /** Only enumerate roots of the open project. Filter before reading positions or computing bounds. */
    function entries(ui, allowed) {
        const model = ui.editor.graph.getModel(), result = [];
        for (const page of new Set([ui.currentPage, ...(ui.pages || [])])) {
            if (page !== ui.currentPage) ui.updatePageRoot?.(page);
            const visit = cell => {
                if (!cell) return;
                if (!garden(cell)) { (cell.children || []).forEach(visit); return; }
                if (!allowed(cell) || !cell.geometry) return;
                const label = attribute(cell,'garden_name') || attribute(cell,'label') || attribute(cell,'name') || 'Garden ' + cell.id;
                result.push({ cell, page, name:String(label).replace(/<[^>]*>/g,''), a:anchor(attribute(cell,key)) });
            };
            visit(page === ui.currentPage ? model.getRoot() : page.root);
        }
        return result;
    }
    /** Account for the full footprint even when a garden is offscreen or straddles the date line. */
    function corners(item) {
        const { width, height } = gardenBounds(item.cell);
        return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y]) => forward(item.a,x*width/2,y*height/2));
    }
    function extent(points) {
        if (!points.length) return null;
        const xs = points.map(p => wrap(p[0])).sort((a,b) => a-b);
        let gap = -1, start = xs[0];
        xs.forEach((x,i) => {
            const next = xs[i+1] ?? xs[0]+360;
            if (next-x > gap) { start = wrap(next); gap = next-x; }
        });
        // Detailed coastlines can exceed the engine's argument limit.
        let south=Infinity,north=-Infinity;
        for (const [,lat] of points) {south=Math.min(south,lat);north=Math.max(north,lat);}
        return [[start,south], [start+360-gap,north]];
    }
    function collapse(previous, equivalent, occupancy) {
        return previous ? equivalent < .8 && occupancy < .85 : equivalent <= .7 && occupancy <= .75;
    }
    /** Only explicit owner choices can produce a public point. Never include the cell or local bounds. */
    function preview(a, visibility) {
        if (!a || !['approximate','exact'].includes(visibility)) return null;
        const round = x => visibility === 'exact' ? x : Math.round(x * 10) / 10;
        return {lat:round(a.lat), lng:round(a.lng), visibility};
    }
    /** XYZ cover with a 25 m minimum margin. Wrap columns, clip polar rows, pause oversized plans. */
    const radii = Object.freeze({
        streets:Object.freeze([0,1000,5000,10000,25000,50000]),
        aerial:Object.freeze([0,100,250,500,1000,2000])
    });
    function tiles(item,kind,metres=0) {
        const {width,height} = gardenBounds(item.cell);
        const radius = Math.hypot(width,height) * metresPerUnit / 2;
        const margin = Math.max(25, radius * 0.1);
        const z = Math.ceil(Math.log2(ground(item.a.lat) / (256 * .5)));
        const result = [];
        const max = kind==='streets' ? Math.min(15,z) : z;
        for (let level = kind==='aerial'?8:6; level <= max; level++) {
            const n = 2 ** level, unit = ground(item.a.lat)/n;
            const gardenPad = (radius+margin)/unit, pad = Math.max(gardenPad,metres/unit);
            const x = (item.a.lng + 180) / 360 * n;
            const y = (1 - Math.asinh(Math.tan(item.a.lat * radians)) / Math.PI) / 2 * n;
            for (let i = Math.floor(x-pad); i <= Math.floor(x+pad); i++) {
                for (let j = Math.max(0,Math.floor(y-pad)); j <= Math.min(n-1,Math.floor(y+pad)); j++) {
                    // Preserve the padded garden square and add tiles intersecting the requested circle.
                    const dx=Math.max(0,Math.abs(i+.5-x)-.5), dy=Math.max(0,Math.abs(j+.5-y)-.5);
                    if(Math.max(dx,dy)>gardenPad && Math.hypot(dx,dy)>pad) continue;
                    if (result.length >= 4096) throw Error('Large coverage area. Import a regional archive.');
                    result.push([level,(i%n+n)%n,j]);
                }
            }
        }
        return result;
    }
    function regional(item,prefs) {
        const result={};
        let count=0;
        for(const kind of Object.keys(radii)) {
            const metres=prefs[kind+'Radius']??0;
            if(!radii[kind].includes(metres)) throw Error('Unsupported map radius.');
            try { result[kind]=tiles(item,kind,metres); }
            catch(error) { if(prefs[kind]!==false) throw error; result[kind]=[]; }
            if(prefs[kind]!==false) count+=result[kind].length;
        }
        if(count>4096) throw Error('More than 4,096 tiles for one garden. Choose a smaller radius or import an archive.');
        return result;
    }
    /** Isolate oversized gardens so order never affects other gardens' permitted coverage. */ // NEW
    function coverage(items,onError) {
        const keys=new Set();
        for(const item of items) {
            if (!item.a) continue;
            try { for(const tile of tiles(item)) keys.add(tile.join('/')); }
            catch(error) { onError?.(error,item); }
        }
        return keys;
    }
    function overlaps(a,b) {
        if(a[0]>b[0]) return overlaps(b,a);
        const scale=2**(b[0]-a[0]);
        return a[1]===Math.floor(b[1]/scale) && a[2]===Math.floor(b[2]/scale);
    }
    root.TrellisSpatial = Object.freeze({metresPerUnit,unitsPerCm:0.01/metresPerUnit,wrap,zoom,scale,key,overlaps,
        garden,bed,gardenFrom,bedFrom,gardenAncestor,gardenBounds,anchor,forward,inverse,entries,corners,extent,collapse,preview,tiles,coverage,regional,radii});
})(typeof window === 'undefined' ? globalThis : window); // CHANGE: share conversions with Electron.
