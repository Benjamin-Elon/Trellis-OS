/** Physical irrigation calculations. All distances in the network are metres.
 * The editor and the saved-diagram reader supply plain records, never mxCells.
 */
(function (root) {
    "use strict";
    const FT = 0.3048;
    const PSI_PER_FT = 0.433;
    const valid = n => Number.isFinite(n) && n >= 0;
    const exceeds = (value, limit) => valid(limit) && value > limit + 1e-9;
    const reviewLength = "Open irrigation BOM to review the saved route length";
    const disconnected = "Irrigation tree is disconnected from a source.";

    function parseMeasurement(input, signed = false) {
        if (input == null || String(input).trim() === "") return null;
        const text = String(input).trim().replace(",", ".");
        if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return NaN;
        const value = Number(text);
        return Number.isFinite(value) && (signed || value >= 0) ? value : NaN;
    }

    function frictionPsi({ lengthFt, flowGpm, diameterIn, c = 150 }) {
        if (!(lengthFt > 0 && flowGpm >= 0 && diameterIn > 0 && c > 0)) return null;
        return 4.52 * lengthFt * (flowGpm / c) ** 1.852 / diameterIn ** 4.871;
    }

    function routeLength(points, metresPerUnit) {
        if (!Array.isArray(points) || points.length < 2 || !points.every(p => Number.isFinite(p?.x) && Number.isFinite(p?.y))) return null;
        let units = 0;
        for (let i = 1; i < points.length; i++) units += Math.hypot(points[i].x - points[i-1].x, points[i].y - points[i-1].y);
        const length = units * metresPerUnit;
        return valid(length) && length > 0 ? length : null;
    }

    // Compare the routing inputs, including the expanded bounds of both terminal
    // hierarchies. Cosmetic styling, viewport transforms and labels are irrelevant.
    function routeKey(edge, byId) {
        function geometry(cell) {
            const g = cell.geometry || {};
            const style = String(cell.style || "").split(";").filter(token =>
                /^(rotation|direction|flip[HV]|perimeter|shape|edgeStyle|elbow|orthogonalLoop|jettySize|sourcePort|targetPort|(?:source|target)?[Pp]erimeterSpacing|(?:exit|entry)(?:X|Y|Dx|Dy|Perimeter)|portConstraint|routingCenter[XY])=/.test(token)).sort();
            return [cell.id, cell.parent || "", g.x || 0, g.y || 0, g.width || 0, g.height || 0, !!g.relative,
                g.offset || null, style];
        }
        function ancestors(id) {
            const chain = [], seen = new Set();
            while (id) {
                if (!byId.has(id) || seen.has(id)) return null;
                seen.add(id);
                const cell = byId.get(id);
                chain.push(geometry(cell));
                id = cell.parent;
            }
            return chain;
        }
        const from = ancestors(edge.source), to = ancestors(edge.target);
        if (!from || !to || !from.length || !to.length) return null;
        return JSON.stringify([geometry(edge), from, to, edge.geometry?.points || []]);
    }

    function readRoute(edge, byId, metresPerUnit) {
        const g = edge.geometry || {};
        if (!edge.source && !edge.target) return routeLength([g.sourcePoint, ...(g.points || []), g.targetPoint], metresPerUnit);
        const fact = edge.route;
        if (fact?.version !== 1 || !fact.key || fact.key !== routeKey(edge, byId)) return null;
        const m = routeLength(fact.points, metresPerUnit);
        return m && Number.isFinite(fact.horizontalM) && Math.abs(m - fact.horizontalM) < 1e-8 ? m : null;
    }

    function network(nodes, links) {
        const byId = new Map(nodes.map(n => [n.id, n]));
        const incoming = new Map(nodes.map(n => [n.id, []]));
        const outgoing = new Map(nodes.map(n => [n.id, []]));
        const edges = links.map(link => {
            const m = link.pipe ? (valid(link.horizontalM) && link.horizontalM > 0 ? link.horizontalM : null) : 0;
            const edge = { ...link, riseM: 0, installedM: m, purchaseM: m, allowanceM: 0 };
            incoming.get(link.target)?.push(edge);
            outgoing.get(link.source)?.push(edge);
            return edge;
        });
        const byEdge = new Map(edges.map(e => [e.id,e]));
        const net = { byId, edges, byEdge, incoming, outgoing };
        for (const bed of nodes) if (bed.type === "bed") gradeRun(net, bed);
        return net;
    }

    // Walk up to the previous bed for the datum, but only grade the pipes
    // downstream of the last split. A shared trunk stays at its upstream height.
    function gradeRun({ byId, incoming, outgoing }, bed) {
        const run = [], seen = new Set([bed.id]);
        let node = bed, shared = false, ambiguous = false;
        while (node) {
            const feeds = incoming.get(node.id) || [];
            if (!feeds.length) break;
            if (!shared) run.push(...feeds);
            if (feeds.length !== 1) { ambiguous = true; break; }
            node = byId.get(feeds[0].source);
            if (!node || seen.has(node.id)) { ambiguous = true; break; }
            seen.add(node.id);
            if (node.type === "bed" || node.type === "source") break;
            if (outgoing.get(node.id).length > 1) shared = true;
        }
        const rise = (bed.elevationFromSourceM ?? 0) - (node?.elevationFromSourceM ?? 0);
        if (!ambiguous && rise === 0) return;
        const pipes = run.filter(edge => edge.pipe);
        const total = pipes.reduce((sum, edge) => sum + edge.horizontalM, 0);
        if (ambiguous || !Number.isFinite(rise) || !pipes.length || pipes.some(edge => edge.installedM == null)) {
            for (const edge of run) {
                edge.gradeUnknown = true;
                if (edge.pipe) edge.purchaseM = edge.installedM = null;
            }
            return;
        }
        for (const edge of pipes) {
            edge.riseM = rise * (edge.horizontalM / total);
            edge.installedM = Math.hypot(edge.horizontalM, edge.riseM);
            edge.purchaseM = edge.horizontalM + Math.abs(edge.riseM);
            edge.allowanceM = edge.purchaseM - edge.installedM;
        }
    }

    // An outlet owns its downstream tree up to the next timer. Its upstream
    // route is restricted to the single path back to the water source.
    function trace(net, originId, port) {
        const { byId, incoming, outgoing } = net;
        const issues = [], order = [], parent = new Map(), visiting = new Set(), seen = new Set();
        const error = (cellId, code, message) => issues.push({ severity: "error", cellId, code, message });
        const loop = id => error(id, "loop", "Irrigation graph contains a loop. Only directed trees are supported.");
        const multiple = id => error(id, "multiple_upstream", "Multiple upstream feeds require review.");
        let node = byId.get(originId);
        while (node && node.type !== "source") {
            if (seen.has(node.id)) { loop(node.id); break; }
            seen.add(node.id);
            const feeds = incoming.get(node.id);
            if (feeds.length !== 1) { if (feeds.length) multiple(node.id); break; }
            parent.set(node.id, feeds[0]);
            node = byId.get(feeds[0].source);
            if (node) order.push(node);
        }
        const source = node?.type === "source" ? node : null;
        if (!source) error(originId, "disconnected", disconnected);
        order.reverse();
        seen.clear();
        order.forEach(n => seen.add(n.id));
        function visit(id, edge) {
            if (visiting.has(id)) return loop(id);
            if (seen.has(id)) return multiple(id);
            const current = byId.get(id);
            if (!current) return error(edge?.id || id, "disconnected", disconnected);
            if (edge && current.type === "controller_timer") return;
            if (incoming.get(id).length > 1 || (current.type === "source" && incoming.get(id).length)) multiple(id);
            if (edge) parent.set(id,edge);
            order.push(current);
            seen.add(id);
            visiting.add(id);
            const children = outgoing.get(id);
            if (current.outputs > 0 && (children.length > current.outputs || children.some(e => e.port >= current.outputs)))
                error(id, "port_capacity", "Connections exceed the available physical outputs.");
            for (const next of children) {
                if (id === originId && (next.port || 0) !== port) continue;
                visit(next.target, next);
            }
            visiting.delete(id);
        }
        visit(originId);
        return { order, parent, source, issues };
    }

    function evaluate(net, originId, port = 0) {
        const { order, parent, source, issues } = trace(net, originId, port);
        const nodeDemand = new Map(), states = new Map(), pipes = new Map(), endpoints = new Map();
        const invalidRoute = issues.some(i => ["multiple_upstream", "loop", "disconnected"].includes(i.code));
        const issue = (cellId, code, message, severity = "error") => issues.push({ severity, cellId, code, message });
        const profile = source?.profile || {};
        if (source && !valid(profile.usableFlowGpm)) issue(source.id, "missing_source_flow", "Source usable flow is unknown.", "unknown");
        if (source && !valid(profile.staticPressurePsi)) issue(source.id, "missing_source_pressure", "Source static pressure is unknown.", "unknown");
        let requiredPressurePsi = null;
        for (const n of order) {
            const d = n.demand;
            const flowGpm = d ? (d.flowGpm > 0 && valid(d.flowGpm) ? d.flowGpm : null) : 0;
            if (flowGpm == null) issue(n.id, "missing_endpoint_flow", "Endpoint flow is unknown.", "unknown");
            if (d && !valid(d.operatingPressurePsi)) issue(n.id, "missing_endpoint_pressure", "Endpoint operating pressure is unknown.", "unknown");
            if (valid(d?.operatingPressurePsi)) requiredPressurePsi = Math.max(requiredPressurePsi ?? 0, d.operatingPressurePsi);
            nodeDemand.set(n.id, { flowGpm });
        }
        for (let i = order.length - 1; i >= 0; i--) {
            const n = order[i], feed = parent.get(n.id), upstream = nodeDemand.get(feed?.source);
            const { flowGpm } = nodeDemand.get(n.id);
            if (upstream) upstream.flowGpm = upstream.flowGpm == null || flowGpm == null ? null : upstream.flowGpm + flowGpm;
            const outlet = net.byId.get(feed?.source)?.outputPorts?.[feed?.port ?? 0];
            if (exceeds(flowGpm, outlet?.maxFlowGpm)) {
                if (net.byId.get(feed.source).type === "controller_timer")
                    issue(feed.source, "outlet_over_capacity", "Zone demand exceeds timer outlet max flow.");
                else issue(feed.id || n.id, "outlet_over_capacity", "Flow exceeds output capacity.");
            }
            if (exceeds(flowGpm, n.maxFlowGpm)) {
                if (n.type === "controller_timer") issue(n.id, "outlet_over_capacity", "Zone demand exceeds timer outlet max flow.");
                else issue(n.id, "component_over_capacity", "Flow exceeds component capacity.");
            }
        }
        const demandGpm = nodeDemand.get(originId)?.flowGpm ?? null;
        if (exceeds(demandGpm, profile.usableFlowGpm)) issue(source.id, "source_over_capacity", "Zone demand exceeds source usable flow.");
        function limits(id, pressure, min, max) {
            if (pressure == null) return;
            if (valid(max) && pressure > max + 1e-9) issue(id, "over_pressure", "Pressure exceeds maximum operating pressure.");
            if (valid(min) && pressure < min - 1e-9) issue(id, "under_pressure", "Pressure is below minimum operating pressure.");
        }
        for (const n of order) {
            const edge = parent.get(n.id), spec = n.specs || {}, demand = n.demand;
            let psi = !invalidRoute && valid(profile.staticPressurePsi) ? profile.staticPressurePsi : null;
            if (edge) {
                psi = states.get(edge.source)?.outletPressurePsi ?? null;
                if (edge.gradeUnknown) issue(edge.id, "unknown_grade", "Review the route for this elevation change.", "unknown");
                if (edge.pipe) {
                    const specs = edge.specs, { flowGpm } = nodeDemand.get(n.id);
                    const lengthFt = edge.installedM == null ? null : edge.installedM / FT;
                    const c = specs?.hazenWilliamsC ?? 150;
                    let pressureLossPsi = null;
                    if (!specs) issue(edge.id, "missing_pipe_part", "Pipe part or pinned specification is missing.", "unknown");
                    else if (!(specs.innerDiameterIn > 0)) issue(edge.id, "missing_pipe_diameter", "Pipe inner diameter is missing.", "unknown");
                    else if (!lengthFt) issue(edge.id, "missing_pipe_length", "Pipe edge length is missing; pressure loss was not estimated.", "unknown");
                    else if (!(c > 0)) issue(edge.id, "invalid_roughness", "Review the pipe roughness coefficient.", "unknown");
                    else if (flowGpm != null && !invalidRoute) pressureLossPsi = frictionPsi({ lengthFt, flowGpm, diameterIn: specs.innerDiameterIn, c });
                    if (exceeds(flowGpm, specs?.maxFlowGpm)) issue(edge.id, "pipe_over_capacity", "Flow exceeds pipe capacity.");
                    const elevationPsi = edge.riseM / FT * PSI_PER_FT;
                    pipes.set(edge.id, { flowGpm, lengthFt, hydraulicLengthFt: lengthFt, pressureLossPsi, elevationPsi });
                    const inlet = psi;
                    psi = psi == null || pressureLossPsi == null ? null : psi - pressureLossPsi - elevationPsi;
                    if (psi != null) {
                        limits(edge.id, Math.max(inlet,psi), null, specs.maxOperatingPressurePsi);
                        limits(edge.id, Math.min(inlet,psi), specs.minOperatingPressurePsi, null);
                    }
                }
                if (edge.gradeUnknown) psi = null;
            }
            const inletPressurePsi = psi;
            if (n.missing) { issue(n.id,"missing_component","Review the pinned component definition.", "unknown"); psi = null; }
            if (!demand) limits(n.id, psi, n.type === "regulator" ? null : spec.minOperatingPressurePsi, spec.maxOperatingPressurePsi);
            const loss = spec.pressureLossPsi ?? 0;
            if (!valid(loss)) {
                issue(n.id, "invalid_loss", "Review the component pressure loss.", "unknown");
                psi = null;
            } else if (psi != null) psi -= loss;
            if (n.type === "regulator") {
                const setting = spec.minOperatingPressurePsi;
                if (!valid(setting)) { issue(n.id,"missing_regulator","Regulator setting is unknown.", "unknown"); psi = null; }
                else if (psi != null) psi = Math.min(psi,setting);
            }
            states.set(n.id, { inletPressurePsi: n === source ? null : inletPressurePsi, outletPressurePsi: psi });
            if (!demand) continue;
            const required = demand.operatingPressurePsi, max = demand.maxOperatingPressurePsi;
            const marginPsi = psi != null && valid(required) ? psi - required : null;
            limits(n.id,psi,null,max);
            if (marginPsi != null && marginPsi < -1e-9) issue(n.id,"negative_margin","Estimated delivered pressure is below endpoint requirement.");
            else if (marginPsi != null && marginPsi < 5) issue(n.id,"low_margin","Estimated pressure margin is low.","warning");
            endpoints.set(n.id, { cellId:n.id, kind:n.type, flowGpm:demand.flowGpm, deliveredPressurePsi:psi,
                requiredPressurePsi:required, maxOperatingPressurePsi:max ?? null, marginPsi });
        }
        return { source, demandGpm, requiredPressurePsi, nodeDemand, states, pipes, endpoints, issues, parent };
    }

    // Only a common supply constraint or an issue on this route can fail a
    // particular bed. The complete set of issues still belongs to the zone.
    function endpointIssues(result, id) {
        const route = new Set();
        while (id && !route.has(id)) {
            route.add(id);
            const edge = result.parent.get(id);
            if (edge?.id) route.add(edge.id);
            id = edge?.source;
        }
        return result.issues.filter(issue => route.has(issue.cellId) ||
            ["loop", "multiple_upstream", "disconnected", "missing_endpoint_flow"].includes(issue.code));
    }

    // Consecutive parts inside an assembly are direct joins. Only explicit
    // tubing edges carry length and friction. The ordering matches the editor.
    function assemblyLinks(nodes, edges) {
        const groups = new Map();
        for (const n of nodes) if (n.assembly) {
            if (!groups.has(n.assembly)) groups.set(n.assembly, []);
            groups.get(n.assembly).push(n);
        }
        const links = edges.slice();
        for (const group of groups.values()) {
            group.sort((a,b) => a.y - b.y);
            for (let i=1; i<group.length; i++) {
                const source = group[i-1].id, target = group[i].id;
                if (!edges.some(e => e.source === source && e.target === target))
                    links.push({ id: null, source, target, port: 0, pipe: false });
            }
        }
        return links;
    }

    // The permission snapshot uses page-qualified parent keys and raw terminal
    // IDs. Keep all lookups local to this garden and normalize mxGeometry defaults.
    function savedNetwork(garden, children, metresPerUnit) {
        const byKey = new Map(children.map(c => [c.key,c]));
        const byId = new Map();
        const parse = value => {
            try { return value ? JSON.parse(value) : null; } catch (_) { return null; }
        };
        function geometry(cell) {
            const g = cell.geometry || {};
            if (!g.attributes) return g;
            const find = name => g.children?.find(c => c.attributes?.as === name);
            const xy = node => node && ({ x:Number(node.attributes.x ?? 0), y:Number(node.attributes.y ?? 0) });
            const expanded = cell.collapsed === "1" && find("alternateBounds");
            const bounds = expanded ? expanded.attributes : g.attributes;
            return { x:Number(bounds.x ?? 0), y:Number(bounds.y ?? 0), width:Number(bounds.width ?? 0), height:Number(bounds.height ?? 0),
                relative:g.attributes.relative === "1", offset:xy(find("offset")),
                sourcePoint:xy(find("sourcePoint")), targetPoint:xy(find("targetPoint")),
                points:(find("points")?.children || []).map(xy) };
        }
        const beds = new Map(), layouts = new Map();
        for (const cell of children) {
            const a = cell.attributes;
            if (a.irrigation_bed_layout === "1" && a.irrigation_bed_template_json) layouts.set(cell.parent,a.irrigation_bed_template_json);
            byId.set(cell.id, { id:cell.id, parent:cell.key === garden.key ? "" : byKey.get(cell.parent)?.id,
                style:cell.style, geometry:geometry(cell), source:cell.source, target:cell.target, route:parse(a.irrigation_route_json) });
        }
        const nodes = [], links = [];
        for (const cell of children) {
            const a = cell.attributes, data = byId.get(cell.id);
            if (a.irrigation_generated === "1") continue;
            const bed = a.irrigation_assembly === "1" && a.irrigation_assembly_type === "bed";
            if (bed || a.irrigation_endpoint === "1" || a.irrigation_component === "1") {
                const record = bed ? parse(a.irrigation_bed_template_json || layouts.get(cell.key)) : null;
                if (bed) beds.set(cell.key,record);
                nodes.push({ id:cell.id, type:bed ? "bed" : a.irrigation_endpoint_type || a.irrigation_component_type,
                    assembly:!bed && byKey.get(cell.parent)?.attributes.irrigation_assembly === "1" ? data.parent : null,
                    y:data.geometry.y || 0, elevationFromSourceM:record?.elevationFromSourceM ?? 0 });
            }
            const pipe = a.irrigation_pipe_edge === "1";
            if (pipe || a.irrigation_direct_link_edge === "1") {
                links.push({ id:cell.id, source:data.source, target:data.target, pipe,
                    horizontalM:pipe ? readRoute(data,byId,metresPerUnit) : 0 });
            }
        }
        return { ...network(nodes,assemblyLinks(nodes,links)), beds };
    }

    function legacyMaterials(paths) {
        const rows = [], seen = new Set();
        function add(partId, quantity, unit, state, key) {
            if (!partId || (key && seen.has(key))) return;
            if (key) seen.add(key);
            const unknown = !valid(quantity) || (unit === "ft" && !quantity);
            rows.push({ partId, quantity: unknown ? 0 : quantity, unit, state, issue: unknown ? reviewLength : "" });
        }
        for (const path of paths) {
            (path.partIds || []).forEach((id,i) => add(id,1,"each",path.partStates?.[i],path.componentCellIds?.[i]));
            const segments = path.pipeSegments?.length ? path.pipeSegments :
                (path.pipePartIds || (path.pipePartId ? [path.pipePartId] : [])).map(pipePartId => ({pipePartId}));
            segments.forEach((seg,i) => add(seg.pipePartId,seg.lengthFt,"ft",seg.partState || path.pipePartStates?.[i],seg.edgeId || path.pipeEdgeIds?.[i]));
            const recipe = path.bedTemplate;
            if (!recipe) continue;
            const key = path.targetEndpointId && "bed:" + path.targetEndpointId;
            if (key && seen.has(key)) continue;
            if (key) seen.add(key);
            for (const item of recipeMaterials(recipe)) add(item.partId,item.quantity,item.unit,recipe.partState);
        }
        return rows;
    }

    function recipeMaterials(recipe) {
        if (recipe.resolvedBomParts?.length) return recipe.resolvedBomParts;
        return [
            ...(recipe.requiredParts || []).map(r => ({ partId:r.partId, quantity:r.quantityMeters, unit:"m" })),
            ...(recipe.partIds || []).map(partId => ({ partId, quantity:1, unit:"each" }))
        ];
    }

    root.TrellisIrrigationCore = Object.freeze({ parseMeasurement, frictionPsi, routeLength, routeKey, readRoute,
        assemblyLinks, network, trace, evaluate, endpointIssues, savedNetwork, legacyMaterials, recipeMaterials, reviewLength });
})(typeof window === "undefined" ? globalThis : window);
