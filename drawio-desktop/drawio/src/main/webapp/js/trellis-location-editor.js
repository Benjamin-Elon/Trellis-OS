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
        pin.onlostpointercapture = pin.onpointercancel = () => { drag = null; render(); };
        pin.addEventListener('trellis-cancel-drag',pin.onpointercancel);
        return {render,dispose(){pin.remove();base.remove();}};
    }

    /** Mount the existing offline map only when the Settings tab is actually visible. */
    function preview(ui, parent, point, drop, initialMode='Map') {
        let mode=initialMode;
        const disclosure = element(parent,'details');
        const summary = element(disclosure,'summary','Show map');
        const frame = element(disclosure,'div',null,'trellis-location-map');
        const host = element(frame,'div'), controls = element(frame,'div');
        const note = element(frame,'small');
        let engine, storage, pins, gestures, loading = false, closed = false;
        button(controls,'+',()=>engine?.map.zoomIn()).setAttribute('aria-label','Zoom in');
        button(controls,'−',()=>engine?.map.zoomOut()).setAttribute('aria-label','Zoom out');
        function focus() {
            const p = point();
            disclosure.hidden = !p || mode==='Diagram';
            if (p && engine) engine.map.jumpTo({center:[p.lng,p.lat],zoom:17});
        }
        async function resize() {
            if (closed || disclosure.hidden || !disclosure.clientWidth) return;
            // Check street coverage only for a visible pin, before mounting an empty map.
            if (!storage) {
                storage = root.TrellisMapStorage.create(ui,document.createDocumentFragment(),()=>[],change=>{
                    if (closed) return;
                    if (storage.streetZoom()) disclosure.open = true;
                    engine?.refresh(change);
                },()=>!closed,true);
            }
            if (!disclosure.open || !frame.clientWidth) return;
            if (engine) { engine.map.resize(); pins.render(); return; }
            if (loading) return;
            loading = true;
            try {
                const created = await root.TrellisMap.create(host,storage,()=>{});
                if (closed) { created.dispose(); return; }
                engine = created;
                gestures=root.TrellisGestures.install({box:host,host,overlay:frame,map:engine.map});
                engine.setMode(mode);
                pins = markers(frame, engine.map, point, null, drop);
                engine.map.on('move',pins.render);
                focus();
                pins.render();
                note.textContent = storage.streetZoom() ? 'Local map' : 'Import a local map in Explore for street detail.';
            } catch { note.textContent = 'Preview unavailable. Use Explore or enter coordinates manually.'; }
        }
        disclosure.ontoggle = ()=>{
            summary.textContent = disclosure.open ? 'Hide map' : 'Show map';
            if (disclosure.open) void resize();
        };
        let pendingResize; // CHANGE: keep map layout out of ResizeObserver delivery.
        const observer = new ResizeObserver(()=>{
            if (!pendingResize && !closed) pendingResize=root.requestAnimationFrame(()=>{pendingResize=0;void resize();});
        });
        observer.observe(disclosure);
        focus();
        return {focus,render:()=>pins?.render(),setMode(next){mode=next;focus();disclosure.open=mode!=='Diagram';if(!disclosure.hidden){engine?.setMode(mode);void resize();}},dispose(){
            closed = true; if(pendingResize) root.cancelAnimationFrame(pendingResize); observer.disconnect(); gestures?.dispose(); pins?.dispose(); engine?.dispose(); storage?.dispose();
        }};
    }

    /** A renderer has one cancellable provider job. Queue the two tabs rather than cancelling one another. */
    let queue = Promise.resolve();
    function cityPoint(city) {
        const point=S.anchor({v:1,lat:city?.latitude,lng:city?.longitude,bearing:0});
        return point && {...point,approximate:true,label:city.city_name};
    }
    function gardenAttributes(point, state) {
        return {[S.key]:point ? JSON.stringify(point) : null, [L.GARDEN]:state ? JSON.stringify(state) : null};
    }
    function create(ui, parent, options = {}) {
        const {cell, external, creating, editable = true, initialAnchor, setupGarden, explore, draft} = options;
        // A new garden has no model cell until the user confirms placement.
        const garden = !!cell || !!initialAnchor;
        const native = garden && external && root.TrellisGardenPlacement;
        let footprint=options.footprint, geometryCurrent=null;
        const previous = L.address(ui), key = S.key;
        const target = cell || setupGarden;
        const saved = L.gardenRecord(cell), original = attr(target,key), baseline = attr(target,L.GARDEN);
        const project = () => options.project ? options.project.startingPoint : previous || cityPoint(initial?.city);
        const initial = L.read(ui);
        const inherited = () => options.project ? options.project.current : initial;
        const {cityRow} = options;
        let exact = !cityRow || !!previous || !!creating;
        let useProject = !!cell && (saved.useProject ?? (!original && !!(creating || external && project())));
        // Inheritance is a starting point. Do not relocate an existing saved pin on a project edit.
        let follow = useProject && !original, approximate = !!saved.approximate;
        let place = garden ? saved.address || null : previous;
        let anchor = garden ? S.anchor(original) : S.anchor(place);
        const lookups = draft?.lookups || new Map();
        let climate = null;
        if (cell && saved.local) climate = L.read(ui,cell);
        if (!garden && anchor && L.weatherSource(initial)) climate = initial;
        if (climate) lookups.set([climate.city.latitude,climate.city.longitude].join('/'),climate);
        let usingFallback = !!anchor && !climate && !garden;
        let pendingGrid = null;
        let changed = false, disposed = false, ticket = 0, active, busy = false, failed = false, unselected = false;
        let invalid = false;
        if (follow) { anchor=S.anchor(project()); approximate=!!project()?.approximate; }
        // Fork the form's draft. Only completed weather lookups are shared across Cancel.
        function snapshot() {
            return {anchor, place, climate, useProject, follow, approximate, changed, usingFallback, lookups,footprint,geometryCurrent};
        }
        function restore(value) {
            ({anchor, place, climate, useProject, follow, approximate, changed, usingFallback,footprint,geometryCurrent} = value);
        }
        if (draft) restore(draft);
        if (native) {
            geometryCurrent ||= native.baseline(cell);
            footprint=native.draft(ui,cell,footprint || native.size(ui,cell,options.units?.()));
        }
        if (draft && !anchor && project()) {
            anchor = S.anchor(project());
            approximate = !!project().approximate;
            useProject = follow = changed = true;
        }
        if (external && !anchor) {
            const c = external.map.getCenter();
            anchor = S.anchor({v:1,lat:c.lat,lng:S.wrap(c.lng),bearing:0});
            if (draft) changed = true;
        }
        const wrap = element(parent,'div',null,'trellis-location');
        let cityMode, exactMode, warning;
        if (cityRow) {
            const modes = element(wrap,'div',null,'trellis-mode-toggle trellis-location-modes');
            modes.setAttribute('role','group');
            modes.setAttribute('aria-label','Project location');
            cityMode = button(modes,'City only',()=>selectMode(false));
            exactMode = button(modes,'Exact location',()=>selectMode(true));
            if (previous) {
                warning = element(wrap,'small','Saving will remove the project’s address and map pin. Existing garden pins will stay in place.','trellis-location-warning');
                warning.setAttribute('role','status');
            }
        }
        const fields = element(wrap,'div',null,'trellis-location-fields');
        const compact = explore || draft;
        let label, check, shared, precision, custom;
        if (garden) {
            label = element(fields,'label');
            check = element(label,'input');
            check.type = 'checkbox';
            label.append(' Use project location');
            if (compact) custom = element(fields,'strong','Custom garden location');
            shared = element(fields,'div');
            precision = element(fields,'small','Approximate city center. Move the garden in Explore or enter coordinates to refine it.');
        }
        const manualFields = compact ? element(fields,'details',null,'trellis-location-manual') : fields;
        if (compact) {
            element(manualFields,'summary','Enter an address or coordinates');
            manualFields.hidden = !editable;
        }
        const title = setupGarden && element(fields,'label','Address');
        const search = element(manualFields,'div',null,'trellis-location-search');
        const query = element(search,'input');
        if (title) title.htmlFor = query.id = 'trellis-setup-address';
        query.placeholder = 'Address or place name';
        query.setAttribute('aria-label',garden ? 'Garden address' : 'Project address');
        query.maxLength = 240;
        button(search,'Search',lookup);
        const undoSearch = button(search,'Discard search',()=>{
            cancel(); unselected = false; matches.replaceChildren(); status.textContent = '';
            render();
            if (changed && !climate && !failed && !usingFallback) generate();
        });
        const matches = element(manualFields,'div',null,'trellis-location-results');
        const status = element(manualFields,'small');
        status.setAttribute('role','status');
        if (!garden) element(fields,'small','Your address and pin are shared with project members.');
        const privacy = element(manualFields,'small','Search sends text to Photon · © OpenStreetMap contributors. NASA POWER uses rounded coordinates.');
        const point = () => anchor;
        const drop = editable ? p => {
            if (same(anchor,p)) return;
            change(p,false);
        } : null;
        function adjust(next,size) {
            if (disposed || !next || !editable) return;
            const moved=anchor?.lat!==next.lat || anchor?.lng!==next.lng;
            footprint=size;
            if (moved) change(next,false);
            else {
                anchor=next; changed=true;
                render();
                options.onChange?.();
            }
            external.redraw?.();
        }
        const map = native ? native.create(ui,external,cell,point,()=>footprint,adjust)
            : external ? markers(external.host,external.map,point,project,drop)
            : !garden && !setupGarden && root.TrellisMap && root.TrellisMapStorage && root.ResizeObserver ? preview(ui,fields,point,drop) : null;
        const note = !garden && !setupGarden && element(fields,'small','New gardens start here. Existing garden pins stay in place.');
        if (native) element(fields,'small','Drag the garden or a bed to move it. Use the selection handles to resize or rotate.');
        const advanced = compact ? manualFields : element(fields,'details');
        if (!compact) element(advanced,'summary','Enter coordinates manually');
        function field(title,limit,parent=advanced) {
            const line = element(parent,'label',title);
            const input = element(line,'input');
            input.setAttribute('aria-label',title);
            Object.assign(input,{type:'number',step:'any',min:-limit,max:limit});
            input.onchange = manual;
            return input;
        }
        const lat = field('Latitude',85.05112878), lng = field('Longitude',180), bearing = garden && field('Bearing °',180);
        if (garden) element(advanced,'small','Bearing is clockwise from true north.');
        if (external) button(advanced,'Use map centre',()=>{
            const c = external.map.getCenter();
            change({v:1,lat:c.lat,lng:S.wrap(c.lng),bearing:anchor?.bearing || 0},true);
        });
        if (cityRow) wrap.append(cityRow.wrap);
        const line = element(wrap,'div',null,'trellis-climate-line');
        const info = element(line,'span',null,'trellis-climate-info');
        info.setAttribute('role','status');
        const retry = button(line,'Retry',()=>generate());
        const fallback = button(line,'Use city climate',()=>{
            cancel();
            failed = false; usingFallback = true; climate = null; status.textContent = '';
            renderClimate();
            options.onChange?.();
        });
        const frost = setupGarden && element(wrap,'dl',null,'trellis-setup-frost');
        const data = element(wrap,'details',null,'trellis-climate-data');
        element(data,'summary',setupGarden ? 'View climate details' : 'View climate data');
        const detail = element(data,'div');
        let pick, reset, placement;
        if (explore && editable) {
            const actions = element(wrap,'div',null,'trellis-location-actions');
            pick = button(actions,'Edit in Explore',openExplore);
            pick.setAttribute('aria-haspopup','dialog');
            reset = button(actions,'Reset to project location',()=>{ check.checked = true; check.onchange(); });
            wrap.append(manualFields);
        }
        if (setupGarden) element(wrap,'small','Your first garden will use this location. You can adjust its position later in Explore.');
        if (!editable) for (const input of wrap.querySelectorAll('input,button')) input.disabled = true;

        function selectMode(next) {
            if (!editable || exact === next) return;
            cancel();
            exact = next;
            matches.replaceChildren();
            status.textContent = '';
            renderClimate();
            if (exact && changed && !unselected && !invalid && !climate && !failed && !usingFallback) generate();
            data.open = false;
            options.onChange?.();
        }
        function currentClimate() {
            if (garden) return climate || inherited();
            if (exact && climate) return climate;
            return options.cityClimate ? options.cityClimate() : initial;
        }

        function render() {
            if (garden) {
                label.hidden = !editable || !(creating || project() || useProject);
                precision.hidden = !approximate || !anchor;
                check.checked = useProject;
                if (compact) {
                    const city = inherited()?.city;
                    const cityName = [city?.city_name,city?.region_name,city?.country_name].filter(Boolean).join(', ');
                    const start = project();
                    const atProject = anchor && anchor.lat===start?.lat && anchor.lng===start?.lng;
                    const location = place?.label || (atProject && useProject && (approximate ? cityName : start?.label));
                    custom.hidden = !anchor || useProject;
                    shared.textContent = anchor ? location || [anchor.lat,anchor.lng].map(n=>n.toFixed(6)+'°').join(', ') : 'No garden location set';
                    precision.textContent = 'Approximate location · City center';
                    if (pick) {
                        pick.textContent = anchor ? 'Edit in Explore' : 'Place in Explore';
                        reset.hidden = useProject || !start;
                    }
                } else {
                    shared.hidden = !useProject;
                    shared.textContent = useProject ? (project()?.label || (anchor ? 'Project pin' : 'Choose a project location first.')) : '';
                }
            }
            search.hidden = useProject && !compact;
            if (note) note.hidden = !anchor;
            privacy.hidden = !editable;
            undoSearch.hidden = !unselected;
            if (!unselected) query.value = place?.label || '';
            if (!invalid) {
                lat.value = anchor?.lat ?? ''; lng.value = anchor?.lng ?? '';
                if (bearing) bearing.value = anchor?.bearing ?? 0;
            }
            renderClimate();
            map?.render();
        }
        function renderClimate() {
            fields.hidden = !exact;
            if (cityRow) {
                for (const mode of [cityMode,exactMode]) {
                    const active = (mode === exactMode) === exact;
                    mode.setAttribute('aria-pressed',String(active));
                    root.Trellis?.ui?.applyButtonStyle?.(mode,'mode',{compact:true,active});
                }
                if (warning) warning.hidden = exact;
                cityRow.wrap.hidden = exact && !failed && !usingFallback;
                cityRow.label.textContent = exact ? 'Fallback city' : 'City';
            }
            const loading = exact && !!pendingGrid;
            const unavailable = exact && failed;
            const incomplete = setupGarden && exact && (unselected || invalid);
            const current = unavailable || loading || incomplete || (exact && !garden && !anchor) ? null : currentClimate();
            retry.hidden = !editable || unselected || !(unavailable || (exact && usingFallback));
            fallback.hidden = !(loading || unavailable) || !editable || unselected;
            fallback.textContent = garden ? inherited() ? 'Use project climate' : 'Save pin only' : 'Use city climate';
            info.textContent = unavailable ? 'Local climate unavailable' : loading ? '⟳ Retrieving local climate…' :
                !current ? '' : setupGarden ? (!exact ? '✓ Climate ready' : climate ? '✓ Local climate ready' : '✓ Using city climate') :
                !exact ? '✓ Climate ready · '+current.city.city_name :
                climate ? '✓ Local climate ready · '+climate.city.city_name :
                garden ? '✓ Using project climate' : '✓ Using '+current.city.city_name+' city climate';
            line.hidden = !info.textContent && fallback.hidden && retry.hidden;
            data.hidden = !current || (compact && !climate);
            if (frost) {
                frost.hidden = !current;
                frost.replaceChildren();
            }
            detail.replaceChildren();
            if (!data.hidden) {
                const c = current.city;
                if (!setupGarden) element(detail,'p',[c.city_name,c.region_name,c.country_name].filter(Boolean).join(', '));
                if (c.gdd_annual != null) element(detail,'p','Annual growing degree days: '+c.gdd_annual+' (base '+c.gdd_base_c+' °C)');
                const frostDate = day => day > 0 && day <= 365 ? new Date(Date.UTC(2001,0,day)).toLocaleDateString(undefined,{timeZone:'UTC',month:'short',day:'numeric'}) : 'No estimate';
                if (frost) {
                    for (const [name,day] of [['Last spring frost',c.last_spring_frost_doy],['First fall frost',c.first_fall_frost_doy]]) {
                        const item = element(frost,'div');
                        element(item,'dt',name);
                        element(item,'dd',frostDate(day));
                    }
                } else element(detail,'p','Last spring frost: '+frostDate(c.last_spring_frost_doy)+' · First fall frost: '+frostDate(c.first_fall_frost_doy));
                const table = element(detail,'table');
                for (const [title, key] of [['Month',null],['Low °C','avg_monthly_low_c'],['High °C','avg_monthly_high_c']]) {
                    const tr = element(table,'tr');
                    element(tr,'th',title);
                    for (let i=1;i<=12;i++) element(tr,'td',String(key ? c[key+i] ?? '–' : i));
                }
                const source = L.weatherSource(current);
                if (source) {
                    const years = source.history ? source.history.startYear+'–'+source.history.endYear : '10 years';
                    element(detail,'p','NASA POWER · '+years+'. Regional estimates can differ from garden conditions.');
                }
            }
        }
        function cancel() {
            ticket++; busy = false; pendingGrid = null;
            if (active) void root.trellisCityData?.cancel?.({requestId:active})?.catch(()=>{});
            active = null;
        }
        function request(method, payload, done) {
            cancel();
            const version = ticket;
            busy = true;
            if (method === 'climate') pendingGrid = grid(anchor);
            queue = queue.then(async()=>{
                if (version !== ticket || disposed) return;
                try {
                    const requestId = active = root.crypto.randomUUID();
                    if (!root.trellisCityData?.[method]) throw Error('Online locations require Trellis Desktop.');
                    const result = await root.trellisCityData[method]({...payload,requestId});
                    if (version !== ticket || disposed) return;
                    busy = false; active = null; pendingGrid = null; done(result);
                } catch (error) {
                    if (version !== ticket || disposed) return;
                    busy = false; active = null; pendingGrid = null;
                    if (method === 'climate') { failed = true; renderClimate(); }
                    else status.textContent = error.message;
                }
            });
        }
        function lookup() {
            if (!exact || !editable || query.value.trim().length < 3) { status.textContent = 'Enter at least three characters.'; return; }
            unselected = true;
            undoSearch.hidden = false;
            matches.replaceChildren();
            status.textContent = 'Searching…';
            request('address',{query:query.value},({matches:rows})=>{
                status.textContent = rows.length ? 'Choose a result.' : 'No matches. Try a nearby place or enter coordinates manually.';
                for (const row of rows) button(matches,row.label,()=>{
                    place = row; useProject = false;
                    change({v:1,lat:row.lat,lng:row.lng,bearing:anchor?.bearing || 0},true);
                });
            });
            renderClimate();
        }
        query.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); lookup(); } };
        query.oninput = ()=>{
            cancel(); matches.replaceChildren(); status.textContent = '';
            unselected = query.value !== (place?.label || '');
            undoSearch.hidden = !unselected;
            if (!unselected && changed && !climate && !failed && !usingFallback) generate();
            else renderClimate();
        };
        function generate() {
            if (!exact || !editable) return;
            failed = usingFallback = false; status.textContent = '';
            if (!anchor || garden && grid(anchor) === grid(project())) {
                climate = null; render(); return;
            }
            const area = grid(anchor);
            const [lat,lng] = area.split('/').map(Number);
            climate = lookups.get(area) || L.savedWeather(ui,cell,lat,lng);
            if (climate) { render(); return; }
            request('climate',{lat,lng},result=>{
                climate = L.generated(options.store(), result, place);
                lookups.set(area,climate);
                changed = true;
                renderClimate();
                options.onChange?.();
            });
            render();
        }
        function change(value, focus, inherit=false) {
            if (!editable || !exact) return;
            options.onInput?.();
            const next = S.anchor(value);
            invalid = !!value && !next;
            if (invalid) { cancel(); renderClimate(); status.textContent = 'Check latitude (±85.05112878°), longitude and bearing. Garden placement uses a flat map.'; return; }
            if(garden && !inherit) {
                useProject=false; follow=false; approximate=false;
                if (!focus || next?.lat !== place?.lat || next?.lng !== place?.lng) place=null;
            }
            const keepRequest = pendingGrid && pendingGrid === grid(next);
            if (!keepRequest) cancel();
            matches.replaceChildren(); unselected = false; status.textContent = '';
            changed = true; anchor = next;
            if (!garden) place = next ? {...place,...next} : null;
            if (keepRequest) render(); else generate();
            if (focus) {
                if (native && anchor) map.fit();
                else if (external && anchor) external.map.jumpTo({center:[anchor.lng,anchor.lat],zoom:external.zoom?.() ?? 18});
                else map?.focus?.();
            }
            options.onChange?.();
        }
        function manual() {
            const p = {v:1,lat:lat.valueAsNumber,lng:lng.valueAsNumber,bearing:bearing ? bearing.valueAsNumber : 0};
            // A manually moved point no longer represents the previously selected address.
            if (setupGarden && S.anchor(p) && (anchor?.lat !== p.lat || anchor?.lng !== p.lng)) place = null;
            if (garden && anchor && anchor.lat === p.lat && anchor.lng === p.lng && Number.isFinite(p.bearing) && Math.abs(p.bearing)<=180) {
                options.onInput?.();
                anchor = S.anchor(p); changed = true; invalid = false; render(); external?.redraw?.(); return;
            }
            change(p,true);
        }
        if (check) check.onchange = ()=>{
            useProject = follow = check.checked;
            place = null; climate = null;
            if(useProject) {
                approximate=!!project()?.approximate;
                change(project() ? {...project(),bearing:anchor?.bearing || 0} : null,true,true);
            } else {
                cancel(); failed=false; changed=!!anchor; render();
            }
            if (!useProject) {
                if (compact) manualFields.open = true;
                query.focus();
            } else if (compact) manualFields.open = false;
        };
        function syncProject() {
            if (follow && !unselected) {
                const point=project();
                anchor=point ? S.anchor({...point,bearing:anchor?.bearing || 0}) : null;
                approximate=!!point?.approximate;
                map?.focus?.();
            }
            if (!unselected) render();
        }
        function stale() {
            return geometryCurrent && !geometryCurrent() || original!==attr(target,key) || baseline!==attr(target,L.GARDEN) || !same(previous,L.address(ui));
        }
        async function openExplore() {
            if (placement || disposed || !editable) return;
            try {
                validate();
                explore.check();
                const controller = ui.editor.graph.__trellisGeographic || root.TrellisGeographic?.install(ui);
                if (!controller?.pickLocation) throw Error('Explore is unavailable. Enter an address or coordinates instead.');
                placement = new AbortController();
                pick.disabled = true;
                const result = await controller.pickLocation({
                    name:explore.name(), cell:explore.cell, signal:placement.signal,
                    check() {
                        explore.check();
                        if (disposed || stale()) throw Error('Location changed. Reopen the editor.');
                    },
                    mount(parent,external) {
                        return create(ui,parent,{cell,creating,project:options.project,store:options.store,units:options.units,external,draft:snapshot()});
                    }
                });
                if (disposed || !result) return;
                explore.check();
                validate();
                restore(result);
                if (geometryCurrent && !geometryCurrent()) throw Error('Garden changed. Reopen the editor.');
                manualFields.open = false;
                status.textContent = '';
                render();
                options.onChange?.();
            } catch (error) {
                if (!disposed) explore.error(error.message);
            } finally {
                if (placement && !disposed) {
                    pick.disabled = false;
                    pick.focus({preventScroll:true});
                }
                placement = null;
            }
        }
        function validate({committing=false}={}) {
            if (disposed || stale())
                throw Error('Location changed. Reopen the editor.');
            if (changed && explore?.cell) explore.check({committing});
            if (!exact) return;
            if (compact && (unselected || invalid)) manualFields.open = true;
            if (unselected) throw Error('Choose a search result or discard the search.');
            if (busy || failed) throw Error('Wait for the local climate, retry or choose a fallback.');
            if (garden && changed && !anchor) throw Error('Select a garden location before saving.');
            if (invalid || anchor && (!lat.validity.valid || !lng.validity.valid || !lat.value || !lng.value || bearing && (!bearing.validity.valid || !bearing.value)))
                throw Error('Check latitude, longitude and bearing.');
            if (cityRow && !anchor) throw Error('Choose an address or enter coordinates before saving.');
        }
        function attributes(remove = false) {
            if (!anchor && !remove) throw Error('Select a garden location before saving.');
            const history = climate && !remove ? L.record(climate,saved.climate) : saved.climate;
            const state = {useProject:!remove && useProject, approximate:!remove && approximate, address:remove || useProject ? null : place, local:!remove && !!climate, climate:history};
            return {...(remove ? {trellis_geographic_publication:null} : {}), ...gardenAttributes(remove ? null : anchor, remove && !history ? null : state)};
        }
        // Resolve at commit so Back, mode changes and fallback weather use the final project point.
        function initialGardenAttributes() {
            if (!setupGarden || original || baseline) return {};
            const point = exact ? anchor : cityPoint(currentClimate()?.city);
            if (!point) return {};
            return gardenAttributes(S.anchor(point), {useProject:true, approximate:!exact, address:null, local:false, climate:null});
        }
        if (initialAnchor) change(initialAnchor,false);
        else render();
        if (native && anchor) map.fit();
        else if (external && anchor) external.map.jumpTo({center:[anchor.lng,anchor.lat],zoom:external.zoom?.() ?? 18});
        return {wrap,validate,attributes,initialGardenAttributes,syncProject,snapshot,render:()=>map?.render(),get place(){return exact ? place : null;},
            get footprint(){return footprint;},get previewPoint(){return anchor;}, fit:()=>map?.fit?.(),
            get validating(){return busy;},get unavailable(){return failed;},
            get stale(){return stale();},
            get startingPoint(){return exact ? place : cityPoint(currentClimate()?.city);},
            get point(){return invalid || unselected ? null : anchor;},
            cityChanged(){
                if (exact && failed) { failed = false; usingFallback = true; }
                renderClimate();
                options.onChange?.();
            },
            get current(){return currentClimate();},
            get climate(){return exact ? climate : null;},get changed(){return exact ? changed || !!(creating && anchor) : !!previous;},
            dispose(){disposed = true; placement?.abort(); cancel(); map?.dispose();}};
    }
    root.TrellisLocationEditor = {create,preview};
})(window);
