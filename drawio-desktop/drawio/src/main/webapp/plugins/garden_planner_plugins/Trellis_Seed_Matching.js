/** Private annual sourcing and Exchange suggestions. All trade actions open existing review forms. */
(function (root) {
    const core = root.TrellisSeedMatchingCore, S = root.TrellisSeedsCore;
    function el(tag, text, cls) {
        const node = document.createElement(tag);
        if (text != null) node.textContent = text;
        if (cls) node.className = cls;
        return node;
    }
    const box = (cls, ...nodes) => { const n = el('div', null, cls); n.append(...nodes.filter(Boolean)); return n; };
    const row = (...nodes) => box('seed-between', ...nodes);
    const line = (name, hint) => box('seed-lines', el('strong', name), hint && el('small', hint));
    const chip = (text, cls = '') => el('span', text, 'seed-tag ' + cls);
    const field = (name, input) => { const n = el('label', name); n.append(input); return n; };
    function input(value, min = 0, max = Number.MAX_SAFE_INTEGER) {
        const n = el('input'); n.type = 'number'; n.min = min; n.max = max; n.step = 1; n.value = value; n.required = true; return n;
    }
    function picker(items, value, onChange) {
        const node = el('select');
        for (const item of items) { const option = el('option', item.label); option.value = item.id; node.append(option); }
        node.value = value; node.addEventListener('change', () => onChange(node.value)); return node;
    }
    function styles() {
        if (document.getElementById('trellis-seed-sourcing-style')) return;
        const style = el('style'); style.id = 'trellis-seed-sourcing-style';
        style.textContent = `
        .seed-scope{container-type:inline-size;overflow-wrap:anywhere;--seed-border:var(--trellis-surface-border,#e2d9cc);--seed-bg:var(--trellis-surface-canvas,#faf7f0);--seed-blue:var(--trellis-blue,#2563eb)}
        .seed-scope *{min-width:0;box-sizing:border-box}
        .seed-scope h3,.seed-scope h4,.seed-scope p{margin:0!important;line-height:1.45}
        .seed-scope :is(label,.seed-lines){display:grid;gap:4px;font-size:14px}
        .seed-scope small,.seed-subtle{font-size:13px;color:var(--trellis-surface-muted-ink,inherit);line-height:1.45}
        .seed-scope :is(input,select){max-width:100%;padding:6px 8px;min-height:32px}
        .seed-scope input[type=number]{width:100px}
        .seed-scope :is(.seed-stack,.seed-detail,.seed-choices){display:grid;align-content:start;gap:14px}
        .seed-scope .seed-between,.seed-scope .seed-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
        .seed-scope .seed-between{justify-content:space-between}
        .seed-scope .seed-actions{align-items:end;gap:8px}
        .seed-scope .seed-actions button[aria-pressed=true]{font-weight:700!important;box-shadow:inset 0 -3px var(--seed-blue)!important;background:var(--trellis-blue-soft,#eff6ff)!important}
        .seed-scope .seed-split{display:grid;grid-template-columns:minmax(230px,1fr) minmax(0,1.9fr);gap:16px;align-items:start}
        .seed-scope .seed-detail,.seed-scope .seed-choices button{padding:16px;border:1px solid var(--seed-border);border-radius:8px}
        .seed-scope .seed-choices{gap:8px}
        .seed-scope .seed-choices button{white-space:normal!important;display:flex!important;align-items:center;justify-content:flex-start!important;text-align:left!important;gap:12px;width:100%;padding:14px 12px!important;min-height:65px;background:var(--trellis-surface-base,#fffdfa)!important;color:inherit!important;border:1px solid var(--seed-border)!important}
        .seed-scope .seed-choices button[aria-pressed=true]{background:var(--trellis-blue-soft,#eff6ff)!important;border-color:var(--seed-blue)!important;box-shadow:inset 3px 0 var(--seed-blue)!important}
        .seed-scope .trellis-crop-thumbnail{width:42px!important;height:42px!important;object-fit:contain;flex:none}
        .seed-scope .seed-note,.seed-scope .seed-metrics>div{padding:12px;background:var(--seed-bg);border-radius:7px}
        .seed-scope .seed-note{display:grid;gap:8px}
        .seed-scope .seed-tag{border-radius:16px;background:var(--seed-bg);padding:4px 9px;font-size:12px;font-weight:600}
        .seed-scope .seed-good{color:var(--trellis-green,#198149)}
        .seed-scope .seed-divider,.seed-scope details{border-top:1px solid var(--seed-border);padding-top:12px}
        .seed-scope summary{font-weight:600;cursor:pointer}
        .seed-scope details>div{margin-top:10px}
        .seed-scope .seed-meter{display:flex;gap:3px;height:10px;border-radius:5px;overflow:hidden}
        .seed-scope .seed-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(100px,1fr));gap:8px}
        .seed-scope .seed-metrics strong{font-size:18px}
        .seed-scope .seed-key{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:5px}
        .seed-scope .seed-back{display:none!important}
        .seed-scope .seed-pair{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;text-align:center;gap:8px}
        .seed-scope .seed-pair .seed-note{justify-items:center;align-self:stretch}
        @container(max-width:675px){
          .seed-scope .seed-split{grid-template-columns:1fr}
          .seed-scope .seed-split:not(.seed-focused) .seed-detail,.seed-scope .seed-focused .seed-choices{display:none}
          .seed-scope .seed-back{display:block!important;justify-self:start}
          .seed-scope .seed-actions label{flex:1 1 135px}
          .seed-scope .seed-actions label select{width:100%}
          .seed-scope .seed-detail{padding:12px}
        }
        @container(max-width:420px){.seed-scope .seed-pair{grid-template-columns:1fr}.seed-scope .seed-metrics{grid-template-columns:1fr 1fr}}
        `;
        document.head.append(style);
    }
    function art(r, hint, thumbnail) {
        const node = box('seed-actions');
        thumbnail?.(node, r.name.split(/ · | \/ /)[0]);
        node.append(line(r.name,hint)); return node;
    }
    function bar(entries) {
        const track = box('seed-meter'), stats = box('seed-metrics');
        for (const [label,n,color] of entries) {
            if (n) { const segment = el('span'); segment.style.flex = String(n); segment.style.background = color; track.append(segment); }
            const labelNode = el('small',label), dot = el('i',null,'seed-key'); dot.style.background = color; labelNode.prepend(dot);
            stats.append(box('seed-lines',labelNode,el('strong',n)));
        }
        return box('seed-lines',track,stats);
    }
    function listDetail({ items, selected, onSelect, focused, onBack, button, thumbnail, describe, detail }) {
        const list = box('seed-choices'), panel = box('seed-detail');
        panel.setAttribute('aria-live','polite');
        for (const item of items) {
            const data = item.row || item, control = button('',() => onSelect(item),'open');
            control.append(art(data, describe(item),thumbnail));
            control.setAttribute('aria-pressed',String(item === selected)); list.append(control);
        }
        const back = button('‹ Back to list',onBack,'open'); back.classList.add('seed-back'); panel.append(back);
        detail(panel,selected);
        return box('seed-split' + (focused ? ' seed-focused' : ''),list,panel);
    }

    function mount({ panel, home, view, button, thumbnail, projects, communities, options, identityId, open, request, respond, shop }) {
        styles(); panel.classList.add('seed-scope');
        const summary = el('section',null,'seed-scope exchange-section'); home.before(summary);
        const preferred = options.matchProjectId || options.garden?.diagramId || options.ui?.getCurrentFile?.()?.__trellisLibraryProject?.diagramId || options.ui?.editor?.graph?.__trellisSharing?.context?.().diagramId;
        let projectId = projects.find(g => g.diagramId === preferred)?.diagramId || projects[0]?.diagramId || '';
        let year = Number(options.year) || new Date().getFullYear(), communityId = options.communityId || '', generation = 0;
        let methodFilter='', result, filter = 0, selected, focused = false, disposed = false, timer, requested = options.seedKey;
        const service = root.trellisExchange;
        const filters = ['All matches','Find seeds','Share surplus','Swaps','Personal requests'];
        const accepts = (m,i) => [true,m.kind === 'shortage',m.kind === 'surplus',m.options?.some(o => o.swap),m.kind === 'personal'][i];
        const actions = (t,fn,primary = false) => {
            const b = button(t,()=>view.run(fn),'open'); if (primary) b.classList.add('exchange-primary'); return b;
        };
        function choose(n, target) { filter = n; selected = target; focused = !!target; render(); }
        function tools() {
            const project = picker(projects.map(p => ({id:p.diagramId,label:p.name})),projectId,v => { projectId=v; refresh(); });
            const selectedYear = input(year,1900,9999);
            selectedYear.addEventListener('change',() => { if (selectedYear.reportValidity()) { year=Number(selectedYear.value); refresh(); } });
            const community = picker([{id:'',label:'All communities'},...communities.map(c => ({id:c.id,label:c.name}))],communityId,v => { communityId=v; refresh(); });
            const methods=picker([{id:'',label:'All methods'},...Object.entries(root.TrellisFulfillmentCore?.methods||{}).map(([id,label])=>({id,label}))],methodFilter,v=>{methodFilter=v;selected=null;refresh();});
            return box('seed-actions',field('Project',project),field('Planning year',selectedYear),field('Community',community),field('Receive by',methods),button('Refresh',()=>refresh(),'open'));
        }
        function description(m) {
            if (m.kind === 'personal') return 'Personal request · '+m.shortage+' seeds';
            if (m.kind === 'surplus') return m.row.spare+' spare · '+m.requests.length+' wanted listing'+(m.requests.length===1?'':'s');
            const swap = m.options.find(o => o.swap && o.suggested);
            return m.shortage+' needed · '+(swap ? 'Swap for '+swap.swap.stock.name : m.options.length ? m.options.length+' community offer'+(m.options.length===1?'':'s') : 'Supplier packs');
        }
        function detail(host,m) {
            const r=m.row;
            host.append(row(art(r,m.kind==='personal'?'Personal request':m.kind==='surplus'?'Available to share':year+' · '+r.incoming+' incoming · '+r.pending+' pending',thumbnail),
                chip(m.kind==='surplus'?r.spare+' spare':m.shortage+' seeds needed')));
            if (m.kind==='surplus') {
                host.append(box('seed-note',el('span',r.stock+' in stock − '+(r.stock-r.reserved-r.spare)+' protected − '+r.reserved+' reserved = '+r.spare+' spare')));
                for (const reply of m.requests) {
                    const w=reply.want;
                    host.append(row(line(w.name || r.name,[w.communityName,w.area,w.seeds+' wanted'].filter(Boolean).join(' · ')),
                        actions('Offer '+reply.seeds+' seeds',()=>respond(reply,projectId))));
                }
                return;
            }
            if (m.kind==='personal') host.append(box('seed-note',el('span','Your published request is separate from planned shortages and your shopping list.')));
            if (m.options.some(o=>o.alternative)) {
                const exact = m.options.reduce((n,o)=>n+(o.alternative?0:o.suggested),0);
                host.append(bar([['Exact variety',exact,'#48865b'],['Substitutes',m.shortage-exact-m.remaining,'#d89530'],['Unmatched',m.remaining,'#aba296']]));
            }
            const suggestions = m.options.filter(o => (!methodFilter || o.method?.method===methodFilter) && (filter !== 3 || o.swap));
            let pending=false;
            for (const o of suggestions.slice().sort((a,b)=>Number(a.uncertain)-Number(b.uncertain)||Number(!a.suggested)-Number(!b.suggested))) {
                if (o.uncertain && !pending) { host.append(el('h4','Needs confirmation'));pending=true; }
                const offer=o.offer, paid=o.category==='sale';
                const hint=[offer.sourceName,offer.communityName,offer.area].filter(Boolean).join(' · ');
                const action = actions(o.swap?'Review swap':o.alternative?'Review alternative':paid?'Review purchase':'Review free seeds',()=>request(m,o,projectId),o===suggestions[0]);
                const block=box('seed-stack seed-divider',row(line(o.seeds+' × '+(offer.name || r.name),hint),chip(o.swap?'Reciprocal swap':root.TrellisExchangeCore.seedTermsLabel(offer.terms),'seed-good')));
                if (o.method) block.append(el('small',root.TrellisFulfillmentCore.describe(o.method)));
                if (o.back) block.append(el('small','Return swap · '+root.TrellisFulfillmentCore.describe(o.back)));
                if (o.alternative) block.append(el('small','Alternative for '+r.name+'. Review the allocation in Year Plan once agreed.'));
                if (o.swap) {
                    const side = (title,item,n) => box('seed-note',el('strong',title),art(item,n+' seeds',thumbnail));
                    block.append(box('seed-pair',side('You receive',{name:offer.name || r.name},o.seeds),el('strong','⇄'),side('You offer',o.swap.stock,o.swap.seeds)),
                        el('small','This grower requested '+o.swap.want.seeds+'. You would have '+(o.swap.stock.spare-o.swap.seeds)+' spare seeds left.'));
                }
                if (paid) block.append(el('small','Whole lot · '+(o.seeds-(o.suggested||o.useful))+' extra seeds'+(o.estimate?' · Estimated '+o.cost.toFixed(2)+' '+result.currency:o.cost==null?' · Conversion unavailable':'')));
                block.append(row(el('small',o.suggested?'Covers '+o.suggested+' seeds':o.uncertain?'Needs confirmation':'Another option'),action)); host.append(block);
            }
            if (m.kind==='shortage') {
                const pack = r.packs.map(p=>p.supplier+' · '+p.packs+' × '+p.size+(p.estimate==null?' · Price unavailable':' · '+p.estimate+' '+p.currency)).join(' / ');
                host.append(box('seed-note',row(line('Supplier packs',pack || 'Review products in Supplies'),actions('Shopping list',()=>shop(projectId,year)))));
            }
        }
        function render() {
            if (disposed) return;
            const holder=box('seed-stack',row(el('h3','Seed matches'),tools()));
            panel.replaceChildren(holder);
            const top=box('seed-stack',row(el('h4','Seed matches'),tools())); summary.replaceChildren(top);
            if (!result) return;
            if (result.reason) { for (const node of [holder,top]) node.append(el('p',result.reason)); return; }
            const all=methodFilter?result.matches.filter(m=>m.options?.some(o=>o.method?.method===methodFilter)):result.matches;
            const grouped=filters.map((_,i)=>all.filter(m=>accepts(m,i)));
            for (const m of grouped[1].slice(0,3)) top.append(row(art(m.row,description(m),thumbnail),button('Review',()=>{open();choose(0,m);},'open')));
            const links=box('seed-actions');
            for (const i of [0,2,3,4]) if (grouped[i].length) links.append(button(filters[i]+' ('+grouped[i].length+')',()=>{open();choose(i);},'open'));
            top.append(all.length?links:el('p','No matching offers or requests in this selection.'));
            const tabs=box('seed-actions');
            filters.forEach((name,i)=>{ const control=button(name+' '+grouped[i].length,()=>choose(i),'open'); control.setAttribute('aria-pressed',String(filter===i)); tabs.append(control); });
            holder.append(tabs);
            const items=grouped[filter];
            if (!items.includes(selected)) selected=items[0];
            if (items.length) holder.append(listDetail({items,selected,button,thumbnail,focused,onBack:()=>choose(filter),onSelect:m=>choose(filter,m),describe:description,detail}));
            else holder.append(el('p','No matching listings for this selection. You can still browse the community directory.'));
            for (const warning of result.warnings) { holder.append(el('p',warning)); top.append(el('small',warning)); }
        }
        async function refresh() {
            const token=++generation;
            result={reason:projectId?'Checking community listings…':'Choose an owned project to see matches.'}; render();
            if (!projectId || disposed) return;
            try {
                const fresh=await service.seedMatches({projectId,year,communityId,expectedIdentityId:identityId,...(methodFilter?{receiveBy:methodFilter}:{})});
                if (disposed || generation!==token) return;
                if (fresh.identityId!==identityId) { view.destroy(); return; }
                result=fresh;
                const target=requested || selected?.row.id;
                selected=result.matches.find(m=>m.row.id===target);
                focused=!!(selected && (requested || focused)); requested=null;
            } catch(error) { if (generation!==token || disposed) return; result={reason:error.message}; }
            render();
        }
        const invalidate=()=>{ if (!disposed) { generation++; clearTimeout(timer); timer=setTimeout(refresh,350); } };
        root.addEventListener('trellisOwnerPlanningChanged',invalidate);
        root.addEventListener('trellisCurrencyChanged',invalidate);
        view.onClose(()=>{disposed=true;generation++;clearTimeout(timer);root.removeEventListener('trellisOwnerPlanningChanged',invalidate);root.removeEventListener('trellisCurrencyChanged',invalidate);});
        refresh();
        return { refresh, invalidate, show(project,season,key) { open(); projectId=project;year=season;filter=0;requested=key;return refresh(); } };
    }
    /** Join the active document's native task cards to their stable, page-qualified accounting keys. */
    function taskRows(ui, workspace, year) {
        const graph = ui.editor.graph, model = graph.getModel(), facts = root.TrellisOwnerWorkspace.facts(ui);
        const keys = workspace.gardens().map(g => workspace.cellKey(g));
        const page = ui.currentPage?.getId?.() || ui.currentPage?.node?.getAttribute('id') || '';
        const cards = new Map();
        for (const cell of Object.values(facts.cells)) {
            const a = cell.attributes;
            if (!['seedling_starting','direct_sowing'].includes(a.task_type_id)) continue;
            for (const ref of String(a.linkedTo || '').split(',')) cards.set(JSON.stringify([cell.pageId,ref.trim(),a.scheduler_task_key || cell.id]),cell);
        }
        return root.TrellisOwnerWorkspaceCore.sowings(facts.cells,keys,workspace.snapshot).filter(t=>t.year===year).map(task=>{
            const [pageId] = JSON.parse(task.gardenKey), [source,scheduler] = JSON.parse(JSON.parse(task.id)[1]);
            const match = cards.get(JSON.stringify([pageId,source,scheduler])), a = match?.attributes || {};
            const garden = facts.cells[task.gardenKey].attributes;
            return { ...task, garden:garden.garden_name || garden.label || 'Garden', date:a.completed || a.start || '',
                cell:match && page===pageId ? model.getCell(match.id) : null };
        });
    }
    // Only show recorded characteristics. Missing agronomic data does not imply equality.
    function varietyTraits(references, item) {
        for (const ref of (Array.isArray(references) ? references : [references])) {
            if (!ref) continue;
            const definitions = ref.version===2 ? root.TrellisReferenceCore.resolveReference(ref) : ref;
            const heads = definitions.manifests?.[definitions.current]?.heads;
            const values = id => definitions.revisions?.[heads?.[id]]?.data;
            const plant = values(item.cropRef), variety = values(item.varietyRef);
            if (!plant || item.varietyRef && !variety) continue;
            let custom = variety?.overrides_json || {};
            if (typeof custom === 'string') { try { custom=JSON.parse(custom); } catch (_) { custom={}; } }
            const p = {...plant,...custom,...custom?.overrides};
            const metric = (n,unit) => Number(n)>0 ? Number(n)+' '+unit : '';
            return {
                'Germination':metric(p.days_germ,'days'),
                'Maturity':metric(p.days_maturity,'days') || variety?.maturity_class,
                'Spacing':metric(p.spacing_x_cm || p.spacing_cm,'cm'),
                'Row spacing':metric(p.spacing_y_cm,'cm'),
                'Yield':metric(p.yield_per_plant_kg,'kg/plant')
            };
        }
        return {};
    }
    async function plan({ view, workspace, options, button, thumbnail, cropChoices, openExchange }) {
        styles(); view.body.classList.add('seed-scope');
        const {ui,year} = options, graph = ui.editor.graph, snapshot = workspace.snapshot;
        const projectId=workspace.gardenRef.diagramId, owner=snapshot.owner?.ownerIdentityId;
        const controls=box('seed-stack'); view.body.append(controls);
        let rows=[], tasks=[], selected, filter=0, focused=false, warnings=[], names={};
        const name = r=>names[core.key(r)] || rows.find(x=>x.id===core.key(r))?.name || r.varietyRef || r.cropRef;
        const detailBlock=(label,info,expanded=false)=>{
            const section=el('details'); section.open=expanded;
            section.append(el('summary',label+' · '+info));return section;
        };
        function find(r) {
            workspace.assertCurrent();
            view.destroy();
            return openExchange({ ...options, matchProjectId:projectId, seeds:true, matchSeeds:true, seedKey:r?.id });
        }
        async function load() {
            workspace.assertCurrent();
            const references=snapshot.workspaceReferences || snapshot.references;
            names=Object.fromEntries(cropChoices(references).map(c=>[core.key(c),c.label]));
            warnings=[]; tasks=[];
            try { tasks=taskRows(ui,workspace,year); } catch(error) { warnings.push(error.message); }
            let data;
            if (workspace.managed && root.trellisExchange?.seedMatches) {
                try {
                    data=await root.trellisExchange.seedMatches({projectId,year,annualOnly:true,expectedIdentityId:owner});
                } catch(error) { warnings.push(error.message); }
            }
            if (view.isClosed()) return;
            workspace.assertCurrent();
            if (data && owner && data.identityId!==owner) {view.destroy();return;}
            if (data && data.revision!==snapshot.revision) {
                controls.replaceChildren(el('p','Your inventory changed. Reopen Year Plan to review the current stock.'));
                return;
            }
            if (data) { rows=data.rows; warnings.push(...data.warnings); }
            else {
                const requirements=tasks.filter(t=>!t.completed).map(t=>({id:t.id,ref:t.cropRef,varietyRef:t.varietyRef,gardenKey:t.gardenKey,garden:t.garden,quantity:t.plannedSeeds,needDate:t.date,section:'seeds'}));
                rows=core.annual({workspace:snapshot,year,references,requirements,names,incomplete:!!warnings.length});
            }
            rows.forEach(r=>{if(names[r.id])r.name=names[r.id];});
            selected=rows.find(r=>r.id===selected?.id);
            render();
        }
        function describe(r) {
            const info = r.shortage ? r.shortage+' short' : r.spare ? r.spare+' spare' : 'Covered';
            return [info,r.assignment && r.planned ? percent(r)+' substituted' : r.incoming ? r.incoming+' incoming' : r.stock+' in stock'].join(' · ');
        }
        const percent = r=>Math.round(1000*r.assignment.seeds/Math.max(1,r.planned))/10+'%';
        function editAssignment(host,r,choices) {
            const count=input(r.assignment?.seeds || 0, r.usedAlternative);
            const pickerNode=picker(choices.map(c=>({id:c.id,label:c.name})), r.assignment ? core.key(r.assignment.source) : choices[0].id, update);
            const differences=box('seed-lines'), refs=snapshot.workspaceReferences || snapshot.references;
            const before=varietyTraits(refs,r);
            const preview=el('p');preview.setAttribute('aria-live','polite');
            if (r.usedAlternative) pickerNode.disabled=true;
            function update(){
                const source=choices.find(c=>c.id===pickerNode.value), current=r.assignment && core.key(r.assignment.source)===source.id ? r.assigned + r.assignedIncoming : 0;
                const after=varietyTraits(refs,source);
                differences.replaceChildren();
                for (const key of Object.keys(before)) {
                    if (before[key] !== after[key]) differences.append(row(el('small',key),el('strong',(before[key] || 'Unknown')+' → '+(after[key] || 'Unknown'))));
                }
                if (source.unassignedIncoming || r.assignedIncoming) differences.append(el('small','Only received seeds can be sown. Cancelled agreements reopen the shortage.'));
                count.max=r.usedAlternative+Math.min(r.required,current+source.spare+source.unassignedIncoming);
                const n=count.valueAsNumber;
                preview.textContent=count.checkValidity() ? Math.round(n*1000/Math.max(1,r.planned))/10+'% of '+r.planned+' planned seeds · '+Math.max(0,r.required-n+r.usedAlternative-r.free-r.incomingUsed-r.orders)+' still needed' :
                    'Assign between '+count.min+' and '+count.max+' uncommitted seeds.';
            }
            count.addEventListener('input',update);update();
            const save=button('Apply to year plan',()=>view.run(async()=>{
                if(!count.reportValidity())return;
                const source=choices.find(c=>c.id===pickerNode.value);
                const portable=({cropRef,varietyRef})=>({cropRef,varietyRef});
                if(!r.assignment && !count.valueAsNumber) {render();return;}
                S.allocate(snapshot.seeds,snapshot.plans,snapshot.workspaceReferences || snapshot.references,year,{target:portable(r),source:portable(source),seeds:count.valueAsNumber,includeIncoming:!!(source.unassignedIncoming || r.assignedIncoming)});
                await workspace.save({kind:'seeds.allocate',year,data:{target:portable(r),source:portable(source),seeds:count.valueAsNumber,includeIncoming:!!(source.unassignedIncoming || r.assignedIncoming)}});
                await load();
            }),'confirm');
            host.replaceChildren(line('Annual substitution',r.name+' · '+year),field('Use seeds from',pickerNode),field('Seeds assigned for the year',count),
                box('seed-note',preview),differences,el('p','Check differences in germination, spacing, maturity and yield. Your planting labels, dates and production forecast stay unchanged.'),
                box('seed-actions',button('Cancel',render,'open'),save));
        }
        function sow(host,r,t) {
            const used=r.history.find(h=>h.id===t.id), assignment=r.assignment, stock=assignment && rows.find(x=>x.id===core.key(assignment.source));
            if (!used && t.completed || t.mix && (!assignment || core.key(t.mix)!==core.key(assignment.source))) {
                view.status.textContent='Save pending task changes and reopen the year plan to reconcile this sowing.';return;
            }
            const actual=used || t, mixed=actual.mix?.seeds || 0, a=input(actual.seeds-mixed), b=input(mixed,0,r.assigned+(used?.mix?.seeds||0));
            const output=el('p');output.setAttribute('aria-live','polite');
            const date=el('input'), now=new Date();
            date.type='date';date.required=true;
            date.max=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
            date.value=t.sownDate || date.max;
            const note=el('input');note.type='text';note.value=t.cell.getAttribute('card_note') || '';
            const manager=graph.__trellisTaskManager;
            function update() {
                const total=a.valueAsNumber+b.valueAsNumber;
                output.textContent=a.checkValidity() && b.checkValidity() ? total+' seeds used · '+t.plannedSeeds+' planned'+(total?' · '+Math.round(100*b.valueAsNumber/total)+'% substituted':''):'Check the two seed counts.';
            }
            for(const n of [a,b])n.addEventListener('input',update);update();
            async function refreshTask(message) {
                if(workspace.managed) {
                    host.replaceChildren(el('p',message+' Save the project to refresh accepted inventory and sowing records.'),button('Return to Year Plan',view.destroy,'open'));
                    return;
                }
                const local = await root.TrellisOwnerWorkspace.open(ui,options.garden);
                Object.assign(snapshot,local.snapshot);await load();
            }
            const undo=t.completed && manager.reopenSowing && button('Undo sowing',()=>view.run(async()=>{
                workspace.assertCurrent();
                if(!manager.reopenSowing(t.cell))throw new Error('Review the current task on its board before reopening this sowing.');
                await refreshTask('The task is back in To do.');
            }),'danger');
            const confirm=button(t.completed?'Save correction':'Save sowing',()=>view.run(async()=>{
                if(!date.reportValidity()||!a.reportValidity()||!b.reportValidity())return;
                workspace.assertCurrent();
                const total=a.valueAsNumber+b.valueAsNumber, mix=b.valueAsNumber?{...assignment.source,seeds:b.valueAsNumber}:null;
                if(mix && (b.valueAsNumber>r.assigned+(used?.mix?.seeds||0) || a.valueAsNumber>Math.max(0,r.stock+(used?.seeds||0)-(used?.mix?.seeds||0)))) throw new Error('Only received varieties can be recorded in this mix.');
                if(!manager.recordSowing(t.cell,total,mix,note.value,date.value))throw new Error('Complete the sowing on its task board, then review seed use.');
                await refreshTask('Sowing recorded on the task.');
            }),'confirm');
            const original=stock && button('Use original variety only',()=>{a.value=t.plannedSeeds;b.value=0;update();},'open');
            host.replaceChildren(art(r,[t.garden,t.date].filter(Boolean).join(' · '),thumbnail),box('seed-actions',field('Date sown',date),field('Note',note)),
                row(el('h4','Seeds used'),original),field(r.name,a));
            if(stock)host.append(field(stock.name+' · '+b.max+' assigned seeds available',b));
            host.append(box('seed-note',output),el('small','Saving completes this task and records the varieties actually sown. The map keeps the original variety.'),
                box('seed-actions',undo,button('Cancel',render,'open'),confirm));
        }
        function detail(host,r) {
            const schedule=tasks.filter(t=>core.key(t)===r.id);
            const sowingCount=Math.max(schedule.length,r.sowings.length+r.history.length);
            host.append(row(art(r,r.planned+' seeds planned · '+(sowingCount?sowingCount+' sowing'+(sowingCount===1?'':'s')+' · ':'')+year,thumbnail),chip(r.shortage?r.shortage+' short':r.spare?r.spare+' spare':'Covered')),
                bar([['In stock',r.available,'#49855b'],['Incoming',r.incomingUsed+r.orders,'#4a82c5'],['Substitute',r.assigned+r.assignedIncoming,'#d89530'],['Still needed',r.shortage,'#b0a597']]));
            const choices=rows.filter(c=>c.cropRef===r.cropRef && c.id!==r.id && (c.spare || c.unassignedIncoming || r.assignment && core.key(r.assignment.source)===c.id));
            if(r.assignment || choices.length && snapshot.plans[year] && r.planned) {
                const info=box('seed-note',row(line('Annual substitution',r.assignment?r.assignment.seeds+' '+name(r.assignment.source)+' · '+percent(r)+' of '+r.planned+' planned seeds':'Choose a variety in stock or agreed for delivery.'),
                    choices.length && button(r.assignment?'Adjust allocation':'Assign substitute',()=>editAssignment(host,r,choices),'open')));
                info.append(el('small',r.review?'Some assigned stock is unavailable. Review this allocation.':'Applies across sowings. Planting labels stay unchanged.'));
                host.append(info);
            }
            const need=detailBlock('Requirements',r.required+' left to sow');
            for(const s of r.sowings)need.append(row(line(s.garden,s.date),el('span',s.seeds+' seeds')));
            if(!r.sowings.length)need.append(el('div','No outstanding scheduled sowings.'));
            const inventory=detailBlock('Available inventory',r.entered?r.stock+' in stock':'Stock not entered');
            inventory.append(el('div',r.before+' for earlier years · '+r.after+' for later years · '+r.reserved+' reserved · '+r.spare+' spare'));
            const incoming=detailBlock('Incoming seeds',(r.incoming+r.assignedIncoming)+' agreed · '+r.pending+' pending · '+r.orders+' on order');
            for(const d of r.deliveries)incoming.append(row(line(d.name || r.name,d.status),el('span',d.seeds+' seeds')));
            if(r.assignedIncoming)incoming.append(el('div',r.assignedIncoming+' incoming '+name(r.assignment.source)+' assigned to this variety.'));
            if(!r.deliveries.length && !r.assignedIncoming)incoming.append(el('div','No recorded incoming Exchange seeds.'));
            const history=detailBlock('Sown so far',r.history.reduce((n,h)=>n+h.seeds,0)+' seeds',true);
            if(r.archived)history.append(el('div',r.archived+' planned seeds accounted for by archived sowings.'));
            const taskAction=t=>t?.cell && graph.__trellisTaskManager?.recordSowing ? button(t.completed?'Edit sowing':'Record sowing',()=>sow(host,r,t),'open'):el('small','Open the source task board');
            for(const effect of r.history) {
                const task=schedule.find(t=>t.id===effect.id), n=effect.mix?.seeds||0;
                history.append(row(line((effect.seeds-n)+' '+r.name+(n?' + '+n+' '+name(effect.mix):''),[task?.garden,task?.date || effect.date].filter(Boolean).join(' · ')),taskAction(task)));
            }
            for(const t of schedule.filter(t=>!t.completed)) history.append(row(line(t.garden+' · '+t.plannedSeeds+' planned',t.date),taskAction(t)));
            if(!r.history.length&&!schedule.length)history.append(el('div','No linked sowing tasks yet.'));
            host.append(need,inventory,incoming,history);
        }
        function render() {
            const lists=[rows.filter(r=>r.planned||r.spare||r.history.length),rows.filter(r=>r.shortage),rows.filter(r=>r.spare)];
            const visible=lists[filter], tabs=box('seed-actions');
            ['All varieties','Short','Spare'].forEach((label,i)=>{
                const b=button(label+' '+lists[i].length,()=>{filter=i;focused=false;render();},'open');
                b.setAttribute('aria-pressed',String(i===filter));tabs.append(b);
            });
            controls.replaceChildren(row(tabs,workspace.managed && button('Find seed matches',()=>find(selected),'open')));
            for(const msg of warnings)controls.append(el('p',msg));
            if(!snapshot.plans[year])controls.append(el('p','Publish this year’s plan to allocate substitutes. Existing sowing tasks are shown below.'));
            if(!visible.length){controls.append(el('p','No varieties in this group.'));return;}
            if(!visible.includes(selected))selected=visible.find(r=>r.assignment)||visible[0];
            controls.append(listDetail({items:visible,selected,button,thumbnail,focused,describe,detail,onSelect:r=>{selected=r;focused=true;render();},onBack:()=>{focused=false;render();}}));
        }
        await load();
    }
    root.TrellisSeedMatching=Object.freeze({mount,plan});
})(typeof window !== 'undefined' ? window : globalThis);
