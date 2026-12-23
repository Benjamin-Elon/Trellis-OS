// Read-only map overlays. The live graph is never mounted on a map.
(function(root) {
    'use strict';
    const S=root.TrellisSpatial,H=root.TrellisMapHierarchy;
    function el(parent,tag,cls,text) {
        const child = document.createElement(tag);
        if (cls) child.className = cls;
        if (text) child.textContent = text;
        parent.append(child); return child;
    }
    function button(parent,title,action) {
        const b = el(parent,'button','',title); b.type = 'button'; b.onclick = action; return b;
    }
    // A sibling of the scrollable diagram stays fixed while the canvas pans.
    function viewSwitch(box,activate) {
        const doc=box.ownerDocument;
        const wrap=el(box.parentNode,'div','trellis-view-switch trellis-surfaces');
        wrap.hidden=true;
        const main=button(wrap,'',()=>activate(destination));
        const toggle=button(wrap,'▾',()=>expand(options.hidden));
        toggle.setAttribute('aria-label','Choose Map or Aerial');
        const options=el(wrap,'div','trellis-view-options');
        let destination;
        const choices=['Map','Aerial'].map(value=>button(options,value,()=>{
            expand(false);
            activate(value);
        }));
        const size={font:'13px/1.4 Arial, sans-serif',fontWeight:'600',padding:'8px 11px'};
        const styleButton=root.Trellis?.ui?.applyButtonStyle;
        styleButton?.(main,'open',{...size,radius:'8px 0 0 8px'});
        styleButton?.(toggle,'open',{...size,radius:'0 8px 8px 0'});
        for (const choice of choices) styleButton?.(choice,'open',size);
        function expand(open) {
            options.hidden=!open;
            toggle.setAttribute('aria-expanded',String(open));
            if (open) choices.find(b=>b.textContent===destination)?.focus({preventScroll:true});
        }
        expand(false);
        function outside(e) {
            if (!options.hidden && !wrap.contains(e.target)) expand(false);
        }
        for (const event of ['pointerdown','focusin']) doc.addEventListener(event,outside,true);
        wrap.onkeydown=e=>{
            if (e.key==='Escape' && !options.hidden) {
                expand(false);
                toggle.focus({preventScroll:true});
            } else if (e.key==='ArrowDown' || e.key==='ArrowUp') {
                if (options.hidden) expand(true);
                else choices.find(b=>b!==e.target)?.focus({preventScroll:true});
            } else {
                if (e.key==='Enter' || e.key===' ') e.stopPropagation();
                return;
            }
            e.preventDefault();
            e.stopPropagation();
        };
        return {
            update(value) {
                wrap.hidden=!value;
                if (!value) return expand(false);
                if (value!==destination) {
                    destination=value;
                    main.textContent='Switch to '+value;
                    for (const b of choices) b.setAttribute('aria-current',String(b.textContent===value));
                }
                const rect=box.getBoundingClientRect(),parent=wrap.offsetParent;
                const origin=parent && (parent!==document.body || getComputedStyle(parent).position!=='static') ?
                    parent.getBoundingClientRect() : {left:-root.scrollX,top:-root.scrollY};
                wrap.style.left=rect.left-origin.left+box.clientWidth-16+'px';
                wrap.style.top=rect.top-origin.top+box.clientHeight-16+'px';
            },
            dispose() {
                for (const event of ['pointerdown','focusin']) doc.removeEventListener(event,outside,true);
                wrap.remove();
            }
        };
    }
    let popoverId=0;
    const icons={
        country:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
        region:'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
        city:'M2 21h20M4 21V9h6m0 12V3h9v18M13 7h2m-2 4h2m-2 4h2M7 13v1m0 3v1',
        community:'M15 8a3 3 0 1 1-6 0 3 3 0 1 1 6 0M6 20v-2a6 5 0 0 1 12 0v2M5 6a3 3 0 0 0 0 6M2 19v-2q0-3 3-3M19 6a3 3 0 0 1 0 6M22 19v-2q0-3-3-3',
        project:'M3 10l9-7 9 7v10H3zM10 20v-6h4v6',
        garden:'M12 21v-7C12 8 16 5 22 5q-1 10-10 9C12 8 9 6 2 6q1 9 10 8M7 21h10'
    };
    function pinIcon(b,kind) {
        const icon=el(b,'span','trellis-pin-icon');
        icon.setAttribute('aria-hidden','true');
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
        const path=document.createElementNS(svg.namespaceURI,'path');
        svg.setAttribute('viewBox','0 0 24 24');path.setAttribute('d',icons[kind]);
        svg.append(path);icon.append(svg);
    }

    // A click promotes the hover preview to a persistent, non-modal dialog.
    function pinPopover(hud,container,details,zoom,controls,openGarden,adjustGarden) {
        let trigger;
        const card=el(container,'div','trellis-map-project');
        card.id='trellis-map-project-'+(++popoverId);
        card.setAttribute('role','dialog');
        const heading=el(card,'div','trellis-map-row'),name=el(heading,'strong');
        name.id=card.id+'-name';
        card.setAttribute('aria-labelledby',name.id);
        const dismiss=button(heading,'×',()=>close(true));
        dismiss.setAttribute('aria-label','Close pin details');
        const back=button(card,'← All locations',()=>{ selected=null;refresh();focusList(); });
        back.hidden=true;
        const list=el(card,'div','trellis-pin-list');
        const search=el(list,'input');
        search.type='search';search.placeholder='Search locations';
        search.setAttribute('aria-label','Search locations');
        const results=el(list,'small');
        results.setAttribute('role','status');
        const rows=el(list,'div','trellis-pin-rows');
        const labels=['Countries','Regions','Cities','Communities','Projects','Gardens'];
        let selected,choices;
        function focusList() {
            (search.hidden?rows.querySelector('button'):search)?.focus({preventScroll:true});
        }
        function filter() {
            const term=search.value.trim().toLocaleLowerCase();
            rows.replaceChildren();
            let total=0;
            for (const [depth,title] of labels.entries()) {
                const members=choices.filter(n=>n.depth===depth &&
                    [n.name,n.context].join(' ').toLocaleLowerCase().includes(term));
                if (!members.length) continue;
                total+=members.length;
                el(rows,'strong','',title);
                for (const node of members) {
                    const b=button(rows,'',()=>{
                        selected=node;sticky=true;refresh();
                        (openAction.hidden?enter:openAction).focus({preventScroll:true});
                    });
                    el(b,'span','',node.name+(node.approximate?' (approx.)':''));
                    el(b,'small','',[node.accessLabel,node.context].filter(Boolean).join(' · '));
                }
            }
            results.textContent=total ? total+' of '+choices.length+' locations' : 'No matching locations';
            position();
        }
        search.oninput=filter;
        list.onkeydown=e=>{
            const buttons=[...rows.querySelectorAll('button')];
            const index=buttons.indexOf(document.activeElement);
            if (e.key==='Enter' && e.target===search) {
                e.preventDefault(); buttons[0]?.click(); return;
            }
            if (!['ArrowUp','ArrowDown'].includes(e.key)) return;
            e.preventDefault();
            const next=e.key==='ArrowUp'?index-1:index+1;
            if(next<0 && !search.hidden) search.focus();
            else buttons[(next+buttons.length)%buttons.length]?.focus();
        };
        const type=el(card,'small','trellis-pin-type');
        const description=el(card,'p'), city=el(card,'div'), count=el(card,'div');
        const actions=el(card,'div','trellis-pin-actions');
        const openAction=button(actions,'Open garden',()=>{const node=selected||choices?.[0];if(!node)return;close();openGarden(node);});
        openAction.classList.add('trellis-map-open-garden');
        openAction.title='Open in Diagram view';
        openAction.hidden=true;
        const adjust=button(actions,'Adjust location',()=>{const node=selected||choices?.[0];if(!node)return;close();adjustGarden(node);});
        adjust.hidden=true;
        const enter=button(actions,'Zoom to garden',()=>{const node=selected||choices?.[0];if(!node)return;close();zoom(node);});
        enter.classList.add('trellis-map-project-zoom');
        let timer,sticky=false,returning=false;
        const contains=node=>trigger?.contains(node)||card.contains(node);
        function position() {
            const anchor=trigger.getBoundingClientRect(),rect=hud.getBoundingClientRect();
            const x=anchor.left-rect.left, y=anchor.top-rect.top;
            const left=Math.max(8,Math.min(x,rect.width-card.offsetWidth-8));
            const below=y+anchor.height+8, above=y-card.offsetHeight-8;
            const top=below+card.offsetHeight<=rect.height-8?below:Math.max(8,above);
            card.style.left=left+'px'; card.style.top=top+'px';
        }
        function refresh() {
            if (card.inert) return;
            const group=choices.length>1;
            const current=selected || (!group && choices[0]);
            list.hidden=!!current;
            actions.hidden=!current;
            back.hidden=!group || !current;
            enter.hidden=!current;
            if (!current) {
                name.textContent='Choose a location';
                openAction.hidden=adjust.hidden=true;
                type.textContent=description.textContent=city.textContent=count.textContent='';
                search.hidden=choices.length<=5;
                filter();return;
            }
            const info=details(current);
            name.textContent=current.name;
            type.textContent=[info.type,current.accessLabel,current.verified].filter(Boolean).join(' · ');
            description.textContent=info.description||'';
            city.textContent=info.city||'';
            count.textContent=info.count;
            enter.textContent=info.action;
            openAction.hidden=!openGarden || !current.item || !info.canOpen;
            adjust.hidden=!adjustGarden || !current.item || !info.canOpen;
            enter.hidden=current.depth===5 && !openAction.hidden;
            enter.title=current.depth===5?'Stay in the current geographic view':'';
            position();
        }
        function open(b,pin=false,nodes=b.nodes,selection=null) {
            if (b.inert || !b.isConnected) return;
            if (trigger!==b && trigger) close();
            if (controls && !controls.activate('pin',close)) return;
            trigger=b;
            choices=nodes;selected=selection;search.value='';
            clearTimeout(timer);
            sticky ||= pin;
            card.inert=false;
            trigger.setAttribute('aria-expanded','true');
            refresh();
            return true;
        }
        function close(restore=false) {
            clearTimeout(timer);
            controls?.release('pin');
            sticky=false;
            card.inert=true;
            trigger?.setAttribute('aria-expanded','false');
            selected=choices=null;
            rows.replaceChildren();search.value='';
            if (restore && trigger?.isConnected) {
                returning=true;trigger.focus({preventScroll:true});returning=false;
            }
        }
        function leave() {
            clearTimeout(timer);
            if (!sticky && !contains(document.activeElement)) timer=setTimeout(close,160);
        }
        card.onpointerleave=leave;
        card.onpointerenter=()=>clearTimeout(timer);
        function bind(b) {
            b.setAttribute('aria-haspopup','dialog');
            b.setAttribute('aria-controls',card.id);
            b.setAttribute('aria-expanded','false');
            b.onpointerenter=e=>{
                clearTimeout(timer);
                if (e.pointerType==='touch' || sticky) return;
                const token=controls?.previewToken();
                if (token===null) return;
                timer=setTimeout(()=>{
                    if (token===controls?.previewToken()) open(b);
                },200);
            };
            b.onpointerleave=()=>{if (!sticky) leave();};
            b.onfocus=()=>{if (!returning && b.matches(':focus-visible')) open(b);};
            b.onclick=e=>{
                if (sticky && trigger===b) return close();
                if (open(b,true) && !e.detail) {
                    if (!list.hidden) focusList();
                    else (openAction.hidden?enter:openAction).focus({preventScroll:true});
                }
            };
        }
        // Let a drag move the map under a pinned card. Only an outside click or
        // keyboard focus change should dismiss it.
        function outside(e) {
            if (e.type==='focusin' && !e.target.matches(':focus-visible')) return;
            if (!contains(e.target)) close();
        }
        function escape(e) {
            if (e.key==='Escape' && !card.inert) {
                e.preventDefault();e.stopPropagation();close(contains(document.activeElement));
            }
        }
        for (const event of ['click','focusin']) document.addEventListener(event,outside,true);
        document.addEventListener('keydown',escape,true);
        for (const event of ['pointerdown','mousedown','click','keydown','keyup','wheel'])
            card.addEventListener(event,e=>e.stopPropagation());
        close();
        return {bind,close,refresh,showGarden(markers,key){
            for (const b of markers.values()) {
                if (b.inert) continue;
                const node=b.nodes.find(n=>n.item?.key===key);
                if (!node) continue;
                if (open(b,true,b.nodes,node)) (openAction.hidden?enter:openAction).focus({preventScroll:true});
                return;
            }
        },update(b,changed){
            if (trigger!==b) return;
            if (b.inert || !b.isConnected) {
                close();trigger=null;
                for (const label of [name,type,description,city,count,enter]) label.textContent='';
            }
            else if(changed && !card.inert) {
                // Recollection rebuilds the nodes even when the selected
                // garden is still present in this group.
                if (selected?.item) {
                    selected=b.nodes.find(n=>n.item?.key===selected.item.key);
                    if (!selected) return close();
                    choices=b.nodes;
                    refresh();
                }
                else if (selected || choices.length>1 || b.nodes.length>1) close();
                else {choices=b.nodes;refresh();}
            }
            else if(!card.inert) position();
        },dispose(){
            close();
            for (const event of ['click','focusin']) document.removeEventListener(event,outside,true);
            document.removeEventListener('keydown',escape,true);
            card.remove();
        }};
    }


    function markers(s,candidates,w,h) {
        const seen=new Set();
        // During a fade the departing level is inert and cannot take over a group.
        const active=H.layout(candidates.filter(p=>!p.inert),w,h);
        const fading=H.layout(candidates.filter(p=>p.inert),w,h);
        for (const p of active.concat(fading)) {
            const {node,nodes,x,y,opacity,inert}=p,group=nodes.length>1;
            const key=(group?'group:':'pin:')+node.key;
            seen.add(key);
            let b=s.markers.get(key);
            if (!b) {
                b=button(s.pins,'',null);
                b.classList.add('trellis-map-pin');
                b.dataset.kind=group?'group':node.kind;
                pinIcon(b,node.kind);
                if (group || node.depth!==5) b.badge=el(b,'span','trellis-pin-count');
                b.label=el(b,'span','trellis-pin-label');
                s.popover.bind(b);
                s.markers.set(key,b);
            }
            const changed=b.nodes?.length!==nodes.length || nodes.some((n,i)=>n!==b.nodes[i]);
            if (changed) {
                b.node=node;b.nodes=nodes;
                if (b.badge) b.badge.textContent=group?nodes.length:node.children.length;
                const info=H.details(node);
                b.label.textContent=group?nodes.length+' locations':node.name+(node.approximate?' (approx.)':'');
                if (!group && node.accessLabel) el(b.label,'span','trellis-pin-role',node.accessLabel);
                b.setAttribute('aria-label',group?nodes.length+' locations, choose from list':
                    [node.name,node.accessLabel,info.type,info.count].filter(Boolean).join(', '));
            }
            if (b.inert!==inert) b.inert=inert;
            b.style.opacity=opacity;
            b.style.left=x+'px';b.style.top=y+'px';
            if (b.label.hidden!==p.hideLabel) b.label.hidden=p.hideLabel;
            s.popover.update(b,changed);
        }
        for (const [key,b] of s.markers) if (!seen.has(key)) {
            b.remove();s.popover.update(b);s.markers.delete(key);
        }
    }

    // One export per idle turn. Each record identifies one content revision.
    function previewCache(draw,valid,limit=48) {
        const cache=new Map(),queue=new Set();
        let pending=null;
        const idle=root.requestIdleCallback?.bind(root) || (fn=>root.setTimeout(fn,16));
        const cancel=root.cancelIdleCallback?.bind(root) || root.clearTimeout.bind(root);
        function remove(cell) {
            const record=cache.get(cell);
            if (!record) return;
            queue.delete(record);
            cache.delete(cell);
            if (record.loading) record.loading.onload=record.loading.onerror=null;
        }
        function pump() {
            if (pending!=null || !queue.size) return;
            pending=idle(()=>{
                pending=null;
                const record=queue.values().next().value;
                if (record) {
                    queue.delete(record);
                    if (valid(record.cell)) record.build(record);
                    else remove(record.cell);
                }
                pump();
            },{timeout:500});
        }
        function changed(record) {
            return !valid(record.cell) || record.access?.some(([cell,visible])=>visible!==record.check(cell));
        }
        return {
            limit,
            get(cell,check,build) {
                let record=cache.get(cell);
                if (record) cache.delete(cell);
                else {
                    if (cache.size>=limit) remove(cache.keys().next().value);
                    record={cell,check,build};
                    queue.add(record);
                    pump();
                }
                cache.set(cell,record);
                return record;
            },
            complete(record,image) {
                if (cache.get(record.cell)!==record) return;
                record.loading=null;
                if (changed(record)) remove(record.cell);
                else Object.assign(record,image);
                draw();
            },
            accessChanged:()=>[...cache.values()].some(changed),
            recheck() {
                for (const record of cache.values()) if (changed(record)) remove(record.cell);
            },
            delete:remove,
            dispose() {
                if (pending!=null) cancel(pending);
                for (const cell of cache.keys()) remove(cell);
            }
        };
    }

    function create({graph,readable,getSession}) {
        function mapContent(cell) {
            return readable(cell) && !['tiler_group','plant_tiler','lod_summary'].some(key=>cell.getAttribute?.(key)==='1');
        }
        function build(saved) {
            const s=getSession();
            if (!s) return;
            try {
                saved.access=[];
                const drawing=[];
                function visit(cell) {
                    const include=mapContent(cell);
                    saved.access.push([cell,include]);
                    if (!include) return;
                    drawing.push(cell);
                    for(const child of cell.children||[]) visit(child);
                }
                visit(saved.cell);
                if (!drawing.length) return;
                const {svg,x,y}=root.TrellisFieldRuntime.renderGarden(graph,drawing);
                // An SVG used as an image is passive and must not load external resources.
                for(const node of svg.querySelectorAll('script,foreignObject')) node.remove();
                for(const image of svg.querySelectorAll('image')) {
                    const href=image.getAttribute('href')||image.getAttributeNS('http://www.w3.org/1999/xlink','href')||'';
                    if(!href.startsWith('data:image/')) image.remove();
                }
                const width=parseFloat(svg.getAttribute('width')),height=parseFloat(svg.getAttribute('height'));
                if(!(width>0 && height>0)) return false;
                root.TrellisFieldRuntime.normalizePreviewColors(svg);
                const uri='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg));
                // Check before assigning src so a rejected preview never caches the policy's placeholder.
                const source=root.TrellisContentPolicy?.imageSource(uri);
                if (!source) return false;
                const image=saved.loading=new Image();
                image.onload=()=>s.previews.complete(saved,{image,width,height,x,y});
                image.onerror=()=>{saved.loading=null;};
                image.src=source;
            } catch { /* Use geometry until the next content revision. */ }
        }
        function previewGarden(ctx,item,point,scale,bearing) {
            if (!root.TrellisFieldRuntime?.renderGarden || !root.Graph) return false;
            const saved=getSession().previews.get(item.cell,mapContent,build);
            if (!saved.image) return false;
            ctx.save();ctx.translate(point.x,point.y);ctx.rotate((item.a.bearing-bearing)*Math.PI/180);
            ctx.scale(scale,scale);ctx.drawImage(saved.image,-saved.x,-saved.y,saved.width,saved.height);ctx.restore();
            return true;
        }
        /** Paint neighbouring diagrams as read-only geometry. Keep their children out of the live graph model. */
        function paintPlacement(ctx,editor,cell,map) {
            const a=editor?.previewPoint;
            if (!cell || !a || !editor.footprint || !readable(cell)) return;
            const lng=map.getCenter().lng,point=map.project([lng+S.wrap(a.lng-lng),a.lat]);
            paintGarden(ctx,{cell,a},point,S.scale(a.lat,map.getZoom()),map.getBearing(),true,editor.footprint);
        }
        function paintGarden(ctx,item,point,scale,bearing,geometryOnly=false,footprint=null) {
            if (!geometryOnly && previewGarden(ctx,item,point,scale,bearing)) return; // NEW
            const g=footprint || S.gardenBounds(item.cell);
            ctx.save(); ctx.translate(point.x,point.y); ctx.rotate((item.a.bearing-bearing)*Math.PI/180);
            ctx.scale(scale,scale); ctx.translate(-g.width/2,-g.height/2);
            function paint(cell,depth) {
                const r=depth ? cell.geometry : g;
                if (!r || cell.edge || !mapContent(cell) || footprint?.beds?.has(cell)) return;
                ctx.save();
                if (depth) ctx.translate(r.x,r.y);
                const style=String(cell.style||'');
                const angle=Number(/(?:^|;)rotation=([-.\d]+)/.exec(style)?.[1]||0);
                if (angle) {
                    ctx.translate(r.width/2,r.height/2);ctx.rotate(angle*Math.PI/180);ctx.translate(-r.width/2,-r.height/2);
                }
                ctx.fillStyle=/(?:^|;)fillColor=(#[a-f\d]{6})/i.exec(style)?.[1] || (depth?'#80b69370':'#d9edcd80');
                ctx.strokeStyle='#286349';ctx.lineWidth=1/scale;
                ctx.beginPath();
                if (/ellipse/.test(style)) ctx.ellipse(r.width/2,r.height/2,r.width/2,r.height/2,0,0,2*Math.PI);
                else ctx.rect(0,0,r.width,r.height);
                ctx.fill();ctx.stroke();
                if (scale*Math.max(r.width,r.height)>4) for (const child of cell.children || []) paint(child,depth+1);
                ctx.restore();
            }
            if (footprint) {
                ctx.translate(-footprint.dx,-footprint.dy);
                ctx.globalAlpha=.6;
                for (const child of item.cell.children || []) paint(child,1);
            } else paint(item.cell,0);
            ctx.restore();
        }
        function render(s,map,w,h,z,blend) {
            const items=s.hierarchy[5].map(n=>n.item).filter(Boolean),longitude=map.getCenter().lng,projected=new Map();
            let previewCount=0;
            const visible = coord => z>=6 || !map.transform?.isLocationOccluded?.(root.maplibregl.LngLat.convert(coord)); // Suppress far-side pins during the transition.
            const projectPoint=coord=>map.project([longitude+S.wrap(coord[0]-longitude),coord[1]]);
            const branch=s.hold?.branch;

            const selected=node=>node.key===branch || node.key.startsWith(branch+'/');
            const scoped=branch && s.hierarchy[s.depth].some(selected);
            if (s.canvas.width!==w) s.canvas.width=w;
            if (s.canvas.height!==h) s.canvas.height=h;
            s.canvas.style.opacity=1-blend;
            const ctx=s.canvas.getContext('2d');
            ctx.clearRect(0,0,w,h);
            const painted=scoped && s.depth===5 ?
                s.hierarchy[5].filter(selected).map(node=>node.item).filter(Boolean) : items;
            if (blend<1) for (const item of painted) {
                if (s.placementCell===item.cell) continue;
                const point=projectPoint([item.a.lng,item.a.lat]),k=S.scale(item.a.lat,z);
                projected.set(item,point);
                const g=S.gardenBounds(item.cell),r=Math.hypot(g.width,g.height)*k/2;
                if (z>=6 && r>=14 && point.x>=-r && point.y>=-r && point.x<=w+r && point.y<=h+r)
                    paintGarden(ctx,item,point,k,map.getBearing(),previewCount++>=s.previews.limit);
            }
            const candidates=[];
            paintPlacement(ctx,s.placement,s.placementCell,map);
            function add(nodes,opacity,inert) {
                if (s.placement) return;
                for(const node of nodes) {
                    // A project can span several places in the hierarchy. Its live
                    // garden items identify the whole project across those branches.
                    if (s.hold?.projectOnly && !node.item) continue;
                    if (!inert && scoped && !selected(node)) continue;
                    if (!visible(node.coord)) continue;
                    const {x,y}=projected.get(node.item) || projectPoint(node.coord);
                    if (x<0||x>w||y<0||y>h) continue;
                    candidates.push({node,x,y,opacity,inert});
                }
            }
            if (s.depth<4) add(s.hierarchy[s.depth],1,false);
            else {
                if (blend>0 || s.collapsed) add(s.hierarchy[4],blend,!s.collapsed);
                if (blend<1 || !s.collapsed) add(s.hierarchy[5],1-blend,s.collapsed);
            }
            markers(s,candidates,w,h);
        }
        return {paintGarden,paintPlacement,render};
    }
    root.TrellisGeographicRenderer={viewSwitch,pinPopover,create,markers,previewCache,el,button};
})(window);
