// Run with Electron. Optional JSON maps illustration IDs to generated PNGs.
const {app, BrowserWindow} = require('electron');
const path = require('node:path'), fs = require('node:fs');
const out = path.resolve(__dirname, '../drawio/src/main/webapp/img/equipment');
const decode = data => Buffer.from(data.split(',')[1], 'base64');
app.whenReady().then(async () => {
    const win = new BrowserWindow({show:false});
    await win.loadURL('about:blank');
    const run = (fn, ...args) => win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')');
    fs.mkdirSync(out,{recursive:true});
    if (process.argv[2]) {
        const inputs = JSON.parse(fs.readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/,''));
        for (const [id,file] of Object.entries(inputs)) {
            if (!/^[a-z0-9_]+$/.test(id)) throw Error(id);
            const result = await run(async src => {
                const image = new Image(); image.src=src; await image.decode();
                const canvas = document.createElement('canvas'); canvas.width=canvas.height=128;
                const ctx = canvas.getContext('2d'); ctx.imageSmoothingQuality='high';
                const scale = 128/Math.max(image.width,image.height);
                ctx.drawImage(image,(128-image.width*scale)/2,(128-image.height*scale)/2,image.width*scale,image.height*scale);
                return canvas.toDataURL('image/webp',0.91);
            }, 'data:image/png;base64,'+fs.readFileSync(file).toString('base64'));
            fs.writeFileSync(path.join(out,id+'.webp'),decode(result));
        }
    }
    const data = fs.readdirSync(out).filter(f=>f.endsWith('.webp')).map(f=>
        [f.slice(0,-5),'data:image/webp;base64,'+fs.readFileSync(path.join(out,f)).toString('base64')]);
    const sheet = await run(async rows => {
        const c=document.createElement('canvas'); c.width=1050; c.height=Math.ceil(rows.length/5)*106;
        const ctx=c.getContext('2d'); ctx.font='13px sans-serif';
        for(const [i,[id,src]] of rows.entries()) {
            const img=new Image(); img.src=src; await img.decode();
            if(img.width!==128||img.height!==128) throw Error(id);
            const x=i%5*210,y=Math.floor(i/5)*106;
            ctx.fillStyle='#eff5ed'; ctx.fillRect(x,y,210,106);
            ctx.fillStyle='#213730'; ctx.fillRect(x+96,y,114,82);
            ctx.drawImage(img,x+6,y+1,80,80);
            ctx.drawImage(img,x+99,y+9,64,64);
            ctx.drawImage(img,x+170,y+12,28,28);
            ctx.drawImage(img,x+174,y+50,20,20);
            ctx.fillText(id.replaceAll('_',' '),x+7,y+98,195);
        }
        return c.toDataURL();
    },data);
    fs.writeFileSync(path.resolve(__dirname,'../docs/equipment-art-reference.png'),decode(sheet));
    console.log(data.length+' illustrations');
    app.exit(0);
}).catch(err=>{console.error(err);app.exit(1)});
