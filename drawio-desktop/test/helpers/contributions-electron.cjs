const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow } = require('electron');
const { installExchangeWorkspaceFixture } = require('./exchange-workspace-fixture.cjs');
const web = path.resolve(__dirname,'../../drawio/src/main/webapp');
const output = path.resolve(__dirname,'../../.test-artifacts/contributions');
const profile = fs.mkdtempSync(path.join(app.getPath('temp'),'trellis-contributions-'));
app.setPath('userData',profile);
app.disableHardwareAcceleration();

function seller(window) {
    const rates = [{rate:100, at:Date.UTC(2026,2,1)},{rate:200,at:Date.UTC(2026,2,15)}];
    const rows = [['seeds',10300,300,100],['csa',51500,1500,100],['seeds',15400,400,200],['csa',25000,0,200]]
        .map(([category,gross,fees,rate],i)=>({kind:'sale',id:String(i),label:category==='seeds'?'Black Krim tomato':'Riverside Spring CSA',
            at:Date.UTC(2026,2,3+i*7),net:gross-fees,share:(gross-fees)*rate/10000,rate,gross,fees,category,currency:'USD'}));
    window.trellisContributions = {
        overview: async () => ({rates,currency:'CAD',head:'',online:true,local:true,devices:[],currencies:{USD:{minimum:50,increment:1,maximum:99999999}},payments:[],
            statements:[{id:'2026-03-USD',month:'2026-03',status:'unpaid',currency:'USD',amount:1400,gross:102200,net:100000,fees:2200,share:1400,rows}],
            sales:[{remaining:25000,label:'Riverside Spring CSA · Ellis',category:'csa',currency:'USD'}]}),
        command: async ({command}) => { if (command.kind !== 'rate') throw Error('Unexpected write'); rates.push(command); return {}; }
    };
    window.clickLabel = label => [...document.querySelectorAll('.tc-contributions button')].find(b=>b.textContent===label && !b.closest('[hidden]')).click();
}
app.whenReady().then(async()=>{
    const win = new BrowserWindow({show:false,width:1140,height:900,webPreferences:{backgroundThrottling:false}});
    const run = code => win.webContents.executeJavaScript(code);
    const settle = () => run('new Promise(r=>setTimeout(r,90))');
    async function screenshot(name) {
        await settle();
        await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});
        await run('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
        const img = await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});
        fs.writeFileSync(path.join(output,name+'.png'),img.toPNG());
        assert.ok(await run("document.querySelector('.exchange-body').scrollWidth<=document.querySelector('.exchange-body').clientWidth+1"),name);
    }
    try {
        fs.mkdirSync(output,{recursive:true});
        const file = path.join(profile,'fixture.html');
        fs.writeFileSync(file,'<!doctype html><meta charset="utf-8"><base href="'+pathToFileURL(path.join(web,'index.html')).href+'"><link rel="stylesheet" href="styles/trellis-contributions.css"><body>');
        await win.loadFile(file);
        await run('('+installExchangeWorkspaceFixture.toString()+')(window);('+seller.toString()+')(window);window.Draw={loadPlugin(){}};void 0');
        for (const file of ['js/trellis-personal-preferences.js','js/trellis-contributions.js',...['Trellis_UI_Cleanup','Trellis_Allocation_Core','Trellis_Seeds_Core','Trellis_Exchange_Core','Trellis_Inventories'].map(s=>'plugins/garden_planner_plugins/'+s+'.js')]) {
            await run(fs.readFileSync(path.join(web,file),'utf8'));
        }
        await run('TrellisInventories.openExchange({contributions:true})');
        await screenshot('statement');
        await run("clickLabel('Change rate')");
        await settle();
        await run("const range=document.querySelector('.tc-contributions input[type=range]');range.value='1.5';range.dispatchEvent(new Event('input'));void 0");
        await screenshot('slider');
        assert.equal(await run('document.querySelector(".tc-contributions output").textContent'),'1.5%');
        await run("clickLabel('Save rate')");
        await settle();
        assert.ok(await run("document.querySelector('.tc-contributions').textContent.includes('$14.00')"));
        await run("clickLabel('Confirm sales')");
        await settle();
        await run("clickLabel('Confirm payment received')");
        await screenshot('confirm');
        win.setSize(480,800);
        await run("Trellis.ui.dialogTheme.setNightMode(true);clickLabel('Contribution rate')");
        await screenshot('midnight');
        console.log('CONTRIBUTION_FIXTURE_OK');
        win.destroy(); app.exit(0);
    } catch (error) {
        console.error(error.stack,await run('document.body.innerText').catch(()=>''));app.exit(1);
    }
});
