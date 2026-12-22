/** Project-wide fulfillment settings and the shared buyer review control. */
(function(root) {
    'use strict';
    const F = root.TrellisFulfillmentCore;
    const css = `
    .tf {container-type:inline-size;color:var(--trellis-surface-ink);--line:var(--exchange-line,#dbcdbb);--accent:var(--trellis-blue,#2455cb);--tint:var(--trellis-blue-soft,#eff6ff);--paper:var(--trellis-surface-base,#fffdfa);--wash:color-mix(in srgb,currentColor 4%,var(--paper));font-size:14px;line-height:1.45}
    .tf * {min-width:0;box-sizing:border-box}
    .tf :is(h2,h3,p) {margin:0}
    .tf small {color:var(--trellis-surface-muted,#756553);line-height:1.4;display:block;font-size:13px}
    .tf :is(button,input,select) {font:inherit}
    .tf :is(input:not([type=checkbox],[type=radio]),select,.tf-dropdown) {width:100%;height:36px;border:1px solid var(--trellis-control-border,#aa9075)!important;border-radius:6px;padding:5px 8px; color:inherit!important;background:var(--paper)!important}
    .tf :is(input[type=checkbox],input[type=radio]) {width:16px;height:16px;accent-color:var(--accent);margin:0;flex:none}
    .tf .tf-flex {display:flex;gap:10px;align-items:center}
    .tf.tf-col {display:grid;gap:14px;align-content:start}
    .tf .tf-flex>select[aria-label=Project] {width:auto;max-width:220px}
    .tf .tf-wrap {flex-wrap:wrap}
    .tf .tf-between {justify-content:space-between}
    .tf .tf-col {display:grid;gap:12px;align-content:start}
    .tf .tf-layout {display:grid;grid-template-columns:minmax(0,1.42fr) minmax(315px,1fr);gap:16px;align-items:start}
    .tf .tf-tabs {background:var(--wash);border-bottom:1px solid var(--line);padding:6px 10px 6px 0}
    .tf .tf-tabs button,.tf .tf-plain {margin:0;background:transparent!important;color:inherit!important;border:0!important;box-shadow:none!important;font-weight:400;white-space:normal;height:auto}
    .tf button.tf-link {color:var(--accent)!important;padding:2px}
    .tf .tf-tabs button[aria-pressed=true] {background:var(--tint)!important;border-bottom:3px solid var(--accent)!important;font-weight:650;border-radius:6px 6px 0 0}
    .tf .tf-panel {border:1px solid var(--line);border-radius:10px}
    .tf .tf-section+.tf-section {border-top:1px solid var(--line)}
    .tf .tf-section {padding:13px}
    .tf .tf-head {flex:1;justify-content:flex-start!important;text-align:left!important;padding:0!important;min-height:35px}
    .tf .tf-head strong {font-size:16px}
    .tf .exchange-icon {width:20px;height:20px;color:var(--trellis-green,#46825b)}
    .tf .tf-toggle {width:37px;height:21px;flex:none;position:relative;border:0!important;border-radius:20px;padding:0;background:var(--trellis-surface-muted,#786956)!important}
    .tf .tf-toggle[aria-checked=true] {background:var(--accent)!important}
    .tf .tf-toggle:before {content:'';position:absolute;top:3px;left:3px;width:15px;height:15px;border-radius:50%;background:var(--paper)}
    .tf .tf-toggle[aria-checked=true]:before {left:19px}
    .tf .tf-fields {display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(min(155px,100%),1fr))}
    .tf .tf-group {display:grid;align-items:end;gap:7px;grid-template-columns:1.6fr 1.25fr .85fr .95fr 22px}
    @container (min-width:506px) {
        .tf .tf-group+.tf-group .tf-field {font-size:0;gap:0}
        .tf .tf-group+.tf-group .tf-field :is(input,button,select) {font-size:13px}
    }
    .tf .tf-group button.tf-remove {width:22px;padding:0;min-height:36px;font-size:20px}
    .tf .tf-field {display:grid;gap:5px;align-content:start;font-size:13px}
    .tf .tf-dropdown {display:flex;justify-content:space-between;align-items:center;text-align:left;overflow:hidden}
    .tf .tf-dropdown span {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .tf .tf-pop {margin:0;border:1px solid var(--line);border-radius:8px;padding:10px;background:var(--paper);color:inherit;box-shadow:0 8px 25px #0003;overflow:auto}
    .tf .tf-pop label {display:flex;align-items:center;gap:9px;padding:6px;cursor:pointer}
    .tf .tf-pop label:hover,.tf .tf-method:has(:checked) {background:var(--tint);border-color:var(--accent)}
    .tf .tf-art {display:grid;place-items:center;border-radius:8px;background:var(--wash);height:96px}
    .tf .tf-art img {height:85px}
    .tf .tf-method {display:flex;align-items:center;gap:9px;padding:9px;border:1px solid var(--line);border-radius:7px}
    .tf .tf-method span {flex:1}
    .tf .tf-total {border-top:1px solid var(--line);padding-top:12px;font-size:16px}
    .tf .tf-note {font-weight:600;overflow-wrap:anywhere}
    @container (max-width:880px) {.tf .tf-layout {grid-template-columns:1fr}}
    @container (max-width:505px) {.tf .tf-group {grid-template-columns:1fr 1fr}.tf .tf-group+.tf-group {border-top:1px solid var(--line);padding-top:10px}.tf .tf-field{width:100%}}
    `;
    const el = (tag, cls, ...nodes) => {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        n.append(...nodes.filter(v=>v != null)); return n;
    };
    const box = (...children) => el('div','tf-col',...children);
    const row = (...children) => el('div','tf-flex tf-between tf-wrap',...children);
    const flex = (...children) => el('div','tf-flex',...children);
    const hint = text => el('small','',text);
    const bold = text => el('strong','',text);
    const field = (name, control) => {
        control.setAttribute('aria-label',name);
        return el('div','tf-field',name,control);
    };
    const button = (name,click,cls='tf-plain tf-link') => {
        const n = el('button',cls,name); n.type='button'; n.onclick=click; return n;
    };
    function select(items,value,change) {
        const n=el('select');
        for(const [id,label] of items) n.add(new Option(label,id));
        n.value=value; n.onchange=()=>change(n.value); return n;
    }
    function check(name,checked,change) {
        const n=el('input'); n.type='checkbox'; n.checked=checked; n.onchange=()=>change(n.checked);
        return el('label','tf-flex',n,name);
    }
    function multi(label,values,countries,used,change) {
        const pop=el('div','tf-pop'), list=el('div'), search=el('input');
        const trigger=button('',()=>{
            const rect=trigger.getBoundingClientRect(), above=root.innerHeight-rect.bottom<240 && rect.top>root.innerHeight-rect.bottom;
            pop.style.width=Math.min(root.innerWidth-24,Math.max(260,rect.width))+'px';
            pop.style.maxHeight=Math.min(330,(above?rect.top:root.innerHeight-rect.bottom)-16)+'px';
            pop.style.left=Math.max(8,Math.min(rect.left,root.innerWidth-parseFloat(pop.style.width)-12))+'px';
            pop.style.top=above?'auto':rect.bottom+4+'px';
            pop.style.bottom=above?root.innerHeight-rect.top+4+'px':'auto';
            search.value=''; render(); pop.showPopover(); (countries?search:list.querySelector('input'))?.focus();
        },'tf-dropdown');
        pop.popover='auto'; pop.ontoggle=()=>trigger.setAttribute('aria-expanded',String(pop.matches(':popover-open')));
        const items=countries?[['*','Worldwide'],...F.countries.map(c=>[c.code,c.name])]:[1,2,3,4,5,6,0].map(i=>[i,F.days[i]]);
        function update() {
            const text=countries?items.filter(([k])=>values.includes(k)).map(([,name])=>name).join(', '):F.dayText(values);
            trigger.replaceChildren(el('span','',text||'Choose…'),'⌄'); trigger.title=text;
        }
        function render() {
            list.replaceChildren();
            for(const [id,name] of items) {
                if(used?.has(id)||countries && ![name,id].some(s=>s.toLowerCase().includes(search.value.trim().toLowerCase())))continue;
                const line=check(name,values.includes(id),enabled=>{
                    if(enabled && (id==='*'||values.includes('*'))) values.length=0;
                    if(enabled) values.push(id); else values.splice(values.indexOf(id),1);
                    for(const input of list.querySelectorAll('input'))input.checked=values.includes(input.key);
                    update(); change();
                });
                line.firstChild.key=id; list.append(line);
            }
            if(!list.children.length)list.append(hint('No available destinations.'));
        }
        if(countries) {
            search.type='search'; search.placeholder='Search countries'; search.setAttribute('aria-label','Search countries');
            search.oninput=render; pop.append(search);
        }
        update(); pop.append(list,button('Done',()=>{pop.hidePopover();trigger.focus();}));
        const wrap=field(label,trigger); wrap.append(pop); return wrap;
    }
    const countries = F.countries.map(c=>[c.code,c.name]);
    function locationControls(info,obj,key,render) {
        const value=obj[key], code=value?.country || '';
        const places=info.cities.filter(c=>c.country===code);
        const city=el('input'), options=el('datalist'); options.id='tf-city-'+root.crypto.randomUUID();
        city.setAttribute('list',options.id); city.value=value?.name || ''; city.placeholder='Search cities'; city.disabled=!code;
        const suggest=()=>{
            options.replaceChildren();
            for (const item of places.filter(c=>c.name.toLowerCase().includes(city.value.toLowerCase())).slice(0,75)) options.append(new Option(item.name,item.name));
        };
        city.oninput=suggest; suggest();
        city.onchange=()=>{
            obj[key]=places.find(c=>c.name===city.value) || {country:code,name:city.value.trim()}; render();
        };
        const choice=select([['','Select country'],...countries],code,selected=>{
            obj[key]=selected?{country:selected,name:''}:null;render();
        });
        return el('div','tf-fields',field('Country',choice),field('City or town',city),options);
    }
    function preview(host, farm, prefs, personal, project, showMatches, selected) {
        let destination=prefs.location?.country || farm.center?.country || '', amount=3.5;
        const art=el('img'); art.src='img/crops/tomato-thumbnail.webp'; art.alt='';
        const body=box(), review=box();
        const choose=select([['','Select country'],...countries],destination,code=>{destination=code;selected='';draw();});
        const price=el('input'); price.type='number';price.min='0';price.step='any'; price.value=String(amount);
        price.oninput=()=>{amount=Number(price.value);draw();};
        host.replaceChildren(row(bold('Listing preview'),showMatches?button('View matches →',showMatches):null),
            el('div','tf-fields',field('Preview for',choose),field('Example price · '+farm.currency,price)),
            el('div','tf-art',art),row(bold('Cherokee Purple tomato'),hint('25 seeds · '+(project||'Sample listing'))),body,review);
        function draw() {
            const location=destination===prefs.location?.country?prefs.location:destination?{country:destination}:null;
            const rows=F.options(farm,{...prefs,location},amount,farm.currency);
            if(!personal)rows.sort((a,b)=>Object.keys(F.methods).indexOf(a.method)-Object.keys(F.methods).indexOf(b.method));
            body.replaceChildren(personal?'How this farm matches your preferences':'How would you like to receive it?');
            const chosen=rows.find(r=>r.method===selected)||rows[0];
            for(const item of rows) {
                const radio=el('input');radio.type='radio';radio.name='tf-preview';radio.checked=chosen===item;
                radio.onchange=()=>{selected=item.method; draw();};
                const label=el('span','',bold(F.methods[item.method]),hint([item.level?F.labels[item.level]:'',item.reason].filter(Boolean).join(' · ')));
                body.append(el('label','tf-method',radio,label,item.currency?F.format(item.fee,farm.currency):'—'));
            }
            review.replaceChildren();
            if(!chosen) return review.append(hint('Enable a method to preview this listing.'));
            const group=farm.groups.find(g=>g.codes.includes(destination)) || farm.groups.find(g=>g.codes.includes('*'));
            if(chosen.method==='ship' && group?.rate==='flat' && group.over)review.append(hint('Free shipping on orders of '+F.format(group.over,farm.currency)+' or more.'));
            const total=row(bold('Total'),bold(chosen.currency?F.format(chosen.total,farm.currency):'To confirm')); total.classList.add('tf-total');review.append(total);
        }
        draw();return draw;
    }
    async function mount(host, view, icon, showMatches, identityId) {
        const api=root.trellisExchange, info=await api.setup();
        if(view.isClosed() || info.identityId!==identityId)return;
        const session={identityId,generation:info.generation};
        let projectId=info.projects[0]?.diagramId, personal=!projectId, saved, farm, prefs=info.preferences, address='', expanded='ship', busy=false;
        const sheet=el('div','tf tf-col'), note=el('div','tf-note'); note.role='status';
        host.replaceChildren(el('style','',css),sheet);
        const projects=info.projects.map(p=>[p.diagramId,p.name.replace(/ \/ My inventory$/,'')]);
        async function load() {
            const id=projectId;
            sheet.replaceChildren(hint('Loading settings…'));
            const data=id?await api.settings({...session,projectId:id}):{admin:false};
            if(id!==projectId || view.isClosed()) return;
            saved=data;
            reset();
        }
        function reset() {
            farm=structuredClone(saved.farm||F.empty(info.currency||'USD'));
            address=saved.address||''; prefs=structuredClone(info.preferences);
            expanded=farm.pickup&&!farm.ship?'pickup':farm.delivery&&!farm.ship?'delivery':'ship';
            note.textContent='';render();
        }
        async function save() {
            if(busy)return;
            busy=true;note.textContent='Saving…';sheet.inert=true;
            try {
                if(personal) {
                    const result=await api.settings({...session,preferences:F.preferences(prefs)});
                    info.preferences=result.preferences;
                } else {
                    const policy=F.policy({...farm,...(farm.ship?{}:{groups:[]}),...(farm.pickup&&!farm.appointment?{}:{windows:[]}),revision:(saved.farm?.revision||0)+1});
                    if(policy.pickup&&!address.trim()) throw Error('Enter the private pickup address.');
                    saved=await api.settings({...session,projectId,farm:policy,address});
                    farm=structuredClone(saved.farm);
                }
                note.textContent=personal?'Receiving preferences saved.':'Farm settings saved.';
                render();
            } catch(error) {note.textContent=error.message;}
            finally {busy=false;sheet.inert=false;}
        }
        function render() {
            const projectCity=info.projects.find(p=>p.diagramId===projectId)?.location;
            const area=box(), controls=box(), side=el('div','tf-col tf-section tf-panel'), sections=el('div','tf-panel');
            const project=select(projects,projectId,id=>{projectId=id;return view.run(load);});
            project.setAttribute('aria-label','Project');
            const title=row(el('h2','','Exchange settings'),projectId?flex('Project',project):null);
            const tab=(label,mode)=>{
                const n=button(label,()=>{personal=mode;note.textContent='';render();},'tf-plain');
                n.setAttribute('aria-pressed',String(personal===mode));return n;
            };
            const tabs=row(flex(projectId?tab('Farm settings',false):null,tab('My receiving preferences',true)),hint(personal?'Private · Only you': 'All gardens · '+(saved.admin?'Project admin':'View only')));
            tabs.classList.add('tf-tabs');
            const editable=personal||saved.admin && saved.address!==null;
            sheet.replaceChildren(title,tabs,el('div','tf-layout',controls,side));
            const obj=personal?prefs:farm;
            const refresh=preview(side,farm,prefs,personal,projects.find(([id])=>id===projectId)?.[1],projectId&&showMatches?()=>showMatches(projectId):null,personal?'':expanded);
            const update=()=>{note.textContent='';refresh();};
            function input(label,obj,key,type='number',optional=false) {
                const n=el('input'); n.type=type;n.value=obj[key]??'';
                if(type==='number'){n.min='0';n.step='any';if(optional)n.placeholder='—';}
                n.oninput=()=>{obj[key]=type==='number'?optional&&!n.value?null:Number(n.value):n.value;update();};
                return field(label,n);
            }
            const fields=(...items)=>el('div','tf-fields',...items);
            const weekdays=(key,label)=>multi(label,obj[key],false,null,update);
            function shipping() {
                const groups=box();
                farm.groups.forEach((g,i)=>{
                    // Re-evaluate other groups on open, including edits made without closing the section.
                    const used={has:id=>farm.groups.some(other=>other!==g&&other.codes.includes(id))};
                    const remove=button('×',()=>{farm.groups.splice(i,1);render();},'tf-plain tf-remove'); remove.setAttribute('aria-label','Remove group '+(i+1));
                    const rate=select([['flat','Flat rate'],['free','Free'],['quote','By quote']],g.rate,v=>{g.rate=v;render();});
                    groups.append(el('div','tf-group',multi('Ships to',g.codes,true,used,update),field('Shipping cost',rate),
                        g.rate==='flat'?input('Fee',g,'fee'):hint('—'),g.rate==='flat'?input('Free over',g,'over','number',true):hint('—'),remove));
                });
                const add=button('+ Add country group',()=>{farm.groups.push({codes:[],rate:'flat',fee:0,over:null});render();});
                groups.append(row(add,hint('Worldwide covers all other countries.')),fields(input('Dispatch within (days)',farm,'dispatch'),
                    field('Currency',select([...new Set([farm.currency,...(info.codes||[])])].map(k=>[k,k]),farm.currency,v=>{farm.currency=v;render();}))));
                return groups;
            }
            function local(method) {
                const panel=box(input('Public area',farm,'area','text'),locationControls(info,farm,'center',render),
                    hint('Use a public city center for distance estimates. Pickup and delivery share this area.'));
                if(projectCity)panel.append(button('Use project city · '+projectCity.name,()=>{farm.center=structuredClone(projectCity);render();}));
                if(method==='pickup') {
                    const n=el('input'); n.value=address; n.oninput=()=>{address=n.value;update();};
                    if(saved.admin)panel.append(field('Private pickup address · Shared after acceptance',n));
                    panel.append(check('By appointment',farm.appointment,value=>{farm.appointment=value;render();}));
                    if(!farm.appointment) {
                        panel.append(weekdays('pickupDays','Pickup days'),fields(input('From',farm,'start','time'),input('Until',farm,'end','time')));
                        (farm.windows||[]).forEach((w,i)=>{
                            panel.append(multi('Pickup days · Window '+(i+2),w.days,false,null,update),
                                fields(input('From',w,'start','time'),input('Until',w,'end','time')),
                                button('Remove window',()=>{farm.windows.splice(i,1);render();}));
                        });
                        panel.append(button('+ Add pickup window',()=>{(farm.windows||=[]).push({days:[],start:'13:00',end:'16:00'});render();}));
                    }
                } else panel.append(weekdays('deliveryDays','Delivery days'),fields(input('Radius (mi)',farm,'radius'),input('Fee · '+farm.currency,farm,'fee'),input('Minimum order',farm,'minimum')),
                    field('Currency',select([...new Set([farm.currency,...(info.codes||[])])].map(k=>[k,k]),farm.currency,v=>{farm.currency=v;render();})));
                return panel;
            }
            if(personal) {
                area.classList.add('tf-section','tf-panel');
                area.append(bold('Your location'),locationControls(info,prefs,'location',render),
                    hint('Your city and weekly availability stay private. Shipping requests include the destination country.'));
                if(projectCity)area.append(button('Use project city · '+projectCity.name,()=>{prefs.location=structuredClone(projectCity);render();}));
                area.append(bold('How can you receive items?'));
                for(const [key,name] of Object.entries(F.methods)) {
                    area.append(check(name,prefs[key],value=>{prefs[key]=value;render();}));
                    if(prefs[key]&&key==='pickup')area.append(fields(input('Maximum pickup miles',prefs,'max'),weekdays('pickupDays','Pickup days')));
                    if(prefs[key]&&key==='delivery')area.append(weekdays('deliveryDays','Delivery days'));
                }
            } else {
                area.append(sections,hint('Changes apply to new requests across this project. Existing agreements and published farm shares keep their terms.'));
                for(const [key,label] of Object.entries(F.methods)) {
                    const open=expanded===key, enabled=farm[key], panel=el('div','tf-section tf-col');
                    const text=el('span','',bold(label));
                    if(!open)text.append(hint(enabled?F.summary({...farm,ship:false,pickup:false,delivery:false,[key]:true}).split(' · ').slice(1).join(' · '):'Off'));
                    const head=button(flex(icon(key),text),()=>{expanded=open?'':key;render();},'tf-head tf-plain');
                    head.setAttribute('aria-expanded',String(open));
                    const toggle=button('',()=>{
                        farm[key]=!enabled;expanded=enabled?'':key;
                        if(key==='ship'&&!enabled&&!farm.groups.length)farm.groups.push({codes:[],rate:'flat',fee:0,over:null});
                        render();
                    },'tf-toggle');
                    toggle.role='switch';toggle.setAttribute('aria-checked',String(enabled));toggle.setAttribute('aria-label',label);toggle.disabled=!editable;
                    panel.append(flex(head,toggle,open?'⌃':'⌄'));
                    if(open&&enabled) {
                        const body=key==='ship'?shipping():local(key);
                        if(!editable)body.querySelectorAll('input,select,button').forEach(n=>n.disabled=true);
                        panel.append(body);
                    } else if(open)panel.append(hint(editable?'Turn on '+label.toLowerCase()+' to set options.':'Currently unavailable.'));
                    sections.append(panel);
                }
            }
            controls.append(area,note);
            if(editable) controls.append(flex(button(personal?'Save preferences':'Save settings',save,'exchange-primary'),button('Discard changes',reset,'')));
            else controls.append(hint(saved.admin?'The address is unavailable on this device.':'A project administrator can change these settings.'));
        }
        await load();
    }
    async function review(form, fields, listing, communityId, identityId, initialMethod, initialProject, selectedLines) {
        const api=root.trellisExchange, info=await api.setup({receivingOnly:true,projectId:initialProject});
        if(info.identityId!==identityId) throw Error('Reopen Exchange after switching identity.');
        const farm=listing.fulfillment, prefs=info.preferences, body=box(), status=hint(''), controls=box();
        const style=el('style','',css); status.role='status';
        const scope=el('div','tf tf-col tf-panel tf-section',style,bold('How would you like to receive it?'),controls,body,status);
        form.append(scope);
        let method=initialMethod, quote, reviewed, revision=0;
        const offers=()=>selectedLines().map(({listing,seeds})=>({id:listing.id,listingDigest:listing.listingDigest,seeds}));
        function render() {
            const seq=++revision;
            controls.replaceChildren();
            body.replaceChildren();status.textContent='';quote=null;reviewed=null;
            const lines=selectedLines();
            if(!lines.length) { status.textContent='Select seeds to see the order total.'; return; }
            let price;
            try { price=root.TrellisExchangeCore.seedOrderPrice(lines); }
            catch(error) { status.textContent=error.message; return; }
            const subtotal=price?.amount ?? 0, currency=price?.currency || farm.currency;
            const rows=F.options(farm,prefs,subtotal,currency);
            method ||= rows[0]?.method;
            if(farm.ship)controls.append(field('Destination country',select([['','Select a country'],...countries],prefs.location?.country||'',country=>{
                prefs.location={country,name:''};method='ship';render();
            })));
            for(const row of rows){
                const n=el('input');n.type='radio';n.name='tf-request';n.value=row.method;n.checked=method===row.method;
                n.disabled=!row.currency;n.onchange=()=>{method=row.method;render();};
                body.append(el('label','tf-method',n,el('span','',bold(F.methods[row.method]),hint([row.level?F.labels[row.level]:'',row.reason].filter(Boolean).join(' · '))),row.currency?F.format(row.fee,currency):'—'));
            }
            const selected=rows.find(r=>r.method===method);
            if(!selected?.currency)return;
            quote=F.price(farm,method,subtotal,currency,prefs.location?.country);
            const totals=box();body.append(totals);
            function show() {
                totals.replaceChildren(row('Seeds',F.format(quote.subtotal,currency)),row(F.methods[method],F.format(quote.fee,currency)),row(bold('Order total · '+currency),bold(F.format(quote.total,currency))));
            }
            show();
            if(quote.fee===null) {
                async function ask(send) {
                    try {
                        const result=await api.shippingQuote({identityId,communityId,country:quote.country,offers:offers(),send});
                        if(seq!==revision)return;
                        if(result.quote) {
                            quote=result.quote;show();
                            reviewed=check('I accept this private shipping quote',false,()=>{});
                            actions.replaceChildren(reviewed);
                            status.textContent='Review the total before sending your seed request.';
                        } else status.textContent=result.sent?'Quote requested privately in Member Hub. No stock reserved.':'Waiting for the grower’s reply in Member Hub.';
                    } catch(error){if(seq===revision)status.textContent=error.message;}
                }
                const actions=row(button('Request private quote',()=>ask(true)),button('Check for reply',()=>ask(false)));
                body.append(actions);
            }
        }
        for(const {quantity,selected} of fields) {
            quantity.addEventListener('input',render);selected.addEventListener('change',render);
        }
        render();
        return ()=>{
            if(!quote || quote.fee==null || reviewed && !reviewed.firstChild.checked)throw Error('Choose a method and confirm any quoted shipping fee before requesting seeds.');
            return structuredClone(quote);
        };
    }
    root.TrellisFulfillment=Object.freeze({mount,review});
})(typeof window==='undefined'?globalThis:window);
