// The badges, bounds and drill-down targets all come from the same authorized leaves.
(function(root) {
    'use strict';
    const kinds=['country','region','city','community','project','garden'];
    const thresholds=[3.5,6.5,10,13,18.5];
    const zooms=[2,5,8.5,11.5,16,21];
    function level(zoom,previous) {
        let index=previous??0;
        while(index<5 && zoom>=thresholds[index]+(previous==null?0:.15)) index++;
        while(index>0 && zoom<thresholds[index-1]-(previous==null?0:.15)) index--;
        return index;
    }
    function build(state,id,title) {
        const {items,blocked,locate=()=>({})}=state;
        const view=root.TrellisProjectAccess?.mapView(state,id) || state;
        const {projects,communities}=view;
        const sources=new Map(), memberships=new Map();
        for (const c of communities) if (c.joined!==false) for (const p of c.gardens) {
            if (!memberships.has(p.diagramId) || p.joined) memberships.set(p.diagramId,c);
            if (p.mapPreviews?.length && !sources.has(p.diagramId))
                sources.set(p.diagramId,{name:p.name,points:p.mapPreviews,published:true});
        }
        for (const p of projects) if (!blocked?.has(p.diagramId) && !p.departing && p.available && Array.isArray(p.mapGardens))
            sources.set(p.diagramId,{name:p.name,points:p.mapGardens});
        if (view.includeCurrent!==false && !blocked?.has(id)) sources.set(id,{name:title,points:items.filter(i=>i.a).map(i=>({...i.a,name:i.name,item:i}))});
        const tree={key:'',children:new Map()},levels=kinds.map(()=>[]);
        function child(parent,depth,key,name) {
            const part=JSON.stringify([depth,key]);
            if (!parent.children.has(part)) {
                const node={key:parent.key+'/'+part,depth,kind:kinds[depth],name,children:new Map(),points:[]};
                node.context=parent.name ? [parent.name,parent.context].filter(Boolean).join(' · ') : '';
                parent.children.set(part,node);
                levels[depth].push(node);
            }
            return parent.children.get(part);
        }
        for (const [diagramId,source] of sources) {
            const community=memberships.get(diagramId);
            source.points.forEach((point,i)=>{
                const {lng,lat,item}=point;
                if (!Number.isFinite(lng)||!Number.isFinite(lat)||Math.abs(lng)>180||Math.abs(lat)>85.051129) return;
                const area=locate(lng,lat);
                const path=[];
                let parent=tree;
                for (const [depth,place] of [area.country,area.region,area.city].entries()) {
                    const label=place?.name || 'Unassigned '+kinds[depth];
                    parent=child(parent,depth,place?.id??null,depth===2 && place?'Near '+label:label);
                    if (place) parent.placeId=place.id;
                    path.push(parent);
                }
                if (community) {
                    parent=child(parent,3,community.id,community.name);
                    path.push(parent);
                }
                const project=child(parent,4,diagramId,source.name);
                project.diagramId=diagramId;
                const row=view.entries?.get(diagramId);
                if (row && (row.projectOwnership===1 || row.accessRole)) {
                    project.accessLabel=root.TrellisProjectAccess.label(row);
                    project.verified=root.TrellisProjectAccess.verified(row);
                }
                project.independent=!community;
                project.current=diagramId===id && !blocked?.has(diagramId);
                const identity=item?.key ?? (item?.cell?.id!=null ?
                    [item.page?.getId?.()??item.page?.id??'',item.cell.id] : [source.published?'public':'saved',i,lng,lat]);
                const garden=child(project,5,identity,point.name||source.name+' · Garden '+(i+1));
                if (project.accessLabel) {
                    garden.accessLabel=project.accessLabel;
                    garden.verified=project.verified;
                }
                garden.item=item;
                if (!source.published && !item && point.corners?.length===4) garden.corners=point.corners;
                garden.published=!!source.published;
                garden.approximate=point.visibility==='approximate';
                for (const node of [...path,project,garden]) node.points.push([lng,lat]);
            });
        }
        for (const nodes of levels) for (const node of nodes) {
            node.children=Array.from(node.children.values());
            // A lone pin must retain the exact published number, including decimal grid rounding.
            if (node.points.length===1) {node.coord=node.points[0];continue;}
            const [a,b]=root.TrellisSpatial.extent(node.points);
            node.coord=[(a[0]+b[0])/2,(a[1]+b[1])/2];
        }
        levels[3].push(...levels[4].filter(p=>p.independent));
        return levels;
    }
    // Rank project access across the entire globe, including the far side. A
    // project may have separate pins in several cities of the same country.
    function earthDestination(levels,{lng,lat}) {
        const candidates=[],rad=Math.PI/180,cos=Math.cos(lat*rad);
        for (const country of levels[0]) {
            if (country.placeId==null) continue;
            const ids=new Set(),regions=new Set(),cities=new Set();
            let current=false,nearest=Infinity;
            for (const region of country.children) for (const city of region.children) {
                const projects=city.children.flatMap(n=>n.kind==='community'?n.children:n);
                for (const project of projects) for (const garden of project.children) {
                    if (garden.published) continue;
                    ids.add(project.diagramId);
                    current ||= project.current;
                    regions.add(region);
                    cities.add(city);
                    // The haversine orders great-circle distances across the date line too.
                    const [x,y]=garden.coord;
                    const d=Math.sin((y-lat)*rad/2)**2+cos*Math.cos(y*rad)*Math.sin((x-lng)*rad/2)**2;
                    nearest=Math.min(nearest,d);
                }
            }
            if (!ids.size) continue;
            const [region]=regions,[city]=cities;
            const node=cities.size===1 && city.placeId!=null ? city :
                regions.size===1 && region.placeId!=null ? region : country;
            candidates.push({node,count:ids.size,current,nearest});
        }
        candidates.sort((a,b)=>b.count-a.count || b.current-a.current || a.nearest-b.nearest ||
            a.node.key.localeCompare(b.node.key));
        return candidates[0]?.node;
    }
    function details(node) {
        const n=node.children.length;
        const amount=(num,singular,plural=singular+'s')=>num+' '+(num===1?singular:plural);
        const labels=['Region','City','Community','Project','Garden'];
        const type=['Country','Region / state','City (approximate)','Community','Project','Garden'][node.depth];
        if (node.depth===5) return {type,count:node.approximate?'Approximate location':node.item?'':'Read-only location',action:'Zoom to garden'};
        if (node.depth===2) {
            const groups=node.children.filter(c=>c.kind==='community').length;
            const parts=[];
            if(groups) parts.push(amount(groups,'community','communities'));
            if(n>groups) parts.push(amount(n-groups,'independent project'));
            return {type,count:parts.join(' · '),action:'Zoom to '+parts.join(' and ')};
        }
        const name=labels[node.depth].toLowerCase(),plural=node.depth===1?'cities':name+'s';
        return {type,count:amount(n,name,plural),action:'Zoom to '+(n===1?name:plural)};
    }
    // Layout is a projection of one level. Membership and drill-down counts
    // remain properties of the original hierarchy, never of a screen cluster.
    function layout(pins,w,h) {
        const size=40,grid=new Map(),positions=new Map(),markers=[];
        const key=(x,y)=>Math.floor(x/size)+','+Math.floor(y/size);
        for (const pin of pins) {
            const x=Math.max(22,Math.min(w-26,pin.x)),y=Math.max(22,Math.min(h-22,pin.y));
            // Another marker can appear on the opposite side of an existing
            // group. Reuse the first assignment for coincident entries.
            const point=x+','+y;
            let hit=positions.get(point);
            for(let i=-1;i<=1 && !hit;i++) for(let j=-1;j<=1;j++) {
                const p=grid.get(key(x+i*size,y+j*size));
                if (p && Math.abs(p.x-x)<size && Math.abs(p.y-y)<size) { hit=p; break; }
            }
            if (hit) {positions.set(point,hit);hit.nodes.push(pin.node);continue;}
            const marker={...pin,x,y,nodes:[pin.node]};
            positions.set(point,marker);
            grid.set(key(x,y),marker);
            markers.push(marker);
        }
        for (const p of markers) {
            p.hideLabel=p.x>w-145;
            for(let i=0;i<=5 && !p.hideLabel;i++) for(let j=-1;j<=1;j++) {
                const q=grid.get(key(p.x+i*size,p.y+j*size));
                if (q && q.x>p.x && q.x-p.x<165 && Math.abs(q.y-p.y)<32) {p.hideLabel=true;break;}
            }
        }
        return markers;
    }
    root.TrellisMapHierarchy={build,level,zooms,details,layout,earthDestination};
})(typeof window==='undefined'?globalThis:window);
