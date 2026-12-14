// NEW: offline GIS asset build. Run from drawio-desktop with ffmpeg and the inputs in maps/SOURCES.md.
const fs = require('node:fs');
const { spawn, execFileSync } = require('node:child_process');
const { once } = require('node:events');
const dest = 'drawio/src/main/webapp/maps/';
const source = name => JSON.parse(fs.readFileSync('.cache/trellis-' + name + '.json', 'utf8')).features;

// Strip unused gazetteer attributes and reduce precision to the overview's actual scale.
function vectors() {
    const land = source('countries').map(({geometry, properties}) => ({
        type:'Feature', geometry, properties:{name:properties.NAME}
    }));
    const roads = source('roads').filter(f => f.properties.scalerank <= 7 && f.properties.featurecla === 'Road')
        .flatMap(({geometry:g}) => g.type === 'LineString' ? [g.coordinates] : g.coordinates);
    const data = {type:'FeatureCollection',features:land.concat({
        type:'Feature', properties:{}, geometry:{type:'MultiLineString',coordinates:roads}
    })};
    fs.writeFileSync(dest + 'world.json', JSON.stringify(data, (_, v) => typeof v === 'number' ? +v.toFixed(4) : v));
    console.log(land.length, roads.length, 'countries and major roads');
}

// Apply the inverse Mercator latitude at pixel centres. Pipe only one tile row to the encoder at a time.
async function raster() {
    const size = 512, side = 16384;
    const rgb = execFileSync('ffmpeg', ['-loglevel','error','-i','.cache/trellis-earth.jpg','-vf',
        'scale=16384:8192:flags=lanczos','-f','rawvideo','-pix_fmt','rgb24','-'], {maxBuffer:side*side*2});
    let total = 0;
    for (let z = 5; z >= 0; z--) {
        const count = 2 ** z, width = size * count;
        const dir = dest + 'earth/' + z;
        fs.mkdirSync(dir,{recursive:true});
        const encoder = spawn('ffmpeg',['-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s','512x512',
            '-i','-','-c:v','libwebp','-quality','73','-compression_level','3','-start_number','0','-f','image2',dir+'/%d.webp'],
            {stdio:['pipe','ignore','inherit']});
        const done = once(encoder,'exit');
        for (let y = 0; y < count; y++) {
            const row = Buffer.allocUnsafe(width * size * 3);
            for (let line = 0; line < size; line++) {
                const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y * size + line + 0.5) / width)));
                const src = Math.floor(side/2 * (0.5 - lat / Math.PI)) * side * 3;
                if (width === side) rgb.copy(row, line*width*3, src, src+width*3);
                else for (let i = 0; i < width; i++) {
                    const s = src + Math.floor((i+0.5)*side/width)*3, d = (line*width+i)*3;
                    row[d]=rgb[s]; row[d+1]=rgb[s+1]; row[d+2]=rgb[s+2];
                }
            }
            for (let x = 0; x < count; x++) {
                const tile = Buffer.allocUnsafe(size * size * 3);
                for (let line = 0; line < size; line++) {
                    const start = (line * width + x * size)*3;
                    row.copy(tile,line*size*3,start,start+size*3);
                }
                if (!encoder.stdin.write(tile)) await once(encoder.stdin,'drain');
            }
        }
        encoder.stdin.end();
        if ((await done)[0]) throw Error('WebP encoding failed');
        for (let i = 0; i < count**2; i++) total += fs.statSync(dir + '/' + i + '.webp').size;
        console.log('Finished zoom',z,'cumulative bytes',total);
    }
}
vectors();
raster().catch(error => { console.error(error); process.exitCode = 1; });
