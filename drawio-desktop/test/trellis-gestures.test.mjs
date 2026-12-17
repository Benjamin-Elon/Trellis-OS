import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const script=readFileSync(new URL('../drawio/src/main/webapp/js/trellis-gestures.js',import.meta.url),'utf8');

function fixture(t) {
    const {window:w}=new JSDOM(`<div role="dialog"><div id="frame">
        <div id="host"><canvas></canvas></div><button class="trellis-location-pin"></button>
        <aside>Details</aside></div></div><div id="graph"></div>`,{runScripts:'outside-only',pretendToBeVisual:true});
    t.after(()=>w.close());
    w.eval(script);
    const get=s=>w.document.querySelector(s),box=get('#graph'),host=get('#host');
    for (const node of [box,host]) Object.defineProperties(node,{clientWidth:{value:600},clientHeight:{value:400}});
    const commands=[];
    let zoom=10;
    const map={getZoom:()=>zoom,unproject:p=>p,jumpTo:o=>{commands.push(o);zoom=o.zoom;}};
    const wheel=(node,options)=>!node.dispatchEvent(new w.WheelEvent('wheel',{bubbles:true,cancelable:true,...options}));
    const touch=(node,type,id,x,y)=>node.dispatchEvent(Object.assign(new w.MouseEvent('pointer'+type,{
        bubbles:true,cancelable:true,clientX:x,clientY:y}),{pointerId:id,pointerType:'touch'}));
    return {w,box,host,commands,map,wheel,touch,get,install:w.TrellisGestures.install,
        settle:()=>new Promise(resolve=>w.requestAnimationFrame(()=>resolve()))};
}

test('globe zoom holds the center through the transition and keeps pinch translation separate',async t=>{
    const {w,box,host,map,wheel,touch,install,commands,get,settle}=fixture(t);
    w.eval(readFileSync(new URL('../drawio/src/main/webapp/js/trellis-spatial.js',import.meta.url),'utf8'));
    map.capabilities={usesGlobe:(a,b)=>Math.min(a,b)<6,offsetZoom:true};
    map.getCenter=()=>({lng:179.99,lat:-74});
    map.easeTo=o=>commands.push(o);
    const gestures=install({box,host,map});
    t.after(()=>gestures.dispose());
    const node=get('canvas');
    map.jumpTo({zoom:6.25});
    const zoom=deltaY=>wheel(node,{ctrlKey:true,clientX:590,clientY:395,deltaY});
    for (const delta of [100,-100,100]) {
        zoom(delta);
        assert.deepEqual(Object.keys(commands.at(-1)),['zoom']);
    }
    zoom(-100);zoom(-100);
    assert.deepEqual(Array.from(commands.at(-1).offset),[290,195]);
    map.jumpTo({zoom:3});
    touch(node,'down',1,10,50);touch(node,'down',2,110,50);
    touch(node,'move',1,0,60);touch(node,'move',2,160,60);
    await settle();
    const {center,zoom:z}=commands.at(-1);
    assert.equal(z,3+Math.log2(1.6));
    const S=w.TrellisSpatial,scale=S.scale(-74,3);
    const [x,y]=S.inverse({...map.getCenter(),bearing:0},...center);
    assert.ok(Math.abs(x*scale+20)<1e-6 && Math.abs(y*scale+10)<1e-6);
});

test('globe drag is independent of event count and pointer position across the date line',t=>{
    const {w,box,host,map,get,install}=fixture(t);
    w.eval(readFileSync(new URL('../drawio/src/main/webapp/js/trellis-spatial.js',import.meta.url),'utf8'));
    let center;
    map.getZoom=()=>3;
    map.capabilities={usesGlobe:()=>true};
    map.getCenter=()=>({lng:center[0],lat:center[1]});
    map.jumpTo=o=>{center=o.center;};
    const gestures=install({box,host,map,onBlankTap:()=>{}});
    t.after(()=>gestures.dispose());
    function drag(lat,steps,x,y) {
        center=[179.99,lat];
        const send=(kind,i)=>get('canvas').dispatchEvent(Object.assign(new w.MouseEvent('pointer'+kind,{
            bubbles:true,cancelable:true,clientX:x-i*50/steps,clientY:y+i*25/steps,button:1
        }),{pointerId:1,pointerType:'mouse'}));
        send('down',0);
        for(let i=1;i<=steps;i++) send('move',i);
        send('up',steps);
        return center;
    }
    for(const lat of [-80,-48,0,48,80]) {
        const single=drag(lat,1,300,200),many=drag(lat,25,570,345);
        assert.ok(single[0]<-170 && single[1]>lat);
        assert.ok(single.every((n,i)=>Math.abs(many[i]-n)<1e-8));
    }
});

test('the geographic surface keeps browser zoom from cancelling a pan-to-pinch gesture',t=>{
    const {w,host,box,map,install}=fixture(t);
    const gestures=install({box,host,map});
    const dispatch=()=>host.querySelector('canvas').dispatchEvent(new w.Event('touchmove',{bubbles:true,cancelable:true}));
    assert.equal(dispatch(),false);
    gestures.dispose();
    assert.equal(dispatch(),true);
});

test('active scheduling owns map and diagram gestures until exit', t=>{
    const {box,host,map,wheel,touch,install,commands}=fixture(t);
    let editing=true;
    const graph={__trellisSchedulingMode:{isActive:()=>editing},getCellAt:()=>null};
    const controller=install({box,host,map,graph});
    t.after(()=>controller.dispose());
    for (const surface of [box,host]) {
        wheel(surface,{deltaY:120,ctrlKey:true});
        touch(surface,'down',1,10,20); touch(surface,'move',1,210,20); touch(surface,'up',1,210,20);
    }
    assert.equal(commands.length,0);
    editing=false;
    wheel(box,{deltaY:120,ctrlKey:true});
    assert.equal(commands.length,1);
});

test('blank clicks, drag threshold, middle drags and object presses work over both map surfaces',t=>{
    const {w,box,host,get,map,install,commands}=fixture(t);
    const taps=[];
    const controller=install({box,host,map,graph:{getCellAt:x=>x===40?{}:null},onBlankTap:p=>taps.push(p.x)});
    t.after(()=>controller.dispose());
    function send(node,kind,x,button=0) {
        return node.dispatchEvent(Object.assign(new w.MouseEvent('pointer'+kind,{
            bubbles:true,cancelable:true,clientX:x,clientY:30,button}),{pointerType:'mouse',pointerId:1}));
    }
    for (const surface of [box,get('canvas')]) {
        send(surface,'down',10); send(surface,'move',14); send(surface,'up',14);
        send(surface,'down',20); send(surface,'move',25); send(surface,'move',20); send(surface,'up',20);
        send(surface,'down',30,1); send(surface,'move',31,1); send(surface,'up',31,1);
        send(surface,'down',12); send(surface,'cancel',12); send(surface,'up',12);
    }
    assert.ok(send(box,'down',40));
    assert.ok(send(box,'up',40));
    assert.deepEqual(taps,[10,10]);
    assert.equal(commands.length,6);
});

test('only a single stationary background tap opens module controls',t=>{
    const {box,host,install,map,commands,touch,get}=fixture(t);
    const taps=[], canvas=get('canvas');
    const controller=install({box,host,map,graph:{getCellAt:x=>x===50?{}:null},
        onBlankTap:p=>taps.push([p.x,p.y])});
    t.after(()=>controller.dispose());
    for(const node of [box,canvas]){
        touch(node,'down',1,20,30);touch(node,'move',1,24,30);touch(node,'up',1,24,30);
    }
    assert.deepEqual(taps,[[20,30],[20,30]]);
    assert.equal(commands.length,0);
    touch(box,'down',1,50,30);touch(box,'up',1,50,30);
    touch(canvas,'down',1,10,10);touch(canvas,'move',1,15,10);touch(canvas,'up',1,10,10);
    assert.ok(commands.length);
    touch(box,'down',1,20,30);touch(box,'down',2,55,55);touch(box,'up',2,55,55);touch(box,'up',1,20,30);
    touch(box,'down',1,20,30);touch(box,'cancel',1,20,30);
    assert.equal(taps.length,2);
});

test('scheduler surfaces never start navigation or blank taps, regardless of the cell underneath',t=>{
    const {w,box,host,install,map,commands,touch,wheel}=fixture(t);
    box.innerHTML=`<div class="trellis-scheduling-canvas">
        <div class="trellis-scheduling-column"><label>Plant</label><select></select></div>
        <div class="trellis-scheduling-occupancy"><button><span>HS</span></button></div>
        <div class="trellis-scheduling-shade"><div role="dialog"><button>Keep editing</button></div></div>
    </div>`;
    const taps=[], hits=[], captures=[];
    const graph={getCellAt:x=>{hits.push(x);return x===10?null:{id:'bed'};}};
    box.setPointerCapture=id=>captures.push(id);
    const controller=install({box,host,graph,map,onBlankTap:p=>taps.push(p)});
    t.after(()=>controller.dispose());
    for(const node of box.querySelectorAll('.trellis-scheduling-canvas *')){
        for(const x of [10,40]){
            for(const button of [0,1]) {
                const event=new w.MouseEvent('pointerdown',{bubbles:true,cancelable:true,button,clientX:x});
                assert.ok(node.dispatchEvent(event),node.outerHTML);
            }
            assert.ok(touch(node,'down',1,x,10),node.outerHTML);
            assert.ok(touch(node,'up',1,x,10));
            assert.equal(wheel(node,{deltaY:25}),false);
        }
    }
    assert.deepEqual({hits,captures,taps,commands},{hits:[],captures:[],taps:[],commands:[]});
    // Transparent gaps target the graph itself.
    touch(box,'down',1,10,10);
    touch(box,'up',1,10,10);
    assert.equal(taps.length,1);
    assert.equal(wheel(box,{deltaY:25}),true);
    assert.equal(commands.length,1);
});

test('location preview routes both axes and zoom through its pin and leaves panels alone',async t=>{
    const {host,get,install,map,commands,wheel,settle}=fixture(t);
    const controller=install({box:host,host,overlay:get('#frame'),map});
    const pin=get('button');
    assert.ok(wheel(pin,{deltaX:1.25,deltaY:-3.5}));
    assert.deepEqual([...commands[0].center],[301.25,196.5]);
    assert.ok(wheel(get('canvas'),{deltaMode:1,deltaX:-1,deltaY:2}));
    await settle();
    assert.deepEqual([...commands[1].center],[284,232]);
    assert.equal(map.getZoom(),10);
    assert.ok(wheel(pin,{ctrlKey:true,clientX:400,clientY:100,deltaY:-100}));
    const ratio=2**.5;
    assert.deepEqual([...commands[2].center],[400-100/ratio,100+100/ratio]);
    assert.equal(map.getZoom(),10.5);
    assert.equal(wheel(get('aside'),{deltaY:3}),false);
    controller.dispose();
    assert.equal(wheel(pin,{ctrlKey:true,deltaY:1}),false);
    assert.equal(commands.length,3);
});

test('bursts preserve fractional travel, flush before zoom and retire on blur and disposal',async t=>{
    const {w,host,install,map,commands,wheel,settle}=fixture(t);
    const controller=install({box:host,host,map});
    const pan=(x,y)=>wheel(host,{deltaX:x,deltaY:y});
    pan(1,2);
    for(let i=0;i<8;i++) pan(.25,-.5);
    pan(-.75,.5);
    assert.equal(commands.length,1);
    await settle();
    assert.equal(commands.length,2);
    assert.deepEqual([...commands[1].center],[301.25,196.5]);
    pan(5,7);
    wheel(host,{ctrlKey:true,clientX:300,clientY:200,deltaY:-100});
    assert.deepEqual([...commands[2].center],[305,207]);
    assert.equal(commands[3].zoom,10.5);
    pan(0,1);pan(0,2);
    w.dispatchEvent(new w.Event('blur'));
    await settle();
    assert.equal(commands.length,5);
    pan(0,1);pan(0,2);
    controller.dispose();
    await settle();
    assert.equal(commands.length,6);
});

test('native scrolling and a scroll-only pinch translation avoid graph commits',async t=>{
    const {box,install,wheel,touch,settle}=fixture(t);
    const view={translate:{x:0,y:0},scale:1,scaleAndTranslate(){assert.fail('redundant camera commit');}};
    const controller=install({box,graph:{container:box,scrollbars:true,view}});
    t.after(()=>controller.dispose());
    assert.equal(wheel(box,{deltaX:2,deltaY:4}),false);
    touch(box,'down',1,50,50); touch(box,'down',2,150,50);
    touch(box,'move',1,40,45); touch(box,'move',2,140,45);
    await settle();
    assert.deepEqual([box.scrollLeft,box.scrollTop],[10,5]);
});

test('small trackpad deltas zoom proportionally, reverse cleanly and pan without Ctrl',t=>{
    const {host,get,install,map,wheel}=fixture(t);
    const controller=install({box:host,host,map});
    t.after(()=>controller.dispose());
    const canvas=get('canvas'),start=map.getZoom();
    const scroll=(deltaY,ctrlKey)=>wheel(canvas,{ctrlKey,clientX:200,clientY:150,deltaY});
    for (let i=1;i<=40;i++) {
        assert.ok(scroll(-2.5,true));
        assert.ok(Math.abs(map.getZoom()-start-i*.0125)<1e-10);
    }
    for (let i=0;i<40;i++) assert.ok(scroll(2.5,true));
    assert.ok(Math.abs(map.getZoom()-start)<1e-10);
    for (const delta of [-2.5,2.5,-100,100]) {
        assert.ok(scroll(delta,false));
        assert.ok(Math.abs(map.getZoom()-start)<1e-10);
    }
});

test('pin drag yields to two fingers, small span noise preserves scale and cancellation drops pending moves',async t=>{
    const {host,get,install,map,commands,touch,settle,w}=fixture(t);
    const controller=install({box:host,host,overlay:get('#frame'),map});
    const pin=get('button'),canvas=get('canvas');
    let cancelled=0;
    pin.addEventListener('trellis-cancel-drag',()=>cancelled++);
    assert.ok(touch(pin,'down',1,100,40));
    touch(canvas,'down',2,200,40);
    assert.equal(cancelled,1);
    touch(pin,'move',1,120,70);
    touch(canvas,'move',2,222,70);
    await settle();
    assert.deepEqual([...commands[0].center],[279,170]);
    assert.equal(map.getZoom(),10);
    touch(canvas,'move',2,320,70);
    touch(canvas,'cancel',2,320,70);
    await settle();
    assert.equal(commands.length,1);
    touch(canvas,'down',3,50,80);
    touch(canvas,'move',3,80,95);
    w.dispatchEvent(new w.Event('blur'));
    await settle();
    assert.equal(commands.length,1);
    touch(canvas,'down',4,50,80);
    touch(canvas,'move',4,85,95);
    touch(canvas,'up',4,85,95);
    assert.deepEqual([...commands[1].center],[265,185]);
    controller.dispose();
});

test('Diagram without scrollbars pans smoothly and delegates zoom shortcuts to draw.io',t=>{
    const {box,install,wheel,touch}=fixture(t);
    const view={translate:{x:0,y:0},scale:2,scaleAndTranslate(scale,x,y){this.scale=scale;this.translate={x,y};}};
    const graph={container:box,view,scrollbars:false,isMouseDown:true,escape(){this.escaped=true;}};
    const controller=install({box,graph});
    assert.ok(wheel(box,{deltaX:9,deltaY:6}));
    assert.deepEqual(view.translate,{x:-4.5,y:-3});
    assert.equal(wheel(box,{ctrlKey:true,deltaY:50}),false);
    assert.equal(wheel(box,{altKey:true,deltaY:50}),false);
    touch(box,'down',1,50,50);
    touch(box,'down',2,150,50);
    assert.ok(graph.escaped && !graph.isMouseDown);
    touch(box,'move',1,75,50);
    touch(box,'move',2,125,50);
    touch(box,'up',2,125,50);
    touch(box,'up',1,75,50);
    assert.equal(view.scale,1);
    assert.deepEqual(view.translate,{x:45.5,y:22});
    controller.dispose();
});
