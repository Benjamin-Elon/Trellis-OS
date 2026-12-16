/** Run with Electron. Arguments are a transparent PNG and one crop slug per row. */
const {app, BrowserWindow} = require('electron');
const fs = require('node:fs'), path = require('node:path');
const web = path.resolve(__dirname, '../drawio/src/main/webapp');
const [input, ...crops] = process.argv.slice(2);
app.whenReady().then(async () => {
    if (!crops.length || crops.some(c => !/^[a-z-]+$/.test(c))) throw Error('Supply crop slugs');
    const win = new BrowserWindow({ show:false });
    await win.loadURL('about:blank');
    const data = 'data:image/png;base64,' + fs.readFileSync(input).toString('base64');
    const images = await win.webContents.executeJavaScript(fs.readFileSync(path.join(web,'js/trellis-crop-sheet.js'),'utf8') +
        '\nTrellisCropSheet.split(' + JSON.stringify(data) + ',' + crops.length + ',4)');
    fs.mkdirSync(path.join(web,'img/crops'), {recursive:true});
    images.forEach((src, i) => {
        const role = ['seedling','growing','harvest','thumbnail'][i%4];
        const name = crops[Math.floor(i / 4)];
        if (name !== 'skip') fs.writeFileSync(path.join(web,'img/crops',name+'-'+role+'.webp'), Buffer.from(src.split(',')[1], 'base64'));
    });
    app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
