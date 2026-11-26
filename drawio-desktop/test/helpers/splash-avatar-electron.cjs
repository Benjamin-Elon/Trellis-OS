/** Verify actual CSS, pointer capture, masks and preview/export pixels in an isolated hidden Electron window. */ // NEW
const assert = require('node:assert/strict'); // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { app, BrowserWindow } = require('electron'); // NEW
const project = path.resolve(__dirname, '../..'), output = path.join(project, '.test-artifacts/avatar-editor'); // NEW
app.setPath('userData', path.join(output, 'profile-' + process.pid)); // NEW
app.disableHardwareAcceleration(); // NEW
app.commandLine.appendSwitch('disable-gpu'); // NEW
app.commandLine.appendSwitch('in-process-gpu'); // NEW
const watchdog = setTimeout(() => { console.error('Avatar renderer timed out'); app.exit(1); }, 70000); // NEW
app.once('will-quit', () => clearTimeout(watchdog)); // NEW

app.whenReady().then(async () => { // NEW
    const win = new BrowserWindow({ show: false, width: 1100, height: 900, webPreferences: { sandbox: false, backgroundThrottling: false } }); // NEW
    const run = code => win.webContents.executeJavaScript(code); // NEW
    async function ready() { // NEW
        await run("new Promise((resolve,reject)=>{let n=0;const check=()=>{const c=document.querySelector('.trellis-avatar-control');if(c?.trellisAvatarEdit?.image&&!c.trellisAvatarEdit.loading)resolve();else if(n++>200)reject(Error('Image did not decode'));else setTimeout(check,10);};check();})"); // NEW
    } // NEW
    async function settled() { // NEW
        await run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))'); // NEW
        await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true }); // NEW: force the hidden compositor to present layout changes before sampling a cropped region.
    } // NEW
    async function capture(name) { // NEW
        await settled(); // NEW
        fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })).toPNG()); // NEW
    } // NEW
    async function rect(selector) { // NEW
        return run('(()=>{const r=document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};})()'); // NEW
    } // NEW
    async function drag(selector, dx, dy) { // NEW
        const r = await rect(selector), x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2); // NEW
        win.webContents.sendInputEvent({ type: 'mouseMove', x, y }); // NEW
        win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, x, y }); // NEW
        win.webContents.sendInputEvent({ type: 'mouseMove', x: x + dx, y: y + dy }); // NEW
        win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x: x + dx, y: y + dy }); // NEW
        await settled(); // NEW
    } // NEW
    /** Sample the composited guide independently of crop math, including opaque foreground and source-free margins. */ // NEW
    async function verifyGuidePixels(shape) { // NEW
        await run("document.querySelector('.trellis-avatar-guide-image').decode()"); // NEW
        await settled(); // NEW
        const geometry = await run("(()=>{const c=document.querySelector('.trellis-avatar-control'),g=document.querySelector('.trellis-avatar-guide'),f=g.firstElementChild,r=c.getBoundingClientRect(),b=g.getBoundingClientRect(),v=f.getBoundingClientRect(),s=getComputedStyle(g),h=document.querySelector('.trellis-avatar-handle'),hr=h.getBoundingClientRect();return {opacity:Number(s.opacity),pointer:s.pointerEvents,aria:g.getAttribute('aria-hidden'),inert:g.hasAttribute('inert'),margin:r.left-b.left,width:b.width,height:b.height,frameWidth:v.width,aligned:Math.abs(v.x-r.x)<.01&&Math.abs(v.y-r.y)<.01,handleHit:document.elementFromPoint(hr.x+hr.width/2,hr.y+hr.height/2)===h,foregroundOpacity:getComputedStyle(c).opacity};})()"); // NEW
        assert.ok(Math.abs(geometry.opacity - 1 / 3) < 0.000001); // NEW
        assert.equal(geometry.pointer, 'none'); // NEW
        assert.equal(geometry.aria, 'true'); assert.equal(geometry.inert, true); // NEW
        assert.ok(Math.abs(geometry.margin - 16) < .01 && Math.abs(geometry.width - 90) < .01 && Math.abs(geometry.height - 90) < .01); // CHANGE: tolerate fractional CSS-pixel rounding at desktop display scaling.
        assert.ok(Math.abs(geometry.frameWidth - 58) < .01); assert.equal(geometry.aligned, true); // CHANGE
        assert.equal(geometry.handleHit, true, 'overflow cannot intercept resize handles'); // NEW
        assert.equal(geometry.foregroundOpacity, '1'); // NEW
        const r = await rect('.trellis-avatar-control'); // NEW
        const region = { x: Math.round(r.x) - 26, y: Math.round(r.y) - 26, width: 110, height: 110 }; // CHANGE: sample beyond the guide without using resampled image-edge or card-border pixels.
        const visible = (await win.webContents.capturePage(region, { stayHidden: true, stayAwake: true })).resize({ width: 110, height: 110 }).toBitmap(); // CHANGE
        await run("document.querySelector('.trellis-avatar-guide').style.visibility='hidden'"); // NEW
        await settled(); // NEW
        const hidden = (await win.webContents.capturePage(region, { stayHidden: true, stayAwake: true })).resize({ width: 110, height: 110 }).toBitmap(); // CHANGE
        await run("document.querySelector('.trellis-avatar-guide').style.removeProperty('visibility')"); // NEW
        const pixel = (bitmap, x, y) => { // NEW
            const offset = ((y + 26) * 110 + x + 26) * 4; // CHANGE
            return [bitmap[offset + 2], bitmap[offset + 1], bitmap[offset]]; // NEW
        }; // NEW
        for (const [x, y] of [[29, 29], [-22, 29]]) { // CHANGE
            const shown = pixel(visible, x, y), baseline = pixel(hidden, x, y); // NEW
            assert.ok(shown.every((channel, i) => Math.abs(channel - baseline[i]) <= 2), 'guide leaves selected photo and pixels beyond its bound unchanged: ' + JSON.stringify({shape,x,y,shown,baseline,region})); // CHANGE
        } // NEW
        const points = [[-8, 29], [29, -8]]; // NEW
        if (shape === 'circle' || shape === 'hexagon') points.push([7, 7]); // NEW
        for (const [x, y] of points) { // NEW
            const source = await run("(()=>{const c=document.querySelector('.trellis-avatar-control'),d=c.trellisAvatarEdit,r=c.getBoundingClientRect(),i=c.querySelector('img').getBoundingClientRect(),canvas=document.createElement('canvas');canvas.width=d.width;canvas.height=d.height;const ctx=canvas.getContext('2d');ctx.drawImage(d.image,0,0);return Array.from(ctx.getImageData(Math.floor((r.x+" + x + "-i.x)/i.width*d.width),Math.floor((r.y+" + y + "-i.y)/i.height*d.height),1,1).data);})()"); // NEW
            const shown = pixel(visible, x, y), baseline = pixel(hidden, x, y), alpha = source[3] / 255 / 3; // NEW
            const expected = baseline.map((channel, i) => source[i] * alpha + channel * (1 - alpha)); // NEW
            assert.ok(shown.every((channel, i) => Math.abs(channel - expected[i]) <= 5), 'one-third blend for ' + shape + ' at ' + x + ',' + y + ': ' + JSON.stringify({ shown, expected, source })); // NEW
        } // NEW
    } // NEW
    try { // NEW
        for (const implementation of ['source', 'bundle']) { // NEW
            await win.loadURL(pathToFileURL(path.join(output, implementation + '.html')).href); // NEW
            await run('window.Draw={loadPlugin(){}};' + fs.readFileSync(path.join(project, 'drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'), 'utf8')); // NEW
            await run(fs.readFileSync(path.join(project, 'drawio/src/main/webapp/js/trellis-splash.js'), 'utf8')); // NEW
            await run("(()=>{localStorage.clear();const canvas=document.createElement('canvas');canvas.width=400;canvas.height=200;const ctx=canvas.getContext('2d'),g=ctx.createLinearGradient(0,0,400,200);g.addColorStop(0,'#e13b19');g.addColorStop(.5,'#23ac66');g.addColorStop(1,'#244ac9');ctx.fillStyle=g;ctx.fillRect(0,0,400,200);localStorage.setItem('trellis.splash.avatar.v1',JSON.stringify({version:'1',dataUrl:canvas.toDataURL()}));document.querySelector('.trellis-avatar-wrap').remove();window.avatarSplash=TrellisSplashEnhancements.enhanceSplashDialog({container:document.querySelector('.trellis-splash-root')},{});TrellisSplashEnhancements.decorateOuterDialog({},avatarSplash,{container:document.querySelector('.geDialog'),bg:document.querySelector('.geBackground')});})()"); // NEW
            assert.equal((await rect('.trellis-avatar-control')).width, 58); // NEW
            assert.equal(await run("document.querySelector('.trellis-avatar-guide')===null"), true); // NEW
            await capture(implementation + '-default'); // NEW
            await run("document.querySelector('.trellis-avatar-edit').click()"); // NEW
            await ready(); // NEW
            assert.equal(await run("getComputedStyle(document.querySelector('.trellis-avatar-handle')).display"), 'block'); // NEW
            assert.equal((await rect('.trellis-avatar-handle')).width, 12); // NEW
            await drag('[data-avatar-corner=se]', 18, 18); // NEW
            const zoom = await run("document.querySelector('.trellis-avatar-control').trellisAvatarEdit.zoom"); // NEW
            assert.ok(zoom > 1.3, 'native pointer input resizes photo contents'); // NEW
            await drag('.trellis-avatar-control', 15, 0); // NEW
            assert.ok(await run("document.querySelector('.trellis-avatar-control').trellisAvatarEdit.centerX<.5"), 'native pointer capture pans the photo'); // NEW
            for (const shape of ['circle', 'rounded', 'square', 'hexagon']) { // NEW
                await run("document.querySelector('[data-avatar-shape=" + shape + "]').click()"); // NEW
                const mask = await run("getComputedStyle(document.querySelector('.trellis-avatar-control')).clipPath"); // NEW
                assert.notEqual(mask, 'none', 'mask applies for ' + shape); // NEW
                await verifyGuidePixels(shape); // NEW: inspect the actual composited opacity, clipping and hit targets for every mask.
                const r = await rect('.trellis-avatar-control'); // NEW
                const previewStyle = await run("(()=>{const c=document.querySelector('.trellis-avatar-control'),i=c.querySelector('img'),s=getComputedStyle(i),d=c.trellisAvatarEdit;return {zoom:d.zoom,centerX:d.centerX,centerY:d.centerY,width:s.width,height:s.height,maxWidth:s.maxWidth,left:s.left,top:s.top};})()"); // NEW
                const center = { x: Math.round(r.x) + 19, y: Math.round(r.y) + 19, width: 20, height: 20 }; // CHANGE: compare photo pixels, excluding the saved state's overlapping pencil and remove badges.
                await settled(); // NEW
                const preview = (await win.webContents.capturePage(center, { stayHidden: true, stayAwake: true })).toBitmap(); // NEW
                await run("document.querySelector('[data-avatar-action=save]').click();new Promise(resolve=>{const image=document.querySelector('.trellis-avatar-image');if(image.complete)resolve();else image.onload=resolve;})"); // NEW
                assert.equal(await run("document.querySelector('.trellis-avatar-guide')===null"), true); // NEW
                await settled(); // NEW
                const savedRect = await rect('.trellis-avatar-control'); // NEW: scroll bounds can change when the editor collapses.
                const saved = (await win.webContents.capturePage({ ...center, x: Math.round(savedRect.x) + 19, y: Math.round(savedRect.y) + 19 }, { stayHidden: true, stayAwake: true })).toBitmap(); // CHANGE
                let difference = 0; // NEW
                for (let i = 0; i < preview.length; i++) difference += Math.abs(preview[i] - saved[i]); // NEW
                assert.ok(difference / preview.length < 5, 'saved ' + shape + ' crop matches preview pixels: ' + difference / preview.length + ' ' + JSON.stringify({previewStyle,before:r,after:await rect('.trellis-avatar-control')})); // CHANGE
                await run("document.querySelector('.trellis-avatar-edit').click()"); // NEW
                await ready(); // NEW
            } // NEW
            await run("(()=>{const canvas=document.createElement('canvas');canvas.width=400;canvas.height=200;const ctx=canvas.getContext('2d');ctx.fillStyle='rgba(200,40,80,.5)';ctx.fillRect(0,0,400,200);const data=canvas.toDataURL().split(',')[1];window.electron={request(p,done){if(p.action==='getPicturesFolder')done('Pictures');if(p.action==='showOpenDialog')done(['Pictures/transparent.png']);if(p.action==='readFile')done(data);}};document.querySelector('[data-avatar-action=change]').click();})()"); // NEW
            await ready(); // NEW
            assert.equal(await run("document.querySelectorAll('.trellis-avatar-guide').length"), 1); // NEW
            await verifyGuidePixels('hexagon'); // NEW: semitransparent source pixels must not be double composited inside the selected shape.
            await capture(implementation + '-transparent-overflow'); // NEW
            let frame = await rect('.trellis-splash-center'), photo = await rect('.trellis-avatar-control'), save = await rect('[data-avatar-action=save]'); // NEW
            assert.ok(photo.y >= frame.y && save.y + save.height <= frame.y + frame.height, 'desktop photo and Save remain visible together'); // NEW
            await capture(implementation + '-editing'); // NEW
            win.setSize(460, 740); // NEW
            await run("TrellisSplashEnhancements.decorateOuterDialog({},avatarSplash,{container:document.querySelector('.geDialog'),bg:document.querySelector('.geBackground')});document.querySelector('.trellis-saved-license-card').scrollIntoView({block:'nearest'});"); // CHANGE
            await settled(); // NEW
            const fits = await run("(()=>{const p=document.querySelector('.trellis-avatar-editor'),r=p.getBoundingClientRect();return p.scrollWidth<=p.clientWidth+1&&[...p.querySelectorAll('button,input')].every(b=>{const x=b.getBoundingClientRect();return x.left>=r.left-1&&x.right<=r.right+1;});})()"); // NEW
            assert.equal(fits, true, 'narrow editor controls fit their card'); // NEW
            await verifyGuidePixels('hexagon'); // NEW
            frame = await rect('.trellis-splash-center'); photo = await rect('.trellis-avatar-control'); save = await rect('[data-avatar-action=save]'); // NEW
            assert.ok(photo.y >= frame.y && save.y + save.height <= frame.y + frame.height, 'narrow photo and Save remain visible together'); // NEW
            await capture(implementation + '-narrow'); // NEW
            await run("document.querySelector('[data-avatar-action=cancel]').click()"); // NEW
            assert.equal(await run("document.querySelector('.trellis-avatar-editor')===null"), true); // NEW
            assert.equal(await run("document.querySelector('.trellis-avatar-guide')===null"), true); // NEW
            win.setSize(1100, 900); // NEW
        } // NEW
        console.log('SPLASH_AVATAR_OK ' + output); // NEW
        win.destroy(); app.exit(0); // NEW
    } catch (error) { // NEW
        console.error(error.stack || error); // NEW
        await capture('failure').catch(() => {}); // NEW
        win.destroy(); app.exit(1); // NEW
    } // NEW
}).catch(error => { console.error(error); app.exit(1); }); // NEW
