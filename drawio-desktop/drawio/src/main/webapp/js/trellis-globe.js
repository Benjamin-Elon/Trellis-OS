// A presentation layer for the browsing globe. Only the real Earth camera
// participates in projection, fitting, history and saved preferences.
(function(root) {
    'use strict';
    const {el,button}=root.TrellisGeographicRenderer;
    const inscription='What are you doing out here, Space Cadet? This is Mars, not Earth.';
    // Positions are percentages of the viewport, diameters are percentages
    // of its shorter side. Earth starts at MapLibre's actual minimum size.
    const stops=[
        {earth:[50,50,1],    moon:[56,53,0],    mars:[86,78,0],    dust:.34},
        {earth:[40,44,.94], moon:[68,58,4.5],  mars:[86,78,0],    dust:.47},
        {earth:[32,34,.86], moon:[58,54,17],   mars:[80,72,4.8],  dust:.68},
        {earth:[25,27,.79], moon:[30,30,1.6],  mars:[62,58,39.5], dust:.65},
        {earth:[23,22,.72], moon:[26,24,0],    mars:[51.4,50,87], dust:.48}
    ];
    const end=stops.length-1;
    const epsilon=1e-7;

    function install(s,{enabled,hideMenu,reducedMotion,onEarth}) {
        const {host,hud}=s, map=s.engine.map;
        if (map.capabilities?.globeMinZoom?.()==null) return;
        const surface=map.getContainer();
        const sky=el(host,'div','trellis-star-atlas');
        host.prepend(sky);
        const orbit=el(host,'div','trellis-orbit');
        const moon=el(orbit,'div','trellis-moon'), mars=el(orbit,'div','trellis-mars');
        const home=button(hud,'',()=>{if (origin && enabled()) onEarth(origin);});
        home.classList.add('trellis-return-earth');
        home.setAttribute('aria-label','Return to Earth');
        home.setAttribute('aria-description','Zoom to your projects. Press Escape to return to the previous globe view.');
        const label=el(home,'span','trellis-earth-label','Earth');
        const status=el(hud,'div','trellis-orbit-status');
        status.setAttribute('role','status');
        s.pins.classList.add('trellis-earth-pins');
        home.hidden=orbit.hidden=true;
        let origin, frame=0, position=0, target=0, lost=false;

        function paint() {
            const index=Math.min(Math.floor(position),end-1);
            const a=stops[index], b=stops[index+1], fraction=position-index;
            const mix=(x,y)=>x+(y-x)*fraction;
            function place(node,key) {
                const [x,y,size]=a[key].map((v,i)=>mix(v,b[key][i]));
                node.style.left=x+'%';
                node.style.top=y+'%';
                node.style.width=size+'cqmin';
            }
            const [x,y,scale]=a.earth.map((v,i)=>mix(v,b.earth[i]));
            // On squarer windows keep the Earth button clear of Mars' limb.
            const inset=Math.max(0,Math.min(1,(1.58-host.clientWidth/host.clientHeight)*2))*
                Math.max(0,position-3)*10;
            home.style.left=(x-inset)+'%';
            home.style.top=(y-inset)+'%';
            // Fade only the text. The planet keeps its full touch target at every scale.
            label.style.opacity=Math.max(0,Math.min(1,(scale-.79)/(.86-.79)));
            label.hidden=scale<=.79;
            surface.style.transform='translate('+(x-inset-50)+'%,'+(y-inset-50)+'%) scale('+scale+')';
            place(moon,'moon');
            place(mars,'mars');
            mars.style.setProperty('--inscription',Math.max(0,1-(end-position)*4));
            sky.style.setProperty('--atlas-scale',1+.009*position);
            sky.style.setProperty('--dust',mix(a.dust,b.dust));
            sky.style.setProperty('--drift','scale('+(1.11+.045*position)+') translateX('+(-1.2*position)+'%)');
            const text=position===end ? inscription : '';
            if (status.textContent!==text) status.textContent=text;
        }
        function reset() {
            if (!origin) return;
            cancelAnimationFrame(frame);
            origin=null;
            frame=position=target=0;
            host.classList.remove('trellis-globe-away');
            hud.classList.remove('trellis-globe-away');
            surface.style.transform='';
            surface.inert=false;
            sky.removeAttribute('style');
            if (document.activeElement===home) map.getCanvas().focus({preventScroll:true});
            home.hidden=orbit.hidden=true;
            status.textContent='';
        }
        function sync() {
            const z=map.getZoom();
            const visible=!lost && !s.placement && z<5 && map.capabilities.usesGlobe(z,z);
            host.classList.toggle('trellis-globe',visible);
            if (sky.hidden===visible) sky.hidden=!visible;
            if (!origin) return;
            // Resize also emits move. Preserve the journey only for an unchanged camera.
            const center=map.getCenter();
            if (!visible || z!==origin.zoom || center.lat!==origin.lat || center.lng!==origin.lng) reset();
            else paint();
        }
        function animate(next) {
            if (target===next) return;
            cancelAnimationFrame(frame);
            target=next;
            const start=position, time=performance.now();
            const duration=Math.min(900,360*Math.sqrt(Math.abs(target-start)));
            function tick(now) {
                const t=reducedMotion() || !duration ? 1 : Math.max(0,Math.min(1,(now-time)/duration));
                position=t===1 ? target : start+(target-start)*(1-(1-t)**3);
                if (t===1 && !target) return reset();
                paint();
                frame=t<1 ? requestAnimationFrame(tick) : 0;
            }
            tick(time);
        }
        // Return true when the input belongs to the journey, including pans
        // and continued outward momentum at the end of either zoom range.
        function move(delta,fresh=true) {
            if (!Number.isFinite(delta)) return false;
            if (!origin) {
                if (delta>-epsilon || lost || s.placement || map.getZoom()>map.getMinZoom()+epsilon || !enabled()) return false;
                const limit=map.capabilities.globeMinZoom();
                if (limit==null || map.getZoom()>limit+epsilon) return false;
                if (!fresh) return true;
                map.stop();
                const {lng,lat}=map.getCenter();
                origin={lng,lat,zoom:map.getZoom()};
                s.popover.close();
                hideMenu();
                const focused=surface.contains(document.activeElement) || s.pins.contains(document.activeElement);
                surface.inert=true;
                host.classList.add('trellis-globe-away');
                hud.classList.add('trellis-globe-away');
                home.hidden=orbit.hidden=false;
                if (focused) home.focus({preventScroll:true});
            } else if (target===0 && delta>0) {
                reset();
                return false;
            }
            // Round away fractional wheel and pinch error at both endpoints.
            const next=target-delta;
            animate(next<epsilon ? 0 : next>end-epsilon ? end : next);
            return true;
        }
        function keydown(event) {
            if (event.defaultPrevented || event.isComposing || event.altKey) return;
            const delta=event.key==='-' ? -1 : event.key==='+' || event.key==='=' ? 1 : 0;
            if (!delta && !(origin && event.key==='Escape')) return;
            const node=event.target;
            if (!enabled() || node.closest?.('input,textarea,select,[contenteditable="true"],[role="dialog"]')) return;
            if (node!==root && node!==document && node!==document.body && node!==home &&
                !host.contains(node) && !s.tools.contains(node) && !s.pins.contains(node)) return;
            if (event.key==='Escape') reset();
            else if (!move(delta,!event.repeat)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
        }
        function contextLost() { lost=true;sync(); }
        function contextRestored() { lost=false;sync(); }
        map.on('webglcontextlost',contextLost);
        map.on('webglcontextrestored',contextRestored);
        map.on('error',sync); // Projection failures can switch to Mercator in place.
        root.addEventListener('keydown',keydown,true);
        sync();
        return {move,sync,reset,active:()=>!!origin,dispose(){
            reset();
            root.removeEventListener('keydown',keydown,true);
            map.off('webglcontextlost',contextLost);
            map.off('webglcontextrestored',contextRestored);
            map.off('error',sync);
            host.classList.remove('trellis-globe');
            sky.remove();orbit.remove();home.remove();status.remove();
        }};
    }
    root.TrellisGlobe={install};
})(window);
