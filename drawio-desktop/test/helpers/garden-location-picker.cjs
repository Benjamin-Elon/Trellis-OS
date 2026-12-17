// Exercise the real offline renderer, native modal and both mounted forms.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { pathToFileURL } = require('node:url');

module.exports = async function placement({run,win,output,webapp}) {
    const wait = async expression => {
        for (let i=0; i<200; i++) {
            if (await run(expression)) return;
            await new Promise(resolve=>setTimeout(resolve,40));
        }
        throw Error(expression+' · '+await run("[...document.querySelectorAll('.trellis-settings-error,.trellis-map-notice')].map(el=>el.textContent).join(' ')"));
    };
    await run(`
        window.pickerBase=document.head.appendChild(document.createElement('base'));
        pickerBase.href=${JSON.stringify(pathToFileURL(webapp+path.sep).href)};
        window.originalCreate=TrellisMap.create;
        window.originalModule=window.module;
        window.module=undefined;
        TrellisMap.create=(host,storage,notice)=>originalCreate(host,storage,notice,2);
        graph.__trellisUsers.canEditCell=()=>true;
        window.pickDialog=()=>document.querySelector('dialog.trellis-explore-picker');
        window.pickButton=label=>[...(pickDialog()||ui.dialog.container).querySelectorAll('button')].find(b=>b.textContent===label);
        window.beforePick=mxUtils.getXml(new mxCodec().encode(graph.model));
        window.beforeSelection=graph.getSelectionCell();
        window.beforeView=TrellisPreferences.install(ui).bucket('appearance',[],{global:true}).read('canvasView','Aerial');
        graph.__trellisSettings.createGarden({x:2400,y:100});
        void 0;
    `);
    await wait("!!document.querySelector('.trellis-setup')");
    await run(`
        window.wizard=document.querySelector('.trellis-setup');
        wizard.querySelector('input[type=text]').value='South garden';
        pickButton('Edit in Explore').click();void 0;
    `);
    await wait("!!pickDialog()?.querySelector('[data-placement-object=garden]')");
    await run("pickButton('Cancel').click();void 0;");
    await wait("!pickDialog()");
    await new Promise(resolve=>setTimeout(resolve,250));
    fs.writeFileSync(path.join(output,'garden-location-wizard.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG());
    await run("pickButton('Edit in Explore').click();void 0;");
    await wait("!!pickDialog()?.querySelector('[data-placement-object=garden]')");
    await run("pickButton('Map').click();void 0;");
    for (const [width,night] of [[1200,false],[600,true]]) {
        win.setContentSize(width,780);
        await run('Trellis.ui.dialogTheme.setNightMode('+night+');void 0;');
        await new Promise(resolve=>setTimeout(resolve,650));
        assert.equal(await run(`(()=>{
            const p=pickDialog(),pin=p.querySelector('[data-placement-object=garden]').getBoundingClientRect();
            return p.matches(':modal') && pin.width>0 && pin.left>0 && pin.right<innerWidth &&
                pickButton('Use this location').getBoundingClientRect().bottom<=innerHeight &&
                p.scrollWidth<=p.clientWidth+1 && p.textContent.includes('South garden');
        })()`),true);
        fs.writeFileSync(path.join(output,'explore-picker-'+width+'.png'),(await win.webContents.capturePage(undefined,{stayHidden:true})).toPNG());
    }
    const [x,y,oldLng]=await run(`(()=>{
        const pin=pickDialog().querySelector('[data-placement-object=garden]').getBoundingClientRect();
        return [pin.x+pin.width/2,pin.y+pin.height/2,pickDialog().querySelector('[aria-label=Longitude]').value];
    })()`);
    for (const [type,dx] of [['touchStart',0],['touchMove',36],['touchEnd',36]]) {
        await win.webContents.debugger.sendCommand('Input.dispatchTouchEvent',{
            type,touchPoints:type==='touchEnd'?[]:[{x:x+dx,y,id:1}]
        });
    }
    await wait("pickDialog().querySelector('[aria-label=Longitude]').value!=="+JSON.stringify(oldLng));
    await run("Trellis.ui.dialogTheme.setNightMode(false);void 0;");
    win.setSize(1500,1000);
    const bearing = value => run(`(()=>{
        const b=pickDialog().querySelector('[aria-label="Bearing °"]');
        b.value='${value}'; b.dispatchEvent(new Event('change'));
    })()`);
    await bearing(41);
    await run("pickDialog().dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));void 0;");
    await wait("!pickDialog()");
    assert.equal(await run(`wizard.isConnected && wizard.querySelector('[aria-label="Bearing °"]').value==='0' &&
        document.activeElement===pickButton('Edit in Explore') && wizard.querySelector('input[type=text]').value==='South garden'`),true);
    await run("pickButton('Edit in Explore').click();void 0;");
    await wait("!!pickDialog()?.querySelector('[data-placement-object=garden]')");
    await bearing(21);
    await run("pickButton('Use this location').click();void 0;");
    await wait("!pickDialog()");
    assert.equal(await run(`wizard.querySelector('[aria-label="Bearing °"]').value`),'21');
    await run("pickButton('Cancel').click();void 0;");
    await run("graph.__trellisSettings.open({garden,tab:'garden'})");
    await run("pickButton('Place in Explore').click();void 0;");
    await wait("!!pickDialog()?.querySelector('[data-placement-object=garden]')");
    await bearing(39);
    await run("pickButton('Use this location').click();void 0;");
    await wait("!pickDialog()");
    assert.equal(await run(`ui.dialog.container.querySelector('[aria-label="Bearing °"]').value`),'39');
    // Simulate a geometry guard substituting different bounds on the way to the
    // model. Settings must roll the size and the new location back together.
    await run(`
        window.originalModules=graph.__trellisModules;
        graph.__trellisModules={...originalModules,applyGardenFootprint(cell,draft){
            const next=cell.geometry.clone();
            next.width=draft.width+1;
            graph.model.setGeometry(cell,next);
        }};
        ui.dialog.container.querySelector('[data-trellis-quickstart=settings-save]').click();
        void 0;
    `);
    await wait("ui.dialog?.container.textContent.includes('Garden size was rejected')");
    assert.equal(await run('beforePick===mxUtils.getXml(new mxCodec().encode(graph.model))'),true);
    await run("graph.__trellisModules=originalModules;ui.hideDialog();void 0;");
    assert.equal(await run(`beforePick===mxUtils.getXml(new mxCodec().encode(graph.model)) &&
        beforeSelection===graph.getSelectionCell() && beforeView===TrellisPreferences.install(ui).bucket('appearance',[],{global:true}).read('canvasView','Aerial')`),true);
    await run("graph.__trellisGeographic.dispose();pickerBase.remove();TrellisMap.create=originalCreate;window.module=originalModule;delete graph.__trellisUsers.canEditCell;void 0;");
};
