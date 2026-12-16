const {app, BrowserWindow} = require('electron');
const path = require('node:path'), fs = require('node:fs');
const web = path.resolve(__dirname,'../drawio/src/main/webapp');
app.whenReady().then(async()=>{
    const win = new BrowserWindow({show:false});
    await win.loadURL('about:blank');
    const run = code => win.webContents.executeJavaScript(code);
    await run(fs.readFileSync(path.join(web,'js/trellis-crop-catalog.js'),'utf8'));
    await run('window.data={};void 0');
    const images = {};
    for(const name of await run('TrellisCropCatalog')) {
        images[name] = ['seedling','growing','harvest','thumbnail'].map(role =>
            'data:image/webp;base64,'+fs.readFileSync(path.join(web,'img/crops',name+'-'+role+'.webp')).toString('base64'));
        await run('window.data['+JSON.stringify(name)+']='+JSON.stringify(images[name])+';void 0');
    }
    const compact=process.argv.includes('--preview');
    const sheet=await run(`(async()=>{
        const canvas=document.createElement('canvas');
        const small=${compact}, columns=small?5:4, width=small?253:392, height=small?46:88;
        canvas.width=columns*width;canvas.height=Math.ceil(TrellisCropCatalog.length/columns)*height;
        const ctx=canvas.getContext('2d');ctx.font='13px sans-serif';
        for (const [index,name] of TrellisCropCatalog.entries()) {
            const x=index%columns*width, y=Math.floor(index/columns)*height;
            const dark=(index+Math.floor(index/columns)*(columns%2===0?1:0))%2;
            ctx.fillStyle=dark?'#253932':'#edf4e7';ctx.fillRect(x,y,width,height);
            ctx.fillStyle=dark?'white':'#253932';ctx.fillText(name,x+6,y+height/2+4,small?110:128);
            for(const [i,src] of data[name].entries()){
                const im=new Image();
                await new Promise((resolve,reject)=>{im.onload=resolve;im.onerror=()=>reject(Error(name+' '+i+' decode failed'));im.src=src;});
                if(im.width!==128||im.height!==128)throw Error(name);
                const size=small?[21,28,32,22][i]:59;
                ctx.drawImage(im,x+(small?118:136)+(small?33:63)*i,y+(height-size)/2,size,size);
            }
        }
        return canvas.toDataURL();
    })()`);
    if(compact) fs.mkdirSync(path.resolve(__dirname,'../.test-artifacts/crop-art'),{recursive:true});
    fs.writeFileSync(path.resolve(__dirname,compact?'../.test-artifacts/crop-art/catalogue.png':'../docs/crop-art-reference.png'),Buffer.from(sheet.split(',')[1],'base64'));
    app.exit(0);
}).catch(e=>{console.error(e.stack || e.message || String(e));app.exit(1)});
