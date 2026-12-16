// Run in drawio-desktop after preparing .cache as described in maps/SOURCES.md.
const fs=require('node:fs'), zlib=require('node:zlib');
require('../drawio/src/main/webapp/js/trellis-localities.js');
const read=name=>JSON.parse(fs.readFileSync('.cache/'+name+'.json','utf8')).features;
const rows=[];
function add({geometry},country,region) {
    const parts=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
    const polygons=parts.map(rings=>rings.map(ring=>{
        const out=[];
        for(const [lng,lat] of ring) {
            const x=Math.round(lng*10000),y=Math.round(lat*10000);
            if(x!==out.at(-2)||y!==out.at(-1)) out.push(x,y);
        }
        return out;
    }));
    rows.push({country,region,polygons,places:[]});
}
const countries=read('countries'),names=new Map(countries.map(({properties:p})=>[p.ADM0_A3,p.ADMIN]));
for (const f of read('regions')) {
    const p=f.properties;
    add(f,{id:p.adm0_a3,name:names.get(p.adm0_a3)||p.admin},{id:p.adm1_code,name:p.name_en||p.name||'Unnamed region'});
}
// Country-only polygons cover places without first-order boundaries.
for (const f of countries) add(f,{id:f.properties.ADM0_A3,name:f.properties.ADMIN});
const find=globalThis.TrellisLocalities.index(rows);
let total=0;
for (const line of fs.readFileSync('.cache/places/cities1000.txt','utf8').split('\n')) {
    const [id,name,,,lat,lng,,code]=line.split('\t');
    if (!id || ['PPLX','PPLH','PPLQ','PPLW'].includes(code)) continue;
    const area=find(+lng,+lat);
    if (area) {area.places.push([+id,name,+lng,+lat]);total++;}
}
if(total<90000 || rows.length<4500) throw Error('Incomplete locality data');
fs.writeFileSync('drawio/src/main/webapp/maps/localities.json.gz',zlib.gzipSync(JSON.stringify(rows),{level:9}));
console.log(rows.length,'areas and',total,'localities');
