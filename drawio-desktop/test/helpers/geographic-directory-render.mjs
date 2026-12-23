/** Render real directory projections through the production controller with a deterministic camera. */ // NEW
import assert from 'node:assert/strict';
import {fixture,read} from './garden-structures-harness.cjs';

export function directoryRenderer(t) {
    const {graph,ui,w}=fixture(t,{plugins:['Garden_Scale.js']});
    w.ResizeObserver=class{observe(){}disconnect(){}};
    graph.__trellisUsers={isEnabled:()=>false,getDiagramKey:()=>'unrelated'};
    Object.defineProperties(graph.container,{clientWidth:{value:1000},clientHeight:{value:700}});
    w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>{}});
    w.eval(read('js/trellis-spatial.js'));
    w.eval(read('js/trellis-project-access.js'));
    w.eval(read('js/trellis-map-hierarchy.js'));w.eval(read('js/trellis-geographic-core.js'));w.eval(read('js/trellis-geographic-renderer.js'));w.eval(read('js/trellis-geographic.js'));
    const events={};
    let zoom=26, response={communities:[]}, target;
    const map={
        on(name,handler){events[name]=handler;},getZoom:()=>zoom,getCenter:()=>({lng:0,lat:0}),
        project:([lng,lat])=>({x:500+lng,y:350-lat}),resize(){},getBearing:()=>0,
        jumpTo(){},easeTo(options){target=options;},fitBounds(){}
    };
    w.TrellisMap={create:async()=>({map,dispose(){},setMode(){}})};
    w.TrellisMapStorage={create:()=>({dispose(){},reconcile(){}})};
    w.trellisGardenCommunities={list:async()=>response};
    const controller=w.TrellisGeographic.install(ui), holder=w.document.createElement('div');
    controller.mount(holder);
    const frame=()=>new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>resolve())));
    let opened=false;
    const pins=kind=>[...w.document.querySelectorAll('.trellis-map-pin')].filter(p=>p.dataset.kind===kind);
    return async (community,expected,offline=false)=>{
        await frame();zoom=26;
        response={communities:community?[community]:[],states:community?[community.mapStatus]:[]};
        if(!opened) {
            await frame();
            holder.querySelectorAll('button')[1].click();
            opened=true;
        } else w.dispatchEvent(new w.Event('online'));
        await frame();
        const hierarchy=w.document.querySelector('.trellis-map-explore').textContent;
        assert.equal(hierarchy.includes('View published location'),!!expected);
        if(offline) {
            assert.match(hierarchy,/Offline.*Last synced/);
            assert.match(w.document.querySelector('.trellis-map-credit').textContent,/Offline.*Last synced/);
        }
        const previews=pins('garden');
        assert.equal(previews.length,expected?1:0);
        if(expected){
            previews[0].click();
            w.document.querySelector('.trellis-map-project-zoom').click();
            assert.ok(Math.abs(target.center[0]-expected.lng)<1e-9 && Math.abs(target.center[1]-expected.lat)<1e-9);
            assert.equal(target.zoom,expected.visibility==='approximate'?9:20);
            assert.equal(previews[0].textContent.includes('approx.'),expected.visibility==='approximate');
        }
        await frame();zoom=11;
        events.move();
        await frame();
        assert.equal(pins('community').length,expected?1:0);
        if(expected) {
            target=null;
            pins('community')[0].click();
            w.document.querySelector('.trellis-map-project-zoom').click();
            assert.ok(Math.abs(target.center[0]-expected.lng)<1e-9 && Math.abs(target.center[1]-expected.lat)<1e-9);
        }
    };
}
