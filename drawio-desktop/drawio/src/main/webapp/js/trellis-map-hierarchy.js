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
    function build({items,projects,communities,blocked,locate=()=>({})},id,title) {
        const sources=new Map(), memberships=new Map();
        for (const c of communities) if (c.joined!==false) for (const p of c.gardens) {
            if (!memberships.has(p.diagramId) || p.joined) memberships.set(p.diagramId,c);
            if (p.mapPreviews?.length && !sources.has(p.diagramId))
                sources.set(p.diagramId,{name:p.name,points:p.mapPreviews,published:true});
        }
        for (const p of projects) if (!blocked?.has(p.diagramId) && !p.departing && p.available && Array.isArray(p.mapGardens))
            sources.set(p.diagramId,{name:p.name,points:p.mapGardens});
        sources.set(id,{name:title,points:blocked?.has(id)?[]:items.filter(i=>i.a).map(i=>({...i.a,name:i.name,item:i}))});
        const tree={key:'',children:new Map()},levels=kinds.map(()=>[]);
        function child(parent,depth,key,name) {
            const part=JSON.stringify([depth,key]);
            if (!parent.children.has(part)) {
                const node={key:parent.key+'/'+part,depth,kind:kinds[depth],name,children:new Map(),points:[]};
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
                    path.push(parent);
                }
                if (community) {
                    parent=child(parent,3,community.id,community.name);
                    path.push(parent);
                }
                const project=child(parent,4,diagramId,source.name);
                project.independent=!community;
                project.current=diagramId===id;
                const garden=child(project,5,i,point.name||source.name+' · Garden '+(i+1));
                garden.item=item;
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
    // Search successive square rings. Never merge overlapping markers into a synthetic level.
    function layout(pins,w,h) {
        const used=new Map(),step=48;
        const key=(x,y)=>Math.floor(x/step)+','+Math.floor(y/step);
        function free(x,y) {
            for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) {
                const p=used.get(key(x+i*step,y+j*step));
                if (p && Math.abs(p.x-x)<step && Math.abs(p.y-y)<step) return false;
            }
            return true;
        }
        for (const p of pins) {
            const cx=Math.max(22,Math.min(w-26,p.x)),cy=Math.max(22,Math.min(h-22,p.y));
            let found=false;
            for(let r=0;r<=Math.ceil(Math.max(w,h)/step)&&!found;r++) {
                for(let i=-r;i<=r&&!found;i++) for(let j=-r;j<=r;j++) {
                    if(Math.max(Math.abs(i),Math.abs(j))!==r) continue;
                    const x=cx+i*step,y=cy+j*step;
                    if(x<20||x>w-22||y<20||y>h-20||!free(x,y)) continue;
                    p.x=x;p.y=y;used.set(key(x,y),p);found=true;break;
                }
            }
        }
        return pins;
    }
    root.TrellisMapHierarchy={build,level,zooms,details,layout};
})(typeof window==='undefined'?globalThis:window);
