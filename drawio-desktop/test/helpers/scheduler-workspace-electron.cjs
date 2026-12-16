const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function workspace(win, run, output) {
    const settle = () => new Promise(resolve => setTimeout(resolve, 800));
    const capture = async name => {
        await settle();
        fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG());
    };
    await run(`window.state=()=>f.owner().getSession();
        window.moveCell=(cell,x,y,w,h)=>f.graph.model.setGeometry(cell,new mxGeometry(x,y,w,h));
        window.startEdit=async target=>{await f.openMode(target);await f.owner().open(target,{action:'edit'});};
        window.endEdit=()=>{f.button('Cancel',f.editor().querySelector('.usl-scheduler-footer')).click()};
        startEdit(f.crop)`);
    await capture('off-center');
    await run(`window.positions=()=>[state().editor.column,state().occupancy].flatMap(el=>{
        const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height]});
        window.checkFocus=()=>{const s=state(),p=s.workspace.preview,v=f.graph.view,c=f.graph.container;
            const cell=f.graph.view.getState(f.crop);
            return Math.abs(cell.getCenterX()-c.scrollLeft-p.x-p.width/2)<1.5 &&
                Math.abs(cell.getCenterY()-c.scrollTop-p.y-p.height/2)<1.5};
        void 0`);
    assert.ok(await run('checkFocus()'), 'off-center planting centered independently of bed');
    assert.ok(await run('!f.graph.container.contains(state().host)'));
    const frames = () => run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const fixed = async original => {
        const next=await run('positions()');
        next.forEach((x,i)=>assert.ok(Math.abs(x-original[i])<=1,'docked panels moved during input'));
    };
    const send = event => win.webContents.sendInputEvent(event);
    const drag = async (original, dx) => {
        const {x,y}=await run('(()=>{const p=state().workspace.preview;return {x:Math.round(p.x+p.width/2),y:Math.round(p.y+p.height/2)}})()');
        send({type:'mouseDown',button:'left',clickCount:1,x,y});
        for (const fraction of [.25,.6,1]) {
            send({type:'mouseMove',button:'left',modifiers:['leftButton'],x:x+Math.round(dx*fraction),y:y+40});
            await frames(); await fixed(original);
        }
        send({type:'mouseUp',button:'left',clickCount:1,x:x+dx,y:y+40});
        await frames(); await fixed(original);
    };
    const original=await run('positions()');
    await drag(original,120);
    assert.ok(await run('checkFocus() && f.graph.getSelectionCell()===f.crop'));
    const corner=await run('(()=>{const p=state().workspace.preview;return {x:p.x+10,y:p.y+10}})()');
    send({type:'mouseWheel',...corner,deltaY:150,deltaX:0,canScroll:true});
    await run('f.waitFor(()=>state().focus.relative>1)');
    assert.ok(await run('checkFocus()'),'wheel ignores pointer position');
    await fixed(original);
    const ratio=await run('state().focus.relative');
    const initialSize=win.getSize();
    win.setSize(1460,960); await settle();
    assert.ok(await run('checkFocus()'));
    assert.ok(Math.abs(await run('state().focus.relative')-ratio)<.001);
    win.setSize(...initialSize); await settle();
    await run('endEdit()'); await settle();
    await run('moveCell(f.bed,200,200,1100,150); moveCell(f.crop,710,220,80,100); startEdit(f.crop)');
    await capture('long-bed');
    await run('f.graph.zoom(1.5);void 0');
    const panels=await run('positions()');
    await drag(panels,-280);
    assert.ok(await run('state().focus.pan.x<0 && state().focus.pan.x===state().focus.limits.x.min && state().focus.pan.y===0'));
    await run('f.graph.zoom(.01);void 0');
    assert.ok(await run('state().focus.relative===1 && checkFocus() && Math.abs(state().focus.pan.x)<.01'));
    const debug=win.webContents.debugger;
    debug.attach('1.3');
    try {
        await debug.sendCommand('Emulation.setTouchEmulationEnabled',{enabled:true});
        const point=d=>[{x:corner.x+100-d,y:corner.y+70,id:1},{x:corner.x+100+d,y:corner.y+70,id:2}];
        for (const [type,touchPoints] of [['touchStart',point(30)],['touchMove',point(60)],['touchEnd',[]]]) {
            await debug.sendCommand('Input.dispatchTouchEvent',{type,touchPoints});
            await frames();
        }
        assert.ok(await run('state().focus.relative>1.5 && checkFocus()'),'pinch from a corner');
        await fixed(panels);
    } finally { debug.detach(); }
    await run('endEdit()'); await settle();
    await run('moveCell(f.crop,700,700,80,100);moveCell(f.basil,710,710,80,100);startEdit(f.crop)');
    await capture('cluster');
    assert.ok(await run('state().context.scope==="cluster" && !state().context.bed'));
    assert.ok(await run('Math.abs(state().subject.focus.x-745)<1 && Math.abs(state().subject.focus.y-755)<1'));
    await run('f.owner().dispose();void 0');
};
