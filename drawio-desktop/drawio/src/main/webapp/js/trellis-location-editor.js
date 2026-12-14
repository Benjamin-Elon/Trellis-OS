/** NEW: private location drafts shared by Settings and Explore. Only the caller commits XML. */
(function (root) {
    'use strict';
    const S = root.TrellisSpatial, L = root.TrellisProjectLocation;
    const attr = (cell,key) => cell?.getAttribute?.(key) || '';
    const grid = point => point && [Number(point.lat.toFixed(1)), Number(point.lng.toFixed(1))].join('/');
    const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
    function element(parent, tag, text, cls) {
        const el = document.createElement(tag);
        if (text) el.textContent = text;
        if (cls) el.className = cls;
        parent.append(el);
        return el;
    }
    function button(parent, title, click) {
        const b = element(parent,'button',title);
        b.type = 'button';
        b.onclick = click;
        return b;
    }

    /** Keep markers separate from MapLibre so software maps use identical drag maths. */
    function markers(host, map, point, project, drop) {
        const pin = button(host, '', null), base = element(host,'span',null,'trellis-location-pin project');
        pin.classList.add('trellis-location-pin'); // CHANGE: preserve factory classes.
        pin.title = drop ? 'Drag to position the pin' : 'Location';
        pin.setAttribute('aria-label', pin.title);
        pin.disabled = !drop;
        base.title = 'Project location';
        let drag;
        function position(node, p) {
            node.hidden = !p || map.getZoom() < 6;
            if (!node.hidden) {
                const xy = map.project([p.lng,p.lat]);
                node.style.left = xy.x+'px';
                node.style.top = xy.y+'px';
            }
        }
        function render() {
            position(pin,drag?.point || point());
            position(base,project?.());
        }
        pin.onpointerdown = e => {
            if (e.button !== 0 || !drop) return;
            e.stopPropagation();
            const p = point(), xy = map.project([p.lng,p.lat]);
            drag = {id:e.pointerId, x:e.clientX-xy.x, y:e.clientY-xy.y};
            pin.setPointerCapture(e.pointerId);
        };
        pin.onpointermove = e => {
            if (drag?.id !== e.pointerId) return;
            const p = map.unproject([e.clientX-drag.x,e.clientY-drag.y]);
            drag.point = S.anchor({v:1,lat:p.lat ?? p[1],lng:S.wrap(p.lng ?? p[0]),bearing:point().bearing});
            render();
        };
        pin.onpointerup = e => {
            if (drag?.id !== e.pointerId) return;
            const next = drag.point;
            drag = null;
            if (next) drop(next);
            render();
        };
        pin.onlostpointercapture = () => { drag = null; render(); };
        return {render,dispose(){pin.remove();base.remove();}};
    }

    /** Mount the existing offline map only when the Settings tab is actually visible. */
    function preview(ui, parent, point, drop) {
        const frame = element(parent,'div',null,'trellis-location-map');
        const host = element(frame,'div'), controls = element(frame,'div');
        const note = element(frame,'small');
        let engine, storage, pins, loading = false, closed = false;
        button(controls,'+',()=>engine?.map.zoomIn()).setAttribute('aria-label','Zoom in');
        button(controls,'−',()=>engine?.map.zoomOut()).setAttribute('aria-label','Zoom out');
        function focus() {
            const p = point();
            frame.hidden = !p;
            if (p && engine) engine.map.jumpTo({center:[p.lng,p.lat],zoom:17});
        }
        async function resize() {
            if (closed || !frame.clientWidth || frame.hidden) return;
            if (engine) { engine.map.resize(); pins.render(); return; }
            if (loading) return;
            loading = true;
            try {
                storage = root.TrellisMapStorage.create(ui,document.createDocumentFragment(),()=>[],()=>engine?.refresh(),()=>!closed,true);
                const created = await root.TrellisMap.create(host,storage,()=>{});
                if (closed) { created.dispose(); return; }
                engine = created;
                engine.setMode('Map');
                pins = markers(frame, engine.map, point, null, drop);
                engine.map.on('move',pins.render);
                focus();
                pins.render();
                note.textContent = storage.streetZoom() ? 'Local map' : 'Import a local map in Explore for street detail.';
            } catch { note.textContent = 'Preview unavailable. Use Explore or advanced settings.'; }
        }
        let pendingResize; // CHANGE: keep map layout out of ResizeObserver delivery.
        const observer = new ResizeObserver(()=>{
            if (!pendingResize && !closed) pendingResize=root.requestAnimationFrame(()=>{pendingResize=0;void resize();});
        });
        observer.observe(frame);
        focus();
        return {focus,render:()=>pins?.render(),dispose(){
            closed = true; if(pendingResize) root.cancelAnimationFrame(pendingResize); observer.disconnect(); pins?.dispose(); engine?.dispose(); storage?.dispose();
        }};
    }

    /** A renderer has one cancellable provider job. Queue the two tabs rather than cancelling one another. */
    let queue = Promise.resolve();
    function create(ui, parent, options = {}) {
        const {cell, external, creating, editable = true} = options;
        const saved = L.gardenRecord(cell), previous = L.address(ui), key = S.key;
        const original = attr(cell,key), baseline = attr(cell,L.GARDEN);
        const project = () => options.project ? options.project.place : previous;
        const inherited = () => options.project?.climate || L.read(ui);
        let useProject = !!cell && !!project() && (saved.useProject ?? (!original && !!(creating || external))); // CHANGE
        let place = cell ? saved.address || null : previous;
        let anchor = cell ? S.anchor(original) : S.anchor(place);
        let climate = cell && saved.local ? L.read(ui,cell) : null;
        let changed = false, disposed = false, ticket = 0, active, busy = false, failed = false, unselected = false;
        let invalid = false;
        if (cell && !anchor && useProject) anchor = S.anchor(project());
        if (external && !anchor) {
            const c = external.map.getCenter();
            anchor = S.anchor({v:1,lat:c.lat,lng:S.wrap(c.lng),bearing:0});
        }
        const wrap = element(parent,'div',null,'trellis-location');
        const label = element(wrap,'label'), check = element(label,'input');
        check.type = 'checkbox';
        label.append(' Use project address');
        const shared = element(wrap,'div');
        const search = element(wrap,'div',null,'trellis-location-search');
        const query = element(search,'input');
        query.placeholder = 'Address or place name';
        query.setAttribute('aria-label',cell ? 'Garden address' : 'Project address');
        query.maxLength = 240;
        button(search,'Search',lookup);
        const undoSearch = button(search,'Discard search',()=>{
            cancel(); unselected = false; matches.replaceChildren(); status.textContent = '';
            render();
            if (changed && !climate && !failed) generate();
        });
        const matches = element(wrap,'div',null,'trellis-location-results');
        const status = element(wrap,'small');
        status.setAttribute('role','status');
        const privacy = element(wrap,'small','Search sends this text to Photon · © OpenStreetMap contributors. Climate uses a rounded point with NASA POWER.');
        // NEW: Consent for weather is independent of map imagery and address search.
        const consent=root.TrellisPreferences?.install(ui)?.bucket('map-climate',[],{pageId:'project'});
        const consentLabel=element(wrap,'label'), weather=element(consentLabel,'input');
        weather.type='checkbox'; weather.className='trellis-climate-consent';
        weather.checked=consent?.read('enabled',false)===true;
        consentLabel.append(' Look up climate with NASA POWER for this project on this device');
        weather.onchange=()=>{
            consent?.patch({enabled:weather.checked});
            if (!weather.checked) { cancel(); failed=false; status.textContent=''; render(); }
            else if (changed && anchor) generate();
        };
        const point = () => anchor;
        const drop = editable ? p => change(p,false) : null;
        const map = external ? markers(external.host,external.map,point,project,drop)
            : root.TrellisMap && root.ResizeObserver ? preview(ui,wrap,point,drop) : null;
        if (external) element(wrap,'small','Drag the pin to the centre of the garden.');
        const advanced = element(wrap,'details');
        element(advanced,'summary','Advanced location settings');
        function field(title,limit) {
            const line = element(advanced,'label',title);
            const input = element(line,'input');
            input.setAttribute('aria-label',title);
            Object.assign(input,{type:'number',step:'any',min:-limit,max:limit});
            input.onchange = manual;
            return input;
        }
        const lat = field('Latitude',85.05112878), lng = field('Longitude',180), bearing = cell && field('Bearing °',180);
        if (cell) element(advanced,'small','Bearing is clockwise from true north.');
        if (external) button(advanced,'Use map centre',()=>{
            const c = external.map.getCenter();
            change({v:1,lat:c.lat,lng:S.wrap(c.lng),bearing:anchor?.bearing || 0},true);
        });
        const clear = !cell && button(advanced,'Remove address',()=>{
            place = null; change(null,true);
        });
        const climateBox = options.climateBox || wrap;
        const info = element(climateBox,'div',null,'trellis-climate-info');
        info.setAttribute('role','status');
        const retry = button(climateBox,'Retry climate',()=>generate());
        const fallback = button(climateBox,cell ? inherited() ? 'Use project climate' : 'Save pin only' : 'Use selected city climate',()=>{
            failed = false; climate = null; status.textContent = ''; render();
        });
        const data = element(climateBox,'details');
        element(data,'summary','View climate data');
        const detail = element(data,'div');
        if (!cell) element(wrap,'small','The saved address is shared with project members.');
        if (!editable) for (const input of parent.querySelectorAll('.trellis-location input,.trellis-location button')) input.disabled = true;

        function render() {
            label.hidden = !cell || !project();
            check.checked = useProject;
            shared.hidden = !useProject;
            shared.textContent = useProject ? project()?.label || 'Project pin' : '';
            search.hidden = useProject;
            privacy.hidden = !editable;
            undoSearch.hidden = !unselected;
            query.value = place?.label || '';
            lat.value = anchor?.lat ?? ''; lng.value = anchor?.lng ?? '';
            if (bearing) bearing.value = anchor?.bearing ?? 0;
            if (clear) clear.hidden = !anchor;
            retry.hidden = fallback.hidden = !failed;
            const current = climate || inherited();
            info.textContent = failed ? 'Local climate unavailable. Retry or choose a fallback.' : busy ? 'Loading weather history…' :
                climate ? '✓ Local climate ready · '+climate.city.city_name : cell && current ? '✓ Using project climate' :
                !cell && current && place ? 'Project climate · '+current.city.city_name : '';
            data.hidden = !current;
            detail.replaceChildren();
            if (current) {
                const c = current.city;
                element(detail,'p',[c.city_name,c.region_name,c.country_name].filter(Boolean).join(', '));
                if (c.gdd_annual != null) element(detail,'p','Annual growing degree days: '+c.gdd_annual+' (base '+c.gdd_base_c+' °C)');
                const frostDate = day => day > 0 && day <= 365 ? new Date(Date.UTC(2001,0,day)).toLocaleDateString(undefined,{timeZone:'UTC',month:'short',day:'numeric'}) : 'No estimate';
                element(detail,'p','Last spring frost: '+frostDate(c.last_spring_frost_doy)+' · First fall frost: '+frostDate(c.first_fall_frost_doy));
                const table = element(detail,'table');
                for (const [title, key] of [['Month',null],['Low °C','avg_monthly_low_c'],['High °C','avg_monthly_high_c']]) {
                    const tr = element(table,'tr');
                    element(tr,'th',title);
                    for (let i=1;i<=12;i++) element(tr,'td',String(key ? c[key+i] ?? '–' : i));
                }
                if (c.city_id >= 1000000000) element(detail,'p','10 years of NASA POWER history. Grid estimates can differ from garden conditions.');
            }
            map?.render();
        }
        function cancel() {
            ticket++; busy = false;
            if (active) void root.trellisCityData?.cancel?.({requestId:active})?.catch(()=>{});
            active = null;
        }
        function request(method, payload, done) {
            cancel();
            const version = ticket;
            busy = true;
            queue = queue.then(async()=>{
                if (version !== ticket || disposed) return;
                try {
                    const requestId = active = root.crypto.randomUUID();
                    if (!root.trellisCityData?.[method]) throw Error('Online locations require Trellis Desktop.');
                    const result = await root.trellisCityData[method]({...payload,requestId});
                    if (version !== ticket || disposed) return;
                    busy = false; active = null; done(result);
                } catch (error) {
                    if (version !== ticket || disposed) return;
                    busy = false; active = null;
                    if (method === 'climate') { failed = true; render(); }
                    status.textContent = error.message;
                }
            });
        }
        function lookup() {
            if (!editable || query.value.trim().length < 3) { status.textContent = 'Enter at least three characters.'; return; }
            unselected = true;
            undoSearch.hidden = false;
            matches.replaceChildren();
            status.textContent = 'Searching…';
            request('address',{query:query.value},({matches:rows})=>{
                status.textContent = rows.length ? 'Choose a result.' : 'No matches. Try a nearby place or use advanced settings.';
                for (const row of rows) button(matches,row.label,()=>{
                    place = row; useProject = false;
                    change({v:1,lat:row.lat,lng:row.lng,bearing:anchor?.bearing || 0},true);
                });
            });
        }
        query.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); lookup(); } };
        query.oninput = ()=>{
            cancel(); matches.replaceChildren(); status.textContent = '';
            unselected = query.value !== (place?.label || '');
            undoSearch.hidden = !unselected;
            if (!unselected && changed && !climate && !failed) generate();
        };
        function generate() {
            failed = false; status.textContent = '';
            if (!anchor || cell && grid(anchor) === grid(project())) {
                climate = null; render(); return;
            }
            if (climate && grid(anchor) === grid({lat:climate.city.latitude,lng:climate.city.longitude})) { render(); return; }
            climate = null;
            if (!weather.checked) {render();return;} // NEW: a pin can be saved without contacting a provider.
            const [lat,lng] = grid(anchor).split('/').map(Number);
            request('climate',{lat,lng},result=>{
                climate = L.generated(options.store(), result, place);
                status.textContent = '10 years of NASA POWER history. Existing planting dates stay the same.';
                render();
                options.onChange?.();
            });
            render();
        }
        function change(value, focus) {
            if (!editable) return;
            const next = S.anchor(value);
            invalid = !!value && !next;
            if (invalid) { status.textContent = 'Check latitude (±85.05112878°), longitude and bearing. Garden placement uses a flat map.'; return; }
            const refresh = grid(next) !== grid(anchor) || !changed || unselected;
            cancel(); matches.replaceChildren(); unselected = false;
            changed = true; anchor = next;
            if (!cell) place = next ? {...place,...next} : null;
            if (refresh || !climate) generate(); else render();
            if (focus) {
                if (external && anchor) external.map.jumpTo({center:[anchor.lng,anchor.lat],zoom:18});
                else map?.focus();
            }
            options.onChange?.();
        }
        function manual() {
            const p = {v:1,lat:lat.valueAsNumber,lng:lng.valueAsNumber,bearing:bearing ? bearing.valueAsNumber : 0};
            if (cell && anchor && anchor.lat === p.lat && anchor.lng === p.lng && Number.isFinite(p.bearing) && Math.abs(p.bearing)<=180) {
                anchor = S.anchor(p); changed = true; invalid = false; return;
            }
            change(p,true);
        }
        check.onchange = ()=>{
            useProject = check.checked;
            place = null; climate = null;
            change(useProject ? {...project(),bearing:anchor?.bearing || 0} : anchor,true);
            if (!useProject) query.focus();
        };
        function syncProject() {
            if (!changed && !original && creating) {
                useProject = !!project(); anchor = S.anchor(project()); map?.focus();
            }
            if (!project()) useProject = false;
            if (!unselected) render();
        }
        function validate() {
            if (disposed || !same(previous,L.address(ui)) || original !== attr(cell,key) || baseline !== attr(cell,L.GARDEN))
                throw Error('Location changed. Reopen the editor.');
            if (unselected) throw Error('Choose a search result or discard the search.');
            if (busy || failed) throw Error('Wait for the local climate, retry or choose a fallback.');
            if (cell && changed && !anchor) throw Error('Select a garden location before saving.');
            if (invalid || anchor && (!lat.validity.valid || !lng.validity.valid || !lat.value || !lng.value || bearing && (!bearing.validity.valid || !bearing.value)))
                throw Error('Check latitude, longitude and bearing.');
        }
        function attributes(remove = false) {
            if (!anchor && !remove) throw Error('Select a garden location before saving.');
            const history = climate && !remove ? L.record(climate,saved.climate) : saved.climate;
            const state = {useProject:!remove && useProject, address:remove || useProject ? null : place, local:!remove && !!climate, climate:history};
            return {...(remove ? {trellis_geographic_publication:null} : {}),[key]:remove ? null : JSON.stringify(anchor), [L.GARDEN]:remove && !history ? null : JSON.stringify(state)};
        }
        render();
        if (external && anchor) external.map.jumpTo({center:[anchor.lng,anchor.lat],zoom:18});
        return {wrap,validate,attributes,syncProject,render:()=>map?.render(),get place(){return place;},
            get climate(){return climate;},get changed(){return changed || !!(creating && anchor);},
            dispose(){disposed = true; cancel(); map?.dispose();}};
    }
    root.TrellisLocationEditor = {create};
})(window);
