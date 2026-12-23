/** Shared inventory navigation and editors. Graph adapters retain the editor's unsaved document. */ // NEW
(function (root) { // NEW
    'use strict'; // NEW
    const S = root.TrellisSeedsCore;
    const priceDigits = code => root.TrellisExchangeCore.currencyDigits(code.trim().toUpperCase());
    const priceStep = code => /^[A-Z]{3}$/i.test(code.trim()) ? String(1 / 10 ** priceDigits(code)) : 'any'; // NEW
    // Remote inventory entry points have no editor. Resolving guidance must never change the storage adapter.
    const quickstart = options => options.ui?.editor?.graph?.__trellisQuickstart || root.Trellis?.quickstart;
    const eventsBase = document.currentScript?.src || new URL('plugins/garden_planner_plugins/Trellis_Inventories.js', document.baseURI).href; let eventsReady; // NEW
    /** Load the independent feature only when Exchange or a resource link needs it. */ // NEW
    function loadEvents() { // NEW
        if (root.TrellisEvents) return Promise.resolve(root.TrellisEvents); // NEW
        if (!eventsReady) eventsReady = (async () => { // NEW
            for (const [present, relative] of [[() => root.TrellisAllocationCore, 'Trellis_Allocation_Core.js'], [() => root.TrellisEventsCore, 'Trellis_Events_Core.js'], [() => root.TrellisJournal?.normalizePhoto, '../../js/trellis-journal.js'], [() => root.TrellisEvents, 'Trellis_Events.js']]) { // NEW
                if (present()) continue; // NEW
                await new Promise((resolve, reject) => { const script = document.createElement('script'); script.src = new URL(relative, eventsBase).href; script.onload = resolve; script.onerror = () => { script.remove(); reject(Error('Could not load Events & courses. Reopen Exchange to retry.')); }; document.head.append(script); }); // NEW
            } // NEW
            return root.TrellisEvents; // NEW
        })().catch(error => { eventsReady = null; throw error; }); // NEW
        return eventsReady; // NEW
    } // NEW
    function element(tag, text) { const node = document.createElement(tag); if (text != null) node.textContent = text; return node; } // NEW
    function button(text, action, variant = 'neutral', tooltip) { // CHANGE: callers explicitly describe each action's semantic role. // CHANGE: P2 tooltip scope and prerequisites.
        const node = element('button', text); node.type = 'button'; if (tooltip && String(tooltip).trim() !== node.textContent.trim()) node.title = tooltip; node.addEventListener('click', action); // CHANGE: omit tooltips that only repeat the label.
        root.Trellis?.ui?.applyButtonStyle?.(node, variant); return node; // CHANGE
    } // NEW
    function showError(error) { root.alert(error.message || String(error)); } // NEW
    /** Independent overlays leave the active Year Planner and its draft mounted underneath. */ // NEW
    function modal(title, options = {}) { // CHANGE: reusable dialogs may carry an explicit fixed startup palette.
        const previous = document.activeElement, overlay = element('div'), dialog = element('section'), heading = element('h2', title), body = element('div'), footer = element('div'), status = element('p'); // NEW
        overlay.style.cssText = 'position:fixed;inset:0;z-index:2000000100;background:#0006;display:flex;align-items:center;justify-content:center;padding:24px;'; // CHANGE: inventory and Exchange overlays sit above an open Year Planner while preserving its mounted draft.
        dialog.style.cssText = 'background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#222);border:1px solid var(--trellis-control-border,#888);border-radius:8px;width:1000px;max-width:100%;max-height:90vh;overflow:auto;padding:20px;box-sizing:border-box;font:13px/1.5 system-ui,sans-serif;'; // NEW
        dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-label', title); // NEW
        root.TrellisQuickstartCatalog?.bindSurface(dialog, options.exchangeWorkspace ? 'exchange-overview' : 'inventory', options.garden ? gardenRef(options.garden) : {}, heading); // NEW
        dialog.classList.add('trellis-surfaces'); body.dataset.trellisSurface = 'entry'; heading.dataset.trellisSurface = 'header'; // NEW: shared surface hierarchy.
        if (options.surfaceTheme === 'parchment') dialog.dataset.trellisSurfaceTheme = 'parchment'; // NEW
        status.setAttribute('role', 'status'); footer.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:18px;'; // NEW
        let dirty = () => false, busy = false, closed = false; const disposers = [], extraDirty = [], discarders = []; // CHANGE
        const destroy = () => { if (closed) return true; closed = true; overlay.remove(); disposers.forEach(dispose => dispose()); previous?.focus?.(); return true; }; // CHANGE
        const close = () => { if (busy) return false; const changed = dirty() || extraDirty.some(check => check()); if (changed && !root.confirm('Discard unsaved changes?')) return false; if (changed) discarders.forEach(discard => discard()); return destroy(); }; // CHANGE: independent features cannot replace another feature's unsaved-work guard.
        const containKeys = event => { // CHANGE
            if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); close(); } // NEW
            if (event.key === 'Tab') { // NEW
                const companion = root.Trellis?.quickstart?.getCompanion?.(dialog), nodes = [...dialog.querySelectorAll('button,input,select,textarea,[tabindex]'), ...(companion?.querySelectorAll('button,input,select,textarea,[tabindex]') || [])].filter(node => !node.disabled && node.offsetParent !== null), first = nodes[0], last = nodes.at(-1); // CHANGE: the owned guide participates in native keyboard containment.
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } // NEW
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } // NEW
            } // NEW
        }; // CHANGE
        const companionKeys = event => { if (root.Trellis?.quickstart?.getCompanion?.(dialog)?.contains(event.target)) containKeys(event); }; // NEW
        let watchingGuide = false; // NEW
        const watchGuide = () => { if (!watchingGuide && root.Trellis?.quickstart?.getCompanion) { document.addEventListener('keydown', companionKeys, true); watchingGuide = true; } }; // NEW
        overlay.addEventListener('keydown', containKeys); root.addEventListener('trellisQuickstartHelpChanged', watchGuide); watchGuide(); // CHANGE: a modal created before Quickstart initializes acquires containment when the guide becomes available.
        disposers.push(() => { root.removeEventListener('trellisQuickstartHelpChanged', watchGuide); if (watchingGuide) document.removeEventListener('keydown', companionKeys, true); }); // CHANGE
        footer.append(button('Close', close, "close")); dialog.append(heading, body, status, footer); overlay.append(dialog); document.body.append(overlay); footer.firstChild.focus(); // NEW // CHANGE: shared button contract.
        if (options.exchangeWorkspace) { // NEW: Exchange occupies the viewport while the underlying editor remains mounted.
            delete heading.dataset.trellisSurface; // NEW: the main title inherits its chrome instead of drawing an isolated group-header patch.
            ensureExchangeWorkspaceStyles(); overlay.classList.add('trellis-exchange-overlay'); dialog.classList.add('trellis-exchange-workspace'); // NEW
            const header = element('header'), brand = element('div'), back = button(options.returnLabel || 'Back to garden', close, "close"); header.className = 'exchange-header'; brand.append(element('strong', 'Trellis'), heading); header.append(brand, back); dialog.prepend(header); // CHANGE: return copy follows the originating surface.
            body.classList.add('exchange-body'); footer.classList.add('exchange-footer'); back.focus(); // NEW
        } // NEW
        return { body, footer, status, dialog, close, destroy, isClosed: () => closed, onClose: fn => closed ? fn() : disposers.push(fn), dirty: fn => { dirty = fn; }, addDirty: fn => extraDirty.push(fn), onDiscard: fn => discarders.push(fn), async run(action) { // CHANGE: foreground inventory actions own scheduling and retry attention.
            if (busy || closed) return; // NEW
            busy = true; let loadingScope; // CHANGE: activation is part of the exclusive action, including its failure path.
            try { // CHANGE
                loadingScope = root.TrellisLoading?.begin('inventory-action', { owner: dialog }); root.TrellisLoading?.clearInput(dialog); // CHANGE
                if (loadingScope) await loadingScope.ready; // CHANGE
                if (closed) return; // NEW: forced disposal (for example identity loss) cancels queued activation.
                status.textContent = ''; status.style.color = ''; return await action(); // CHANGE
            } catch (error) { if (!closed) { status.style.color = 'var(--trellis-red,#b91c1c)'; status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; root.TrellisLoading?.requireInput(dialog, 'inventory-retry'); } } // CHANGE // CHANGE: plain-language UI.
            finally { try { if (loadingScope) await loadingScope.finish().catch(() => {}); } finally { busy = false; } } // CHANGE
        } }; // CHANGE
    } // NEW
    /** Scope workspace layout to Exchange; inventory dialogs and the editor retain their existing styles. */ // NEW
    function ensureExchangeWorkspaceStyles() { // NEW
        if (document.getElementById('trellis-exchange-workspace-styles')) return; // NEW
        const style = element('style'); style.id = 'trellis-exchange-workspace-styles'; // NEW
        style.textContent = `
            .trellis-exchange-overlay{padding:0!important;background:var(--trellis-surface-canvas,#f6f2ea)!important}
            .trellis-exchange-workspace{width:100%!important;height:100%;max-height:100%!important;border:0!important;border-radius:0!important;padding:0!important;display:flex;flex-direction:column;overflow:hidden!important;background:var(--trellis-surface-canvas,#f6f2ea)!important}
            .trellis-exchange-workspace [hidden]{display:none!important}
            .trellis-exchange-workspace input,.trellis-exchange-workspace select,.trellis-exchange-workspace textarea{font:inherit;box-sizing:border-box;border:1px solid var(--trellis-control-border,#8c7a65);border-radius:5px;padding:7px 10px;background:var(--trellis-surface-base,#fffdfa);color:var(--trellis-surface-ink,#3d352c)}
            .trellis-exchange-workspace button{cursor:pointer}.trellis-exchange-workspace button:disabled{opacity:.55;cursor:not-allowed}.trellis-exchange-workspace button:focus-visible{outline:2px solid var(--trellis-focus,#2563eb);outline-offset:2px}.trellis-exchange-workspace textarea{width:100%;min-height:80px}.trellis-exchange-workspace form{margin-top:12px}.trellis-exchange-workspace summary{cursor:pointer;padding:12px 0}
            .trellis-exchange-workspace h2,.trellis-exchange-workspace h3,.trellis-exchange-workspace h4{margin:0 0 12px}
            .exchange-header{display:flex;align-items:center;justify-content:space-between;gap:20px;padding:16px 24px;background:var(--trellis-surface-chrome,var(--trellis-surface-canvas,#faf7f0));border-bottom:1px solid var(--trellis-surface-border,#e2d9cc)} /* CHANGE: main dialog chrome shares the light canvas, preserving Midnight. */
            .exchange-header>div{display:flex;align-items:center;gap:24px}.exchange-header strong{font-size:22px}.exchange-header h2{font-size:20px;margin:0}
            .exchange-body{flex:1;min-height:0;overflow:auto;padding:0 24px 20px}.exchange-footer{display:none!important}.trellis-exchange-workspace>p[role=status]{margin:0;padding:4px 24px}.trellis-exchange-workspace p{margin:6px 0;line-height:1.5}.exchange-currency{font-size:12px;color:var(--trellis-surface-muted,#6b6054)}
            .exchange-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:8px 0;border-bottom:1px solid var(--trellis-surface-border,#d7cbba);margin-bottom:12px} /* CHANGE: dialog navigation uses shared tabs; filters retain toolbar geometry. */
            .exchange-nav{margin-bottom:12px}.exchange-nav .exchange-create{margin-left:auto}.exchange-mobile-back{display:none!important} /* CHANGE */
            .exchange-toolbar label{margin-bottom:0!important}.exchange-toolbar input[type=search]{width:300px!important}
            .exchange-split{display:grid;grid-template-columns:minmax(260px,1fr) minmax(300px,1fr);gap:20px;align-items:start}.exchange-split.exchange-agreements{grid-template-columns:minmax(240px,1fr) minmax(400px,2.5fr)}
            .exchange-list,.exchange-detail,.exchange-editor,.exchange-section{padding:18px;border:1px solid var(--trellis-surface-border,#d7cbba);border-radius:6px;background:var(--trellis-surface-base,#fffdfa);min-width:0}
            .exchange-list ul,.exchange-list{list-style:none}.exchange-list ul{padding:0;margin:0}.exchange-list li{border-bottom:1px solid var(--trellis-surface-border,#d7cbba);padding:6px 0}.exchange-list li:last-child{border-bottom:0}
            .exchange-list button.exchange-row{display:block!important;box-sizing:border-box;width:100%;text-align:left!important;padding:12px!important;background:transparent!important;border:0!important}.exchange-row[aria-pressed=true]{background:var(--trellis-blue-soft,#eff6ff)!important;box-shadow:inset 3px 0 var(--trellis-blue-border,#2563eb)}
            .exchange-detail>*+*,.exchange-section>*+*{margin-top:12px}.exchange-muted{color:var(--trellis-surface-muted,#6b6054)}.exchange-primary{padding:9px 16px} /* CHANGE: prominence preserves the action variant. */
            .exchange-editor{display:grid;grid-template-columns:minmax(260px,1.2fr) minmax(260px,1fr);gap:24px}.exchange-editor-fields{display:flex;flex-wrap:wrap;gap:10px;align-items:start}.exchange-editor-fields>h4,.exchange-editor-fields>p{flex-basis:100%}.exchange-preview{position:sticky;top:12px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--trellis-surface-inset,#f2ece2);padding:18px;border-radius:6px}
            .exchange-workspace-table{width:100%;border-collapse:collapse;text-align:left}.exchange-workspace-table th,.exchange-workspace-table td{padding:10px;border-bottom:1px solid var(--trellis-surface-border,#d7cbba);vertical-align:top}.exchange-workspace-table th{background:var(--trellis-surface-header,#ece4d7)}.exchange-table-scroll{overflow:auto}
            .exchange-next-action{background:var(--trellis-blue-soft,#eff6ff);padding:16px;border:1px solid var(--trellis-blue-border,#2563eb);border-radius:6px}.exchange-next-action h4{margin-bottom:8px}.exchange-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.exchange-actions>p,.exchange-actions>form{flex-basis:100%}
            .exchange-activity-list{padding:0;list-style:none}.exchange-activity-list li{display:grid;grid-template-columns:minmax(180px,1fr) minmax(180px,1.5fr) auto;gap:16px;align-items:center;padding:14px 0;border-bottom:1px solid var(--trellis-surface-border,#d7cbba)}.exchange-activity-list p{margin:0}
            .exchange-swap{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(330px,100%),1fr));gap:16px;align-items:stretch}
            .exchange-swap .exchange-section{margin:0;background:var(--trellis-surface-inset,#f2ece2)}
            .exchange-swap .exchange-section:first-child{background:var(--trellis-surface-base,#fffdfa)}
            .exchange-swap .exchange-actions{justify-content:space-between}
            .exchange-swap .exchange-actions h4{margin:0}
            .exchange-swap label,.exchange-swap select{max-width:100%;box-sizing:border-box}
            .exchange-swap .exchange-section>div+div,.exchange-swap .exchange-section>div>div+div{border-top:1px solid var(--trellis-surface-border,#ddd);padding-top:12px;margin:10px 0}
            .exchange-activity{display:grid;grid-template-columns:minmax(255px,32%) minmax(0,1fr);gap:16px;align-items:start}
            .exchange-activity-queue{position:sticky;top:0;max-height:64vh;overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}
            .exchange-activity-queue .exchange-activity-list li{display:block;padding:10px 7px;line-height:1.4}
            .exchange-activity-queue li:has(button[aria-pressed=true]){box-shadow:inset 3px 0 var(--exchange-blue);background:var(--trellis-blue-soft,#eff6ff)}
            .exchange-activity-queue .exchange-activity-list{margin:0}
            .exchange-activity-queue .exchange-section{padding:12px}
            .exchange-activity-queue h4{margin:0}
            .exchange-activity-queue .exchange-activity-list p{font-size:13px;margin:4px 0}
            .exchange-activity-detail .exchange-agreements{display:block}
            .exchange-activity-detail .exchange-workspace-table th{overflow-wrap:normal}
            .exchange-activity-detail .exchange-workspace-table td:not(:first-child){overflow-wrap:normal}
            .exchange-activity-detail [aria-label="Private seed agreements"]>:is(h3,button),
            .exchange-activity-detail .exchange-agreements>.exchange-list,
            .exchange-activity-detail .exchange-agreements .exchange-mobile-back{display:none!important}
            @media(max-width:850px){
                .exchange-activity{display:block}
                .exchange-activity-queue{position:static;max-height:none}
                .exchange-activity.is-reviewing .exchange-activity-queue,.exchange-activity:not(.is-reviewing) .exchange-activity-detail{display:none}
            }
            .exchange-calendar-layout{display:grid;grid-template-columns:minmax(400px,1.6fr) minmax(280px,1fr);gap:20px}.exchange-calendar-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:1px;background:var(--trellis-surface-border,#d7cbba);border:1px solid var(--trellis-surface-border,#d7cbba)}.exchange-calendar-day{min-height:60px;padding:5px;background:var(--trellis-surface-base,#fffdfa);min-width:0}.exchange-calendar-weekday{text-align:center;padding:8px 2px;background:var(--trellis-surface-header,#ece4d7)}.exchange-calendar-day[aria-current=date]{box-shadow:inset 0 0 0 2px var(--trellis-blue-border,#2563eb)}.exchange-calendar-day button{display:block;max-width:100%;white-space:normal!important;overflow-wrap:anywhere;text-align:left;padding:4px!important;margin-top:4px}.exchange-calendar-day.exchange-outside{opacity:.45}.exchange-notification-control{flex-direction:row-reverse!important;align-items:center;gap:8px!important}
            .exchange-pickup-layout{display:grid;grid-template-columns:220px minmax(0,1fr);gap:20px}.exchange-pickup-list button{display:block;width:100%;text-align:left;margin-bottom:6px}.exchange-pickup-list button[aria-pressed=true]{background:var(--trellis-blue-soft,#eff6ff)!important;color:var(--trellis-surface-ink,#3d352c)!important}.exchange-subnav{margin:12px 0}.exchange-section{margin-bottom:16px}.exchange-inline-notice{padding:12px;background:var(--trellis-warning-soft,#fffbeb);color:var(--trellis-warning,#854d0e)}
            @media(max-width:850px){.exchange-split,.exchange-split.exchange-agreements,.exchange-calendar-layout,.exchange-editor,.exchange-pickup-layout{grid-template-columns:1fr}.exchange-preview{position:static}.exchange-header{padding:12px;flex-wrap:wrap}.exchange-header>div{gap:10px}.exchange-header strong{display:none}.exchange-body{padding:0 12px 12px}.exchange-activity-list li{grid-template-columns:1fr}.exchange-calendar-day{min-height:65px}.exchange-calendar-day button{font-size:11px!important}.exchange-mobile-back{display:inline-block!important}.exchange-split.exchange-show-detail>:first-child{display:none}.exchange-split:not(.exchange-show-detail)>.exchange-detail{display:none}}
            .trellis-exchange-workspace{--exchange-blue:var(--trellis-blue-border,#2158bc);--exchange-line:var(--trellis-surface-border,#e3dacb);--exchange-soft:var(--trellis-surface-inset,#f3ede3)}
            .exchange-body{font-size:14px;overflow-wrap:anywhere}
            .exchange-body :is(section,article,div,label){min-width:0}
            .exchange-body>div:last-child{max-width:1320px;margin:18px auto}
            .exchange-body h3{font-size:22px;line-height:1.3;margin-bottom:16px}
            .exchange-body h4{font-size:16px;line-height:1.4}
            .exchange-icon{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round;vertical-align:middle;flex:none}
            .exchange-header strong .exchange-icon{color:var(--trellis-green,#478653);width:26px;height:26px;margin-right:8px}
            .exchange-header>div{margin-right:auto}
            .exchange-main-nav .trellis-dialog-tab{flex:auto;justify-content:center}
            .exchange-main-nav .exchange-icon{margin-right:7px}
            .exchange-between,.exchange-home-line,.exchange-shortcuts,.exchange-offer{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
            .exchange-between{justify-content:space-between}
            .exchange-home .exchange-between h3,.exchange-home .exchange-between h4{margin:0}
            .exchange-home{display:grid;gap:18px}
            .exchange-home h4,.exchange-home .exchange-section{margin:0}
            .exchange-home-grid{display:grid;gap:18px;grid-template-columns:minmax(0,1.45fr) minmax(310px,1fr)}
            .exchange-home-grid:has(>[hidden]){grid-template-columns:1fr}
            .exchange-home-line{padding:14px 0}
            .exchange-home-line+.exchange-home-line{border-top:1px solid var(--exchange-line)}
            .exchange-home-line>div,.exchange-pickup-summary .exchange-between>div{flex:1 1 150px}
            .exchange-home-line>.exchange-icon{width:30px;height:30px;color:var(--trellis-green,#478653)}
            .exchange-home-line p,.exchange-pickup-summary p,.exchange-home .exchange-between>span{color:var(--trellis-surface-muted,#695f54);font-size:13px;margin:3px 0}
            .exchange-pickup-summary{background:linear-gradient(110deg,var(--trellis-surface-base,#fffdfa) 28%,color-mix(in srgb,var(--trellis-surface-base,#fffdfa),#84bc6b 16%))}
            .exchange-pickup-summary img{width:32%;max-width:155px}
            .exchange-shortcuts button{flex:1 1 132px;display:flex!important;align-items:center;flex-direction:column;gap:8px;padding:15px 8px!important;border:1px solid var(--exchange-line)!important;border-radius:9px!important;color:var(--trellis-surface-ink,#332e2a)!important;background:var(--trellis-surface-base,#fffdfa)!important;font-weight:600!important}
            .exchange-shortcuts button:hover{border-color:var(--exchange-blue)!important}
            .exchange-shortcuts img{height:55px;width:64px}
            .trellis-exchange-workspace .exchange-primary:not(:disabled){background:var(--trellis-blue,#2256bc)!important;color:var(--trellis-surface-base,#fffdfa)!important;border-color:transparent!important}
            .exchange-actions button[aria-pressed=true]{background:var(--trellis-blue-soft,#edf4ff)!important;box-shadow:inset 0 -2px var(--exchange-blue);font-weight:bold}
            .exchange-actions{margin:10px 0}
            .exchange-offer button.exchange-row{flex:1;white-space:normal!important}
            .exchange-tag{font-size:12px;font-weight:600;border-radius:15px;padding:4px 10px;background:var(--exchange-soft)}
            .exchange-list .trellis-crop-thumbnail,.exchange-workspace-table .trellis-crop-thumbnail{height:44px;width:44px;margin-right:10px!important}
            .exchange-detail h4 .trellis-crop-thumbnail,.exchange-preview .trellis-crop-thumbnail{box-sizing:border-box;display:block;margin:0 auto 14px!important;width:100%;height:130px;padding:8px;background:var(--exchange-soft);border-radius:8px}
            .exchange-detail:empty{display:none}
            .exchange-editor-fields{flex-direction:column}
            .exchange-editor-fields>div:not(.exchange-actions){width:100%}
            .exchange-editor-fields label:not([hidden]){display:flex!important;margin-right:0!important}
            .exchange-editor-fields :is(input:not([type=checkbox]),select,textarea){width:100%!important}
            .exchange-preview{align-self:start;box-sizing:border-box}
            .exchange-preview pre{white-space:pre-wrap;font:inherit;overflow-wrap:anywhere}
            .exchange-body :is(input,select,button){max-width:100%;box-sizing:border-box}
            .exchange-body button{white-space:normal}
            .exchange-section,.exchange-detail,.exchange-list{border-radius:9px}
            @media(max-width:850px){
                .exchange-home-grid{grid-template-columns:1fr}
                .exchange-main-nav{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))}
                .exchange-main-nav:has(>button:nth-child(4):last-child){grid-template-columns:repeat(2,minmax(0,1fr))}
            .exchange-main-nav button{padding-inline:3px!important;white-space:normal!important}
                .exchange-shortcuts{display:grid;grid-template-columns:repeat(auto-fit,minmax(122px,1fr))}
                .exchange-body .exchange-toolbar label{margin-right:0!important;max-width:100%}
                .exchange-body .exchange-toolbar input[type=search]{width:100%!important}
            }
            @media(max-width:520px){
                .exchange-body .exchange-main-nav .exchange-icon{display:none}
                .exchange-home-line>button{flex:auto}
                .exchange-header{gap:6px}
                .exchange-section,.exchange-list,.exchange-detail{padding:12px}
            }
        `; document.head.append(style); // NEW
    } // NEW
    let exchangeNavigationId = 0; // NEW
    /** Keep view DOM mounted for session drafts and provide arrow-key, Home and End tab navigation. */ // NEW
    function exchangeNavigation(host, names, label, onChange = () => {}) { // NEW
        const nav = element('div'), panels = new Map(), prefix = 'exchange-view-' + ++exchangeNavigationId; nav.className = 'exchange-nav trellis-dialog-tabs'; nav.setAttribute('role', 'tablist'); nav.setAttribute('aria-label', label); host.append(nav); // CHANGE
        function activate(name, focus = false) { // NEW
            if (!panels.has(name)) return; // NEW
            panels.forEach((entry, key) => { const selected = key === name; entry.panel.hidden = !selected; entry.tab.setAttribute('aria-selected', String(selected)); entry.tab.tabIndex = selected ? 0 : -1; }); // NEW
            if (focus) panels.get(name).tab.focus(); onChange(name); nav.dispatchEvent(new CustomEvent('exchange-view-change', { detail: name })); // CHANGE
        } // NEW
        names.forEach((name, index) => { // NEW
            const panel = element('section'), tab = button(({ Browse: 'Find seeds', 'My agreements': 'My exchanges', 'Discover seasons': 'Find a farm share', 'Manage seasons': 'Manage farm shares', Pickups: 'Pickup day' })[name] || name, () => activate(name), 'open'); tab.classList.add('trellis-dialog-tab'); tab.id = prefix + '-tab-' + index; panel.id = prefix + '-panel-' + index; tab.setAttribute('role', 'tab'); tab.setAttribute('aria-controls', panel.id); panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', tab.id); panel.setAttribute('aria-label', name); nav.append(tab); host.append(panel); panels.set(name, { tab, panel }); // CHANGE
            const help = { Browse: 'exchange-overview', 'My listings': 'exchange', 'My agreements': 'exchange', 'Discover seasons': 'csa-overview', 'My subscriptions': 'csa-overview', 'Manage seasons': 'csa', Pickups: 'csa', Subscribers: 'csa', 'Season settings': 'csa' }[name]; // NEW: named routes declare their contextual sections explicitly.
            if (help) root.TrellisQuickstartCatalog?.bindSurface(panel, help); // CHANGE
            panel.dataset.quickstartTab = { Browse: 'browse', 'My listings': 'listings', 'My agreements': 'agreements', 'Discover seasons': 'seasons', 'My subscriptions': 'subscriptions', 'Manage seasons': 'publication', Pickups: 'pickup', Subscribers: 'enrollment', 'Season settings': 'revisions' }[name] || ''; // NEW
            root.TrellisQuickstartCatalog?.bindControls({ 'exchange-tabs': nav, 'exchange-browse': name === 'Browse' ? tab : [], 'exchange-listings': name === 'My listings' ? tab : [], 'exchange-agreements': name === 'My agreements' ? tab : [], 'csa-seasons': name === 'Discover seasons' ? tab : [], 'csa-subscriptions': name === 'My subscriptions' ? tab : [] }); // NEW
        }); // NEW
        nav.addEventListener('keydown', event => { // NEW
            const index = names.findIndex(name => panels.get(name).tab === document.activeElement); if (index < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; // NEW
            event.preventDefault(); const next = event.key === 'Home' ? 0 : event.key === 'End' ? names.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + names.length) % names.length; activate(names[next], true); // NEW
        }); activate(names[0]); return { nav, panels, activate }; // NEW
    } // NEW
    function input(value, change, type = 'text') { // NEW
        const node = element('input'); node.type = type; node.value = value ?? ''; node.defaultValue = node.value; node.style.width = type === 'number' ? '100px' : '150px'; node.style.maxWidth = '100%'; node.addEventListener('input', () => node.setCustomValidity('')); node.addEventListener('change', () => { try { change(node.value); } catch (error) { node.setCustomValidity(error.message); node.reportValidity(); } }); return node; // NEW
    } // NEW
    function select(values, value, change) { // NEW
        const node = element('select'); for (const entry of values) { const option = element('option', entry.label); option.value = entry.id; node.append(option); } // NEW
        node.value = value; node.addEventListener('change', () => change(node.value)); return node; // NEW
    } // NEW
    async function graphAdapter(ui, garden, options) { // CHANGE
        if (!root.TrellisOwnerWorkspace) throw new Error('The owner workspace is still loading.'); // CHANGE
        const workspace = await root.TrellisOwnerWorkspace.open(ui, garden); // CHANGE
        return { // CHANGE
            reference: workspace.gardenRef, // NEW: contextual help follows the selected private workspace.
            async read() { const snapshot = workspace.snapshot; return { ...snapshot, ...S.planningStatus(snapshot.seeds, snapshot.plans, snapshot.references), inventoryPending: false }; }, // CHANGE
            async save(editorSnapshot, items) { const accepted = await workspace.save({ kind: 'seeds.save', items }); Object.assign(editorSnapshot, accepted); return { persistence: workspace.managed ? 'accepted' : 'diagram-draft' }; }, // CHANGE: top-level workspace replacements must reach the editor's comparison snapshot.
            equipment() { // CHANGE
                if (!root.TrellisEquipmentEditor) throw new Error('The Equipment editor is still loading.'); // CHANGE
                if (workspace.managed && ui.editor.graph.__trellisEquipment?.openDialog) {
                    return ui.editor.graph.__trellisEquipment.openDialog(garden, { surfaceTheme: options.surfaceTheme });
                }
                root.TrellisEquipmentEditor.open({ ...JSON.parse(JSON.stringify(workspace.snapshot)), garden: workspace.gardenRef }, catalogs => workspace.save({ kind: 'equipment.save', equipment: catalogs.equipment_inventory_json, taskTypes: catalogs.task_type_registry_json, capabilities: catalogs.equipment_capability_registry_json }), { surfaceTheme: options.surfaceTheme }); // CHANGE: carry the current opening theme through the shared owner workspace editor.
            } // CHANGE
        }; // CHANGE
    } // CHANGE
    async function chooseGarden(options) { // NEW
        if (!root.trellisInventories) throw new Error('Inventories requires the Trellis desktop bridge.'); // NEW
        const loadingScope = root.TrellisLoading?.begin('inventory-choose'); // NEW
        try { // NEW
        if (loadingScope) await loadingScope.ready; // NEW
        const result = await root.trellisInventories.list(), choices = result.inventories || result.gardens; // CHANGE // NEW
        if (!choices.length) throw new Error(result.errors?.[0]?.message || 'Add a garden with accepted crop references to Garden Projects first.'); // NEW
        if (choices.length === 1) return choices[0]; // NEW
        if (loadingScope) await loadingScope.pauseForInput('choose-inventory'); // NEW
        return await new Promise(resolve => { // CHANGE
            const view = modal('Choose an inventory', options); let selected = choices[0]; // NEW
            view.body.append(select(choices.map((garden, index) => ({ id: String(index), label: garden.name })), '0', index => { selected = choices[Number(index)]; })); // NEW
            view.footer.prepend(button('Open inventory', () => { resolve(selected); view.close(); }, "open")); // NEW // CHANGE: shared button contract.
            view.onClose(() => resolve(null)); // NEW
        }); // NEW
        } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
    } // NEW
    async function equipmentDestination(gardens, options) {
        if (gardens.length === 1) return gardens[0];
        return new Promise(resolve => {
            const view = modal('Choose a garden for equipment definitions', options);
            let selected = gardens[0];
            const destination = select(gardens.map((garden, index) => ({ id: String(index), label: garden.name })), '0', index => { selected = gardens[Number(index)]; });
            view.body.append(element('p', 'Your inventory spans this project. Choose where to review new tools and planning settings.'), destination);
            root.TrellisGardenPicker?.enhance(destination, { label: 'Garden' });
            view.footer.prepend(button('Open equipment', () => { resolve(selected); view.close(); }, 'open'));
            view.onClose(() => resolve(null));
        });
    }
    async function provider(options) { // NEW
        if (options.garden && options.ui) return graphAdapter(options.ui, options.garden, options); // CHANGE
        const garden = options.gardenRef || await chooseGarden(options); if (!garden) return null; // CHANGE
        return { // NEW
            reference: garden, // NEW
            read: () => root.trellisInventories.read({ garden }), // NEW
            async save(snapshot, items) { await root.trellisInventories.saveSeeds({ garden, items, base: snapshot.seeds, baseRevision: snapshot.revision }); Object.assign(snapshot, await root.trellisInventories.read({ garden })); return { persistence: 'accepted' }; }, // NEW // NEW
            async equipment() { // NEW
                let destination = garden, snapshot = await root.trellisInventories.read({ garden });
                if (!garden.gardenId && snapshot.equipmentGardens?.length) {
                    destination = await equipmentDestination(snapshot.equipmentGardens, options);
                    if (!destination) return;
                    snapshot = await root.trellisInventories.read({garden: destination});
                }
                if (!root.TrellisEquipmentEditor) throw new Error('The Equipment editor is still loading.');
                root.TrellisEquipmentEditor.open(JSON.parse(JSON.stringify(snapshot)), async catalogs => {
                    await root.trellisInventories.saveEquipment({ garden: destination, catalogs, baseRevision: snapshot.revision,
                        base: { equipment: snapshot.equipment, taskTypes: snapshot.taskTypes, capabilities: snapshot.capabilities, manifest: snapshot.references?.current || '' } });
                    snapshot = await root.trellisInventories.read({ garden: destination });
                    return snapshot;
                }, { surfaceTheme: options.surfaceTheme });
            } // NEW
        }; // NEW
    } // NEW
    /** Crop choices use accepted portable entities, never display-name matching. */ // NEW
    const cropIcons = new WeakMap();
    function cropChoices(references) { // NEW
        if (!references) return []; // NEW
        if (Array.isArray(references)) return [...new Map(references.flatMap(cropChoices).map(choice => [S.key(choice), choice])).values()]; // CHANGE
        const definitions = references.version === 2 ? root.TrellisReferenceCore.resolveReference(references) : references; // CHANGE
        const projected = root.TrellisReferenceCore.project(definitions); // NEW
        return projected.entities.filter(entry => !entry.retired && entry.table === 'Plants').flatMap(entry => { // NEW
            const plant = projected.tables.Plants.find(row => String(row.plant_id) === String(entry.key.plant_id)), name = plant?.plant_name || plant?.name || entry.entityId; // NEW
            const varieties = projected.entities.filter(variety => !variety.retired && variety.table === 'PlantVarieties').map(variety => ({ entry: variety, row: projected.tables.PlantVarieties.find(row => String(row.variety_id) === String(variety.key.variety_id)) })).filter(variety => String(variety.row?.plant_id) === String(entry.key.plant_id)); // NEW
            const art = definitions.revisions?.[definitions.manifests?.[definitions.current]?.heads?.[entry.entityId]]?.artwork;
            const choices = [{ cropRef: entry.entityId, varietyRef: '', label: name }, ...varieties.map(variety => ({ cropRef: entry.entityId, varietyRef: variety.entry.entityId, label: name + ' / ' + (variety.row.variety_name || variety.row.name || variety.entry.entityId) }))];
            if (art) for (const choice of choices) cropIcons.set(choice, art);
            return choices; // NEW
        }); // NEW
    } // NEW
    async function openSeeds(options = {}) {
        if (!options.editTransitionResolved && root.Trellis?.sharing?.transitionEditor) return root.Trellis.sharing.transitionEditor(() => openSeeds({ ...options, editTransitionResolved: true })); // CHANGE // NEW
        const source = await provider(options); if (!source) return; // NEW
        const snapshot = await (root.TrellisLoading ? root.TrellisLoading.run('inventory-open', () => source.read()) : source.read()), view = modal('Seeds inventory', options), items = JSON.parse(JSON.stringify(snapshot.seeds.items)), choices = cropChoices(snapshot.workspaceReferences || snapshot.references); // CHANGE
        root.TrellisQuickstartCatalog?.bindSurface(view.dialog, 'inventory', { projectId: source.reference?.diagramId, pageId: source.reference?.pageId, gardenId: source.reference?.gardenId }, view.dialog.querySelector('h2')); // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'inventory-workspace': view.dialog.querySelector('h2') }); // NEW: semantic guide targets retain native behavior.
        view.dialog.__trellisQuickstartView = {
            isStepApplicable: id => snapshot.canEdit || id === 'workspace',
            isFieldApplicable: field => !(field.dataset.seedRecoveryField === 'conversion' && field.disabled)
        };
        function inspectedWorkspace() {
            const guide = quickstart(options);
            guide?.completeTask?.(guide.captureTask?.('inspect:workspace', view.dialog));
        }
        let baseline = JSON.stringify(items); view.dirty(() => baseline !== JSON.stringify(items) || [...view.body.querySelectorAll('input')].some(node => node.value !== node.defaultValue)); // NEW
        const warnings = element('div'); warnings.style.color = 'var(--trellis-warning,#92400e)'; warnings.setAttribute('aria-live', 'polite'); view.body.append(warnings); // CHANGE: recompute warnings alongside the editable stock view.
        view.body.append(element('p', 'Balances are current stock. Gram and packet conversions are estimates. Published sowing needs and accepted trades reduce available surplus.')); // NEW
        const table = element('table'); table.style.cssText = 'width:100%;min-width:630px;border-collapse:collapse;text-align:left;'; const body = element('tbody'); // NEW
        const header = element('tr'); for (const name of ['Crop / variety', 'Unit', 'Seeds per unit', 'Stock', 'Seeds', 'Protected', 'Reserved', 'Available']) { const th = element('th', name); th.scope = 'col'; th.style.cssText = 'padding:8px 8px 8px 0;border-bottom:1px solid var(--trellis-surface-border,#ddd);white-space:nowrap;'; header.append(th); } // NEW
        table.append(header, body); const tableScroll = element('div'); tableScroll.style.cssText = 'max-width:100%;overflow-x:auto;margin:12px 0;'; tableScroll.append(table); view.body.append(tableScroll); // NEW
        tableScroll.dataset.trellisSurface = 'inset'; // NEW: shared surface hierarchy.
        // Existing stock and read-only workspaces may be inspected without adding a definition.
        tableScroll.tabIndex = 0;
        tableScroll.addEventListener('focusin', event => { if (event.isTrusted && event.target === tableScroll) inspectedWorkspace(); });
        root.TrellisQuickstartCatalog?.bindControls({ 'inventory-workspace': tableScroll });
        function render() { // NEW
            body.replaceChildren(); // NEW
            const current = S.normalize({ ...snapshot.seeds, items }), protection = S.planningStatus(current, snapshot.plans, snapshot.references), availability = protection.availability; // CHANGE
            warnings.replaceChildren(...[...(snapshot.inventoryPending ? ['Inventory changes are saved here, awaiting confirmation.'] : []), ...protection.warnings].map(warning => element('p', warning))); // CHANGE // CHANGE: plain-language UI.
            for (const item of items) { // NEW
                const row = element('tr'), entry = availability.find(entry => S.key(entry) === S.key(item)), name = choices.find(choice => S.key(choice) === S.key(item))?.label || item.label || S.key(item); // NEW
                const cropCell = element('td', name);
                root.TrellisCropArt?.thumbnail(cropCell, name.split(' / ')[0], cropIcons.get(choices.find(choice => choice.cropRef === item.cropRef)));
                row.append(cropCell);
                row.dataset.quickstartRow = S.key(item); // NEW: semantic guide targets retain native behavior.
                const unit = select([{ id: 'seed', label: 'Seeds' }, { id: 'g', label: 'Grams' }, { id: 'packet', label: 'Packets' }], item.unit, value => { item.unit = value; item.seedsPerUnit = value === 'seed' ? 1 : item.seedsPerUnit || 1; render(); }); // NEW
                const conversion = input(item.seedsPerUnit, value => { if (!(Number(value) > 0)) { view.status.style.color = 'var(--trellis-red,#b91c1c)'; view.status.textContent = 'Enter a positive estimated seed count per unit.'; return; } item.seedsPerUnit = Number(value); render(); }, 'number'); conversion.required = true; conversion.min = '0.000001'; conversion.step = 'any'; conversion.disabled = item.unit === 'seed'; // NEW
                const quantity = input(item.seeds / item.seedsPerUnit, value => { const number = Number(value); if (!Number.isFinite(number)) return; item.seeds = Math.sign(number) * S.counts(Math.abs(number), item); render(); }, 'number'); quantity.required = true; quantity.step = 'any'; // NEW
                for (const [name, control] of Object.entries({ unit, conversion, quantity })) { control.dataset.seedRecoveryKey = S.key(item); control.dataset.seedRecoveryField = name; } // NEW
                root.TrellisQuickstartCatalog?.bindControls({ 'inventory-stock': [unit, conversion, quantity] }); // NEW: semantic guide targets retain native behavior.
                for (const control of [unit, conversion, quantity]) { if (!snapshot.canEdit) control.disabled = true; const cell = element('td'); cell.append(control); row.append(cell); } // NEW
                for (const value of [item.seeds, entry.planned, entry.reserved, entry.available]) row.append(element('td', value == null ? 'Unknown' : String(value))); // CHANGE
                if (entry.shortage) { row.style.color = '#a82020'; row.lastChild.textContent += ' — short ' + entry.shortage; } // NEW
                [...row.children].forEach(cell => { cell.style.cssText = 'padding:8px 8px 8px 0;border-bottom:1px solid var(--trellis-surface-border,#eee);'; }); body.append(row); // NEW
            } // NEW
        } // NEW
        const pageId = options.ui?.currentPage?.getId?.() || options.ui?.currentPage?.node?.getAttribute('id') || ''; // NEW
        const hold = options.garden && options.ui ? root.Trellis?.sharing?.registerEditor?.({ // NEW
             // NEW
            kind: 'inventory', inventoryType: 'seeds', targets: [JSON.stringify([pageId, options.garden.id])], // NEW
            element: view.body.closest('[role="dialog"]'), freeze() { view.dirty(() => false); }, // CHANGE
            capture: () => ({ pageId, objectId: options.garden.id, inventoryType: 'seeds', items: JSON.parse(JSON.stringify(items)), fields: [...view.body.querySelectorAll('input,select')].map(node => ({ type: node.type, value: node.value })) }), // NEW
            restore: draft => { if (draft) { items.splice(0, items.length, ...JSON.parse(JSON.stringify(draft.items))); baseline = JSON.stringify(items); render(); } }, // CHANGE
            save: async () => await save() === true, discard: () => view.destroy() // NEW
        }) : null; // NEW
        view.onClose(() => hold?.dispose(true)); // NEW
        view.body.addEventListener('input', () => hold?.touch()); view.body.addEventListener('change', () => hold?.touch()); // NEW
        async function save() { // NEW
            const learning = quickstart(options)?.captureTask?.('inventory-saved'); // NEW
            if (hold?.frozen?.()) return false; // CHANGE: programmatic Save cannot mutate a retained inventory draft.
            return view.run(async () => { // NEW
                for (const node of [...view.body.querySelectorAll('input')]) { if (!node.checkValidity()) { node.reportValidity(); throw new Error('Correct the highlighted inventory quantity.'); } if (node.value !== node.defaultValue) node.dispatchEvent(new Event('change')); } // NEW
                if (hold && root.Trellis?.sharing?.getInfo?.()?.managed) await hold.acquire(); // NEW
                const submitted = JSON.stringify(items), result = await source.save(snapshot, JSON.parse(submitted)); // CHANGE: native IPC receives immutable choices while later typing stays local.
                if (result.persistence === 'accepted') quickstart(options)?.completeTask?.(learning); // NEW
                const unchanged = JSON.stringify(items) === submitted; // CHANGE
                if (unchanged) items.splice(0, items.length, ...JSON.parse(JSON.stringify(snapshot.seeds.items))); // CHANGE
                baseline = JSON.stringify(snapshot.seeds.items); render(); if (unchanged) hold?.complete?.(); // CHANGE
                view.status.textContent = !unchanged ? 'Earlier inventory changes saved. Newer edits remain in this editor.' : result.persistence === 'accepted' ? 'Seed inventory saved.' : 'Seed inventory applied. Project save is pending.'; return unchanged ? true : { draftRetained: true }; // CHANGE
            }); // NEW
        } // NEW
        if (snapshot.canEdit) { // NEW
            const picker = select([{ id: '', label: 'Choose a crop / variety' }, ...choices.map(choice => ({ id: S.key(choice), label: choice.label }))], '', value => { if (choices.some(choice => S.key(choice) === value)) inspectedWorkspace(); }); // NEW
            view.body.append(picker, button('Add seed definition', () => { const choice = choices.find(choice => S.key(choice) === picker.value); if (!choice || items.some(item => S.key(item) === S.key(choice))) return; items.push({ ...choice, seeds: 0, unit: 'seed', seedsPerUnit: 1 }); render(); }, "add")); // NEW // CHANGE: shared button contract.
            view.footer.prepend(button('Save', save, "add", "Save the edited seed inventory for the selected inventory source.")); // NEW // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
            root.TrellisQuickstartCatalog?.bindControls({ 'inventory-save': view.footer.firstElementChild, 'inventory-workspace': picker }); // NEW: semantic guide targets retain native behavior.
        } // NEW
        render(); hold?.checkpoint?.(); // CHANGE: retain the editor's in-memory discard baseline without persistent garden draft storage.
    } // NEW
    let activeMenu = null, menuId = 0; // NEW: detached navigation has one owner per window.
    /** Dismiss only the inventory menu belonging to this launcher; never move focus during owner cleanup. */ // NEW
    function closeMenu(anchor) { // NEW
        if (activeMenu && activeMenu.anchor === anchor) activeMenu.close(); // NEW
    } // NEW
    function showMenu(anchor, options = {}) { // CHANGE: repeat activation toggles instead of stacking detached menus.
        const toggling = activeMenu?.anchor === anchor; activeMenu?.close(); if (toggling) return; // NEW
        const menu = element('div'), bounds = anchor.getBoundingClientRect(); menu.setAttribute('role', 'menu'); // NEW
        menu.id = 'trellis-inventories-menu-' + ++menuId; menu.setAttribute('aria-label', 'Inventories'); // NEW
        menu.classList.add('trellis-surfaces'); // NEW: detached inventory navigation follows the dialog theme.
        if (options.surfaceTheme === 'parchment') menu.dataset.trellisSurfaceTheme = 'parchment'; // NEW
        menu.style.cssText = 'position:fixed;z-index:13000;background:var(--trellis-surface-base,#fff);border:1px solid var(--trellis-control-border,#9ca3af);border-radius:6px;padding:8px;box-sizing:border-box;display:flex;flex-direction:column;gap:6px;box-shadow:0 8px 20px rgba(0,0,0,.18);'; menu.style.left = Math.max(0, Math.min(bounds.left, root.innerWidth - 180)) + 'px'; menu.style.top = bounds.bottom + 4 + 'px'; // CHANGE: match the garden picker shell and trigger gap.
        const ownerDialog = anchor.closest('.geDialog,.geTransDialog'), ownerZ = ownerDialog ? parseInt(root.getComputedStyle(ownerDialog).zIndex, 10) || 0 : 0; // NEW
        menu.style.zIndex = String(Math.max(13000, ownerZ + 1)); // NEW: the library launcher lives inside a native dialog above the editor's overlay layer.
        let popupController; // NEW
        const close = () => { // CHANGE: every dismissal releases document listeners and launcher state.
            popupController?.dispose(); menu.remove(); document.removeEventListener('pointerdown', outside, true); // CHANGE
             document.removeEventListener('focusin', outside, true); document.removeEventListener('keydown', escape, true); // NEW
            anchor.setAttribute('aria-expanded', 'false'); anchor.removeAttribute('aria-controls'); if (activeMenu?.menu === menu) activeMenu = null; // NEW
        }; // NEW
        const outside = event => { if (!menu.contains(event.target) && !anchor.contains(event.target)) close(); }; // CHANGE: trigger descendants belong to the toggle, including its pointerdown.
        const escape = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); if (anchor.isConnected) anchor.focus(); } }; // NEW
        const entries = [
            ['Equipment', async () => { const source = await provider(options); await source?.equipment(); }],
            ['Seeds', () => openSeeds(options)]
        ];
        // The project library also opens this menu, without a canvas garden.
        const planner = options.ui?.editor?.graph?.__trellisIrrigationPlanner;
        if (options.garden && planner?.openCatalogManager) {
            entries.push(['Irrigation', () => planner.openCatalogManager(options.garden)]);
        }
        for (const [name, action] of entries) {
            const item = button(name, () => { close(); if (anchor.isConnected) anchor.focus(); Promise.resolve().then(action).catch(showError); }, 'open'); // NEW // CHANGE: shared button contract.
            item.setAttribute('role', 'menuitem'); root.Trellis?.ui?.applyButtonStyle?.(item, 'open'); menu.append(item); // NEW: inventory entries open editors under the shared blue action contract.
        } // NEW
        activeMenu = { anchor, menu, close }; anchor.setAttribute('aria-haspopup', 'menu'); anchor.setAttribute('aria-expanded', 'true'); anchor.setAttribute('aria-controls', menu.id); // NEW
        (anchor.closest('.trellis-projects-root,.trellis-garden-dashboard-toolbar') || document.body).append(menu); // CHANGE: preserve the launcher's owning theme when promoted.
        popupController = root.TrellisPopup?.create({ element: menu, owner: anchor.closest('.trellis-projects-root') || anchor, anchor, boundary: anchor.closest('.trellis-projects-root')?.querySelector('.trellis-library-content') || root.TrellisPopup.boundaryFor(anchor, options.ui?.editor?.graph?.container), requestClose(reason) { close(); if (reason === 'escape') anchor.focus(); } }); // NEW
        if (popupController) popupController.open(); else { document.addEventListener('pointerdown', outside, true); document.addEventListener('focusin', outside, true); document.addEventListener('keydown', escape, true); } menu.firstChild.focus(); // CHANGE // CHANGE
    } // NEW
    let exchangeTooltipId = 0; // NEW
    /** Scope Exchange colors separately from the shared blue navigation buttons and inline host styles. */ // NEW
    function ensureExchangeButtonStyles() { // NEW
        if (document.getElementById('trellis-exchange-button-styles')) return; // NEW
        const style = element('style'); style.id = 'trellis-exchange-button-styles'; // NEW
        style.textContent = [ // NEW
            '.trellis-exchange-button{background:#f5dc89!important;border:1px solid #d3ad45!important;color:#435322!important;font-weight:500!important;opacity:1!important}', // NEW
            '.trellis-exchange-button:not([aria-disabled="true"]):hover{background:#efd072!important}', // NEW
            '.trellis-exchange-button[aria-disabled="true"],.trellis-exchange-button[aria-disabled="true"]:hover{background:var(--trellis-surface-header,#e5e7eb)!important;border-color:var(--trellis-control-border,#9ca3af)!important;color:var(--trellis-surface-muted,#4b5563)!important;cursor:not-allowed!important}', // NEW
            '.trellis-exchange-button:focus-visible{outline:2px solid var(--trellis-blue-border,#2563eb);outline-offset:2px}', // NEW
            '.trellis-exchange-explanation{position:fixed;z-index:2147483647;box-sizing:border-box;width:max-content;max-width:min(320px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;padding:10px 12px;border:1px solid var(--trellis-control-border,#9ca3af);border-radius:6px;background:var(--trellis-surface-base,#fff);color:var(--trellis-surface-ink,#222);box-shadow:0 4px 14px #0003;font:13px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}' // NEW
        ].join('\n'); document.head.append(style); // NEW
    } // NEW
    /** Bind one entry button; callers dismiss on hiding and dispose when their owning surface is destroyed. // CHANGE
     * getOptions may provide onLoginRequired (an async login action) and returnLabel (workspace return copy). // NEW
     * Only opted-in callers show an interactive signed-out prompt; other unavailable states retain their tooltip. // NEW
     */ // NEW
    function bindExchangeButton(anchor, getOptions = () => ({})) { // NEW
        ensureExchangeButtonStyles(); // NEW
        const tooltip = element('div'), disposers = [], originalTitle = anchor.title; // NEW
        tooltip.id = 'trellis-exchange-explanation-' + ++exchangeTooltipId; tooltip.className = 'trellis-exchange-explanation'; tooltip.setAttribute('role', 'tooltip'); // NEW
        tooltip.classList.add('trellis-surfaces'); // NEW
        let available = false, reason = 'Checking Exchange availability…', disposed = false, generation = 0, pending = null, activating = false, exchangeStatus = null; // NEW
        let sessionScope, refreshQueued = false, renderedBadge; // CHANGE: generation cancels session/lifecycle work; routine hints only queue another read.
        let hovering = false, tooltipHovering = false, pinned = false, explanationRequested = false, leaveTimer = null; // NEW
        let loginRequired = false, loginPopover = null, loggingIn = false; // NEW: only opted-in surfaces offer interactive login.
        anchor.classList.add('trellis-exchange-button'); anchor.disabled = false; // NEW: aria-disabled preserves focus and explanation activation.
        function listen(target, name, callback, options) { // NEW
            target.addEventListener(name, callback, options); disposers.push(() => target.removeEventListener(name, callback, options)); // NEW
        } // NEW
        function visible() { return !disposed && anchor.isConnected && anchor.getClientRects().length > 0; } // NEW
        function dismiss() { // NEW
            root.clearTimeout(leaveTimer); hovering = tooltipHovering = pinned = explanationRequested = false; tooltip.remove(); // NEW
            loginPopover?.remove(); loginPopover = null; anchor.removeAttribute('aria-controls'); anchor.removeAttribute('aria-expanded'); // NEW: no detached login prompt survives its owner.
            const ids = (anchor.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== tooltip.id); // NEW
            if (ids.length) anchor.setAttribute('aria-describedby', ids.join(' ')); else anchor.removeAttribute('aria-describedby'); // NEW
        } // NEW
        /** Body mounting avoids clipped toolbars; measured positioning also handles narrow windows and scrolling. */ // NEW
        function position() { // NEW
            const floating = loginPopover || tooltip; if (!floating.isConnected) return; // CHANGE
            if (!visible()) { dismiss(); return; } // NEW
            const bounds = anchor.getBoundingClientRect(), width = floating.getBoundingClientRect().width, height = floating.getBoundingClientRect().height; // CHANGE
            const top = bounds.bottom + 6 + height <= root.innerHeight - 8 ? bounds.bottom + 6 : bounds.top - height - 6; // NEW
            const left = Math.max(8, Math.min(bounds.left, root.innerWidth - width - 8)) + 'px', nextTop = Math.max(8, Math.min(top, root.innerHeight - height - 8)) + 'px'; // CHANGE
            if (floating.style.left !== left) floating.style.left = left; if (floating.style.top !== nextTop) floating.style.top = nextTop; // CHANGE: an unchanged explanation does not need style mutations on each refresh.
        } // NEW
        function show() { // NEW
            if (available || loginPopover || !visible()) return; // CHANGE
            if (getOptions()?.surfaceTheme === 'parchment') tooltip.dataset.trellisSurfaceTheme = 'parchment'; else tooltip.removeAttribute('data-trellis-surface-theme'); // NEW: refresh the detached scope for each explanation.
            root.clearTimeout(leaveTimer); tooltip.textContent = reason; document.body.append(tooltip); // NEW
            const ids = new Set((anchor.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean)); ids.add(tooltip.id); anchor.setAttribute('aria-describedby', [...ids].join(' ')); position(); // NEW
        } // NEW
        /** A login action needs an interactive popover rather than a tooltip. */ // NEW
        function showLogin() { // NEW
            if (loginPopover) { loginPopover.querySelector('button')?.focus(); return; } // NEW
            dismiss(); loginPopover = element('div'); const popover = loginPopover; // NEW
            popover.id = tooltip.id + '-login'; popover.className = 'trellis-exchange-explanation trellis-surfaces'; popover.setAttribute('role', 'dialog'); popover.setAttribute('aria-label', 'Log in to use Exchange'); // NEW
            if (getOptions()?.surfaceTheme === 'parchment') popover.dataset.trellisSurfaceTheme = 'parchment'; // NEW
            const login = button('Log in', async () => { // NEW
                if (loggingIn || disposed) return; loggingIn = true; dismiss(); // NEW
                try { await getOptions().onLoginRequired(); } // NEW
                catch (error) { if (!disposed && visible()) { reason = error.message || String(error); pinned = true; show(); } } // NEW
                finally { loggingIn = false; } // NEW
            }, 'open'); // NEW
            popover.append(element('p', 'Log in to use Exchange'), login); document.body.append(popover); // NEW
            anchor.setAttribute('aria-controls', popover.id); anchor.setAttribute('aria-expanded', 'true'); position(); login.focus(); // NEW
            popover.addEventListener('keydown', event => { if (event.key === 'Tab') { event.preventDefault(); anchor.focus(); dismiss(); } }); // NEW: return keyboard navigation to the owning splash row.
        } // NEW
        function render() { // NEW
            const badge = exchangeStatus?.workflows?.activity ? exchangeStatus.badge : null, badgeKey = JSON.stringify([badge?.unread || 0, badge?.complete === false]); // CHANGE
            if (badgeKey !== renderedBadge) { setBadge(anchor, badge, 'The Grand Exchange'); renderedBadge = badgeKey; } // CHANGE: unchanged refreshes must not rebuild the label or reset its badge.
            const disabled = String(!available), title = available ? (originalTitle || 'Open community seed trading and CSA') : ''; // CHANGE
            if (anchor.getAttribute('aria-disabled') !== disabled) anchor.setAttribute('aria-disabled', disabled); // CHANGE
            if (anchor.title !== title) anchor.title = title; // CHANGE
            if (loginPopover && !loginRequired) dismiss(); // CHANGE: a completed failure retires a stale login action.
            if (available || !visible()) { if (tooltip.isConnected || loginPopover) dismiss(); } // CHANGE
            else if (tooltip.isConnected) { if (tooltip.textContent !== reason) tooltip.textContent = reason; position(); } // CHANGE
        } // NEW
        /** Compare login generations as well as identities so re-login cannot reuse an earlier session's work. */ // CHANGE
        function sameSession(session) { // CHANGE
            return sessionScope !== undefined && sessionScope?.identityId === session?.identityId && sessionScope?.generation === session?.generation; // CHANGE
        } // CHANGE
        /** Hard invalidation is reserved for session changes; keep routine refreshes visually silent. */ // CHANGE
        function invalidateSession(session) { // CHANGE
            if (disposed) return; // CHANGE
            sessionScope = session ? { identityId: session.identityId, generation: session.generation } : null; // CHANGE
            generation++; pending = null; refreshQueued = false; activating = false; available = false; loginRequired = !session; exchangeStatus = null; // CHANGE
            reason = session ? 'Checking Exchange availability…' : 'Log in to your Trellis identity to use The Grand Exchange.'; // CHANGE
            if (loginPopover) dismiss(); render(); void refresh(); // CHANGE
        } // CHANGE
        /** Read a complete snapshot before publishing anything, including when the required inbox read fails. */ // CHANGE
        async function readAvailability(token) { // CHANGE
            try { // CHANGE
                if (!root.trellisExchange?.status || !root.trellisIdentity?.getSession) return { available: false, reason: 'The Grand Exchange is unavailable in this build.' }; // CHANGE
                const session = await root.trellisIdentity.getSession(); // CHANGE
                if (disposed || token !== generation) return null; // CHANGE
                if (sessionScope === undefined) sessionScope = session ? { identityId: session.identityId, generation: session.generation } : null; // CHANGE
                else if (!sameSession(session)) { invalidateSession(session); return null; } // CHANGE: payload-free hints still verify the session before using cached availability.
                if (!session) return { available: false, loginRequired: true, reason: 'Log in to your Trellis identity to use The Grand Exchange.' }; // CHANGE
                let status; try { status = await root.trellisExchange.status(); } catch (error) { if (!root.trellisEvents?.status) throw error; status = { identityId: session.identityId, qualified: false, online: false, reason: error.message }; } // CHANGE: authenticated local event management does not depend on inventory transport readiness.
                if (disposed || token !== generation) return null; // CHANGE
                if (status.identityId && status.identityId !== session.identityId) throw new Error('Your identity changed. Please try again.'); // CHANGE
                let badge = null; if (status.workflows?.activity) { try { badge = await root.trellisExchange.inbox({ limit: 1, expectedIdentityId: status.identityId }); } catch (error) { if (!root.trellisEvents?.status) throw error; badge = { unread: 0, complete: false }; } } // CHANGE
                return { available: !!root.trellisEvents?.status || !!root.trellisInventories?.procurementRead || status.qualified === true && (status.online !== false || !!status.workflows?.activity), status: { ...status, badge }, reason: /^The Grand Exchange is awaiting qualified coordinator/.test(status.reason || '') // CHANGE: local management remains independent of community availability.
                    ? 'The Grand Exchange is not available in this build yet. An app update is needed before you can use it.' // CHANGE
                    : status.reason || 'The Grand Exchange service is not ready yet. Please try again later.' }; // CHANGE
            } catch (error) { return { available: false, reason: 'Unable to check Exchange availability. ' + (error.message || String(error)) }; } // CHANGE
        } // CHANGE
        /** One drain coalesces interactions and waits for hints received mid-read before permitting activation. */ // CHANGE
        function refresh() { // NEW
            if (disposed) return Promise.resolve(false); // NEW
            if (pending) return pending; // NEW
            const token = generation; // CHANGE: starting a routine read does not cancel an activation waiting for it.
            const work = Promise.resolve().then(async () => { // CHANGE: assign pending before starting reads, even when a bridge is missing.
                try { // CHANGE
                    do { // CHANGE
                        if (disposed || token !== generation) return false; // CHANGE: an obsolete scheduled drain must not consume a newer drain's queued hint.
                        refreshQueued = false; const next = await readAvailability(token); // CHANGE
                        if (disposed || token !== generation || !next) return false; // CHANGE
                        if (refreshQueued) continue; // CHANGE: skip superseded snapshots and drain one coalesced follow-up.
                        available = next.available; loginRequired = !!next.loginRequired; reason = next.reason; exchangeStatus = next.status || null; render(); return available; // CHANGE
                    } while (refreshQueued); // CHANGE
                    return false; // CHANGE
                } finally { if (pending === work) pending = null; } // CHANGE: retire the drain synchronously so a just-arriving hint cannot join finished work.
            }); // CHANGE
            pending = work; return work; // CHANGE
        } // NEW
        function queueRefresh() { // CHANGE
            if (disposed) return; if (pending) refreshQueued = true; void refresh(); // CHANGE: status bursts never restart an in-flight check or clear confirmed UI.
        } // CHANGE
        function identityStatusChanged(status) { // CHANGE
            if (status && Object.prototype.hasOwnProperty.call(status, 'session')) { // CHANGE
                if (!sameSession(status.session)) invalidateSession(status.session); else queueRefresh(); // CHANGE
                return; // CHANGE
            } // CHANGE
            const token = generation; queueRefresh(); // CHANGE: activation waits for the hinted follow-up while this independent session read can cancel a blocked inbox read.
            if (!root.trellisIdentity?.getSession) return; // CHANGE
            void root.trellisIdentity.getSession().then(session => { // CHANGE
                if (!disposed && token === generation && !sameSession(session)) invalidateSession(session); // CHANGE
            }).catch(error => { // CHANGE
                if (disposed || token !== generation) return; // CHANGE
                generation++; pending = null; refreshQueued = false; activating = false; available = loginRequired = false; exchangeStatus = null; // CHANGE
                reason = 'Unable to check Exchange availability. ' + (error.message || String(error)); render(); // CHANGE
            }); // CHANGE
        } // CHANGE
        function leave() { // NEW
            root.clearTimeout(leaveTimer); leaveTimer = root.setTimeout(() => { if (!loginPopover && !hovering && !tooltipHovering && !pinned && document.activeElement !== anchor) dismiss(); }, 120); // CHANGE
        } // NEW
        function explain() { // NEW
            explanationRequested = true; show(); // NEW
            void refresh().then(() => { if (!disposed && explanationRequested && (hovering || document.activeElement === anchor)) show(); }); // CHANGE: disposed surfaces must not inspect focus or revive an explanation after a pending read settles.
        } // NEW
        async function activate(event) { // NEW
            event.preventDefault(); event.stopPropagation(); // NEW
            if (disposed || activating || loggingIn) return; // CHANGE
            const activation = {}; activating = activation; if (!available) { pinned = true; show(); } // CHANGE
            let check = refresh(); const token = generation; // CHANGE
            try { // NEW
                let ready = await check; // CHANGE
                while (!disposed && token === generation && pending && pending !== check) { check = pending; ready = await check; } // CHANGE: a hint arriving as the previous drain settles must also complete before opening.
                if (disposed || token !== generation || !visible()) return; // NEW
                if (!ready) { if (loginRequired && getOptions()?.onLoginRequired) showLogin(); else { pinned = true; show(); } return; } // CHANGE
                dismiss(); anchor.focus(); await openExchange(getOptions(), exchangeStatus); // CHANGE: preserve the launcher as the workspace's return focus.
            } catch (error) { // NEW
                if (!disposed && token === generation) { available = false; reason = 'Unable to open The Grand Exchange. ' + (error.message || String(error)); render(); pinned = true; show(); } // NEW
            } finally { if (activating === activation) activating = false; } // CHANGE: an obsolete activation cannot release a newer session's guard.
        } // NEW
        listen(anchor, 'mouseenter', () => { hovering = true; explain(); }); // NEW
        listen(anchor, 'mouseleave', () => { hovering = false; leave(); }); // NEW
        listen(anchor, 'focus', explain); listen(anchor, 'blur', () => { pinned = false; leave(); }); listen(anchor, 'click', activate); // NEW
        for (const event of ['pointerdown', 'mousedown']) listen(anchor, event, event => event.stopPropagation()); // NEW: preserve native focus instead of allowing the dashboard wrapper to consume the press.
        for (const event of ['keydown', 'keyup']) listen(anchor, event, event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }); // NEW: keep native activation keys out of graph shortcuts.
        listen(tooltip, 'mouseenter', () => { tooltipHovering = true; root.clearTimeout(leaveTimer); }); // NEW
        listen(tooltip, 'mouseleave', () => { tooltipHovering = false; leave(); }); // NEW
        listen(document, 'pointerdown', event => { if (!anchor.contains(event.target) && !tooltip.contains(event.target) && !loginPopover?.contains(event.target)) dismiss(); }, true); // CHANGE
        listen(document, 'keydown', event => { if (event.key === 'Escape' && (tooltip.isConnected || loginPopover)) { const restore = !!loginPopover; event.preventDefault(); event.stopPropagation(); if (restore) anchor.focus(); dismiss(); } }, true); // CHANGE
        listen(root, 'focus', () => { void refresh(); }); listen(root, 'resize', position); listen(document, 'scroll', position, true); // NEW
        const identityDispose = root.trellisIdentity?.onStatus?.(identityStatusChanged), lockDispose = root.trellisIdentity?.onLocked?.(() => invalidateSession(null)); // CHANGE
        for (const dispose of [identityDispose, lockDispose]) if (typeof dispose === 'function') disposers.push(dispose); // CHANGE
        const exchangeDispose = root.trellisExchange?.onStatus?.(queueRefresh); if (typeof exchangeDispose === 'function') disposers.push(exchangeDispose); // CHANGE
        render(); void refresh(); // NEW
        return { refresh, dismiss() { generation++; pending = null; refreshQueued = false; activating = false; dismiss(); }, dispose() { if (disposed) return; disposed = true; generation++; pending = null; refreshQueued = false; dismiss(); disposers.forEach(dispose => dispose()); } }; // CHANGE: hiding or disposal also retires the queued refresh drain.
    } // NEW
const exchangeDrafts = new Map(); let activeExchange, draftIdentity; // NEW
    /** Session memory holds drafts and exact originals; durable tracking contains only the private operation ID. */ // NEW
    const draftKey = (...scope) => JSON.stringify(scope); // NEW
    function setBadge(target, state, label) { // NEW
        const count = state?.unread || 0, incomplete = state?.complete === false; // NEW
        const text = target.querySelector('[data-exchange-label]') || target, caption = text.dataset.exchangeLabel || label; // NEW: labeled launchers retain their icon and compact name.
        text.textContent = count ? caption + ' (' + count + (incomplete ? '+' : '') + ')' : caption; // CHANGE
        if (incomplete) target.setAttribute('aria-label', text.textContent + ', unread count may be incomplete'); // CHANGE: announce the visible count as well as its uncertainty.
        else target.removeAttribute('aria-label'); // NEW
    } // NEW
    const activityWrites = new Map(); // NEW
    function acknowledgeActivity(service, identityId, agreementId, through) { // NEW
        const key = 'trellis-exchange-activity-v1:' + identityId + ':' + agreementId; // NEW
        const previous = activityWrites.get(key) || Promise.resolve(); // CHANGE
        const task = previous.catch(() => {}).then(async () => { // NEW
            const pending = root.localStorage.getItem(key); // NEW
            if (pending) { // NEW
                const outcome = await service.operationStatus({ agreementId, operationId: pending }); // NEW
                if (!['accepted', 'resolved', 'rejected', 'conflict', 'unknown'].includes(outcome.state)) throw new Error('The earlier Activity change is still awaiting confirmation.'); // NEW
                root.localStorage.removeItem(key); // NEW
            } // NEW
            const operationId = root.crypto.randomUUID(); root.localStorage.setItem(key, operationId); // NEW
            const result = await service.ackActivity({ agreementId, operationId, expectedIdentityId: identityId, ...(through ? { through } : {}) }); // NEW
            if (result.state !== 'accepted') throw new Error('Waiting for the Activity change to be confirmed.'); // NEW
            root.localStorage.removeItem(key); // NEW
        }).finally(() => { if (activityWrites.get(key) === task) activityWrites.delete(key); }); // NEW
        activityWrites.set(key, task); return task; // NEW
    } // NEW
    /** Page inbox rows and use the existing agreement controls for any workflow action. */ // NEW
    function activityPanel(view, panel, tab, identityId, openAgreement, updateHome) { // NEW
        root.TrellisQuickstartCatalog?.bindSurface(panel, 'activity'); // NEW
        const service = root.trellisExchange, notice = element('p'), list = element('div'), feedback = element('p'), checkbox = element('input'); // CHANGE
        let filter = 'inbox', disposed = false, generation = 0, next = null, revision; const rows = new Map(); // NEW
        const refresh = button('Refresh Activity', () => view.run(() => load(undefined, undefined, true))), more = button('More agreements', () => view.run(() => load(next)), "open"); more.hidden = true; // NEW // CHANGE: shared button contract.
        const filters = select([{ id: 'inbox', label: 'Inbox' }, { id: 'closed', label: 'Closed' }], filter, value => { release(); filter = value; void view.run(() => load()); }); // NEW
        notice.setAttribute('role', 'status'); feedback.setAttribute('role', 'status'); checkbox.type = 'checkbox'; checkbox.disabled = true; // NEW
        const toolbar = element('div'), search = input('', renderGroups, 'search'); toolbar.className = 'exchange-toolbar'; search.setAttribute('aria-label', 'Find an agreement'); search.placeholder = 'Find an agreement';
        search.addEventListener('input', () => {
            if (selected && root.matchMedia?.('(max-width:850px)').matches) release();
            renderGroups();
        });
        const workspace = element('div'), queue = element('div'), detail = element('div'), content = element('div');
        workspace.className = 'exchange-activity';
        queue.className = 'exchange-activity-queue';
        detail.className = 'exchange-activity-detail';
        const hint = element('p', 'Choose an agreement to review its terms, messages and available actions.');
        hint.className = 'exchange-section';
        let selected = null;
        const back = button('Back to Activity', () => release(true), 'open');
        back.classList.add('exchange-mobile-back');
        detail.append(back, content);
        queue.append(list, more);
        content.append(hint);
        workspace.append(queue, detail);
        function release(focus = false) {
            if (!selected) return;
            const {id, origins, scrollTop} = selected;
            selected = null;
            for (const [node, marker] of origins) {
                if (node.parentNode === content) marker.replaceWith(node);
                else marker.remove();
            }
            origins.clear();
            content.replaceChildren(hint);
            workspace.classList.remove('is-reviewing');
            const title = rows.get(id)?.title;
            title?.setAttribute('aria-pressed', 'false');
            if (focus) {
                if (scrollTop != null) view.body.scrollTop = scrollTop;
                (title?.isConnected ? title : search).focus({preventScroll:true});
            }
        }
        // Move the live workflow into the inbox instead of copying private forms or duplicating its commands.
        async function reviewRow(row) {
            if (selected?.id === row.id) return;
            release();
            const slot = {
                id:row.id, origins:new Map(),
                scrollTop:root.matchMedia?.('(max-width:850px)').matches ? view.body.scrollTop : null,
                active: () => !disposed && selected === slot && content.isConnected,
                attach(node) {
                    if (!slot.active() || !node?.parentNode || node.parentNode === content) return;
                    const marker = document.createComment('Agreement position');
                    node.before(marker);
                    slot.origins.set(node, marker);
                    content.append(node);
                }
            };
            selected = slot;
            workspace.classList.add('is-reviewing');
            rows.get(row.id)?.title.setAttribute('aria-pressed', 'true');
            const heading = element('h4', row.garden);
            heading.style.margin = '0 0 10px';
            const loading = element('p', 'Loading agreement…');
            content.replaceChildren(heading, loading);
            try {
                await openAgreement(row, slot);
                if (slot.active() && !slot.origins.size) throw new Error('This agreement is unavailable.');
            } catch (error) {
                if (!slot.active()) return;
                release(true);
                throw error;
            } finally {
                loading.remove();
            }
        }
        toolbar.append(exchangeField('Show', filters), search, refresh, exchangeField('Desktop notifications on this computer', checkbox)); panel.append(element('h3', 'Activity'), element('p', 'Updates across all your communities'), toolbar, notice, workspace, feedback); // CHANGE
        checkbox.parentElement.classList.add('exchange-notification-control'); // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'activity-items': [list, filters, search], 'activity-read': checkbox, 'activity-refresh': [refresh, more] }); // NEW: semantic guide targets retain native behavior.
        /** Group authoritative next actions without guessing permissions from human-readable status text. */ // NEW
        function renderGroups() { // NEW
            const groups = new Map(['Your action needed', 'Waiting on others', 'Updates'].map(name => [name, []])), query = search.value.trim().toLocaleLowerCase(); // NEW
            for (const entry of rows.values()) { // NEW
                if (query && ![entry.row.garden, entry.row.status, entry.row.update, entry.row.type].some(value => String(value || '').toLocaleLowerCase().includes(query))) continue; // NEW
                const name = entry.row.action ? 'Your action needed' : entry.row.unread || entry.row.closed ? 'Updates' : 'Waiting on others'; groups.get(name).push(entry.item); // NEW
            } // NEW
            const scrollTop = queue.scrollTop;
            list.replaceChildren(); for (const [name, items] of groups) { // NEW
                if (!items.length) continue; const section = element('section'), heading = element('h4', name + ' (' + items.length + ')'), entries = element('ul'); section.className = 'exchange-section'; entries.className = 'exchange-activity-list'; entries.append(...items); section.append(heading, entries); list.append(section); // NEW
            } // NEW
            if (!list.children.length && rows.size) list.append(element('p', 'No agreements match this search.')); // NEW
            queue.scrollTop = scrollTop;
        } // NEW
        async function load(after, target, requestRefresh = false, passive = false) { // NEW
            const token = ++generation; let page; // NEW
            try { page = await service.inbox({ filter, expectedIdentityId: identityId, ...(target ? { focus: target } : {}), ...(requestRefresh ? { refresh: true } : {}), ...(after ? { after } : {}) }); } // NEW
            catch (error) { if (token !== generation || disposed) return; if (after && error.code === 'EXCHANGE_INVALID_CURSOR') return load(undefined, target); throw error; } // NEW
            if (token !== generation || disposed) return; // NEW
            if (passive && page.revision && page.revision === revision) return; revision = page.revision; // NEW
            const focused = document.activeElement, previous = new Map(rows); if (!after) rows.clear(); // NEW
            for (const row of page.rows) { // NEW
                const existing = previous.get(row.id), item = existing?.item || element('li'); // NEW
                if (existing && JSON.stringify(existing.row) === JSON.stringify(row)) { rows.set(row.id, existing); continue; } // NEW
                const title = button((row.type === 'enrollment' ? 'CSA enrollment' : 'Seed agreement') + ' · ' + row.garden, () => view.run(() => reviewRow(row)), 'open'); // NEW // CHANGE: shared button contract.
                title.setAttribute('aria-pressed', String(selected?.id === row.id));
                const status = element('p', [row.update, row.status, row.unread ? row.unread + ' unread' : ''].filter(Boolean).join(' · ')); // NEW
                const unread = button('Mark as unread', () => view.run(async () => { if (row.type === 'enrollment') await service.command({ kind: 'csa.unread', target: row.seasonId, data: { enrollmentId: row.enrollmentId } }); else await acknowledgeActivity(service, identityId, row.id); feedback.textContent = 'Marked as unread. Activity will update when the change reaches this view.'; })); // NEW
                const identity = element('div'), controls = element('div'); identity.append(title); unread.hidden = !!row.unread; if (row.at) identity.append(element('p', new Date(row.at).toLocaleString())); controls.className = 'exchange-actions'; controls.append(unread); item.replaceChildren(identity, status, controls); rows.set(row.id, { row, item, title, unread }); // CHANGE // CHANGE: shared button contract.
            } // NEW
            next = page.next; more.hidden = !next; renderGroups(); // CHANGE
            const prior = [...previous.values()].find(entry => entry.title === focused || entry.unread === focused); // CHANGE
            if (target && rows.has(target)) rows.get(target).title.focus(); // NEW
            else if (prior) { const entry = rows.get(prior.row.id); (entry ? prior.unread === focused ? entry.unread : entry.title : refresh).focus(); } // CHANGE
            notice.textContent = !page.complete ? 'Some activity is temporarily unavailable. The unread count may be incomplete.' : rows.size ? '' : filter === 'closed' ? 'No read closed agreements.' : 'No open or unread agreements.'; // NEW
            setBadge(tab, page, 'Activity'); // NEW
            if (filter === 'inbox') updateHome([...rows.values()].map(entry => entry.row), !page.complete, !!next);
        } // NEW
        checkbox.addEventListener('change', () => { // NEW
            checkbox.disabled = true; const desired = checkbox.checked; // NEW
            void service.notifications({ desktop: desired, expectedIdentityId: identityId }).then(value => { if (!disposed) checkbox.checked = value.desktop; }, error => { if (!disposed) { checkbox.checked = !desired; feedback.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; } }).finally(() => { if (!disposed) checkbox.disabled = false; }); // NEW // CHANGE: plain-language UI.
        }); // NEW
        void service.notifications({ expectedIdentityId: identityId }).then(value => { if (!disposed) { checkbox.checked = value.desktop; checkbox.disabled = false; } }, error => { if (!disposed) feedback.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; }); // NEW // CHANGE: plain-language UI.
        const dispose = service.onStatus?.(() => { void load(undefined, undefined, false, true).catch(error => { if (!disposed) notice.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; }); }); // NEW // CHANGE: plain-language UI.
        view.onClose(() => { release(); disposed = true; dispose?.(); }); // NEW
        return Object.assign(target => {
            release();
            filter = filters.value = 'inbox'; search.value = '';
            return load(undefined, target);
        }, {leave: () => release()}); // NEW
    } // NEW

    function cropThumbnail(parent, label, custom) {
        const art = root.TrellisCropArt;
        if (!art) return;
        const name = String(label || '').split(' / ')[0];
        const words = ' ' + name.toLowerCase().replace(/[^a-z]+/g, ' ') + ' ';
        const match = (root.TrellisCropCatalog || []).find(key => {
            const crop = key.replace(/-/g, ' ');
            return words.includes(' ' + crop + ' ') || words.includes(' ' + crop + (/(?:o|sh)$/.test(crop) ? 'es ' : 's '));
        });
        art.thumbnail(parent, match || name, custom);
    }

    const exchangeIcons = {
        settings:'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM10 3h4l1 3 3-1 2 3-2 3v2l2 3-2 3-3-1-1 3h-4l-1-3-3 1-2-3 2-3v-2L4 8l2-3 3 1Z',
        ship:'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10M8 5l9 5v4',
        pickup:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
        delivery:'M2 17V4h13v13H9M15 9h4l3 4v4h-2M8 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM20 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
        heart:'M20 5c-2-2-6-2-8 1C10 3 6 3 4 5c-2 2-2 5 0 8l8 8 8-8c2-3 2-6 0-8Z',
        home:'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',
        sprout:'M12 21v-6C12 7 21 6 21 6c0 6-3 9-9 9Zm0 2C12 8 3 9 3 9c0 6 4 8 9 8ZM6 21h12',
        farm:'M2 11 7 5l5-2 5 2 5 6M4 10v11h16V10M8 21v-8h8v8m-8-8 8 8m0-8-8 8M11 8h2',
        calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M8 14h1m3 0h1m3 0h1M8 17h1m3 0h1',
        bag:'M4 7h16l1 14H3L4 7Zm4 2V6a4 4 0 1 1 8 0v3',
        bell:'M5 10a7 7 0 1 1 14 0c0 4 2 6 2 7H3c0-1 2-3 2-7m5 10q2 3 4 0',
        moon:'M21 13.4A9 9 0 0 1 10.6 3 9 9 0 1 0 21 13.4Z',
        sun:'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4'
    };
    function icon(name) {
        const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
        svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.classList.add('exchange-icon');
        path.setAttribute('d', exchangeIcons[name]); svg.append(path); return svg;
    }
    function illustration(name) {
        const img = element('img'); img.alt = ''; img.className = 'exchange-illustration';
        img.src = new URL('../../img/exchange/' + name + '.svg', eventsBase).href;
        img.onerror = () => img.remove(); return img;
    }

    function exchangeHome(host, view, open, options) {
        const heading = element('div'), grid = element('div'), tasks = element('section'), pickup = element('section'), shortcuts = element('div'), recent = element('section');
        host.className = 'exchange-home'; heading.className = 'exchange-between'; grid.className = 'exchange-home-grid'; shortcuts.className = 'exchange-shortcuts';
        for (const node of [tasks, pickup, recent]) node.className = 'exchange-section';
        pickup.classList.add('exchange-pickup-summary');
        heading.append(element('h3', 'Welcome back'), element('span', new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })));
        grid.append(tasks, pickup); host.append(heading, grid, element('h4', 'Quick actions'), shortcuts, recent);
        function shortcut(label, image, name, callback) {
            const action = button(label, () => { open(name); callback?.(); }, 'open');
            action.prepend(illustration(image)); shortcuts.append(action);
        }
        shortcut('Find seeds', 'packet', 'Seed Library', options.browse);
        shortcut('Offer seeds', 'plant', 'Seed Library', options.offer);
        if (options.csa) shortcut('Find a farm share', 'crate', 'CSA', options.discover);
        if (options.events) shortcut('Find events', 'events', 'Events & courses', options.findEvents);
        if (options.supplies) shortcut('Shopping list', 'bag', 'Supplies', options.shopping);
        function activity(rows, incomplete, more) {
            const title = element('div'); title.className = 'exchange-between';
            title.append(element('h4','Needs your attention'), button('View activity', () => open('Activity'), 'open'));
            tasks.replaceChildren(title); recent.replaceChildren(element('h4','Recent updates'));
            const actions = rows.filter(row => row.action), updates = rows.filter(row => !row.action);
            for (const row of [...actions.slice(0,3), ...updates.slice(0,3)]) {
                const entry = element('div'), text = element('div');
                entry.className = 'exchange-home-line';
                text.append(element('strong', row.garden || (row.type === 'trade' ? 'Seed exchange' : 'Farm share')), element('p', row.status || row.update));
                const label = ({'trade.accept':'Review request','trade.receive':'Review receipt','trade.handover':'Review handover','csa.collect':'View pickup','csa.decide':'Review request'})[row.action] || (row.action ? 'Review' : 'View update');
                entry.append(icon(row.type === 'trade' ? 'sprout' : 'farm'), text, button(label, () => view.run(() => options.openRow(row)), 'open'));
                (row.action ? tasks : recent).append(entry);
            }
            if (!actions.length && !incomplete) tasks.append(element('p', more ? 'Open Activity to check for more updates.' : 'You’re all caught up.'));
            if (incomplete) tasks.append(element('p', 'Some updates are unavailable. Open Activity to check again.'));
            if (more || actions.length > 3 || updates.length > 3) title.lastChild.textContent = 'See all activity';
            recent.hidden = !updates.length;
        }
        function showPickup(row) {
            pickup.replaceChildren(element('h4', 'Next pickup'));
            const text = element('div'), content = element('div'); content.className = 'exchange-between';
            if (row) {
                const { season, pickup: date, enrollment } = row;
                text.append(element('strong', season.name), element('p', [pickupDate(date.date), [date.start,date.end].filter(Boolean).join('–'), season.timeZone].filter(Boolean).join(' · ')), element('p', date.location || 'Check pickup instructions'), element('p', shareLabel(season, enrollment, date)));
            } else text.append(element('p', 'Check your subscriptions for pickup dates and requests.'));
            content.append(text, illustration('crate'));
            const action = button(row ? 'View pickup' : 'My subscriptions', () => { open('CSA'); options.pickup(row); }, 'open');
            action.classList.add('exchange-primary'); pickup.append(content, action);
        }
        tasks.append(element('h4', 'Needs your attention'), element('p', options.activity ? 'Checking for updates…' : 'Activity is currently unavailable.'));
        recent.hidden = true; pickup.hidden = !options.csa; if (options.csa) showPickup();
        const matches = element('section');
        matches.className = 'exchange-section exchange-between csa-home-matches';
        matches.hidden = true;
        matches.openMatches = id => { open('CSA'); options.discover(id); };
        grid.after(matches);
        return { activity, showPickup, matches };
    }
    async function openExchange(options = {}, checkedStatus = null) {
        const loadingScope = root.TrellisLoading?.begin('exchange-load'); // NEW: explicit work owns temporary background scheduling.
        try { // NEW
            if (loadingScope) await loadingScope.ready; // NEW

        if (options.contributions && activeExchange?.showContributions) return activeExchange.showContributions();
        if (options.activity && activeExchange?.showActivity) return await activeExchange.showActivity(options.agreementId); // NEW
        if (options.events && activeExchange) { if (activeExchange.showEvents) return await activeExchange.showEvents(options.events); activeExchange.pendingEvents = options.events; activeExchange.focus(); return; } // NEW
        if (activeExchange) { activeExchange.focus(); return; } // NEW: entrypoints share one mounted workspace and its drafts.
        // Identity-level entrypoints share discovery and subscriber contacts without opening a project. // CHANGE
        const view = modal('The Grand Exchange', { ...options, exchangeWorkspace: true }), tabs = element('div'), content = element('div'); view.body.append(tabs, content); tabs.className = 'exchange-nav trellis-dialog-tabs'; // CHANGE
        root.TrellisQuickstartCatalog?.bindControls({ 'exchange-tabs': tabs }); // NEW: semantic guide targets retain native behavior.
        const instance = { focus: () => view.dialog.querySelector('button')?.focus() }; activeExchange = instance; view.onClose(() => { if (activeExchange === instance) activeExchange = null; }); // NEW
        if (!root.trellisExchange) { content.append(element('p', 'The Exchange service is unavailable in this build.')); return; } // NEW
        let status = checkedStatus; if (!status) { try { status = await root.trellisExchange.status(); } catch (error) { if (!root.trellisEvents?.status) throw error; const session = await root.trellisIdentity.getSession(); if (!session) throw error; status = { identityId: session.identityId, qualified: false, online: false, reason: error.message }; } } // CHANGE
        if (view.isClosed()) return; // NEW
        view.status.style.color = status.qualified ? '' : 'var(--trellis-red,#b91c1c)'; // CHANGE: preserve the current dialog theme and readiness explanation.
        view.status.textContent = status.reason || ''; // CHANGE
        const purchasingAvailable = !!root.TrellisProcurement && !!root.trellisInventories?.procurementRead; // NEW
        const eventsAvailable = !!root.trellisEvents?.status; // NEW
        const contributionsAvailable = !!root.TrellisContributions && !!root.trellisContributions;
        if ((!status.qualified || status.online === false && !status.workflows?.activity) && !purchasingAvailable && !eventsAvailable && !contributionsAvailable) { content.append(element('p', status.reason || 'Connect to The Grand Exchange to continue.')); return; } // CHANGE
        const header = view.dialog.querySelector('.exchange-header'); header.querySelector('strong').prepend(icon('sprout'));
        const theme = root.Trellis?.ui?.dialogTheme;
        if (theme?.setNightMode && theme.getNightMode && !options.surfaceTheme) {
            const toggle = button('', () => { theme.setNightMode(!theme.getNightMode()); reflect(); }, 'open');
            function reflect() {
                const dark = theme.getNightMode();
                toggle.replaceChildren(icon(dark ? 'sun' : 'moon'));
                toggle.title = 'Switch Trellis to ' + (dark ? 'Parchment' : 'Midnight');
                toggle.setAttribute('aria-label', toggle.title);
            }
            reflect(); toggle.classList.add('exchange-theme'); header.insertBefore(toggle, header.lastChild);
        }
        const panels = new Map(); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Exchange workflows'); // NEW
        tabs.classList.add('exchange-main-nav');
        for (const name of ['Home', 'Seed Library', 'CSA', ...(eventsAvailable ? ['Events & courses'] : []), ...(purchasingAvailable ? ['Supplies'] : []), 'Activity', ...(contributionsAvailable ? ['Contributions'] : []), ...(root.trellisExchange?.setup && root.TrellisFulfillment ? ['Settings'] : [])]) {
            const panel = element('section'), tab = button(name, () => activate(name), 'open'); // NEW // CHANGE: shared button contract.
            const caption = element('span', ({'Seed Library':'Seeds', CSA:'Farm shares'})[name] || name);
            caption.dataset.exchangeLabel = caption.textContent;
            tab.replaceChildren(icon(({Home:'home','Seed Library':'sprout',CSA:'farm','Events & courses':'calendar', Supplies:'bag', Activity:'bell', Contributions:'heart', Settings:'settings'})[name]), caption);
            if (['Seed Library','CSA','Supplies','Events & courses'].includes(name)) panel.append(element('h3',name === 'CSA' ? 'Farm shares (CSA)' : caption.textContent));
            tab.classList.add('trellis-dialog-tab'); tab.id = 'exchange-main-' + name.replace(/\s/g, '-'); panel.id = tab.id + '-panel'; tab.setAttribute('role', 'tab'); tab.setAttribute('aria-controls', panel.id); panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', tab.id); panel.setAttribute('aria-label', name); panels.set(name, { panel, tab }); tabs.append(tab); content.append(panel); // CHANGE: preserve the existing tab interface with explicit panel semantics.
            if (name === 'Activity') root.TrellisQuickstartCatalog?.bindControls({ 'exchange-activity': tab }); // NEW: semantic guide targets retain native behavior.
        } // NEW
        let contributions, settingsLoaded = false;
        function activate(name, target) {
            view.body.scrollTop = 0;
            if (name !== 'Activity') loadActivity?.leave();
            panels.forEach((entry, key) => { entry.panel.hidden = key !== name; entry.tab.setAttribute('aria-selected', String(key === name)); entry.tab.tabIndex = key === name ? 0 : -1; });
            if (['Events & courses', 'Contributions'].includes(name) && view.status.textContent === status.reason) view.status.textContent = '';
            if (name === 'Settings' && !settingsLoaded) void view.run(async () => {
                await root.TrellisFulfillment.mount(panels.get(name).panel,view,icon,seed?.matching ? project=>{
                    activate('Seed Library');return seed.matching.show(project,new Date().getFullYear());
                } : null,status.identityId);
                settingsLoaded=true;
            });
            if (name === 'Contributions') {
                contributions ||= root.TrellisContributions.mount({ host: panels.get(name).panel, view, button, element, illustration, exchangeNavigation, identityId: status.identityId });
                contributions.show(target);
            }
        }
        if (contributionsAvailable) instance.showContributions = target => {
            activate('Contributions', target); panels.get('Contributions').tab.focus();
        };
        tabs.addEventListener('keydown', event => { // NEW
            const names = [...panels.keys()], index = names.findIndex(name => panels.get(name).tab === document.activeElement); // NEW
            if (index < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return; // NEW
            event.preventDefault(); const next = event.key === 'Home' ? 0 : event.key === 'End' ? names.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + names.length) % names.length; activate(names[next]); panels.get(names[next]).tab.focus(); // NEW
        }); // NEW
        let csa, purchasing, supplies, eventsController, loadActivity;
        const openRow = async (row, slot) => {
            if (slot && activity.panel.hidden) activate('Activity');
            if (row.type === 'enrollment' && csa) {
                if (!slot) activate('CSA');
                await csa.open(row, slot);
                return;
            }
            if (row.type !== 'trade' || !seed?.open) throw new Error('Connect to review this exchange.');
            if (!slot) activate('Seed Library');
            await seed.open({ id:row.id, name:row.garden }, row.action, row.line, slot);
        };
        const home = exchangeHome(panels.get('Home').panel, view, name => {
            activate(name); panels.get(name).tab.focus();
            if (name === 'Activity' && loadActivity) void view.run(() => loadActivity());
        }, {
            browse: () => seed?.browse(), offer: () => seed?.offer(), discover: id => csa?.discover(id),
            pickup: row => csa?.pickup(row), shopping: () => supplies?.activate('Shopping list', true),
            activity: status.workflows?.activity, csa: status.workflows?.csa, supplies: purchasingAvailable, events: eventsAvailable,
            findEvents: () => eventsController?.open({ view:'browse' }), openRow
        });
        if (!status.workflows?.csa) panels.get('CSA').panel.append(element('h3', 'CSA'), element('p', 'Farm shares are currently unavailable. Check your connection and reopen Exchange.')); // CHANGE // CHANGE
        if (draftIdentity !== status.identityId) { exchangeDrafts.clear(); draftIdentity = status.identityId; } // NEW
        let seed; const activity = panels.get('Activity'); // NEW
        // Keep a mutable view of the default separate from the IPC snapshot and saved drafts.
        status = { ...status };
        if (status.currency === undefined && root.trellisGardenLibrary?.getCurrencyPreference) {
            status.currency = (await root.trellisGardenLibrary.getCurrencyPreference()).currency;
            if (view.isClosed()) return;
        }
        const currencyNote = element('p', 'Choose a currency in User Preferences or enter a code when pricing a sale.');
        currencyNote.hidden = !!status.currency;
        panels.get('Seed Library').panel.append(currencyNote);
        const currencyChanged = ({ detail }) => {
            if (detail?.identityId !== status.identityId) return;
            status.currency = detail.currency;
            currencyNote.hidden = !!detail.currency;
        };
        root.addEventListener('trellisCurrencyChanged', currencyChanged);
        view.onClose(() => root.removeEventListener('trellisCurrencyChanged', currencyChanged));
        if (status.workflows?.activity) { // NEW
            loadActivity = activityPanel(view, activity.panel, activity.tab, status.identityId, openRow, home.activity);
            instance.showActivity = async target => { activate('Activity'); activity.tab.focus(); await loadActivity(target); }; // NEW
            void loadActivity(options.agreementId).catch(error => { home.activity([], true); view.status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; }); // NEW // CHANGE: plain-language UI.
        } else activity.panel.append(element('p', 'Your private Activity inbox is unavailable in this build.')); // CHANGE
        const lock = () => { view.destroy(); exchangeDrafts.clear(); draftIdentity = undefined; }; // NEW
        const locked = root.trellisIdentity?.onLocked?.(lock); if (locked) view.onClose(locked); // NEW
        const identityChange = root.trellisIdentity?.onStatus?.(() => { void root.trellisIdentity.getSession().then(current => { if (current?.identityId !== status.identityId && activeExchange === instance) lock(); }).catch(() => { if (activeExchange === instance) lock(); }); }); // NEW
        if (identityChange) view.onClose(identityChange); // NEW
        if (purchasingAvailable) {
            const host = panels.get('Supplies').panel, purchases = element('div');
            supplies = exchangeNavigation(host, ['Shopping list', 'Orders', 'Stock', 'Catalogues'], 'Supply tools');
            const show = name => {
                if (name !== 'Catalogues') {
                    supplies.panels.get(name).panel.append(purchases);
                    purchasing?.show(name);
                }
            };
            supplies.nav.addEventListener('exchange-view-change', event => show(event.detail));
            supplies.activate(options.catalogues ? 'Catalogues' : 'Shopping list');
            purchasing = await view.run(() => root.TrellisProcurement.mount({ view, cataloguesPanel: supplies.panels.get('Catalogues').panel, purchasingPanel: purchases, options, findSeeds: (project, year, key) => { if (!seed?.matching) throw new Error("Connect to seed matching first."); return seed.matching.show(project, year, key); }, openOrders: () => {
                if (!panels.get('Supplies').panel.hidden && !supplies.panels.get('Shopping list').panel.hidden) {
                    supplies.activate('Orders', true);
                    view.body.scrollTop = 0;
                }
            } }));
        }
        if (view.isClosed()) return; // NEW
        activate(options.contributions && contributionsAvailable ? 'Contributions' : options.events && eventsAvailable ? 'Events & courses' : (options.catalogues || options.purchasing) && purchasingAvailable ? 'Supplies' : options.activity && status.workflows?.activity ? 'Activity' : options.publishCsa || options.matchCsa ? 'CSA' : options.seeds || options.communityId ? 'Seed Library' : 'Home');
        if (eventsAvailable) { // NEW
            const target = panels.get('Events & courses').panel; // NEW
            async function mountEvents() { const module = await loadEvents(); if (view.isClosed()) return; target.replaceChildren(element('h3', 'Events & courses')); const events = await module.mount({ view, panel: target, options, preferredCurrency: () => status.currency }); if (view.isClosed()) return; eventsController = events; instance.showEvents = async route => { activate('Events & courses'); await events.open(route); }; if (instance.pendingEvents) { const route = instance.pendingEvents; delete instance.pendingEvents; await instance.showEvents(route); } } // NEW
            try { await mountEvents(); } catch (error) { if (!view.isClosed()) target.replaceChildren(element('p', error.message), button('Retry loading events', () => view.run(mountEvents), 'open')); } // NEW
        } // NEW
        if (view.isClosed()) return; // NEW
        if (status.qualified && status.online !== false && root.trellisExchange.list) seed = await view.run(() => seedLibrary(view, panels.get('Seed Library').panel, status, options, {
            home: home.matches,
            open() { activate('Seed Library'); view.body.scrollTop = 0; },
            async shop(project, year) {
                if (!purchasing?.focusSeeds) throw new Error('Open Supplies to review products.');
                await purchasing.focusSeeds(project, year);
                activate('Supplies'); supplies.activate('Shopping list',true); view.body.scrollTop = 0;
            }
        })); else panels.get('Seed Library').panel.append(element('p', 'Connect to browse community seed listings. ')); // CHANGE
        if (!view.isClosed() && status.workflows?.csa) csa = await view.run(() => csaPanel(view, panels.get('CSA').panel, status, options, home.showPickup, home.matches)); // CHANGE
        if (purchasing) view.dirty(purchasing.dirty); // NEW: seed-library draft setup must not replace the purchasing discard guard.
        } finally { if (loadingScope) await loadingScope.finish().catch(() => {}); } // NEW
    } // NEW


    // The date may move after an increase. The original schedule and quoted pickup IDs determine entitlement.
    function pickupTerms(enrollment, pickup) {
        const date = pickup.plannedDate || pickup.date;
        return (enrollment.changes || []).reduce((terms, change) =>
            change.from <= date && change.quote?.pickupIds?.includes(pickup.id) ? change : terms, enrollment);
    }

    function shareLabel(season, enrollment, pickup) {
        const { count, sizeId } = pickupTerms(enrollment, pickup);
        return count + ' × ' + (season.sizes.find(size => size.id === sizeId)?.name || 'Share');
    }
    function pickupDate(date) {
        return new Date(date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    }
    /** CSA screens share accepted service decisions and preserve mounted forms when delivery is uncertain. */ // NEW
    async function csaPanel(view, panel, initialStatus, options, showNextPickup, home) {
        root.TrellisQuickstartCatalog?.bindSurface(panel, 'csa-overview'); // NEW
        const service = root.trellisExchange, identityId = initialStatus.identityId, cards = new Map();
        let disposed = false, currentCommunity = options.communityId || '', forecast, started = false, loadGeneration = 0, calendarRows = [], calendarMonth = '', selectedDay = '', selectedSubscription = ''; // CHANGE
        const navigation = exchangeNavigation(panel, ['Discover seasons', 'My subscriptions', 'Manage seasons'], 'CSA views'), discovery = navigation.panels.get('Discover seasons').panel, subscriptions = navigation.panels.get('My subscriptions').panel, management = navigation.panels.get('Manage seasons').panel; // NEW
        const communities = await service.list(), inventory = await root.trellisInventories.list();
        const gardens = inventory.gardens.filter(garden => garden.canTrade);
        const enhanced = !!(root.TrellisCsaMatching && service.csaMatches && root.TrellisProcurement);
        const projects = (inventory.inventories || []).filter(row => !row.ownerIdentityId || row.ownerIdentityId === identityId).map(row => ({ id: row.diagramId, label: row.name }));
        const preferred = options.matchProjectId || options.garden?.diagramId || options.ui?.getCurrentFile?.()?.__trellisLibraryProject?.diagramId || options.ui?.editor?.graph?.__trellisSharing?.context?.().diagramId;
        const preferredProject = projects.find(row => row.id === preferred)?.id || (options.matchCsa ? '' : projects[0]?.id) || '';
        if (view.isClosed()) return; // CHANGE
        if (!enhanced && !currentCommunity && communities.communities?.length === 1) currentCommunity = communities.communities[0].id;
        const community = select([{ id: '', label: 'Choose a community' }, ...(communities.communities || []).map(row => ({ id: row.id, label: row.name }))], currentCommunity, value => { currentCommunity = value; offers.replaceChildren(); offers.classList.remove('exchange-show-detail'); void load().catch(error => { if (!disposed) feedback.textContent = error.message; }); });
        const offers = element('section'), agreements = element('section'), manage = element('section'), pending = element('section'), feedback = element('p');
        feedback.setAttribute('role', 'status');
        let householdNeeds = []; // NEW: stays in the renderer and is never submitted to community discovery.
        const matchNeeds = input('', () => { void (enhanced ? refreshMatches() : view.run(load)); }, 'checkbox');
        matchNeeds.checked = enhanced || !!root.trellisInventories?.procurementRead;
        const needsGarden = enhanced ? select(projects, preferredProject, refreshMatches) :
            select(gardens.map(garden => ({ id: JSON.stringify([garden.diagramId, garden.pageId || '', garden.gardenId]), label: garden.name })), gardens[0] ? JSON.stringify([gardens[0].diagramId, gardens[0].pageId || '', gardens[0].gardenId]) : '', () => { void view.run(load); }); // NEW
        const needsYear = input(options.year || new Date().getFullYear(), () => {}, 'number');
        needsYear.addEventListener('change', () => { void (enhanced ? refreshMatches() : view.run(load)); });
        const discoveryToolbar = element('div'), calendar = element('section'), subscriptionList = element('section'), pendingEnrollments = element('p'), producerAgreements = element('section'), producerQueue = element('div'), producerSelect = select([], '', value => { for (const [id, card] of cards) if (card.owner) card.article.hidden = id !== value; }); discoveryToolbar.className = 'exchange-toolbar'; discoveryToolbar.append(exchangeField('CSA community', community)); discovery.append(discoveryToolbar, offers); subscriptions.append(pendingEnrollments, calendar, subscriptionList, agreements); management.append(exchangeField('Managed season', producerSelect), producerQueue, producerAgreements, manage); panel.append(button('Refresh CSA', () => view.run(load)), feedback, pending); // CHANGE
        const managementToolbar = element('div'); managementToolbar.className = 'exchange-toolbar'; managementToolbar.append(management.firstChild, producerQueue); management.prepend(managementToolbar, manage); // NEW
        if (enhanced || root.TrellisProcurement && root.trellisInventories?.procurementRead) discoveryToolbar.append(exchangeField('Match my household needs', matchNeeds), exchangeField('Household garden project', needsGarden), exchangeField('Household planning year', needsYear));
        if (enhanced) community.options[0].textContent = 'All communities';
        const matching = enhanced && root.TrellisCsaMatching.mount({ host: discovery, toolbar: discoveryToolbar, offers, home,
            project: needsGarden, year: needsYear, enabled: matchNeeds, currency: initialStatus.currency,
            button, select, input, field: exchangeField, reload: refreshMatches, view });
        function refreshMatches() {
            return load().catch(error => { if (!disposed) feedback.textContent = error.message; });
        }
        root.TrellisQuickstartCatalog?.bindControls({ 'csa-seasons': [community, offers], 'csa-subscriptions': agreements, 'csa-pickups': calendar, 'csa-enrollment': [producerSelect, producerQueue] }); // NEW: semantic guide targets retain native behavior.
        let calendarMode = 'upcoming';
        discovery.prepend(element('p', 'Subscribe to a local grower for regular produce pickups throughout the season.'));
        function showPickup(row) {
            navigation.activate('My subscriptions', true);
            if (!row) return;
            selectedDay = row.pickup.date; calendarMonth = selectedDay.slice(0, 7);
            calendarMode = 'calendar'; renderCalendar(row);
        }
        /** Calendar cells use local civil dates; pickup instants and permissions remain owned by the CSA service. */ // NEW
        function renderCalendar(focusRow) { // NEW
            calendar.replaceChildren(); const dates = calendarRows.map(row => row.pickup.date).sort(), today = new Date(), todayKey = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-'); // NEW
            if (!calendarMonth) calendarMonth = (dates.find(date => date >= todayKey) || dates.at(-1) || todayKey).slice(0, 7); // NEW
            const month = new Date(calendarMonth + '-01T12:00:00'), toolbar = element('div'), grid = element('div'), layout = element('div'), monthPanel = element('section'), dayPanel = element('section'); toolbar.className = 'exchange-toolbar'; layout.className = 'exchange-calendar-layout'; grid.className = 'exchange-calendar-grid'; dayPanel.className = 'exchange-detail'; monthPanel.className = 'exchange-section'; // NEW
            function move(offset) { month.setMonth(month.getMonth() + offset); calendarMonth = month.getFullYear() + '-' + String(month.getMonth() + 1).padStart(2, '0'); selectedDay = ''; renderCalendar(); } // CHANGE
            toolbar.append(button('Previous month', () => move(-1), "open"), element('h4', month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })), button('Next month', () => move(1), "open"), button('Today', () => { calendarMonth = todayKey.slice(0, 7); selectedDay = todayKey; renderCalendar(); }, "open")); // NEW // CHANGE: shared button contract.
            for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) { const label = element('div', day); label.className = 'exchange-calendar-weekday'; grid.append(label); } // NEW
            const start = new Date(month); start.setDate(1 - (month.getDay() + 6) % 7); const days = Math.ceil(((month.getDay() + 6) % 7 + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7) * 7; // NEW
            function showDay(date) { // NEW
                selectedDay = date; dayPanel.replaceChildren(element('h4', new Date(date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))); // NEW
                for (const row of calendarRows.filter(row => row.pickup.date === date)) { // NEW
                    const detail = element('section'), collection = row.enrollment.collections?.[row.pickup.id]; detail.className = 'exchange-section'; // NEW
                    detail.append(element('h4', row.season.name), element('p', shareLabel(row.season, row.enrollment, row.pickup)), element('p', [row.pickup.start, row.pickup.end].filter(Boolean).join('–') + ' · ' + (row.season.timeZone || 'Season timezone')), element('p', row.pickup.cancelled ? 'Pickup cancelled' : row.pickup.location || 'Pickup instructions are not available yet.'), element('p', collection?.status || 'Collection not yet reported')); // NEW
                    detail.append(button('Open pickup · ' + row.season.name, () => view.run(() => openSeason(row.season.id, row.record, { enrollmentId: row.enrollment.id, pickupId: row.pickup.id, action: 'csa.collect' })), 'open')); dayPanel.append(detail); // NEW // CHANGE: shared button contract.
                    if (row === focusRow) detail.querySelector('button').dataset.selectedPickup = 'true';
                    if (!row.pickup.cancelled && row.pickup.window?.opensAt <= Date.now() && !['reported', 'confirmed', 'missed'].includes(collection?.status)) detail.append(button('Report collection · ' + row.season.name, () => view.run(() => action('csa.collect', row.season.id, { enrollmentId: row.enrollment.id, pickupId: row.pickup.id }, load)), 'add')); // NEW // CHANGE: shared button contract.
                } if (dayPanel.children.length === 1) dayPanel.append(element('p', 'No pickups on this date.')); // NEW
                for (const cell of grid.querySelectorAll('[data-date]')) { if (cell.dataset.date === date) cell.setAttribute('aria-current', 'date'); else cell.removeAttribute('aria-current'); } // NEW
            } // NEW
            for (let index = 0; index < days; index++) { // NEW
                const date = new Date(start); date.setDate(start.getDate() + index); const key = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-'), cell = element('div'), choose = button(String(date.getDate()), () => showDay(key), 'open'); cell.className = 'exchange-calendar-day' + (date.getMonth() !== month.getMonth() ? ' exchange-outside' : ''); cell.dataset.date = key; choose.setAttribute('aria-label', date.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })); cell.append(choose); // NEW // CHANGE: shared button contract.
                for (const row of calendarRows.filter(row => row.pickup.date === key)) cell.append(button(row.season.name + (row.pickup.cancelled ? ' · cancelled' : ' · ' + shareLabel(row.season, row.enrollment, row.pickup)), () => showPickup(row), 'open')); grid.append(cell); // NEW // CHANGE: shared button contract.
            } // NEW
            monthPanel.append(toolbar, grid, element('p', 'Pickup times use each season’s timezone.')); layout.append(monthPanel, dayPanel); calendar.append(layout); showDay(selectedDay || dates.find(date => date.startsWith(calendarMonth)) || calendarMonth + '-01'); // NEW
            const upcoming = calendarRows.filter(({season, pickup, enrollment}) =>
                !pickup.cancelled && (!season.endedAt || pickup.window?.opensAt <= season.endedAt) &&
                !['confirmed', 'missed', 'reported'].includes(enrollment.collections?.[pickup.id]?.status) &&
                (pickup.window?.closesAt != null ? pickup.window.closesAt >= Date.now() : pickup.date >= todayKey)
            ).sort((a,b) => a.pickup.date.localeCompare(b.pickup.date) || (a.pickup.window?.opensAt || 0) - (b.pickup.window?.opensAt || 0));
            showNextPickup(upcoming[0]);
            const switches = element('div'), agenda = element('div');
            switches.className = 'exchange-actions'; agenda.className = 'exchange-section';
            for (const [id,label] of [['upcoming','Upcoming'],['calendar','Calendar']]) {
                const control = button(label, () => { calendarMode = id; renderCalendar(); calendar.querySelector('[aria-pressed=true]')?.focus(); }, 'open');
                control.setAttribute('aria-pressed', String(calendarMode === id)); switches.append(control);
            }
            for (const row of upcoming) {
                const entry = element('div'), text = element('div'), {pickup,season,enrollment} = row;
                entry.className = 'exchange-home-line';
                text.append(element('strong', season.name + ' · ' + pickupDate(pickup.date)),
                    element('p', [[pickup.start, pickup.end].filter(Boolean).join('–'), season.timeZone, pickup.location, shareLabel(season,enrollment,pickup)].filter(Boolean).join(' · ')));
                entry.append(icon('calendar'), text, button('View pickup', () => showPickup(row), 'open')); agenda.append(entry);
            }
            if (!upcoming.length) agenda.append(element('p', calendarRows.length ? 'No upcoming pickups. Check the calendar for past or cancelled dates.' : 'No upcoming pickups. Explore farm shares or review pending requests below.'), button('Find a farm share', () => navigation.activate('Discover seasons',true), 'open'));
            layout.hidden = calendarMode !== 'calendar'; agenda.hidden = !layout.hidden;
            calendar.prepend(switches, agenda);
            if (focusRow) dayPanel.querySelector('[data-selected-pickup]')?.focus();
        } // NEW
        async function action(kind, seasonId, data, after, commandCommunity = currentCommunity) {
            const learning = kind === 'csa.publish' ? quickstart(options)?.captureTask?.('season-published') : null; // NEW // CHANGE
            const result = await service.command({ kind, ...(seasonId ? { target: seasonId } : {}), ...((!seasonId || kind === 'csa.request') && commandCommunity ? { communityId: commandCommunity } : {}), data }); // CHANGE: discovery requests carry their offer community; existing commitments retain their own season routes.
            if (disposed) return;
            feedback.textContent = result.state === 'accepted' ? 'CSA change confirmed. Listings and notices are updating.' : 'Confirmation pending. Check status before making another change.'; // CHANGE: plain-language UI.
            if (result.state === 'accepted') { quickstart(options)?.completeTask?.(learning); await after?.(result); } // CHANGE
            await showPending(); return result;
        }
        async function showPending() {
            const result = await service.csaPending(); if (disposed) return;
            pending.replaceChildren();
            for (const row of result.actions) {
                const item = element('p', row.kind.replace('csa.', '') + ' · ' + row.reason);
                const retry = button('Retry previous change', () => view.run(async () => { const result = await service.csaRetry({ operationId: row.operationId }); feedback.textContent = result.state === 'accepted' ? 'Retained CSA action accepted.' : 'The original CSA action is still pending.'; await showPending(); }), 'add', !row.eligible || row.state !== 'unknown' ? row.reason || 'This retained CSA action is not eligible for another submission.' : 'Retry the retained original CSA action.'); // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                retry.disabled = !row.eligible || row.state !== 'unknown'; pending.append(item, retry); // CHANGE
                if (row.conflict) pending.append(button('Keep current pickup decision', () => view.run(async () => { await service.csaRetry({ operationId: row.operationId, reviewed: true }); feedback.textContent = 'The current pickup decision is retained. Your original action remains in encrypted recovery history.'; await showPending(); }), 'close', "Retain the current pickup decision after review; the original action stays in encrypted recovery history.")); // NEW // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
            }
        }
        function actionButton(label, kind, callback, enrollmentId, variant = 'add', tooltip) { const control = button(label, callback, variant, tooltip); control.dataset.csaAction = kind; if (enrollmentId) control.dataset.csaEnrollment = enrollmentId; return control; } // CHANGE: preview callers override the commit default explicitly. // CHANGE: P2 tooltip scope and prerequisites.
        function labeled(label, value = '', type = 'text') { const node = input(value, () => {}, type); return { node, field: exchangeField(label, node) }; }
        function retainForm(form, scope, keep = () => true, producer) {
            const key = draftKey(identityId, 'csa-form', scope), controls = () => [...form.querySelectorAll('input,select,textarea')]; // NEW
            const saved = exchangeDrafts.get(key); // NEW
            if (saved) controls().forEach((control, index) => {
                const field = saved[index];
                if (!field) return;
                if (control === producer && field.garden) {
                    const match = gardens.findIndex(g => sameRef(g, field.garden));
                    control.value = match < 0 ? '' : String(match);
                } else control.value = field.value;
                control.checked = field.checked;
            });
            const remember = () => {
                if (draftIdentity !== identityId || !keep()) return;
                exchangeDrafts.set(key, controls().map(control => {
                    const field = { value: control.value, checked: control.checked };
                    if (control === producer && control.value !== '') field.garden = gardenRef(gardens[Number(control.value)]);
                    return field;
                }));
            };
            form.addEventListener('input', remember); form.addEventListener('change', remember); view.onClose(remember); // NEW
        } // NEW
        function actionForm(container, label, fields, callback, variant = 'add', tooltip) { // CHANGE: destructive forms opt into solid red. // CHANGE: P2 tooltip scope and prerequisites.
            const form = element('form'), controls = {};
            for (const [name, title, value, type] of fields) { const control = labeled(title, value, type); controls[name] = control.node; form.append(control.field); }
            form.append(button(label, () => form.requestSubmit(), variant, tooltip)); // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
            form.addEventListener('submit', event => { event.preventDefault(); void view.run(() => callback(Object.fromEntries(Object.entries(controls).map(([key, control]) => [key, control.type === 'number' ? Number(control.value) : control.value])))); });
            container.append(form); retainForm(form, (container.closest('[data-csa-season]')?.dataset.csaSeason || '') + ':' + label); return controls;
        }
        const publication = element('form'), garden = select([{ id: '', label: 'Choose an owned garden' }, ...gardens.map((row, index) => ({ id: String(index), label: row.name }))], '', () => { forecast = null; });
        const publishIn = select([{ id: '', label: 'Choose a community' }, ...(communities.communities || []).map(row => ({ id: row.id, label: row.name }))], currentCommunity, () => { confirmation.checked = false; });
        const requestedGardenId = options.gardenRef?.gardenId || options.garden?.gardenId || options.garden?.id || options.garden?.getId?.(), requestedGardenIndex = gardens.findIndex(row => row.gardenId === requestedGardenId && (!options.gardenRef?.diagramId || row.diagramId === options.gardenRef.diagramId)); if (requestedGardenIndex >= 0) garden.value = String(requestedGardenIndex); // NEW
        const year = input(options.year || options.publishCsa?.year || new Date().getFullYear(), () => { forecast = null; }, 'number'), preview = element('p'); // CHANGE: the Year Planner entrypoint passes its saved year separately.
        const fields = { name: labeled('Season name'), area: labeled('Public general area'), capacity: labeled('Base-share capacity', 1, 'number'), currency: labeled('Original currency', initialStatus.currency || ''), timeZone: labeled('Pickup timezone', Intl.DateTimeFormat().resolvedOptions().timeZone), location: labeled('Private pickup address'), startTime: labeled('Pickup window starts', '09:00', 'time'), endTime: labeled('Pickup window ends', '10:00', 'time') };
        const sizes = element('div'), sizeRows = [], confirmation = element('input'); confirmation.type = 'checkbox';
        const sizeDraftKey = draftKey(identityId, 'csa-publication-sizes'); // NEW
        root.TrellisQuickstartCatalog?.bindSurface(publication, 'csa-publication'); root.TrellisQuickstartCatalog?.bindControls({ 'csa-source': [garden, year], 'csa-details': Object.values(fields).map(field => field.node), 'csa-prices': sizes, 'csa-confirm': confirmation, 'csa-publish': publication }); // NEW: semantic guide targets retain native behavior.
        function rememberSizes() { if (draftIdentity === identityId) exchangeDrafts.set(sizeDraftKey, sizeRows.map(row => ({ id: row.id, name: row.name.value, multiplier: row.multiplier.value, price: row.price.value }))); } // NEW
        function addSize(saved = {}) { // CHANGE
            const id = saved.id || root.crypto.randomUUID(), row = element('div'), name = labeled('Size name', saved.name ?? (sizeRows.length ? '' : 'Base')), multiplier = labeled('Share size (× base)', saved.multiplier ?? 1, 'number'), price = labeled('Price per pickup', saved.price ?? 0, 'number'); // CHANGE // CHANGE: plain-language UI.
            multiplier.node.min = '0.001'; multiplier.node.step = 'any'; price.node.min = '0'; price.node.step = priceStep(fields.currency.node.value); price.node.addEventListener('input', () => { confirmation.checked = false; });
            const entry = { id, name: name.node, multiplier: multiplier.node, price: price.node };
            row.append(name.field, multiplier.field, price.field, button('Remove size', () => { sizeRows.splice(sizeRows.indexOf(entry), 1); row.remove(); rememberSizes(); }, "danger", "Remove this share size from the season draft.")); sizeRows.push(entry); sizes.append(row); row.addEventListener('input', rememberSizes); rememberSizes(); // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
        }
        function publicationData() {
            if (!forecast || garden.value === '' || forecast.year !== Number(year.value) || JSON.stringify(forecast.garden) !== JSON.stringify(gardenRef(gardens[Number(garden.value)]))) throw new Error('Preview the saved plan for this garden and year.');
            if (!confirmation.checked || !/^[A-Z]{3}$/.test(fields.currency.node.value)) throw new Error('Confirm the original currency and prices.');
            return { garden: gardenRef(gardens[Number(garden.value)]), year: Number(year.value), ...(forecast.farm ? {farmRevision:forecast.farm.revision}:{}), ...Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, key === 'capacity' ? Number(value.node.value) : value.node.value])), sizes: sizeRows.map(row => ({ id: row.id, name: row.name.value, multiplier: Number(row.multiplier.value), price: Number(row.price.value) })) };
        }
        fields.currency.node.maxLength = 3;
        function updatePrices() {
            for (const row of sizeRows) row.price.step = priceStep(fields.currency.node.value);
        }
        fields.currency.node.addEventListener('input', () => {
            confirmation.checked = false;
            fields.currency.node.value = fields.currency.node.value.toUpperCase();
            updatePrices();
        });
        if (gardens.length) {
            const newSeason = button('New season', () => showPublication(manage.hidden), 'open');
            function showPublication(show) {
                manage.hidden = !show; producerAgreements.hidden = show;
                newSeason.textContent = show ? 'Back to management' : 'New season';
                newSeason.setAttribute('aria-expanded', String(show));
                if (show) publishIn.focus();
            }
            managementToolbar.append(newSeason);
            showPublication(!!options.publishCsa);
            producerSelect.addEventListener('change', () => showPublication(false));
            manage.className = 'exchange-section';
            manage.append(element('h3', 'Publish a farm share from a saved plan'), publication); const savedSizes = exchangeDrafts.get(sizeDraftKey); if (savedSizes?.length) savedSizes.forEach(addSize); else addSize(); // CHANGE
            publication.append(exchangeField('Publish season in', publishIn), exchangeField('Producer garden', garden), exchangeField('Saved plan year', year), button('Preview saved CSA plan', () => view.run(async () => {
                if (garden.value === '') throw new Error('Choose an owned garden.');
                const guide = quickstart(options), learning = guide?.captureTask?.('inspect:source', publication);
                const selectedGarden = garden.value, selectedYear = year.value;
                const result = await root.trellisInventories.csaPreview({ garden: gardenRef(gardens[Number(selectedGarden)]), year: Number(selectedYear) });
                if (garden.value !== selectedGarden || year.value !== selectedYear || !publication.isConnected) return;
                forecast = result;
                fields.location.field.hidden = !!forecast.farm;
                fields.area.node.readOnly = !!forecast.farm;
                if (forecast.farm) {
                    fields.area.node.value = forecast.farm.area;
                    fields.location.node.value = '';
                }
                fields.capacity.node.value = String(forecast.capacity); preview.textContent = forecast.pickups.length + ' pickups · ' + forecast.pickups.map(row => row.plannedDate).join(', ');
                if (forecast.farm) preview.append(' · From Exchange settings · ' + [forecast.farm.pickup?'Pickup':'',forecast.farm.delivery?'Delivery '+root.TrellisFulfillmentCore.format(forecast.farm.fee,forecast.farm.currency)+' per date':''].filter(Boolean).join(' or ') + ' on these dates.');
                guide?.completeTask?.(learning);
            }), "open"), preview, ...Object.values(fields).map(value => value.field), sizes, button('Add share size', addSize, "add"), exchangeField('I confirm the original currency and per-pickup prices', confirmation), button('Publish CSA season', () => publication.requestSubmit(), "add", "Publish this CSA season using the reviewed saved plan and share sizes.")); // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
            root.TrellisQuickstartCatalog?.bindControls({ 'csa-source': preview.previousElementSibling });
            const formKey = draftKey(identityId, 'csa-form', 'publication');
            let hasDraft = exchangeDrafts.has(formKey);
            const markDraft = () => { hasDraft = true; };
            publication.addEventListener('input', markDraft);
            publication.addEventListener('change', markDraft);
            retainForm(publication, 'publication', () => hasDraft, garden);
            root.TrellisGardenPicker?.enhance(garden, { label: 'Producer garden', gardens, communities: communities.communities });
            updatePrices();
            const refreshCurrency = () => {
                if (hasDraft) return;
                fields.currency.node.value = initialStatus.currency || '';
                updatePrices();
            };
            root.addEventListener('trellisCurrencyChanged', refreshCurrency);
            view.onClose(() => root.removeEventListener('trellisCurrencyChanged', refreshCurrency));
            root.TrellisQuickstartCatalog?.bindControls({ 'csa-submit': [preview, publication.lastElementChild] }); // NEW: semantic guide targets retain native behavior.
            view.onClose(rememberSizes); // NEW
            publication.addEventListener('submit', event => { event.preventDefault(); void view.run(() => { if (!publishIn.value) throw Error('Choose the community for your season.'); return action('csa.publish', null, { ...publicationData(), id: publication.dataset.seasonId ||= root.crypto.randomUUID() }, async () => { delete publication.dataset.seasonId; exchangeDrafts.delete(formKey); hasDraft = false; confirmation.checked = false; refreshCurrency(); forecast = null; preview.replaceChildren(); showPublication(false); await load(); }, publishIn.value); }); });
        }
        let activityReview;
        async function openSeason(seasonId, row, targetAction = {}) {
            const result = row?.season ? row : await service.csaRead({ seasonId }); if (disposed) return; // CHANGE
            if (!result.season) throw new Error('Waiting for the season to load.'); // CHANGE: plain-language UI.
            const season = result.season, existing = cards.get(seasonId);
            // Subscriber views omit the producer's private revision. Preserve open drafts
            // only while the member's own terms, collections and calendar are unchanged.
            const revision = JSON.stringify([result.owner, result.needsPublisher, result.publicationPending,
                season.revision ?? [season.offerRevision, season.state, season.enrollments, season.pickups, season.activityByEnrollment]]);
            if (!result.owner && targetAction.enrollmentId) { selectedSubscription = seasonId; for (const [id, card] of cards) if (!card.owner) card.article.hidden = id !== seasonId; } // NEW
            if (existing && !targetAction.enrollmentId && revision === existing.revision) { existing.article.hidden = false; return; }
            if (existing) { existing.article.remove(); cards.delete(seasonId); } // NEW
            const article = element('article'), heading = element('h3', season.name), status = element('p', season.state + ' · ' + season.currency), body = element('div'), thread = element('ol'), message = element('textarea');
            heading.tabIndex = -1; body.dataset.csaSeason = seasonId; article.className = 'exchange-detail'; article.append(heading, status, body, thread); (result.owner ? producerAgreements : agreements).append(article); cards.set(seasonId, { article, heading, owner: result.owner, revision });
            if (activityReview?.id === seasonId) activityReview.slot.attach(article);
            async function refresh() { if (disposed) return; cards.delete(seasonId); article.remove(); await openSeason(seasonId, undefined, { pickupId: pickup.value, enrollmentId: enrollment.value }); await load(); } // CHANGE
            root.TrellisQuickstartCatalog?.bindSurface(article, result.owner ? 'csa' : 'csa-overview', { objectId: seasonId, projectId: season.garden?.diagramId, pageId: season.garden?.pageId, gardenId: season.garden?.gardenId }); // NEW
            const send = (kind, data) => action(kind, seasonId, data, refresh);
            if (result.owner && root.TrellisProcurement) root.TrellisProcurement.availabilityEditor(article, season, fn => view.run(fn), rows => send('csa.availability', { rows })); // NEW
            status.textContent += ' · ' + (season.timeZone || '') + ' · ' + season.pickups.length + ' pickups'; // CHANGE
            const rows = result.owner ? Object.values(season.enrollments) : season.enrollments;
            const enrollmentChoices = rows.map(row => ({ id: row.id, label: (row.member === identityId ? 'Your enrollment' : row.memberName || row.member) + ' · ' + row.status }));
            let changeMember; const enrollment = select(enrollmentChoices, enrollmentChoices[0]?.id || '', () => {});
            const pickup = select(season.pickups.map(row => ({ id: row.id, label: row.date + (row.cancelled ? ' · cancelled' : '') })), '', () => {});
            const pickupTools = element('section'), subscriberTools = element('section'), settingsTools = element('section'); let ownerNavigation; // NEW
            if (result.owner) { ownerNavigation = exchangeNavigation(body, ['Pickups', 'Subscribers', 'Season settings'], 'Producer season views'); ownerNavigation.panels.get('Pickups').panel.append(pickupTools); ownerNavigation.panels.get('Subscribers').panel.append(subscriberTools); ownerNavigation.panels.get('Season settings').panel.append(settingsTools); } else body.append(pickupTools); // NEW
            if (result.owner && enhanced) root.TrellisCsaMatching.producer(settingsTools, season, view, send, button);
            pickupTools.append(exchangeField('Enrollment', enrollment), exchangeField('Pickup', pickup)); // CHANGE
            root.TrellisQuickstartCatalog?.bindControls({ 'csa-manage-pickups': [enrollment, pickup, pickupTools], 'csa-enrollment': subscriberTools, 'csa-revisions': settingsTools }); // NEW: semantic guide targets retain native behavior.
            if (result.owner) { // NEW
                const allocation = element('p'); allocation.style.whiteSpace = 'pre-line'; // NEW
                const showAllocation = () => { const items = season.allocations?.[pickup.value]; allocation.textContent = items ? items.map(item => item.cropKey + ' · ' + item.rows.map(row => row.id + ': ' + row.allocated + ' ' + item.unit).join(', ')).join('\n') || 'This pickup has no recipe components.' : 'This pickup has no applied allocation. Preview and apply allocations before confirming collection.'; }; // NEW
                pickup.addEventListener('change', showAllocation); showAllocation(); pickupTools.append(element('h4', 'Applied allocations'), allocation); // CHANGE
            } // NEW
            for (const row of rows) {
                const item = element('p', (row.member === identityId ? 'Your enrollment' : row.memberName || row.member) + ' · ' + row.status + ' · ' + row.quote.total + ' ' + row.quote.currency + ' original quote' + (row.quote.fulfillment ? ' · '+root.TrellisFulfillmentCore.describe(row.quote.fulfillment):''));
                if (result.owner && row.status === 'requested') item.append(actionButton('Accept CSA request', 'csa.decide', () => view.run(() => send('csa.decide', { enrollmentId: row.id, accept: true })), row.id, undefined, "Accept this enrollment request for the selected CSA season."), button('Decline CSA request', () => view.run(() => send('csa.decide', { enrollmentId: row.id, accept: false })), "danger", "Decline this CSA enrollment request.")); // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                if (!result.owner && row.status === 'requested') item.append(button('Withdraw CSA request', () => view.run(() => send('csa.request.withdraw', { enrollmentId: row.id })), "danger", "Withdraw this CSA enrollment request.")); // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                for (const [id, collection] of Object.entries(row.collections || {})) item.append(element('span',  ' · ' + (season.pickups.find(date => date.id === id)?.date || 'Pickup') + ' ' + collection.status));
                if (result.owner && row.status === 'accepted' && activeExchange?.showContributions) {
                    item.append(' ', button('Confirm payment received', () => activeExchange.showContributions({ type: 'csa', seasonId, enrollmentId: row.id }), 'open'));
                }
                (result.owner ? subscriberTools : body).append(item); // CHANGE
            }
            if (!result.owner) body.append(actionButton('Report collection', 'csa.collect', () => view.run(() => send('csa.collect', { enrollmentId: enrollment.value, pickupId: pickup.value })), undefined, undefined, "Report collection for this enrollment’s selected pickup.")); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            if (result.owner) {
                if (result.needsPublisher) settingsTools.append(element('p', 'The former publisher no longer manages this project. Unpublish this offer or republish it under your name.'));
                else if (result.publicationPending) settingsTools.append(element('p', 'Saved in the project. The community directory has yet to confirm this update.'));
                if (season.visible) settingsTools.append(button('Unpublish season', () => view.run(() => send('csa.withdraw', {})), 'danger', 'Hide this CSA season’s enrollment offer.'));
                if (!season.visible || result.needsPublisher) settingsTools.append(button('Republish season', () => view.run(() => {
                    if (result.projectOwned && (season.owner !== identityId || season.operator && season.operator !== identityId) &&
                        !root.confirm('Publish this offer under your name? You will be the community contact for the offer. Existing sales and commitments keep their original attribution.')) return;
                    return send('csa.republish', {});
                }), 'add', 'Republish this CSA season’s enrollment offer.')); // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                const preview = element('p'); let digest;
                pickupTools.append(actionButton('Preview future allocations', 'csa.apply', () => view.run(async () => { const result = await service.csaRead({ seasonId, method: 'preview' }); digest = result.previewDigest; preview.style.whiteSpace = 'pre-line'; preview.textContent = (result.previewRows || []).map(row => row.date + ' · ' + row.crop + ' · expected ' + row.available.toFixed(2) + ' ' + row.unit + ' · committed ' + row.required.toFixed(2) + ' ' + row.unit + (row.shortage ? ' · shortage ' + row.shortage.toFixed(2) + ' ' + row.unit : '')).join('\n') || 'No future unfrozen allocations to apply.'; }), undefined, 'open'), preview, button('Apply previewed allocations', () => view.run(async () => { if (!digest) throw new Error('Preview the current forecast first.'); await send('csa.apply', { previewDigest: digest }); }), "add", "Apply the reviewed future CSA pickup allocations.")); // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                pickupTools.append(actionButton('Confirm collection', 'csa.collect', () => view.run(() => send('csa.collect', { enrollmentId: enrollment.value, pickupId: pickup.value, confirm: true })), undefined, undefined, "Confirm collection for this enrollment’s selected pickup."), button('Record missed pickup', () => view.run(() => send('csa.missed', { enrollmentId: enrollment.value, pickupId: pickup.value })), "add", "Record this enrollment’s selected pickup as missed.")); // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                actionForm(pickupTools, 'Correct collection record', [['status', 'Corrected status (confirmed or missed)', 'confirmed'], ['reason', 'Correction reason', '']], data => send('csa.collection.correct', { ...data, enrollmentId: enrollment.value, pickupId: pickup.value }), undefined, "Correct the selected enrollment’s collection record using the entered status and reason."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                const increaseSize = select(season.sizes.map(size => ({ id: size.id, label: size.name + ' · ' + size.price + ' ' + season.currency + ' per pickup' })), season.sizes[0]?.id, () => {});
                changeMember = select(enrollmentChoices, enrollment.value, value => { enrollment.value = value; enrollment.dispatchEvent(new Event('change')); });
                const startChoices = season.pickups.filter(row => !row.cancelled && row.window?.opensAt > Date.now()).map(row => ({ id: row.id, label: pickupDate(row.date) }));
                const increaseStart = select(startChoices, startChoices[0]?.id || '', () => {});
                subscriberTools.append(element('h4', 'Increase a subscription'), exchangeField('Enrollment for changes', changeMember), exchangeField('Starting pickup', increaseStart), exchangeField('New share size', increaseSize));
                actionForm(subscriberTools, 'Increase future enrollment', [['count', 'Whole share count', 1, 'number']], data => { if (!increaseStart.value || !changeMember.value) throw Error('Choose a subscriber and a future pickup.'); return send('csa.increase', { ...data, sizeId: increaseSize.value, enrollmentId: changeMember.value, pickupId: increaseStart.value }); }, undefined, "Increase this enrollment’s future share count starting with the selected pickup."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                actionForm(settingsTools, 'Change capacity', [['capacity', 'Base-share capacity', season.capacity, 'number']], data => send('csa.capacity', data), undefined, "Change the selected CSA season’s base-share capacity."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                actionForm(pickupTools, 'Change future pickup', [['date', 'New local pickup date', '', 'date'], ['startTime', 'Window starts', '', 'time'], ['endTime', 'Window ends', '', 'time'], ...(season.fulfillment?[]:[['location', 'Private address', '']]), ['announcement', 'Announcement for accepted subscribers', '']], data => send('csa.pickup.change', { ...data, pickupId: pickup.value, cancelled: false }), undefined, "Change the selected future pickup and announce the update to accepted subscribers."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                actionForm(pickupTools, 'Cancel future pickup', [['announcement', 'Cancellation announcement', '']], data => send('csa.pickup.change', { ...data, pickupId: pickup.value, cancelled: true }), 'danger', "Cancel the selected future pickup and send its cancellation announcement."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                actionForm(subscriberTools, 'Message accepted subscribers', [['text', 'Private bulk message', '']], data => send('csa.bulk', data), undefined, "Send this private bulk message to accepted subscribers of this season."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                actionForm(settingsTools, 'Close season', [['reason', 'Closure reason', ''], ['announcement', 'Closure announcement', '']], data => send('csa.end', data), 'danger', "Close this CSA season using the entered reason and announcement."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                if (!season.visible && !season.acceptedEver && season.state === 'active') {
                    settingsTools.append(button('Prepare season correction', () => view.run(async () => { // CHANGE
                        const result = await service.csaRead({ seasonId, method: 'plan' }), plan = structuredClone(result.plan), section = element('section'); // NEW
                        if (!plan) throw new Error('The saved plan is still arriving.'); // NEW
                        const start = labeled('Corrected season starts', plan.csa.start, 'date'), end = labeled('Corrected season ends', plan.csa.end, 'date'); // NEW
                        const recurrence = plan.csa.recurrence || { frequency: 'weekly', weekday: plan.weekStartDow || 1 }; // NEW
                        const frequency = select([{ id: 'weekly', label: 'Weekly' }, { id: 'biweekly', label: 'Every two weeks' }, { id: 'monthly', label: 'Monthly' }], recurrence.frequency, () => {}); // NEW
                        const weekday = select(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((label, id) => ({ id: String(id), label })), String(recurrence.weekday), () => {}); // NEW
                        const ordinal = select([{ id: '1', label: 'First' }, { id: '2', label: 'Second' }, { id: '3', label: 'Third' }, { id: '4', label: 'Fourth' }, { id: 'last', label: 'Last' }], String(recurrence.ordinal || 1), () => {}); // NEW
                        section.append(start.field, end.field, exchangeField('Corrected frequency', frequency), exchangeField('Corrected weekday', weekday), exchangeField('Monthly occurrence', ordinal)); // NEW
                        const recipe = []; // NEW
                        function component(entry = {}) { // NEW
                            const crop = select(plan.crops.map(row => ({ id: row.id, label: row.name || row.id })), entry.cropId || plan.crops[0]?.id, () => {}), quantity = labeled('Quantity per base share', entry.qty || 1, 'number'), unit = labeled('Saved crop package unit', entry.unit || 'kg'); // NEW
                            const line = element('div'), row = { crop, quantity: quantity.node, unit: unit.node }; recipe.push(row); // NEW
                            line.append(exchangeField('Recipe crop', crop), quantity.field, unit.field, button('Remove recipe component', () => { recipe.splice(recipe.indexOf(row), 1); line.remove(); }, "danger", "Remove this component from the correction recipe draft.")); section.append(line); // NEW // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                        } // NEW
                        plan.csa.components.forEach(component); section.append(button('Add recipe component', () => component(), "add")); // NEW // CHANGE: shared button contract.
                        section.append(button('Accept corrected plan and season', () => view.run(() => { // NEW
                            plan.csa = { ...plan.csa, start: start.node.value, end: end.node.value, recurrence: { frequency: frequency.value, weekday: Number(weekday.value), ...(frequency.value === 'monthly' ? { ordinal: ordinal.value === 'last' ? 'last' : Number(ordinal.value) } : {}) }, components: recipe.map(row => ({ cropId: row.crop.value, qty: Number(row.quantity.value), unit: row.unit.value })) }; // NEW
                            return send('csa.correct', { plan, name: season.name, area: season.area, capacity: season.capacity, currency: season.currency, timeZone: season.timeZone, sizes: season.sizes, location: season.pickups[0].location, startTime: season.pickups[0].start, endTime: season.pickups[0].end }); // NEW
                        }), "add", "Accept the corrected plan and update this season using the reviewed correction.")); settingsTools.append(section); start.node.focus(); // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                    }), "open")); // CHANGE: shared button contract.
                }
            }
            let next, conversation, threadGeneration = 0;
            const recipient = element('strong'), sendMessage = button('Send CSA message', () => {
                const target = conversation, original = message.value, key = messageKey(target);
                if (!target || !original.trim()) return;
                void view.run(async () => {
                    if (disposed || !article.isConnected || target !== conversation || target !== enrollment.value) return;
                    const result = await action('csa.message', seasonId, { enrollmentId: target, text: original });
                    if (disposed || result?.state !== 'accepted') return;
                    if (exchangeDrafts.get(key) === original) exchangeDrafts.delete(key);
                    if (target !== conversation || !article.isConnected) return;
                    if (message.value === original) message.value = '';
                    await readThread();
                });
            }, 'add');
            function messageKey(id) { return draftKey(identityId, 'csa-message', seasonId, id); }
            function changeConversation() {
                const member = rows.find(row => row.id === enrollment.value);
                if (changeMember) changeMember.value = enrollment.value;
                conversation = member?.id;
                threadGeneration++;
                thread.replaceChildren(); next = undefined; olderMessages.hidden = true;
                message.value = conversation ? exchangeDrafts.get(messageKey(conversation)) || '' : '';
                recipient.textContent = member ? 'Private conversation with ' + (result.owner ? member.memberName || member.member : season.name) : 'Select a subscriber to message';
                message.disabled = sendMessage.disabled = !member;
            }
            async function readThread(older = false) {
                if (!conversation || conversation !== enrollment.value) return;
                const generation = ++threadGeneration;
                const page = await service.csaRead({ seasonId, method: 'thread', ...(result.owner ? { enrollmentId: enrollment.value } : {}), ...(older ? { before: next } : {}) }); // CHANGE
                if (disposed || !article.isConnected || generation !== threadGeneration) return;
                if (!page.page) throw new Error('The thread page is still arriving.'); // CHANGE
                if (!older) thread.replaceChildren();
                thread.append(...page.page.entries.filter(Boolean).map(entry => element('li', (entry.actor === identityId ? 'You' : entry.actorName || 'CSA participant') + ' · ' + entry.text))); // CHANGE
                next = page.page.next; olderMessages.hidden = !next;
            }
            const olderMessages = button('Older CSA messages', () => view.run(() => readThread(true)), "open"); olderMessages.hidden = true; // CHANGE: shared button contract.
            message.rows = 3; message.maxLength = 10000;
            message.addEventListener('input', () => { if (conversation && !disposed && article.isConnected) exchangeDrafts.set(messageKey(conversation), message.value); });
            enrollment.addEventListener('change', changeConversation);
            body.append(recipient, button('Read private messages', () => view.run(() => readThread()), 'open'), olderMessages, thread, exchangeField('Private CSA message', message), sendMessage);
            if (result.owner && season.state === 'ended') { // NEW
                const settlement = new Set(['Confirm collection', 'Record missed pickup', 'Correct collection record', 'Message accepted subscribers', 'Read private messages', 'Older CSA messages', 'Send CSA message']); // NEW
                for (const control of body.querySelectorAll('button')) if (control.getAttribute('role') !== 'tab' && !settlement.has(control.textContent)) { control.disabled = true; if (control.title) control.title = 'This season is closed; only settlement actions remain available.'; } // NEW // CHANGE: P2 tooltip scope and prerequisites.
            } // NEW
            if (targetAction.enrollmentId) enrollment.value = targetAction.enrollmentId; // NEW
            if (targetAction.pickupId) pickup.value = targetAction.pickupId;
            else if (!result.owner) pickup.value = season.pickups.find(date => !date.cancelled && date.window?.closesAt >= Date.now())?.id || season.pickups.at(-1)?.id || ''; // NEW
            if (result.owner) { // NEW: daily collection work reuses the same single-enrollment commands as the existing controls.
                const selectionKey = draftKey(identityId, 'csa-pickup', seasonId), saved = exchangeDrafts.get(selectionKey), layout = element('div'), dates = element('div'), detail = element('section'), advanced = element('details'), advancedTitle = element('summary', 'Pickup controls and adjustments'), tableHost = element('div'); // NEW
                layout.className = 'exchange-pickup-layout'; dates.className = 'exchange-pickup-list exchange-list'; detail.className = 'exchange-section'; tableHost.className = 'exchange-table-scroll'; // NEW
                if (!targetAction.pickupId) pickup.value = saved?.pickupId || season.pickups.find(row => !row.cancelled && row.window?.closesAt >= Date.now())?.id || season.pickups.at(-1)?.id || ''; // NEW
                if (!targetAction.enrollmentId && saved?.enrollmentId) enrollment.value = saved.enrollmentId; // NEW
                advanced.append(advancedTitle, ...pickupTools.children); detail.append(tableHost, advanced); layout.append(dates, detail); pickupTools.append(layout); // NEW
                function renderPickup() { // NEW
                    const selected = season.pickups.find(row => row.id === pickup.value); exchangeDrafts.set(selectionKey, { pickupId: pickup.value, enrollmentId: enrollment.value }); dates.replaceChildren(element('h4', 'Pickups')); tableHost.replaceChildren(); // NEW
                    for (const row of season.pickups) { const choose = button(pickupDate(row.date) + (row.cancelled ? ' · Cancelled' : row.frozen ? ' · Frozen' : ''), () => { pickup.value = row.id; pickup.dispatchEvent(new Event('change')); }, 'open'); choose.dataset.pickupDate = row.date; choose.setAttribute('aria-pressed', String(row.id === pickup.value)); dates.append(choose); } // NEW // CHANGE: shared button contract.
                    if (!selected) { tableHost.append(element('p', 'This season has no scheduled pickups.')); return; } // NEW
                    tableHost.append(element('h4', pickupDate(selected.date) + (selected.cancelled ? ' · Cancelled' : '')), element('p', [selected.start, selected.end].filter(Boolean).join('–') + ' · ' + (selected.location || 'Pickup location unavailable')), element('h4', 'Applied allocations')); // NEW
                    const allocations = season.allocations?.[selected.id];
                    if (!allocations?.length) tableHost.append(element('p', allocations ? 'No recipe components.' : 'Preview and apply allocations before confirming collection.'));
                    for (const item of allocations || []) {
                        const total = item.rows.reduce((sum, row) => sum + row.allocated, 0);
                        const line = element('p', item.cropKey + ' · ' + total + ' ' + item.unit);
                        cropThumbnail(line, item.cropKey); tableHost.append(line);
                    }
                    if (selected.frozen) tableHost.append(element('p', 'Allocations are frozen. Collection corrections retain history.')); // NEW
                    const table = element('table'), head = element('tr'); table.className = 'exchange-workspace-table'; ['Subscriber', 'Share', 'Collection', 'Action'].forEach(label => head.append(element('th', label))); table.append(head); // NEW
                    const eligible = rows.filter(row => row.status === 'accepted' && (!row.quote?.pickupIds || row.quote.pickupIds.includes(selected.id))); // NEW
                    for (const row of eligible) { // NEW
                        const tr = element('tr'), actionCell = element('td'), collection = row.collections?.[selected.id], final = ['confirmed', 'missed'].includes(collection?.status); // NEW
                        tr.append(element('td', row.memberName || row.member), element('td', shareLabel(season, row, selected)), element('td', collection?.status || 'Not reported'), actionCell); // NEW
                        if (!final && !selected.cancelled) { const confirm = button('Confirm pickup', () => view.run(() => send('csa.collect', { enrollmentId: row.id, pickupId: selected.id, confirm: true })), "add"); confirm.disabled = !(selected.window?.opensAt <= Date.now()) || !allocations; if (confirm.disabled) confirm.title = !allocations ? 'Apply the allocations first.' : 'Confirmation opens at pickup time.'; confirm.classList.add('exchange-primary'); actionCell.append(confirm); } // NEW // CHANGE: shared button contract.
                        actionCell.append(button('Review', () => { enrollment.value = row.id; enrollment.dispatchEvent(new Event('change')); advanced.open = true; enrollment.focus(); }, "open")); table.append(tr); // NEW // CHANGE: shared button contract.
                    } tableHost.append(element('h4', eligible.filter(row => row.collections?.[selected.id]?.status === 'confirmed').length + ' of ' + eligible.length + ' collected'), table); if (!eligible.length) tableHost.append(element('p', 'No accepted subscribers are enrolled for this pickup.')); // NEW
                } // NEW
                pickup.addEventListener('change', renderPickup); enrollment.addEventListener('change', () => exchangeDrafts.set(selectionKey, { pickupId: pickup.value, enrollmentId: enrollment.value })); renderPickup(); // NEW
                if (targetAction.action === 'csa.decide') ownerNavigation.activate('Subscribers'); else if (targetAction.action) { ownerNavigation.activate('Pickups'); advanced.open = true; } // NEW
            } // NEW
            changeConversation();
            const selected = rows.find(row => row.id === enrollment.value), progress = season.activityByEnrollment?.[selected?.id]?.[identityId]; // NEW
            if (selected && progress && (!result.owner || targetAction.enrollmentId) && (progress.count > progress.read || (progress.reminderVersion || 0) > (progress.clearedVersion || 0))) void action('csa.read', seasonId, { enrollmentId: selected.id, through: progress.count, reminderVersion: progress.reminderVersion || 0 }).catch(error => { if (!disposed) feedback.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; }); // NEW // CHANGE: plain-language UI.
            const target = [...body.querySelectorAll('[data-csa-action]')].find(control => control.dataset.csaAction === targetAction.action && (!control.dataset.csaEnrollment || control.dataset.csaEnrollment === enrollment.value)); // NEW
            if (targetAction.enrollmentId || targetAction.action) (target || heading).focus();
        }
        let backgroundRefresh = false;
        async function load(passive = false) {
            const token = ++loadGeneration, communityId = currentCommunity;
            let result, subscriptionsReady;
            if (matching) {
                const quiet = passive === true && matching.ready();
                if (!quiet) matching.clear();
                try {
                    result = await service.csaMatches({ ...matching.query(), communityId, expectedIdentityId: identityId }, directory => {
                        if (disposed || token !== loadGeneration || directory.identityId !== identityId || quiet) return;
                        matching.directory(directory);
                        subscriptionsReady = renderSubscriptions(directory, token).catch(error => {
                            if (!disposed && token === loadGeneration) feedback.textContent = error.message;
                        });
                    });
                    if (disposed || token !== loadGeneration || result.identityId !== identityId) return;
                } catch (error) {
                    if (disposed || token !== loadGeneration) return;
                    if (subscriptionsReady) {
                        matching.failure('Recommendations unavailable. ' + error.message);
                        return subscriptionsReady;
                    }
                    result = await service.csaList({ communityId, allCommunities: true });
                    if (disposed || token !== loadGeneration) return;
                    result = { ...result, base: null, reason: 'Recommendations unavailable. ' + error.message,
                        currency: initialStatus.currency, ranking: { ordered: [] } };
                }
                if (!quiet || !matching.unchanged(result)) {
                    if (quiet) matching.clear();
                    matching.render(result, async (offer, quote) => {
                        if (disposed || communityId !== currentCommunity) return;
                        const data = { id: root.crypto.randomUUID(), offerRevision: offer.offerRevision, sizeId: quote.sizeId,
                            count: quote.count, pickupId: quote.pickupId, reviewedPickupIds: quote.pickupIds, ...(quote.fulfillment ? {fulfillment:quote.fulfillment}:{}) };
                        await action('csa.request', offer.id, data, async () => {
                            await load();
                            navigation.activate('My subscriptions', true);
                            feedback.textContent = 'Request sent. The grower will review it.';
                        }, offer.communityId);
                    });
                }
            } else {
                result = await service.csaList();
                if (disposed || token !== loadGeneration) return;
                await legacyDiscovery(token, communityId);
            }
            if (disposed || token !== loadGeneration) return;
            await (subscriptionsReady || renderSubscriptions(result, token));
        }
        async function legacyDiscovery(token, communityId) {
            let publicOffers = []; if (communityId) { try { const scoped = await service.csaList({ communityId }); publicOffers = scoped.offers || []; } catch (error) { if (!disposed && token === loadGeneration) feedback.textContent = 'Season discovery is temporarily unavailable. ' + error.message; } } if (disposed || token !== loadGeneration) return; // NEW
            const offerList = element('div'), offerDetails = element('section'); offers.className = 'exchange-split'; offerList.className = 'exchange-list'; offerDetails.className = 'exchange-detail'; offers.replaceChildren(offerList, offerDetails); offerList.append(element('h3', 'Published CSA seasons')); // CHANGE
            if (!publicOffers.length) offerList.append(element('p', communityId ? 'No published seasons are currently available.' : 'Choose a community to discover CSA seasons.')); // NEW
            householdNeeds = []; // NEW
            if (matchNeeds.checked && root.trellisInventories?.procurementRead && needsGarden.value) { // NEW
                const [diagramId, pageId, gardenId] = JSON.parse(needsGarden.value); // NEW
                try { householdNeeds = (await root.trellisInventories.procurementRead({ garden: { diagramId, pageId, gardenId }, year: Number(needsYear.value) })).needs || []; } // NEW
                catch (error) { if (!disposed && token === loadGeneration) feedback.textContent = 'Household matching unavailable: ' + error.message; } // NEW
                if (disposed || token !== loadGeneration) return; // NEW
            } // NEW
            if (root.TrellisProcurementCore) publicOffers.sort((a, b) => root.TrellisProcurementCore.matchSeason(b.cropAvailability, householdNeeds).score - root.TrellisProcurementCore.matchSeason(a.cropAvailability, householdNeeds).score || a.name.localeCompare(b.name)); // NEW
            for (const offer of publicOffers) { // CHANGE
                const article = element('article'), size = select(offer.sizes.map(row => ({ id: row.id, label: row.name + ' · ' + row.price + ' ' + offer.currency + ' per pickup' })), offer.sizes[0]?.id || '', () => {}), count = input(1, () => {}, 'number'), pickup = select(offer.pickupDates.map(row => ({ id: row.id, label: row.date })), offer.pickupDates[0]?.id || '', () => {}); // CHANGE: the initial quote starts at the first available pickup.
                count.min = '1'; count.step = '1'; // CHANGE
                let availability; if (root.TrellisProcurement) { availability = element('section'); root.TrellisProcurement.renderAvailability(availability, offer.cropAvailability, offer.pickupDates, householdNeeds); } // NEW
                const method=offer.fulfillment && select(['pickup','delivery'].filter(k=>offer.fulfillment[k]).map(id=>({id,label:root.TrellisFulfillmentCore.methods[id]})),offer.fulfillment.pickup?'pickup':'delivery',()=>{});
                let reviewed;
                const total = element('p'); const updateTotal = () => {
                    if(method) {
                        reviewed=root.TrellisCsaMatchingCore.quote(offer,size.value,Number(count.value),pickup.value,method.value);
                        total.textContent=reviewed ? root.TrellisFulfillmentCore.describe(reviewed.fulfillment) : 'Check delivery minimum and remaining capacity.';
                        return;
                    }
                    const start = offer.pickupDates.findIndex(row => row.id === pickup.value), price = offer.sizes.find(row => row.id === size.value)?.price || 0, remaining = start < 0 ? 0 : offer.pickupDates.length - start; total.textContent = 'Enrollment total · ' + (price * Number(count.value) * remaining).toFixed(priceDigits(offer.currency)) + ' ' + offer.currency + ' for ' + remaining + ' pickups.'; }; // NEW
                if(method)method.addEventListener('change',updateTotal);
                size.addEventListener('change', updateTotal); count.addEventListener('input', updateTotal); pickup.addEventListener('change', updateTotal); updateTotal(); // NEW
                const request = button('Request CSA enrollment', () => view.run(async () => { if (token !== loadGeneration || currentCommunity !== communityId || !article.isConnected) return; if (!Number.isSafeInteger(Number(count.value)) || Number(count.value) < 1 || !pickup.value) throw new Error('Choose a positive whole share count and an available first pickup.'); return action('csa.request', offer.id, { id: root.crypto.randomUUID(), offerRevision: offer.offerRevision, sizeId: size.value, count: Number(count.value), pickupId: pickup.value, ...(reviewed ? {fulfillment:reviewed.fulfillment,reviewedPickupIds:reviewed.pickupIds}:{}) }, async () => { await load(); navigation.activate('My subscriptions', true); feedback.textContent = 'Request sent. The grower will review it.'; }, communityId); }), "add"); request.disabled = !offer.pickupDates.length; article.append(element('h4', offer.name), element('p', offer.area || ''), exchangeField('Share size', size), exchangeField('Whole share count', count), exchangeField('First pickup', pickup), ...(method?[exchangeField('Receive by',method)]:[]), total, element('p', 'The grower must approve your request. Arrange payment directly with them.'), request); if (!offer.pickupDates.length) article.append(element('p', 'This season has no remaining pickups available for enrollment.')); // CHANGE // CHANGE: shared button contract.
                if (availability) article.append(availability); article.hidden = true; article.className = 'exchange-section'; const back = button('Back to seasons', () => { offers.classList.remove('exchange-show-detail'); offerList.querySelector('button')?.focus(); }, "open"); back.classList.add('exchange-mobile-back'); article.prepend(back); offerDetails.append(article); const open = button(offer.name + ' · ' + (offer.area || 'Area unspecified') + ' · ' + offer.sizes.map(size => size.name + ': ' + size.price + ' ' + offer.currency + '/pickup').join(', '), () => { offers.classList.add('exchange-show-detail'); for (const child of offerDetails.children) child.hidden = child !== article; offerList.querySelectorAll('button').forEach(control => control.setAttribute('aria-pressed', String(control === open))); article.querySelector('h4')?.setAttribute('tabindex', '-1'); article.querySelector('h4')?.focus(); }, 'open'); open.classList.add('exchange-row'); offerList.append(open); if (offerDetails.children.length === 1) article.hidden = false; // CHANGE // CHANGE: shared button contract.
            }
        }
        async function renderSubscriptions(result, token) {
            if (disposed || token !== loadGeneration) return;
            const authorized = new Set(result.enrollments.filter(row => row.owner).map(row => row.seasonId));
            for (const [id, card] of cards) if (card.owner && !authorized.has(id)) {
                card.article.remove();
                cards.delete(id);
            }
            for (const row of result.enrollments) { if (disposed || token !== loadGeneration) return; await openSeason(row.seasonId, row); } // CHANGE: explicit refresh also updates accepted season revisions.
            if (disposed || token !== loadGeneration) return; // NEW
            const owned = result.enrollments.filter(row => row.owner), personal = result.enrollments.filter(row => !row.owner), oldSelection = producerSelect.value; producerSelect.replaceChildren(...owned.map(row => { const option = element('option', row.season.name); option.value = row.seasonId; return option; })); producerSelect.value = owned.some(row => row.seasonId === oldSelection) ? oldSelection : owned[0]?.seasonId || ''; for (const [id, card] of cards) if (card.owner) card.article.hidden = id !== producerSelect.value; // NEW
            for (const record of personal) { const card = cards.get(record.seasonId); if (card) card.article.hidden = record.seasonId !== selectedSubscription && !Object.values(record.season.enrollments).some(row => row.status === 'requested'); } // NEW
            calendarRows = personal.flatMap(record => Object.values(record.season.enrollments).filter(row => row.status === 'accepted').flatMap(enrollment => record.season.pickups.filter(pickup => !enrollment.quote?.pickupIds || enrollment.quote.pickupIds.includes(pickup.id)).map(pickup => ({ record, season: record.season, enrollment, pickup })))); renderCalendar(); // NEW
            subscriptionList.replaceChildren(element('h4', 'Your farm shares'));
            subscriptionList.hidden = personal.length === 0;
            for (const record of personal) {
                const { season } = record;
                for (const entry of Object.values(season.enrollments)) {
                    const line = element('div'), label = element('div');
                    line.className = 'exchange-home-line';
                    label.append(element('strong', season.name), element('p', entry.status === 'requested' ? 'Awaiting approval' : entry.status));
                    line.append(icon('farm'), label, button('View subscription', () => view.run(() =>
                        openSeason(season.id, record, { enrollmentId: entry.id })), 'open'));
                    subscriptionList.append(line);
                }
            }
            const requested = personal.flatMap(row => Object.values(row.season.enrollments)).filter(row => row.status === 'requested').length; pendingEnrollments.textContent = requested ? requested + (requested === 1 ? ' request awaits' : ' requests await') + ' grower approval.' : ''; pendingEnrollments.hidden = !requested; // NEW
            producerQueue.replaceChildren(); const requests = owned.flatMap(record => Object.values(record.season.enrollments).filter(row => row.status === 'requested').map(enrollment => ({ record, enrollment }))); if (requests.length) { const review = button(requests.length + (requests.length === 1 ? ' request needs review' : ' requests need review'), () => view.run(async () => { const { record, enrollment } = requests[0]; producerSelect.value = record.seasonId; producerSelect.dispatchEvent(new Event('change')); await openSeason(record.seasonId, record, { enrollmentId: enrollment.id, action: 'csa.decide' }); }), 'open'); review.classList.add('exchange-inline-notice'); producerQueue.append(review); } // NEW // CHANGE: shared button contract.
            if (!owned.length) producerQueue.append(element('p', gardens.length ? 'Choose New season to publish a saved plan.' : 'Choose a garden you manage with a saved plan to publish.')); // NEW
            if (!started) { navigation.activate(options.matchCsa ? 'Discover seasons' : options.publishCsa && gardens.length ? 'Manage seasons' : personal.length ? 'My subscriptions' : owned.length ? 'Manage seasons' : 'Discover seasons'); started = true; } // CHANGE
            if (result.errors.length) feedback.textContent = 'Some CSA records are temporarily unavailable. Your drafts remain available.';
            await showPending();
        }
        view.onClose(() => { disposed = true; });
        if (matching) {
            let timer;
            const refresh = () => {
                clearTimeout(timer);
                timer = setTimeout(async () => {
                    if (disposed) return;
                    if (backgroundRefresh || matching.loading()) { refresh(); return; }
                    backgroundRefresh = true;
                    try { await load(true); }
                    catch (error) { if (!disposed) feedback.textContent = error.message; }
                    finally { backgroundRefresh = false; }
                }, 800);
            };
            const unsubscribe = service.onStatus?.(refresh);
            root.addEventListener('trellisCurrencyChanged', refresh);
            view.onClose(() => { clearTimeout(timer); unsubscribe?.(); root.removeEventListener('trellisCurrencyChanged', refresh); matching.clear(); });
            void refreshMatches();
        } else await load();
        return { discover: id => {
            started = true;
            navigation.activate('Discover seasons', true);
            if (id) [...offers.querySelectorAll('[data-season]')].find(node => node.dataset.season === id)?.click();
        }, pickup: showPickup, open: async (row, slot) => {
            const id = row.seasonId || row.id, result = await service.csaRead({seasonId:id});
            if (disposed || slot && !slot.active()) return;
            activityReview = slot ? {id, slot} : null;
            navigation.activate(result.owner ? 'Manage seasons' : 'My subscriptions');
            slot?.attach(feedback);
            slot?.attach(pending);
            await openSeason(id, result, row);
            if (slot && !slot.active()) return;
            const card = cards.get(id);
            if (card) slot?.attach(card.article);
            if (card?.owner) {
                producerSelect.value = id;
                producerSelect.dispatchEvent(new Event('change'));
                for (const [otherId, other] of cards) if (other.owner) other.article.hidden = otherId !== id;
            }
        } };
    }

    /** Labels wrap controls so keyboard and screen-reader navigation do not depend on placeholder text. */ // NEW
    function exchangeField(label, control) { const node = element('label'); node.style.cssText = 'display:inline-flex;flex-direction:column;gap:4px;margin:0 12px 12px 0;vertical-align:top;'; node.append(element('span', label), control); return node; } // NEW
    const gardenRef = garden => ({ diagramId: garden.diagramId, pageId: garden.pageId || '', gardenId: garden.gardenId }); // NEW
    const sameRef = (left, right) => JSON.stringify(gardenRef(left)) === JSON.stringify(gardenRef(right)); // NEW

    /** Public discovery and publication retain their mounted form through status changes and recoverable failures. */ // NEW
    async function seedLibrary(view, panel, initialStatus, options, links) {
        const { seedTermsKind, seedTermsLabel, seedOrderPrice } = root.TrellisExchangeCore; // NEW
        const service = root.trellisExchange, identityId = initialStatus.identityId || (await root.trellisIdentity?.getSession?.())?.identityId; // NEW
        let disposed = false, currentStatus = initialStatus, selectedCommunity = '', listings = { offers: [], wants: [], programs: [] }, source = null, choices = [], baseline = '', submitted = null, submittedFormValues = null, checkedOutcome = false, loadGeneration = 0; // CHANGE
        let browseGeneration = 0, ownGeneration = 0, step = 1, draftStarted = false;
        const gardenIndex = (rows, ref) => ref ? rows.findIndex(row => sameRef(row, ref)) : -1;
        const communityName = id => communities.communities?.find(row => row.id === id)?.name || 'Choose a community';
        let requestDraft = null, respondingTo = null, recoverRequest = null; // CHANGE
        const requestTrackingKey = 'trellis-exchange-seed-request-v1:' + identityId; // CHANGE
        const requestTracking = element('div'); let trackedWithdrawal; // CHANGE
        async function withdrawTrackedRequest(tracking) { // CHANGE
            const result = await service.command({ kind: 'trade.request.withdraw', data: { garden: tracking.garden, requestOperationId: tracking.operationId } }); // CHANGE
            if (result.state !== 'accepted') throw new Error('Withdrawal pending. Check status before retrying.'); // CHANGE // CHANGE: plain-language UI.
            return { state: 'rejected', reason: 'Request withdrawn. Its local reservations and wanted capacity were released.' }; // CHANGE
        } // CHANGE
        function updateRequestTracking() { // CHANGE
            requestTracking.replaceChildren(); trackedWithdrawal = null; // CHANGE
            let tracking; try { tracking = JSON.parse(root.localStorage.getItem(requestTrackingKey) || 'null'); } catch (_) { return; } // CHANGE
            if (!tracking) return; // CHANGE
            requestTracking.append(button('Check previously submitted seed request', () => view.run(async () => { // CHANGE
                const outcome = await service.operationStatus(tracking); if (disposed) return; // CHANGE
                if (['delivered', 'rejected', 'conflict', 'unknown'].includes(outcome.state)) { root.localStorage.removeItem(requestTrackingKey); updateRequestTracking(); } // CHANGE
                if (!outcome.withdrawable) { trackedWithdrawal?.remove(); trackedWithdrawal = null; } // CHANGE
                else if (!trackedWithdrawal) { // CHANGE
                    trackedWithdrawal = button('Withdraw pending request', () => view.run(async () => { // CHANGE
                        const result = await withdrawTrackedRequest(tracking); if (disposed) return; // CHANGE
                        root.localStorage.removeItem(requestTrackingKey); updateRequestTracking(); view.status.textContent = result.reason; // CHANGE
                    }), "danger", "Withdraw this pending seed request."); requestTracking.append(trackedWithdrawal); // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                } // CHANGE
                view.status.textContent = root.TrellisUIMessages?.errorMessage(outcome.reason) || outcome.reason || (outcome.state === 'delivered' ? 'The request was delivered. Check My exchanges.' : outcome.state === 'unknown' ? 'No submitted request was found. Prepare a new request from an availability listing.' : 'Request outcome · ' + outcome.state); // CHANGE // CHANGE: plain-language UI.
            }))); // CHANGE
        } // CHANGE
        const mutationControls = new Set(), publicIntentKey = 'trellis-exchange-public-intent-v1:' + identityId; // NEW
        view.onClose(() => { disposed = true; loadGeneration++; }); // NEW
        const heading = element('h3', 'Seed Library'), browsing = element('div'), results = element('div'), details = element('section'), form = element('form'), pending = element('section'); // NEW
        const enhanced = !!(links && root.TrellisSeedMatching && service.seedMatches && initialStatus.workflows?.seedRequests);
        const requests = element('section'), navigation = exchangeNavigation(panel, [...(enhanced ? ['Matches'] : []), 'Browse', 'My listings', 'My agreements'], 'Seed Library views'), browsePanel = navigation.panels.get('Browse').panel, ownPanel = navigation.panels.get('My listings').panel, editor = element('section'), split = element('div'), ownList = element('div'), ownDetail = element('section'); // NEW
        split.className = 'exchange-split'; results.className = 'exchange-list'; details.className = 'exchange-detail'; browsing.className = 'exchange-toolbar'; split.append(results, details); browsePanel.append(browsing, split, requests); // NEW
        const ownSplit = element('div'); ownSplit.className = 'exchange-split'; ownList.className = 'exchange-list'; ownDetail.className = 'exchange-detail'; ownSplit.append(ownList, ownDetail); ownPanel.append(button('Refresh my listings', () => view.run(loadOwnListings)), ownSplit); // NEW
        editor.hidden = true; editor.append(form); panel.append(requestTracking, editor, pending); form.noValidate = false; // NEW
        function showEditor(type) {
            if (type && draftStarted && kind.value !== type) {
                if (values() !== baseline && !root.confirm('Discard the unfinished listing and start a new one?')) return;
                resetListing();
            }
            if (!draftStarted) {
                publishCommunity.value = selectedCommunity; kind.value = type || 'offer'; draftStarted = true;
            }
            navigation.panels.forEach(entry => { entry.panel.hidden = true; entry.tab.setAttribute('aria-selected', 'false'); });
            editor.hidden = false; showStep(step);
        }
        const create = button('Offer seeds', () => showEditor('offer'), 'open'), ask = button('Ask for seeds', () => showEditor('want'), 'open');
        create.classList.add('exchange-primary'); ask.classList.add('exchange-create'); navigation.nav.append(ask, create);
        root.TrellisQuickstartCatalog?.bindControls({ 'exchange-listings': [ownList, create], 'exchange-browse': browsing }); // NEW: semantic guide targets retain native behavior.
        navigation.nav.addEventListener('exchange-view-change', event => { editor.hidden = true; if (event.detail === 'My listings') void view.run(loadOwnListings); }); // CHANGE
        const communities = await service.list(), inventory = await root.trellisInventories.list(), gardens = inventory.gardens.filter(g => g.canTrade !== false); if (disposed) return; // NEW
        const privateDraft = initialStatus.workflows?.privateCoordination ? seedAgreementPanel(view, navigation.panels.get('My agreements').panel, initialStatus, communities.agreements || [], () => { editor.hidden = true; navigation.activate('My agreements'); }) : { dirty: () => false }; // CHANGE
        const community = select([{ id: '', label: 'Choose a community' }, ...(communities.communities || []).map(row => ({ id: row.id, label: row.name }))], '', value => { selectedCommunity = value;
            if (!draftStarted) publishCommunity.value = value;
            void refreshListings().catch(error => { if (!disposed) view.status.textContent = error.message; });
            updateControls(); }); // NEW
        const search = input('', renderListings, 'search'); search.setAttribute('aria-label', 'Search public listings'); search.addEventListener('input', renderListings); // NEW
        browsing.append(exchangeField('Community', community), exchangeField('Search crops, varieties, or areas', search), button('Refresh listings', () => view.run(refreshListings))); // NEW
        const listingType = select([{ id: 'offer', label: 'Available seeds' }, { id: 'want', label: 'Wanted seeds' }], 'offer', () => { details.replaceChildren(); split.classList.remove('exchange-show-detail'); renderListings(); }), termsFilter = select([{ id: '', label: 'All terms' }, { id: 'free', label: 'Free' }, { id: 'sale', label: 'For sale' }, { id: 'barter', label: 'Swap' }], '', renderListings); const methodFilter = select([{id:'',label:'All methods'},...Object.entries(root.TrellisFulfillmentCore?.methods || {}).map(([id,label])=>({id,label}))],'',renderListings);
        browsing.append(exchangeField('Browse listings', listingType), exchangeField('Filter terms', termsFilter));
        if(root.TrellisFulfillmentCore)browsing.append(exchangeField('Receive by',methodFilter)); // CHANGE
        const typeSwitch = element('div'); typeSwitch.className = 'exchange-actions'; listingType.parentElement.hidden = true;
        for (const option of listingType.options) {
            const control = button(option.textContent, () => { listingType.value = option.value; listingType.dispatchEvent(new Event('change')); }, 'open');
            const sync = () => control.setAttribute('aria-pressed', String(listingType.value === option.value));
            listingType.addEventListener('change', sync); sync(); typeSwitch.append(control);
        }
        listingType.addEventListener('change', () => { termsFilter.parentElement.hidden = listingType.value === 'want'; if(methodFilter.parentElement) methodFilter.parentElement.hidden = listingType.value === 'want'; termsFilter.value = methodFilter.value = ''; renderListings(); });
        browsing.append(typeSwitch);
        if (!(communities.communities || []).length) browsing.append(element('p', 'Join a garden community from Garden Projects to discover seed listings.')); // NEW
        const kind = select([{ id: 'offer', label: 'Offer seeds' }, { id: 'want', label: 'Request seeds' }], 'offer', updatePreview); // NEW
        const garden = select([{ id: '', label: 'Choose a source or receiving garden' }, ...gardens.map((row, index) => ({ id: String(index), label: row.name }))], '', value => { void view.run(() => loadGarden(value)); }); // NEW
        const crop = select([], '', updatePreview), quantity = input('', updatePreview, 'number'), area = input('', updatePreview), name = input('', updatePreview), description = element('textarea'); // NEW
        quantity.min = '1'; quantity.step = '1'; quantity.required = true; name.maxLength = 120; area.maxLength = 200; description.maxLength = 1000; description.rows = 3; description.addEventListener('input', updatePreview); // NEW
        const terms = select([{ id: 'sale', label: 'Offer for a price' }, { id: 'barter', label: 'Swap' }], 'sale', () => { confirmed.checked = false; updatePreview(); }); // NEW
        const amount = input('0', () => { confirmed.checked = false; updatePreview(); }, 'number'), currency = input(initialStatus.currency || '', () => { confirmed.checked = false; updatePreview(); }), confirmed = element('input'); // NEW
        amount.min = '0'; amount.step = priceStep(currency.value); currency.maxLength = 3;
        amount.addEventListener('input', () => { confirmed.checked = false; });
        currency.addEventListener('input', () => { confirmed.checked = false; amount.step = priceStep(currency.value); });
        const refreshCurrency = () => {
            for (const show of panel.querySelectorAll('[data-estimate-base]')) {
                show.hidden = !initialStatus.currency || show.dataset.estimateBase === initialStatus.currency;
                show.nextElementSibling.textContent = '';
            }
            if (draftStarted) return;
            currency.value = initialStatus.currency || '';
            amount.step = priceStep(currency.value);
            baseline = values();
        };
        root.addEventListener('trellisCurrencyChanged', refreshCurrency);
        view.onClose(() => root.removeEventListener('trellisCurrencyChanged', refreshCurrency));
        confirmed.type = 'checkbox'; confirmed.addEventListener('change', updatePreview); // NEW
        const responseLabel = element('div'), priced = element('div'), preview = element('pre'), submit = button('Publish listing', () => form.requestSubmit(), "add", "Publish this reviewed seed offer or wanted listing."); // NEW // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
        mutationControls.add(submit);
        const currencyControls = element('div');
        currencyControls.append(exchangeField('Original currency (three-letter code)', currency), exchangeField('I confirm this advertised currency', confirmed));
        priced.append(exchangeField('Advertised price for this listed quantity', amount), element('p', 'Enter 0 to offer these seeds for free.'), currencyControls);
        function listingPrice() {
            const value = amount.valueAsNumber;
            if (!Number.isFinite(value) || value < 0 || !amount.validity.valid) throw new Error('Enter a valid price or 0 for free seeds.');
            if (value === 0) return { amount: 0 };
            const code = currency.value.trim().toUpperCase();
            if (!confirmed.checked || !/^[A-Z]{3}$/.test(code)) throw new Error('Confirm the three-letter currency before reviewing.');
            const price = { amount: value, currency: code };
            if (!seedTermsKind({ kind: 'sale', price })) throw new Error('Check the amount and currency precision.');
            return price;
        }
        preview.setAttribute('aria-label', 'Public publication preview');
        const privacy = element('p', 'These fields are public within the selected community. Share exact pickup details privately.');
        form.className = 'exchange-editor';
        const editorFields = element('div'), previewPanel = element('aside');
        editorFields.className = 'exchange-editor-fields'; previewPanel.className = 'exchange-preview';
        previewPanel.append(element('h4', 'Public listing preview'), preview); form.append(editorFields, previewPanel);
        editor.prepend(button('Back to browse', () => navigation.activate('Browse', true), 'open')); submit.classList.add('exchange-primary');
        const publishCommunity = select([{ id: '', label: 'Choose a community' }, ...(communities.communities || []).map(row => ({ id: row.id, label: row.name }))], '', updatePreview);
        const stepTitle = element('h3'), previous = button('Previous step', () => showStep(step - 1)), proceed = button('Continue', () => {
            if (step === 1 && (!publishCommunity.value || !source?.canTrade || !crop.value || !quantity.reportValidity())) {
                view.status.textContent = 'Choose a community, a garden with trading access, a crop and a whole number of seeds.'; return;
            }
            if (step === 2 && !priced.hidden) {
                try { listingPrice(); }
                catch (error) { view.status.textContent = error.message; return; }
            }
            showStep(step + 1);
        }, 'open');
        const first = element('div'), second = element('div'), last = element('div'), controls = element('div');
        first.append(exchangeField('Publish in community', publishCommunity), responseLabel, exchangeField('Listing type', kind), exchangeField('Garden', garden), exchangeField('Crop and variety', crop), exchangeField('Number of seeds', quantity));
        second.append(exchangeField('Public title', name), exchangeField('General area', area), exchangeField('Public description', description), exchangeField('Advertised terms', terms), priced, privacy);
        last.append(element('p', 'Review the public preview before publishing. Keep pickup addresses and contact details private.'));
        controls.className = 'exchange-actions'; controls.append(previous, proceed, submit);
        editorFields.append(stepTitle, first, second, last, controls);
        function showResponse() {
            const row = respondingTo;
            responseLabel.replaceChildren();
            kind.disabled = publishCommunity.disabled = !!row;
            if (row) responseLabel.append(element('p', 'Offer seeds for ' + (row.name || row.cropRef)),
                button('Clear wanted listing', () => { respondingTo = null; showResponse(); updatePreview(); }, 'danger', 'Clear this wanted seed listing.'));
        }
        function showStep(next) {
            step = next; view.status.textContent = '';
            stepTitle.textContent = 'Step ' + step + ' of 3 · ' + ['Choose seeds', 'Listing details', 'Review listing'][step - 1];
            first.hidden = step !== 1; second.hidden = step !== 2; last.hidden = submit.hidden = step !== 3;
            previous.hidden = step === 1; proceed.hidden = step === 3; proceed.textContent = step === 1 ? 'Continue' : 'Review listing';
            updatePreview(); (step === 1 ? publishCommunity : step === 2 ? name : previous).focus();
        }
        const values = () => JSON.stringify([respondingTo?.id, kind.value, garden.value, crop.value, quantity.value, area.value, name.value, description.value, terms.value, amount.value, currency.value, confirmed.checked, publishCommunity.value]); // NEW
        root.TrellisQuickstartCatalog?.bindSurface(editor, 'seed-listing'); root.TrellisQuickstartCatalog?.bindControls({ 'listing-source': [publishCommunity, kind, garden, crop], 'listing-details': [quantity, name, area, description], 'listing-terms': [terms, amount, currency, confirmed], 'listing-publish': [preview, submit], 'exchange-publish': [preview, submit] }); // NEW: semantic guide targets retain native behavior.
        const gardenPicker = root.TrellisGardenPicker?.enhance(garden, { label: 'Garden', gardens, communities: communities.communities });
        baseline = values(); view.dirty(() => false); // CHANGE: session drafts survive navigation; submitted operations retain their existing durable recovery.
        const listingDraftKey = draftKey(identityId, 'listing'); // NEW
        view.onClose(() => { // CHANGE
            if (draftIdentity !== identityId) return; // NEW
            if (!draftStarted || values() === baseline) exchangeDrafts.delete(listingDraftKey); // NEW
            else exchangeDrafts.set(listingDraftKey, { communityId: publishCommunity.value, garden: garden.value === '' ? null : gardenRef(gardens[Number(garden.value)]), choice: choices[Number(crop.value)], step, submittedFormValues, values: JSON.parse(values()), respondingTo }); // NEW
        }); // CHANGE
        form.addEventListener('input', updatePreview); form.addEventListener('submit', event => { event.preventDefault(); if (step < 3) proceed.click(); else void view.run(publish); }); // NEW
        function updateControls() { // NEW
            const online = currentStatus.qualified && currentStatus.online !== false && currentStatus.available !== false && currentStatus.identityId === identityId; // NEW
            mutationControls.forEach(control => { control.disabled = !online || !(control === submit ? publishCommunity.value : control.dataset.exchangeCommunity) || !!submitted; if (control.dataset.exchangeTitle === undefined) control.dataset.exchangeTitle = control.title; if (control.dataset.exchangeTitle) control.title = !online ? currentStatus.reason || 'Reconnect the exchange authority before changing listings.' : !(control === submit ? publishCommunity.value : control.dataset.exchangeCommunity) ? 'Choose a community before changing this listing.' : submitted ? 'Check the original submitted operation before changing this listing.' : control.dataset.exchangeTitle; }); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
            if (!online) view.status.textContent = currentStatus.reason || 'Reconnect to continue. Your form is preserved.'; // NEW
            submit.disabled ||= !publishCommunity.value || !source?.canTrade || !crop.value; if (online && !submitted && publishCommunity.value) submit.title = !source?.canTrade ? 'The selected inventory source is not currently available for trading.' : !crop.value ? 'Choose a crop before publishing this listing.' : 'Publish this reviewed seed offer or wanted listing.'; // NEW // CHANGE: P2 tooltip scope and prerequisites.
        } // NEW
        function updatePreview() { // NEW
            priced.hidden = kind.value !== 'offer' || terms.value !== 'sale'; terms.disabled = kind.value === 'want'; // NEW
            amount.disabled = priced.hidden;
            currencyControls.hidden = priced.hidden || !(amount.valueAsNumber > 0);
            const pricePreview = amount.valueAsNumber === 0 ? 'Free' : amount.valueAsNumber > 0 ?
                amount.value + ' ' + currency.value.trim().toUpperCase() + ' for this listed quantity' : 'Enter a price';
            preview.textContent = [communityName(publishCommunity.value), kind.value === 'offer' ? 'Public seed offer' : 'Public seed request', crop.value && choices[Number(crop.value)]?.label || 'Choose an accepted crop', quantity.value ? quantity.value + ' seeds' : 'Enter a whole seed count', name.value, area.value, description.value, kind.value === 'offer' ? terms.value === 'sale' ? pricePreview : terms.options[terms.selectedIndex].textContent : ''].filter(Boolean).join('\n'); // NEW
            if (kind.value==='offer' && root.TrellisFulfillmentCore) preview.append('\nProject settings · '+root.TrellisFulfillmentCore.summary(source?.farm));
            if (crop.value) listingIcon(preview, choices[Number(crop.value)] || {});
            submit.title = 'Publish in ' + communityName(publishCommunity.value);
            updateControls(); // NEW
        } // NEW
        function syncCurrency(status) {
            if (status.identityId === identityId && status.currency !== undefined && status.currency !== initialStatus.currency) {
                root.dispatchEvent(new CustomEvent('trellisCurrencyChanged', { detail: { identityId, currency: status.currency } }));
            }
        }
        async function refreshStatus(id = publishCommunity.value, publishing = true) { // NEW
            const scope = id ? { communityId: id } : {}; if (publishing && source && garden.value !== '') scope.operation = { kind: kind.value + '.publish', data: { garden: gardenRef(gardens[Number(garden.value)]) } }; // NEW
            const status = await service.status(scope); if (disposed) return; currentStatus = status; updateControls(); // CHANGE
            syncCurrency(status);
            if (status.identityId !== identityId) { requestDraft = null; requests.replaceChildren(); requestTracking.replaceChildren(); results.replaceChildren(); details.replaceChildren(); view.status.textContent = 'Your identity changed. Reopen The Grand Exchange.'; } // NEW
        } // NEW
        // The directory mixes listing types. A page without seeds can still have a successor.
        async function seedDirectory(communityId, active) {
            const seen = new Set(), cursors = new Set(), discovery = { offers: [], wants: [] };
            let cursor, page;
            do {
                page = await service.list({ communityId, directoryOnly: true, ...(cursor ? { cursor } : {}) });
                if (!active() || page.available === false) return page;
                for (const kind of Object.keys(discovery)) for (const row of page.discovery?.[kind] || []) {
                    const key = JSON.stringify([kind, row.id]);
                    if (!seen.has(key)) discovery[kind].push(row);
                    seen.add(key);
                }
                cursor = page.next;
                if (cursor && cursors.has(JSON.stringify(cursor))) throw Error('Listings changed during loading. Refresh listings.');
                if (cursor) cursors.add(JSON.stringify(cursor));
            } while (cursor);
            return { ...page, discovery };
        }
        async function refreshListings() { // NEW
            const generation = ++browseGeneration, id = selectedCommunity;
            listings = { offers: [], wants: [] }; renderListings();
            if (!id) return;
            const status = await service.status({ communityId: id });
            if (disposed || generation !== browseGeneration || status.identityId !== identityId) return;
            syncCurrency(status);
            if (status.available === false || status.online === false) { results.replaceChildren(element('p', status.reason || 'Reconnect to see listings.')); return; }
            results.replaceChildren(element('p', 'Loading seed listings…'));
            let result;
            try { result = await seedDirectory(id, () => !disposed && generation === browseGeneration); }
            catch (error) {
                if (!disposed && generation === browseGeneration) results.replaceChildren(element('p', 'Could not load all listings. Refresh listings to try again. ' + error.message));
                return;
            }
            if (disposed || generation !== browseGeneration) return;
            if (result.available === false) { results.replaceChildren(element('p', result.reason || 'Unable to load listings for this community.')); return; } // NEW
            listings = {...result.discovery,preferences:result.preferences}; renderListings(); // NEW
        } // NEW
        function listingIcon(parent, row) {
            const local = choices.find(choice => choice.cropRef === row.cropRef);
            cropThumbnail(parent, local?.label || row.label || row.name || row.cropRef, cropIcons.get(local || row));
            if (!parent.querySelector('.trellis-crop-thumbnail')) {
                const packet = illustration('packet');
                packet.classList.add('trellis-crop-thumbnail'); packet.width = packet.height = 22;
                packet.style.objectFit = 'contain'; parent.prepend(packet);
            }
        }
        function renderListings() { // NEW
            for (const control of mutationControls) if (details.contains(control)) mutationControls.delete(control);
            details.replaceChildren(); split.classList.remove('exchange-show-detail');
            results.replaceChildren(); const query = search.value.trim().toLocaleLowerCase(), rows = [...(listings.offers || []).map(row => ({ ...row, type: 'offer' })), ...(listings.wants || []).map(row => ({ ...row, type: 'want' }))].filter(row => row.type === listingType.value && (!methodFilter.value || row.fulfillment?.[methodFilter.value]) && (!termsFilter.value || seedTermsKind(row.terms) === termsFilter.value) && (!query || [row.name, row.sourceName, row.description, row.area, row.cropRef, row.varietyRef].some(value => String(value || '').toLocaleLowerCase().includes(query)))); // CHANGE
            if (!rows.length) { results.append(element('p', selectedCommunity ? 'No public seed listings match this search.' : 'Choose a community to browse its public seed listings.')); if (selectedCommunity && (query || termsFilter.value || methodFilter.value)) results.append(button('Clear filters', () => { search.value = termsFilter.value = methodFilter.value = ''; renderListings(); })); return; } // NEW
            const list = element('ul');
            let shown = 0;
            function appendRows() {
                const batch = rows.slice(shown, shown + 60);
                shown += batch.length;
                for (const row of batch) { const item = element('li'), open = button((row.type === 'offer' ? 'Offer: ' : 'Request: ') + (row.name || row.cropRef) + ' · ' + row.seeds + ' seeds' + (row.area ? ' · ' + row.area : ''), () => { list.querySelectorAll('button').forEach(control => control.setAttribute('aria-pressed', String(control === open))); if (open.isConnected && results.contains(open)) showListing(row); }, 'open'); open.classList.add("exchange-row"); listingIcon(open, row); const term = element('span', row.terms ? seedTermsLabel(row.terms) + (seedTermsKind(row.terms) === 'sale' ? ' · listed quantity' : '') : 'Wanted'); term.className = 'exchange-tag'; item.className = 'exchange-offer'; if(row.type==='offer' && root.TrellisFulfillmentCore) open.append(element('small',' · '+(row.fulfillment ? Object.keys(root.TrellisFulfillmentCore.methods).filter(k=>row.fulfillment[k]).map(k=>root.TrellisFulfillmentCore.methods[k]).join(' · ') : 'Needs confirmation'))); item.append(open, term); list.append(item); }
                more.hidden = shown >= rows.length;
            }
            const more = button('More listings', appendRows, 'open');
            appendRows(); results.append(list, more); // CHANGE // CHANGE: shared button contract. // CHANGE: retain shared semantic classes.
            if (root.matchMedia && !root.matchMedia?.('(max-width:850px)').matches) {
                list.querySelector('button').setAttribute('aria-pressed', 'true');
                showListing(rows[0], details, selectedCommunity, listings, false);
            }
        } // NEW
        async function loadOwnListings() { // NEW: personal listings are independent of the discovery community filter.
            for (const control of mutationControls) if (ownDetail.contains(control)) mutationControls.delete(control);
            ownDetail.replaceChildren(); ownSplit.classList.remove('exchange-show-detail');
            const generation = ++ownGeneration;
            const pages = await Promise.allSettled((communities.communities || []).map(async entry => ({ community: entry, result: await seedDirectory(entry.id, () => !disposed && generation === ownGeneration) })));
            if (disposed || generation !== ownGeneration) return; // NEW
            ownList.replaceChildren(); for (const page of pages) { // NEW
                if (page.status !== 'fulfilled' || page.value.result.available === false) { ownList.append(element('p', 'Some listings are temporarily unavailable. Refresh when connected.')); continue; } // NEW
                const { community: entry, result } = page.value, available = result.discovery || {}; // NEW
                for (const [type, rows] of [['offer', available.offers || []], ['want', available.wants || []]]) for (const row of rows.filter(row => row.owner === identityId)) { // NEW
                    const open = button((row.name || row.cropRef) + ' · ' + row.seeds + ' seeds · ' + entry.name, () => showListing({ ...row, type }, ownDetail, entry.id, available), 'open'); open.classList.add('exchange-row'); listingIcon(open, row); ownList.append(open); // NEW // CHANGE: shared button contract.
                } // NEW
            } if (!ownList.children.length) ownList.append(element('p', 'You have no public listings. Create a listing to offer or request seeds.')); // NEW
        } // NEW
        function showListing(row, target = details, communityId = selectedCommunity, available = listings, focus = true) { // CHANGE
            const details = target; // NEW: the owning community travels with management actions.
            for (const control of mutationControls) if (details.contains(control)) mutationControls.delete(control);
            details.replaceChildren(); const title = element('h4', row.name || row.cropRef); listingIcon(title, row); title.tabIndex = -1; details.append(title, element('p', row.description || ''), element('p', row.seeds + ' seeds · ' + communityName(communityId)), element('p', row.area || 'General area not provided')); // NEW
            const container = details.parentElement; container.classList.add('exchange-show-detail'); const back = button('Back to listings', () => { container.classList.remove('exchange-show-detail'); container.querySelector('button')?.focus(); }, "open"); back.classList.add('exchange-mobile-back'); details.prepend(back); // NEW // CHANGE: shared button contract.
            if (row.terms && root.TrellisFulfillmentCore) {
                const F = root.TrellisFulfillmentCore;
                details.append(element('p',F.summary(row.fulfillment)));
                if(row.fulfillment) for(const method of F.options(row.fulfillment,available.preferences,row.terms.price?.amount||0,row.terms.price?.currency || row.fulfillment.currency)) details.append(element('p',F.describe(method)));
            }
            const paid = seedTermsKind(row.terms) === 'sale';
            if (row.terms) details.append(element('p', (paid ? 'Advertised total: ' : '') + seedTermsLabel(row.terms)));
            if (paid) {
                const estimate = element('p'), price = row.terms.price;
                const show = button('Show display-currency estimate', () => view.run(async () => {
                    const quote = initialStatus.currency;
                    if (!quote || quote === price.currency) return;
                    const rate = await service.estimate({ base: price.currency, quote, amount: price.amount });
                    if (disposed || quote !== initialStatus.currency) return;
                    estimate.textContent = rate.unavailable ?
                        'Conversion estimate unavailable. The original advertised currency remains ' + price.currency + '.' :
                        'Estimated ' + rate.amount.toFixed(priceDigits(rate.quote)) + ' ' + rate.quote + ' · rate dated ' + rate.date +
                        (rate.stale ? ' · older cached rate' : '') + '. Original price: ' + price.amount + ' ' + price.currency + '.';
                }));
                show.dataset.estimateBase = price.currency;
                show.hidden = !initialStatus.currency || price.currency === initialStatus.currency;
                details.append(show, estimate);
            } // NEW
            if (row.owner === identityId && gardens.some(garden => garden.canTrade && sameRef(garden, row.garden))) { const withdraw = button('Withdraw listing', () => view.run(() => title.isConnected && begin({ kind: row.type + '.withdraw', target: row.id, data: {} }, communityId)), "danger", "Withdraw this seed listing from browsing."); withdraw.dataset.exchangeCommunity = communityId; mutationControls.add(withdraw); details.append(withdraw); updateControls(); } // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
            if (initialStatus.workflows?.seedRequests && row.type === 'offer' && row.owner !== identityId) { // CHANGE
                const want = row.wantId && available.wants.find(want => want.id === row.wantId && want.owner === identityId); // CHANGE
                if (!row.wantId || want) details.append(button('Request seeds', () => view.run(() => title.isConnected && (target === ownDetail || available === listings) && openSeedRequest(row, want ? { want, seeds: Math.min(want.seeds, row.seeds) } : null, communityId, available)), "open")); // CHANGE // CHANGE: shared button contract.
            } // CHANGE
            if (initialStatus.workflows?.seedRequests && row.type === 'want' && row.owner !== identityId) { // CHANGE
                details.append(button('Offer these seeds', () => { // CHANGE
                    if (draftStarted && values() !== baseline && !root.confirm('Replace your unfinished seed listing with this response?')) return;
                    resetListing(); respondingTo = row; draftStarted = true; publishCommunity.value = communityId; publishCommunity.disabled = true; kind.value = 'offer'; kind.disabled = true; // CHANGE
                    showResponse();
                    showEditor(); updatePreview(); (gardenPicker?.control || garden).focus();
                }, "open")); // CHANGE // CHANGE: shared button contract.
            } // CHANGE
            if (initialStatus.workflows?.seedRequests && row.type === 'want' && row.owner === identityId) { // CHANGE
                const proposal = root.TrellisExchangeCore.suggestSuppliers(row, available.offers); // CHANGE
                const choices = element('ul'); // CHANGE
                for (const { offer, seeds } of proposal.allocations) { // CHANGE
                    const item = element('li'); item.append(button((offer.name || offer.cropRef) + ' · ' + seeds + ' seeds' + (offer.area ? ' · ' + offer.area : ''), () => view.run(() => openSeedRequest(offer, { want: row, seeds }, communityId, available)), 'open')); choices.append(item); // CHANGE // CHANGE: shared button contract.
                } // CHANGE
                details.append(element('h5', 'Suggested suppliers'), choices); // CHANGE
                if (proposal.remaining) details.append(element('p', proposal.remaining + ' seeds have no matching suggestion.')); // CHANGE
            } // CHANGE
            if (focus) title.focus(); // NEW
        } // CHANGE
        async function openSeedRequest(listing, allocation, requestCommunity = selectedCommunity, available = listings, suggestion = null) { // CHANGE
            if (requestDraft) throw new Error('Close or finish the current private request first.'); // CHANGE
            const communityId = requestCommunity, owned = gardens.filter(row => row.canTrade && (!allocation || sameRef(row, allocation.want.garden))), heading = element('h4', 'Review seed request'); heading.tabIndex = -1; // CHANGE
            const trackedKey = requestTrackingKey, key = draftKey(identityId, 'request', communityId, listing.id); // CHANGE
            const draft = exchangeDrafts.get(key) || {}; exchangeDrafts.set(key, draft); // CHANGE
            const saved = JSON.parse(root.localStorage.getItem(trackedKey) || 'null'); // CHANGE
            const form = element('form'), feedback = element('p'), outgoing = element('div'), fields = [], barter = []; feedback.setAttribute('role', 'status'); // CHANGE
            const destination = select([{ id: '', label: 'Choose your receiving garden' }, ...owned.map((row, index) => ({ id: String(index), label: row.name }))], '', () => { barter.length = 0; outgoing.replaceChildren(); void loadBarter().catch(error => { if (requestDraft === form) feedback.textContent = error.message; }); }); // CHANGE
            let original = draft.original?.operationId === saved?.operationId ? draft.original || null : null, pending = saved, running = false, delivered = false, mayRetry = false, mayWithdraw = false, receiver; // CHANGE
            requestDraft = form; browsing.hidden = split.hidden = true; editor.hidden = true; navigation.activate('Browse'); requests.className = 'exchange-section'; requests.replaceChildren(heading, element('p', communityName(communityId) + ' · Private request. The grower must accept before the exchange is agreed.'), form, feedback); heading.focus(); // CHANGE
            const swap = listing.terms.kind === 'barter';
            const incoming = swap ? element('section') : form, offered = element('section');
            const receivedCount = element('strong'), offeredCount = element('strong');
            const sides = element('div');
            if (swap) {
                sides.className = 'exchange-swap';
                for (const [side, title, count] of [[incoming, 'You receive', receivedCount], [offered, 'You offer', offeredCount]]) {
                    side.className = 'exchange-section';
                    const header = element('div');
                    header.className = 'exchange-actions';
                    count.setAttribute('aria-live', 'polite');
                    header.append(element('h4', title), count);
                    side.append(header);
                }
                sides.append(incoming, offered);
            }
            function updateSwapTotals() {
                if (!swap) return;
                function total(lines) {
                    if (lines.some(line => !line.quantity.value || !line.quantity.validity.valid)) return 'Check quantities';
                    const n = lines.reduce((sum, line) => sum + line.quantity.valueAsNumber, 0);
                    return n + (n === 1 ? ' seed' : ' seeds');
                }
                receivedCount.textContent = total(fields.filter(field => field.selected.checked));
                offeredCount.textContent = total(barter);
            }
            form.append(exchangeField('Receiving garden', destination), element('p', 'Source inventory: ' + (listing.sourceName || listing.garden.diagramId) + (listing.area ? ' · ' + listing.area : ''))); // CHANGE
            if (suggestion?.alternative) {
                const confirm = element('input'); confirm.type = 'checkbox'; confirm.required = true;
                form.append(element('p', 'This is a different variety. Review germination, maturity, spacing and expected yield. Assign received seeds in Year Plan to cover the original need.'),
                    exchangeField('I agree to request this alternative', confirm));
            }
            if (swap) form.append(sides);
            const pool = allocation || suggestion ? [listing] : available.offers.filter(row => row.owner === listing.owner && row.garden.diagramId === listing.garden.diagramId && row.terms.kind === listing.terms.kind && !row.wantId); // CHANGE
            for (const row of pool) { // CHANGE
                const selected = element('input'), quantity = input(suggestion?.seeds || allocation?.seeds || row.seeds, () => {}, 'number'); // CHANGE
                selected.type = 'checkbox'; selected.checked = draft.incoming?.[row.id]?.selected ?? row.id === listing.id; quantity.value = draft.incoming?.[row.id]?.quantity ?? quantity.value; quantity.min = '1'; quantity.max = String(row.seeds); quantity.step = '1'; quantity.readOnly = seedTermsKind(row.terms) === 'sale'; // CHANGE
                quantity.disabled = !selected.checked;
                selected.addEventListener('change', () => { quantity.disabled = !selected.checked; });
                const terms = seedTermsLabel(row.terms);
                const line = element('div'); line.append(exchangeField((row.name || row.cropRef) + ' · ' + terms + (row.area ? ' · ' + row.area : ''), selected), exchangeField('Number of seeds', quantity)); listingIcon(line, row); incoming.append(line); fields.push({ row, selected, quantity }); // CHANGE
            } // CHANGE
            function selectedLines() {
                return fields.filter(entry => entry.selected.checked).map(({ row, quantity }) => ({ listing: row, seeds: quantity.valueAsNumber }));
            }
            const fulfillmentReview = listing.fulfillment ? await root.TrellisFulfillment.review(form,fields,listing,communityId,identityId,suggestion?.method?.method,suggestion?.projectId,selectedLines) : null;
            if (!listing.fulfillment) {
                const total = element('p');
                function updateTotal() {
                    try {
                        const price = seedOrderPrice(selectedLines());
                        total.textContent = price ? 'Seeds · ' + seedTermsLabel({ kind: 'sale', price }) : '';
                    } catch (error) { total.textContent = error.message; }
                }
                for (const { selected, quantity } of fields) {
                    selected.addEventListener('change', updateTotal);
                    quantity.addEventListener('input', updateTotal);
                }
                updateTotal();
                form.append(total, element('p','Needs confirmation · Arrange pickup or shipping privately with the grower.'));
            }
            function addOutgoing(saved = {}) { // CHANGE // CHANGE
                const options = receiver ? cropChoices(receiver.workspaceReferences || receiver.references) : []; // CHANGE
                const crop = select(options.map((row, index) => ({ id: String(index), label: row.label })), saved.cropRef ? String(options.findIndex(row => row.cropRef === saved.cropRef && row.varietyRef === saved.varietyRef)) : options.length ? '0' : '', () => {}), quantity = input(saved.quantity || '', () => {}, 'number'), line = element('div'); // CHANGE
                quantity.min = '1'; quantity.step = '1'; const entry = { options, crop, quantity }; barter.push(entry); // CHANGE
                line.append(exchangeField('Your barter variety', crop), exchangeField('Your outgoing seed count', quantity), button('Remove outgoing line', () => { barter.splice(barter.indexOf(entry), 1); line.remove(); rememberInput(); }, "danger", "Remove this outgoing seed line from the request draft.")); outgoing.append(line); // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
            } // CHANGE
            const addBarter = button('Add outgoing seed line', () => { addOutgoing(); rememberInput(); }, "add"); // NEW // CHANGE // CHANGE: shared button contract.
            if (swap) offered.append(outgoing, addBarter);
            async function loadBarter() { // CHANGE
                const index = destination.value; receiver = null; addBarter.disabled = true; // CHANGE
                if (index === '' || listing.terms.kind !== 'barter') return; // CHANGE
                const current = await root.trellisInventories.read({ garden: gardenRef(owned[Number(index)]) }); // CHANGE
                if (requestDraft !== form || destination.value !== index) return; // CHANGE
                receiver = current; addBarter.disabled = !current.canTrade; // CHANGE
            } // CHANGE
            function rememberInput() { // NEW
                updateSwapTotals();
                draft.destination = destination.value === '' ? null : gardenRef(owned[Number(destination.value)]); // NEW
                draft.incoming = Object.fromEntries(fields.map(({ row, selected, quantity }) => [row.id, { selected: selected.checked, quantity: quantity.value }])); // NEW
                draft.barter = barter.map(({ crop, options, quantity }) => ({ cropRef: options[crop.value]?.cropRef, varietyRef: options[crop.value]?.varietyRef, quantity: quantity.value })); // NEW
            } // NEW
            form.addEventListener('input', rememberInput); form.addEventListener('change', rememberInput); // NEW
            addBarter.disabled = true; // CHANGE
            const send = button('Send request', () => form.requestSubmit(), "add", "Submit this reviewed seed request with its exact displayed terms."), check = button('Check request status', () => view.run(checkRequest)), retry = button('Retry request', () => view.run(sendOriginal), undefined, "Retry the same retained seed request without changing its terms."), close = button('Close request form', () => { rememberInput(); requestDraft = null; browsing.hidden = split.hidden = false; recoverRequest = null; requests.replaceChildren(); updateRequestTracking(); requestTracking.hidden = false; if (suggestion) navigation.activate("Matches",true); }, "close"); // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            const withdraw = button('Withdraw pending request', () => view.run(async () => { // CHANGE
                if (!pending || running || !mayWithdraw) return; // CHANGE
                running = true; update(); // CHANGE
                try { show(await withdrawTrackedRequest(pending)); } finally { running = false; update(); } // CHANGE
            }), "danger", "Withdraw this pending seed request."); // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
            form.append(send, check, retry, withdraw, close); form.addEventListener('submit', event => { event.preventDefault(); void view.run(submitRequest); }); // CHANGE
            function update() { updateRequestTracking(); requestTracking.hidden = !!requestDraft; send.hidden = delivered; send.disabled = delivered || running || !!pending; send.title = running ? 'Wait for the current seed-request operation to finish.' : pending ? 'Check the outcome of the original request before submitting another.' : 'Submit this reviewed seed request with its exact displayed terms.'; retry.title = running ? 'Wait for the current seed-request operation to finish.' : !original ? 'This request cannot be retried here.' : !mayRetry ? 'Check the original request outcome before retrying it.' : 'Retry the same retained seed request without changing its terms.'; withdraw.title = running ? 'Wait for the current seed-request operation to finish.' : 'Withdraw this pending seed request.'; check.title = 'Check the outcome of the original seed request.'; check.hidden = !pending; check.disabled = running; retry.hidden = !original || !pending; retry.disabled = running || !mayRetry; withdraw.hidden = !pending || !mayWithdraw; withdraw.disabled = running; close.disabled = running; } // CHANGE // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            function show(result) { // CHANGE
                if (requestDraft !== form) return; // CHANGE
                if (result.state === 'delivered' && original) {
                    delivered = true; if (matching) matching.invalidate(); exchangeDrafts.delete(key);
                    for (const control of form.elements) if (control !== close) control.disabled = true;
                }
                if (['delivered', 'rejected', 'conflict'].includes(result.state) || result.state === 'unknown' && !original) { root.localStorage.removeItem(trackedKey); pending = null; original = null; delete draft.original; } // CHANGE
                mayRetry = result.state === 'unknown'; mayWithdraw = result.withdrawable === true; // CHANGE
                feedback.textContent = root.TrellisUIMessages?.errorMessage(result.reason) || result.reason || ({ delivered: 'Request delivered. Open My exchanges to follow the supplier’s approval.', rejected: 'The request was rejected. Your draft is preserved.', conflict: 'This operation ID has different accepted contents.', unknown: original ? 'No accepted request was found. You can retry the unchanged submission while this draft is open.' : 'No submitted request was found. Review this draft before submitting.' })[result.state] || 'The request is awaiting delivery. Check its outcome before retrying.'; // CHANGE // CHANGE: plain-language UI.
                update(); // CHANGE
            } // CHANGE
            async function checkRequest() { // CHANGE
                if (!pending || running) return; running = true; update(); // CHANGE
                try { show(await service.operationStatus(pending)); } finally { running = false; update(); } // CHANGE
            } // CHANGE
            async function sendOriginal() { // CHANGE
                if (!original || !pending || running) return; running = true; mayRetry = false; update(); // CHANGE
                try { show(await service.command(original)); } // CHANGE
                catch (error) { // CHANGE
                    try { // CHANGE: an error after acceptance cannot discard the original request identity.
                        const outcome = await service.operationStatus(pending); show(outcome); // CHANGE
                        if (outcome.state === 'unknown' && !initialStatus.workflows?.activity) { root.localStorage.removeItem(trackedKey); pending = null; original = null; delete draft.original; } // CHANGE: only exact absence permits editing and submitting another request.
                    } catch (_) { /* Keep the immutable submission while its outcome is unavailable. */ } // CHANGE
                    if (delivered) return;
                    feedback.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; throw error; // CHANGE // CHANGE: plain-language UI.
                } // CHANGE // CHANGE
                finally { running = false; update(); } // CHANGE
            } // CHANGE
            async function submitRequest() { // CHANGE
                if (delivered || pending || running || destination.value === '') throw new Error('Choose your receiving garden and resolve any submitted request first.'); // CHANGE
                const selected = selectedLines();
                seedOrderPrice(selected);
                const garden = gardenRef(owned[Number(destination.value)]), offers = selected.map(({ listing, seeds }) => ({ id: listing.id, listingDigest: listing.listingDigest, seeds }));
                if (!offers.length || offers.some(row => !Number.isSafeInteger(row.seeds) || row.seeds < 1)) throw new Error('Select an availability listing and a positive whole seed count.'); // CHANGE
                const lines = barter.map(({ options, crop, quantity }) => { const chosen = options[crop.value]; if (!chosen) throw new Error('Choose an accepted outgoing variety.'); return { cropRef: chosen.cropRef, varietyRef: chosen.varietyRef, seeds: Number(quantity.value) }; }); // CHANGE
                if (listing.terms.kind === 'barter' && (!lines.length || lines.some(row => !Number.isSafeInteger(row.seeds) || row.seeds < 1))) throw new Error('Choose your outgoing seed varieties and whole quantities.'); // CHANGE
                const fulfillment = fulfillmentReview?.();
                const operationId = root.crypto.randomUUID(), tracking = { communityId, garden, operationId }; // CHANGE
                root.localStorage.setItem(trackedKey, JSON.stringify(tracking)); pending = tracking; // CHANGE
                original = { kind: 'trade.propose', communityId, operationId, data: { garden, offers, ...(fulfillment ? { fulfillment } : {}), ...(allocation ? { wantId: allocation.want.id } : {}), ...(lines.length ? { barter: lines } : {}) } }; // CHANGE
                draft.original = original; await sendOriginal(); // CHANGE
            } // CHANGE
            if (draft.destination != null && gardenIndex(owned, draft.destination) >= 0) { destination.value = String(gardenIndex(owned, draft.destination)); const savedLines = draft.barter || []; await loadBarter(); for (const line of savedLines) if (receiver) addOutgoing(line); } // NEW
            recoverRequest = checkRequest; if (pending && initialStatus.workflows?.activity) void checkRequest().catch(error => { if (requestDraft === form) feedback.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; }); // NEW // CHANGE: plain-language UI.
            if (suggestion && !pending && draft.destination == null) {
                const index = owned.findIndex(g => g.diagramId === suggestion.projectId);
                if (index >= 0) {
                    destination.value = String(index); await loadBarter();
                    if (receiver && suggestion.swap) {
                        const { cropRef, varietyRef } = suggestion.swap.stock;
                        addOutgoing({ cropRef, varietyRef, quantity: suggestion.swap.seeds });
                    }
                }
            }
            root.TrellisGardenPicker?.enhance(destination, { label: 'Receiving garden', gardens: owned, communities: communities.communities });
            if (pending) feedback.textContent = 'A previous private request is awaiting outcome resolution.'; // CHANGE
            updateSwapTotals();
            update(); // CHANGE
        } // NEW
        async function loadGarden(index) { // NEW
            gardenPicker?.sync();
            const generation = ++loadGeneration; source = null; choices = []; crop.replaceChildren(); updateControls(); if (index === '') return; // NEW
            const result = await root.trellisInventories.read({ garden: gardenRef(gardens[Number(index)]) }); if (disposed || generation !== loadGeneration) return; source = result; choices = cropChoices(result.references); // NEW
            choices.forEach((choice, index) => { const option = element('option', choice.label); option.value = String(index); crop.append(option); }); await refreshStatus(); updatePreview(); // CHANGE
        } // NEW
        async function publish() { // NEW
            if (!source?.canTrade || !publishCommunity.value || crop.value === '' || !choices[Number(crop.value)]) throw new Error('Choose a garden where you may trade seeds and an accepted crop variety.'); // NEW
            const seeds = Number(quantity.value); if (!Number.isSafeInteger(seeds) || seeds < 1) throw new Error('Enter a positive whole seed count.'); // NEW
            const choice = choices[Number(crop.value)], data = { id: root.crypto.randomUUID(), garden: gardenRef(gardens[Number(garden.value)]), cropRef: choice.cropRef, varietyRef: choice.varietyRef, seeds, name: name.value.trim() || choice.label, area: area.value, description: description.value }; // CHANGE
            if (kind.value === 'offer') {
                if (respondingTo) data.wantId = respondingTo.id;
                data.terms = { kind: terms.value };
                if (terms.value === 'sale') {
                    data.terms.price = listingPrice();
                    if (data.terms.price.amount > 0) data.currencyConfirmed = true;
                }
            }
            await begin({ kind: kind.value + '.publish', data }, publishCommunity.value); // NEW
        } // NEW
        async function begin(operation, communityId = selectedCommunity) { // CHANGE
            const snapshot = values(); await refreshStatus(communityId, operation.kind.endsWith('.publish')); if (disposed || snapshot !== values()) return; if (currentStatus.available === false || currentStatus.online === false || currentStatus.identityId !== identityId) throw new Error(currentStatus.reason || 'Reconnect before publishing.'); // NEW
            if (root.localStorage.getItem(publicIntentKey)) throw new Error('Resolve the previously submitted public operation before publishing another.'); // NEW
            const intent = { ...operation, communityId, operationId: root.crypto.randomUUID() }; // CHANGE
            root.localStorage.setItem(publicIntentKey, JSON.stringify(intent)); submitted = intent; submittedFormValues = operation.kind.endsWith('.publish') ? values() : null; checkedOutcome = false; renderPending(); updateControls(); // CHANGE: persistence must succeed before submission or a pending UI state.
            await sendOriginal(); // NEW
        } // NEW
        function resetListing() {
            loadGeneration++; source = null; choices = []; crop.replaceChildren(); garden.value = '';
            gardenPicker?.sync();
            quantity.value = area.value = name.value = description.value = ''; amount.value = '0';
            currency.value = initialStatus.currency || ''; amount.step = priceStep(currency.value); terms.value = 'sale'; confirmed.checked = false;
            respondingTo = null; kind.disabled = publishCommunity.disabled = false; kind.value = 'offer'; responseLabel.replaceChildren();
            draftStarted = false; step = 1; publishCommunity.value = selectedCommunity;
            exchangeDrafts.delete(listingDraftKey); baseline = values(); updatePreview();
        }
        function finishListing() {
            if (submittedFormValues && submittedFormValues === values()) {
                resetListing(); editor.hidden = true; navigation.activate('My listings', true);
            }
            submittedFormValues = null;
        }
        async function sendOriginal() { // NEW
            const learning = submitted?.kind?.endsWith('.publish') ? quickstart(options)?.captureTask?.('listing-published') : null; // NEW
            let outcome; // CHANGE
            try { outcome = await service.command(submitted); } // NEW
            catch (error) { // NEW: a known pre-submission rejection cannot become a queued offline publication.
                if (['EXCHANGE_OFFLINE', 'EXCHANGE_NOT_QUALIFIED', 'EXCHANGE_UNSUPPORTED', 'EXCHANGE_CURRENCY_CONFIRMATION', 'EXCHANGE_INVALID_LISTING', 'EXCHANGE_ACCESS_DENIED', 'EXCHANGE_STOCK_UNAVAILABLE'].includes(error.code)) { root.localStorage.removeItem(publicIntentKey); submitted = null; submittedFormValues = null; checkedOutcome = false; if (!disposed) { renderPending(); updateControls(); } } // NEW
                throw error; // NEW
            } // NEW
            if (disposed) return; // NEW
            if (outcome.state === 'accepted' || outcome.state === 'resolved') { if (outcome.state === 'accepted') quickstart(options)?.completeTask?.(learning); root.localStorage.removeItem(publicIntentKey); submitted = null; finishListing(); view.status.textContent = 'Public listing change accepted.'; await refreshListings(); if (navigation.panels.get('My listings').tab.getAttribute('aria-selected') === 'true') { ownDetail.replaceChildren(); await loadOwnListings(); } } // CHANGE: refresh management independently of discovery and preserve newer form edits.
            else view.status.textContent = 'The submitted change is awaiting confirmation. Check its outcome before retrying.'; // NEW
            checkedOutcome = false; renderPending(); updateControls(); // NEW
        } // NEW
        let publicChecking = false; // NEW
        async function checkPublicOutcome() { // NEW
            if (!submitted || publicChecking) return; publicChecking = true; // NEW
            try { // NEW
                const target = submitted, outcome = await service.operationStatus({ communityId: target.communityId, operationId: target.operationId }); // NEW
                if (disposed || submitted !== target) return; // NEW
                if (['accepted', 'resolved', 'rejected', 'conflict'].includes(outcome.state)) { // NEW
                    const accepted = ['accepted', 'resolved'].includes(outcome.state); // NEW
                    root.localStorage.removeItem(publicIntentKey); submitted = null; checkedOutcome = false; // NEW
                    if (accepted) finishListing(); else submittedFormValues = null; // NEW
                    view.status.textContent = root.TrellisUIMessages?.errorMessage(outcome.reason) || outcome.reason || (accepted ? 'Public listing change accepted.' : 'The change was not accepted. Your form is preserved.'); // NEW // CHANGE: plain-language UI.
                    await refreshListings(); // NEW
                    if (navigation.panels.get('My listings').tab.getAttribute('aria-selected') === 'true') { ownDetail.replaceChildren(); await loadOwnListings(); } // NEW
                } else { // NEW
                    checkedOutcome = initialStatus.workflows?.activity ? outcome.state === 'unknown' : true; // NEW
                    view.status.textContent = outcome.state === 'unknown' ? 'No confirmation yet. Retry will send the same change.' : 'Confirmation pending.'; // NEW // CHANGE: plain-language UI.
                } // NEW
            } finally { publicChecking = false; if (!disposed) { renderPending(); updateControls(); } } // NEW
        } // NEW
        function renderPending() { // CHANGE
            pending.replaceChildren(); if (!submitted) return; pending.append(element('h4', 'Pending change'), element('p', 'Check status before retrying this change.')); // NEW // CHANGE: plain-language UI.
            pending.append(button('Check status', () => view.run(checkPublicOutcome), undefined, "Check whether this change was confirmed.")); // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            const retry = button('Retry submission', () => view.run(async () => { if (!checkedOutcome) return; const outcome = await service.operationStatus({ communityId: submitted.communityId, operationId: submitted.operationId }); if (outcome.state === 'unknown' || !initialStatus.workflows?.activity && outcome.state === 'awaiting-validation') await sendOriginal(); else { checkedOutcome = false; view.status.textContent = 'Status changed. Check again before retrying.'; renderPending(); } }), undefined, "Send the same change again."); retry.disabled = !checkedOutcome; retry.title = checkedOutcome ? 'Send the same change again.' : 'Check status before retrying.'; pending.append(retry); // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
        } // NEW
        const invalidate = () => { const wasOnline = currentStatus.online !== false; void refreshStatus().then(() => { if (initialStatus.workflows?.activity && !wasOnline && currentStatus.online) return checkPublicOutcome().then(() => recoverRequest?.()); }).catch(error => { if (!disposed) { currentStatus = { available: false, reason: error.message }; updateControls(); } }); }; // NEW
        for (const [bridge, names] of [[service, ['onStatus']], [root.trellisIdentity, ['onStatus', 'onLocked']]]) for (const name of names) { const dispose = bridge?.[name]?.(invalidate); if (dispose) view.onClose(dispose); } // NEW
        try { const raw = root.localStorage?.getItem(publicIntentKey); submitted = raw ? JSON.parse(raw) : null; } catch (_) { /* Missing browser storage prevents submission, while public discovery remains usable. */ } // NEW
        const draft = exchangeDrafts.get(listingDraftKey); // CHANGE
        selectedCommunity = options.communityId || draft?.communityId || submitted?.communityId || (communities.communities?.length === 1 ? communities.communities[0].id : ''); community.value = selectedCommunity; if (community.value !== selectedCommunity) selectedCommunity = ''; publishCommunity.value = draft?.communityId ?? selectedCommunity; baseline = values(); // CHANGE
        if (draft) { // NEW
            const [, type, _sourceIndex, _cropIndex, seeds, savedArea, title, details, sale, price, code, checked] = draft.values; // NEW
            const sourceIndex = String(gardenIndex(gardens, draft.garden)); draftStarted = true; step = 1;
            if (submitted) submittedFormValues = draft.submittedFormValues;
            [kind.value, garden.value, quantity.value, area.value, name.value, description.value, terms.value, amount.value, currency.value, confirmed.checked] = [type, sourceIndex, seeds, savedArea, title, details, sale, price, code, checked]; amount.step = priceStep(currency.value); // NEW
            respondingTo = draft.respondingTo; showResponse(); // NEW
            if (sourceIndex && garden.value === sourceIndex) { try { await loadGarden(sourceIndex); crop.value = String(choices.findIndex(row => row.cropRef === draft.choice?.cropRef && row.varietyRef === draft.choice?.varietyRef)); if (crop.value && publishCommunity.value && source?.canTrade) step = draft.step || 1; } catch (error) { view.status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; } } // NEW // CHANGE: plain-language UI.
        } // NEW
        renderPending(); updateRequestTracking(); updatePreview(); // CHANGE
        try { await refreshListings(); } catch (error) { view.status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; } // NEW // CHANGE: plain-language UI.
        if (initialStatus.workflows?.activity && submitted && currentStatus.online) void checkPublicOutcome().catch(error => { if (!disposed) view.status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; }); // NEW // CHANGE: plain-language UI.
        const matching = enhanced && root.TrellisSeedMatching.mount({
            ...links, panel: navigation.panels.get('Matches').panel, view, button, thumbnail: cropThumbnail, identityId, options,
            projects: (inventory.inventories || []).filter(row => !row.ownerIdentityId || row.ownerIdentityId === identityId), communities: communities.communities || [],
            open() { links.open(); navigation.activate('Matches',true); },
            request(m, option, projectId) {
                const { offer, seeds } = option;
                return openSeedRequest(offer, (m.want || option.want) ? { want: m.want || option.want, seeds } : null, offer.communityId, { offers: [offer] }, { ...option, projectId });
            },
            async respond(reply, projectId) {
                const index = gardens.findIndex(g => g.diagramId === projectId && g.canTrade);
                if (index < 0) throw new Error('Choose an owned garden with seed trading access.');
                if (draftStarted && values() !== baseline && !root.confirm('Replace your unfinished seed listing with this response?')) return;
                resetListing(); respondingTo = reply.want; draftStarted = true; publishCommunity.value = reply.want.communityId;
                publishCommunity.disabled = true; kind.value = 'offer'; kind.disabled = true;
                garden.value = String(index); await loadGarden(garden.value); if (disposed) return;
                const choiceIndex = choices.findIndex(c => S.key(c) === reply.stock.id);
                crop.value = choiceIndex >= 0 ? String(choiceIndex) : '';
                quantity.value = String(reply.seeds); showResponse(); showEditor(); updatePreview(); (gardenPicker?.control || garden).focus();
            }
        });
        if (matching) {
            const remove = service.onStatus?.(matching.invalidate); if (remove) view.onClose(remove);
            if (options.matchSeeds) navigation.activate('Matches');
            else if (options.seeds || options.communityId) navigation.activate('Browse');
        }
        return { ...privateDraft, matching, browse() { navigation.activate('Browse', true); }, offer() { showEditor('offer'); }, open(reference, action, line, slot) { editor.hidden = true; navigation.activate('My agreements'); return privateDraft.open?.(reference, action, line, slot); } }; // CHANGE
    } // NEW
    /** Private forms remain mounted through recoverable failures; only operation IDs leave the form for local tracking. */ // NEW
    function seedAgreementPanel(view, panel, initialStatus, references, reveal = () => {}) { // CHANGE
        const service = root.trellisExchange, identityId = initialStatus.identityId, section = element('section'), cards = new Map(); let disposed = false; // NEW
        section.setAttribute('aria-label', 'Private seed agreements'); section.append(element('h3', 'Your seed agreements')); panel.append(section); // NEW
        const workspace = element('div'), agreementList = element('div'), agreementDetails = element('div'); workspace.className = 'exchange-split exchange-agreements'; agreementList.className = 'exchange-list'; workspace.append(agreementList, agreementDetails); section.append(workspace); // NEW
        root.TrellisQuickstartCatalog?.bindControls({ 'exchange-agreements': agreementList }); // NEW: semantic guide targets retain native behavior.
        const empty = element('p', 'No reachable seed agreements. Existing threads appear when their garden authorities are available.'); section.append(empty); // NEW
        function lock() { disposed = true; for (const card of cards.values()) card.clear(); cards.clear(); section.replaceChildren(element('p', 'Log in again to open private agreements.')); } // NEW
        function mount(reference) { // NEW
            if (disposed || cards.has(reference.id)) return; empty.hidden = true; // NEW
            const article = element('article'), body = element('div'), summary = element('div'), actions = element('div'), tradeStatus = element('p'), thread = element('ol'), status = element('p'), form = element('form'), message = element('textarea'), pending = element('div'), nextAction = element('h4'); body.hidden = true; article.hidden = true; article.className = 'exchange-detail'; actions.className = 'exchange-actions'; nextAction.className = 'exchange-next-action'; status.setAttribute('role', 'status'); // CHANGE
            const useActivity = initialStatus.workflows?.activity, key = draftKey(identityId, 'trade', reference.id); // NEW
            const draft = exchangeDrafts.get(key) || {}; exchangeDrafts.set(key, draft); // CHANGE
            message.value = draft.message || ''; // NEW
            const trackingKey = 'trellis-exchange-private-pending-v1:' + identityId + ':' + reference.id; let online = initialStatus.online !== false, loaded = false, next = null, through = null, submitted = null, originalText = null, checked = false; const messages = new Map(); // NEW
            try { const raw = root.localStorage.getItem(trackingKey); if (raw) { const value = JSON.parse(raw); if (!/^[A-Za-z0-9_-]{1,160}$/.test(value.operationId)) throw new Error('Invalid saved operation.'); submitted = { operationId: value.operationId }; if (draft.messageOriginal?.operationId === submitted.operationId) originalText = draft.messageOriginal.text; } } catch (_) { status.textContent = 'Saved operation tracking is unavailable. Refresh this agreement before sending.'; online = false; } // NEW
            async function openCard(action, line, slot) { // NEW
                reveal(); // NEW: reveal the owning view before assigning focus from list entries or Activity shortcuts.
                workspace.classList.add('exchange-show-detail'); // NEW
                for (const card of cards.values()) { card.article.hidden = true; card.openButton.setAttribute('aria-pressed', 'false'); } article.hidden = false; open.setAttribute('aria-pressed', 'true'); // NEW
                body.hidden = false; await refresh(true, slot);
                if (article.hidden || slot && !slot.active()) return; // NEW
                const target = [...actions.querySelectorAll('[data-exchange-action]')].find(node => node.dataset.exchangeAction === action && (line === undefined || Number(node.dataset.exchangeLine) === line) && !node.disabled); // NEW
                (target || summary.querySelector('h4'))?.focus(); // CHANGE
                if (useActivity) void recoverPending(); // NEW
            } // NEW
            const open = button('Open seed agreement · ' + reference.name, () => view.run(() => openCard()), 'open'), refreshButton = button('Refresh agreement', () => view.run(refresh)), older = button('Older messages', () => view.run(() => readMessages(next)), "open"), mark = button('Mark thread read', () => view.run(async () => { await available(); const progress = await service.markRead({ agreementId: reference.id, through }); if (!disposed) status.textContent = progress.unread ? progress.unread + ' unread messages remain.' : 'Messages marked read.'; })); // NEW // CHANGE: shared button contract.
            message.rows = 3; message.maxLength = 10000; const send = button('Send private message', () => view.run(begin), "add", "Send the composed private message to this seed-agreement conversation."), check = button('Check message status', () => view.run(checkOutcome), undefined, "Check whether this message was confirmed."), retry = button('Retry message', () => view.run(async () => { if (!submitted || !checked || originalText === null) return; await available(); await deliver(); }), undefined, "Send the same message again."); // NEW // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            form.append(exchangeField('Private message · ' + reference.name, message), send); form.addEventListener('submit', event => { event.preventDefault(); void view.run(begin); }); message.addEventListener('input', () => { draft.message = message.value; controls(); }); // NEW
            pending.append(element('p', 'Check message status before retrying.'), check, retry); tradeStatus.setAttribute('role', 'status'); body.append(nextAction, actions, tradeStatus, summary, refreshButton, element('h4', 'Private messages'), thread, older, mark, form, pending, status); article.append(body); agreementDetails.append(article); open.classList.add('exchange-row'); agreementList.append(open); // CHANGE // CHANGE: plain-language UI.
            const back = button('Back to agreements', () => { workspace.classList.remove('exchange-show-detail'); article.hidden = true; open.focus(); }, "open"); back.classList.add('exchange-mobile-back'); body.prepend(back); // NEW // CHANGE: shared button contract.
            root.TrellisQuickstartCatalog?.bindSurface(article, 'exchange', { agreementId: reference.id }); article.dataset.quickstartTab = 'agreements'; root.TrellisQuickstartCatalog?.bindControls({ 'exchange-agreements': [summary, message], 'exchange-handover': [actions, nextAction, tradeStatus] }); // NEW: semantic guide targets retain native behavior.
            function controls() { send.disabled = !online || !loaded || !!submitted || !message.value.trim(); send.title = !online ? 'Reconnect before sending a message.' : !loaded ? 'Wait for the agreement conversation to load.' : submitted ? 'Check the pending message before sending another.' : !message.value.trim() ? 'Enter a private message before sending.' : 'Send the composed private message to this seed-agreement conversation.'; retry.title = !online ? 'Reconnect before retrying.' : !checked ? 'Check message status before retrying.' : originalText === null ? 'The original message cannot be retried here.' : 'Send the same message again.'; refreshButton.disabled = !online; older.hidden = !next; older.disabled = !online; mark.disabled = !online || !through; pending.hidden = !submitted; check.disabled = !online; retry.disabled = !online || !checked || originalText === null; } // NEW // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            async function available() { const current = await service.status({ operation: { kind: 'readThread', target: reference.id } }); if (disposed) throw new Error('The private view was closed.'); if (current.identityId !== identityId) { lock(); throw new Error('Your identity changed. Reopen The Grand Exchange.'); } online = current.available !== false && current.online !== false; controls(); if (!online) throw new Error(current.reason || 'The required agreement authority is unavailable.'); } // NEW
            async function readMessages(after) { // NEW
                await available(); const page = await service.thread({ agreementId: reference.id, ...(after ? { after } : {}), limit: 30 }); if (disposed) return; // NEW
                for (const entry of page.entries) messages.set(entry.id, entry); next = page.next; if (!after) through = page.through; // NEW
                thread.replaceChildren(...[...messages.values()].sort((left, right) => right.sequence - left.sequence).map(entry => element('li', (entry.actor === identityId ? 'You' : entry.actorName || 'Garden representative') + ': ' + entry.text))); controls(); // NEW
            } // NEW
            async function refresh(markOpened = false, slot) { // CHANGE
                await available(); const result = await service.list({ agreementId: reference.id }); if (disposed) return; const trade = result.trades?.[0]; if (!trade) throw new Error('The agreement is still loading.'); // NEW // CHANGE: plain-language UI.
                const heading = element('h4', 'Seed agreement · ' + trade.status); heading.tabIndex = -1; const lines = element('table'), header = element('tr'), tableScroll = element('div'); lines.className = 'exchange-workspace-table'; tableScroll.className = 'exchange-table-scroll'; ['Agreed transfer', 'Handover', 'Receipt'].forEach(label => header.append(element('th', label))); lines.append(header); // CHANGE
                trade.lines?.forEach((line, index) => { const row = element('tr'), outgoing = line.from && (trade.partyGardens?.[identityId] || []).some(garden => sameRef(garden, line.from)), title = line.name || trade.listingQuotes?.find(quote => quote.cropRef === line.cropRef)?.name || 'Seed line ' + (index + 1); row.append(element('td', (outgoing ? 'You give · ' : line.to ? 'You receive · ' : '') + title + ' · ' + line.seeds + ' seeds' + (outgoing && line.from.name ? ' from ' + line.from.name : !outgoing && line.to?.name ? ' to ' + line.to.name : '')), element('td', trade.handovers?.includes(index) ? 'Recorded' : 'Awaiting handover'), element('td', trade.receipts?.includes(index) ? 'Confirmed' : 'Awaiting receipt')); cropThumbnail(row.firstChild, title); lines.append(row); }); tableScroll.append(lines); summary.replaceChildren(heading, tableScroll); // NEW
                if (trade.listingQuotes?.length) { // CHANGE
                    const quotes = element('ul'); // CHANGE
                    for (const quote of trade.listingQuotes) { // CHANGE
                        const originalPrice = ' · ' + root.TrellisExchangeCore.seedTermsLabel(quote.terms);
                        quotes.append(element('li', (quote.name || quote.id) + ' · ' + quote.advertisedSeeds + ' seeds' + originalPrice + (quote.area ? ' · ' + quote.area : ''))); // CHANGE
                    } // CHANGE
                    summary.append(element('h5', 'Original availability quotes'), quotes); // CHANGE
                } // CHANGE
                if (trade.listingQuotes?.[0]?.arrangements) summary.append(element('p',trade.listingQuotes[0].arrangements));
                if (trade.pickupAddress) summary.append(element('p','Pickup address · '+trade.pickupAddress));
                if (trade.fulfillment) summary.append(element('p',root.TrellisFulfillmentCore.describe(trade.fulfillment)));
                if (trade.price) summary.append(element('p', 'Agreed seed price · ' + root.TrellisExchangeCore.seedTermsLabel({ kind: 'sale', price: trade.price }))); if (trade.pauseReason) summary.append(element('p', trade.pauseReason)); if (typeof trade.pickup === 'string') summary.append(element('p', 'Private pickup details: ' + trade.pickup)); // NEW
                if (trade.status === 'completed' && trade.price?.amount > 0 && activeExchange?.showContributions &&
                    trade.listingQuotes?.every(q => q.terms.kind === 'sale') && trade.lines.every(line => trade.partyGardens?.[identityId]?.some(g => sameRef(g, line.from)))) {
                    summary.append(button('Confirm payment received', () => activeExchange.showContributions({ type: 'seeds', agreementId: reference.id }), 'open'));
                }
                if (initialStatus.workflows?.seedRequests) tradeActions(trade); // CHANGE
                const next = result.activity?.action ? [...actions.querySelectorAll('[data-exchange-action]')].find(control => control.dataset.exchangeAction === result.activity.action && (result.activity.line === undefined || control.dataset.exchangeLine === String(result.activity.line))) : [...actions.querySelectorAll('[data-exchange-action]')].find(control => ['trade.accept', 'trade.handover', 'trade.receive', 'trade.amend.accept', 'trade.close.accept'].includes(control.dataset.exchangeAction)); // NEW
                nextAction.textContent = result.activity?.status || trade.pauseReason || (next ? 'Your next step: ' + next.textContent : 'Agreement status · ' + trade.status); if (next) { next.classList.add('exchange-primary'); actions.prepend(next); } // NEW

                if (result.activity?.update) summary.append(element('p', result.activity.update)); // NEW
                loaded = true; await readMessages(); // CHANGE
                if (markOpened === true && !article.hidden && (!slot || slot.active()) && initialStatus.workflows?.activity && result.activity?.through && result.activity.unread) void acknowledgeActivity(service, identityId, reference.id, result.activity.through).catch(error => { if (!disposed) status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; }); // NEW // CHANGE: plain-language UI.
                status.textContent = submitted ? 'Message confirmation pending.' : 'Private agreement refreshed.'; controls(); // NEW // CHANGE: plain-language UI.
            } // NEW
            const history = element('ol'), historyStatus = element('p'); let historyNext; // NEW
            if (useActivity && service.activityHistory) { // NEW
                const olderUpdates = button('Older updates', () => view.run(() => loadHistory(historyNext)), "open"); olderUpdates.hidden = true; // NEW // CHANGE: shared button contract.
                async function loadHistory(after) { // NEW
                    const page = await service.activityHistory({ agreementId: reference.id, ...(after ? { after } : {}) }); if (disposed) return; // NEW
                    if (!after) history.replaceChildren(); // NEW
                    history.append(...page.entries.map(entry => element('li', entry.message))); // NEW
                    historyNext = page.next; olderUpdates.hidden = !historyNext; historyStatus.textContent = history.children.length ? '' : 'No visible updates in this page.'; // NEW
                } // NEW
                body.append(button('Show agreement updates', () => view.run(() => loadHistory()), "open"), history, olderUpdates, historyStatus); // NEW // CHANGE: shared button contract.
            } // NEW
            const tradeKey = trackingKey + ':trade'; // CHANGE
            let tradeTracking = null, tradeOriginal = null, tradeChecked = false, tradeRunning = false; // CHANGE
            try { const saved = root.localStorage.getItem(tradeKey); if (saved) { tradeTracking = JSON.parse(saved); if (draft.tradeOriginal?.operationId === tradeTracking.operationId) tradeOriginal = draft.tradeOriginal; } } catch (_) { tradeStatus.textContent = 'Saved trade tracking is unavailable.'; } // CHANGE
            function clearTrade() { root.localStorage.removeItem(tradeKey); delete draft.tradeOriginal; tradeTracking = null; tradeOriginal = null; tradeChecked = false; } // CHANGE
            async function tradeOutcome() { // CHANGE
                if (!tradeTracking || tradeRunning) return; await available(); // CHANGE
                const result = await service.operationStatus({ agreementId: reference.id, operationId: tradeTracking.operationId }); // CHANGE
                if (disposed) return; // CHANGE
                tradeChecked = result.state === 'unknown'; // CHANGE
                if (['accepted', 'resolved', 'rejected', 'conflict'].includes(result.state) || result.state === 'unknown' && !tradeOriginal) { clearTrade(); await refresh(); } // CHANGE
                tradeStatus.textContent = root.TrellisUIMessages?.errorMessage(result.reason) || result.reason || (result.state === 'unknown' && !tradeOriginal ? 'No submitted trade action was found. Review the current agreement before another action.' : tradeChecked ? 'No confirmation found. You can retry the same change here.' : 'Operation outcome · ' + result.state); // CHANGE // CHANGE: plain-language UI. // CHANGE: plain-language UI.
                const retry = actions.querySelector('[data-trade-retry]'); if (retry) { retry.disabled = !tradeOriginal || !tradeChecked; retry.title = !tradeOriginal ? 'This change cannot be retried here.' : !tradeChecked ? 'Check status before retrying this change.' : 'Send the same change again.'; } // CHANGE // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            } // CHANGE
            async function submitTrade(kind, data) { // CHANGE
                if (tradeTracking || tradeRunning) throw new Error('Resolve the submitted trade action first.'); // CHANGE
                await available(); // CHANGE
                const operationId = root.crypto.randomUUID(); root.localStorage.setItem(tradeKey, JSON.stringify({ operationId })); // CHANGE
                tradeTracking = { operationId }; tradeOriginal = { kind, target: reference.id, operationId, data }; draft.tradeOriginal = tradeOriginal; appendTradeTracking(); // CHANGE
                await sendTrade(); // CHANGE
            } // CHANGE
            async function sendTrade() { // CHANGE
                if (!tradeOriginal || tradeRunning) return; tradeRunning = true; tradeChecked = false; // CHANGE
                try { // CHANGE
                    const result = await service.command(tradeOriginal); if (disposed) return; // CHANGE
                    if (['accepted', 'resolved'].includes(result.state)) clearTrade(); // CHANGE
                    await refresh(); tradeStatus.textContent = result.state === 'awaiting-validation' ? 'The trade action is awaiting source confirmation.' : 'Trade action accepted.'; // CHANGE
                } catch (error) { // CHANGE
                    if (disposed) return; tradeStatus.textContent = error.message; // CHANGE
                    try { // CHANGE: handover and other stock-affecting actions resolve exact outcomes before another operation ID is allowed.
                        const outcome = await service.operationStatus({ agreementId: reference.id, operationId: tradeTracking.operationId }); // CHANGE
                        if (['accepted', 'resolved', 'rejected', 'conflict'].includes(outcome.state) || !useActivity && outcome.state === 'unknown') { // CHANGE
                            clearTrade(); actions.replaceChildren(); await refresh(); // CHANGE
                        } else if (useActivity && outcome.state === 'unknown') { tradeChecked = true; const retry = actions.querySelector('[data-trade-retry]'); if (retry) retry.disabled = false; } // NEW // CHANGE
                    } catch (_) { /* Unavailable evidence preserves the submitted action. */ } // CHANGE
                    appendTradeTracking(); // CHANGE
                    throw error; // CHANGE
                } finally { tradeRunning = false; } // CHANGE
            } // CHANGE
            function appendTradeTracking() { // CHANGE
                if (!tradeTracking || actions.querySelector('[data-trade-retry]')) return; // CHANGE
                actions.querySelectorAll('button').forEach(control => { control.disabled = true; }); // CHANGE: unresolved stock intent leaves outcome and unchanged-retry controls as the permitted actions.
                const retry = button('Retry exact trade action', () => view.run(async () => { if (!tradeChecked) return; await available(); await sendTrade(); }), undefined, "Send the same change again."); // CHANGE // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
                retry.setAttribute('data-trade-retry', ''); retry.disabled = !tradeOriginal || !tradeChecked; retry.title = !tradeOriginal ? 'This change cannot be retried here.' : !tradeChecked ? 'Check status before retrying this change.' : 'Send the same change again.'; // CHANGE // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
                actions.append(button('Check change status', () => view.run(tradeOutcome), undefined, "Check whether this change was confirmed."), retry); // CHANGE // CHANGE: P2 tooltip scope and prerequisites. // CHANGE: plain-language UI.
            } // CHANGE
            function tradeActions(trade) { // CHANGE
                actions.replaceChildren(); if (trade.sourceSettlementPending) actions.append(element('p', 'Final settlement is waiting for one or more source inventories.')); if (trade.releasePending?.length) actions.append(element('p', 'Reservations are still being released at one or more sources.')); // CHANGE
                if (trade.handoverIntent) actions.append(element('p', 'Handover is awaiting its source outcome. Resolve it before taking another action.')); // CHANGE
                const own = garden => (trade.partyGardens?.[identityId] || []).some(row => sameRef(row, garden)); // CHANGE
                const decision = (label, kind, data, tooltip) => { const control = button(label, () => view.run(() => submitTrade(kind, data)), data.accept === false || kind === 'trade.cancel' || kind === 'trade.close.propose' ? 'danger' : 'add', tooltip); control.dataset.exchangeAction = kind; if (data.line !== undefined) control.dataset.exchangeLine = String(data.line); return control; }; // CHANGE: trade commands carry semantics independently of their display labels. // CHANGE: P2 tooltip scope and prerequisites.
                const active = ['accepted', 'paused', 'handing-over'].includes(trade.status); // CHANGE
                const delivered = ['delivered', 'awaiting-validation'].includes(trade.status); // CHANGE
                if (delivered && !trade.approvals.includes(identityId)) actions.append(decision('Accept request', 'trade.accept', { termsDigest: trade.termsDigest }, "Accept the exact displayed terms of this seed request.")); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                if (delivered && trade.approvals.includes(identityId)) actions.append(element('p', 'Waiting for the supplier to approve these terms.')); // CHANGE
                if (!trade.handovers.length && !trade.handoverIntent && !trade.amendmentStage && (active || delivered)) actions.append(decision('Cancel agreement', 'trade.cancel', { termsDigest: trade.termsDigest }, "Cancel this seed agreement before its remaining handovers.")); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                if (active && trade.handovers.length && trade.handovers.length < trade.lines.length && !trade.handoverIntent) { // CHANGE
                    if (!trade.closure) actions.append(decision('Suggest ending the remaining exchange', 'trade.close.propose', {}, "Propose closing the remaining undelivered lines of this seed agreement.")); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                    else { // CHANGE
                        if (trade.closure.proposedBy !== identityId) actions.append(decision('Accept partial closure', 'trade.close.accept', { proposalId: trade.closure.id }, "Accept the proposed closure of this agreement’s remaining lines.")); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                        actions.append(decision(trade.closure.proposedBy === identityId ? 'Withdraw partial closure' : 'Decline partial closure', 'trade.close.accept', { proposalId: trade.closure.id, accept: false }, trade.closure.proposedBy === identityId ? 'Withdraw your partial-closure proposal.' : 'Decline the other party’s partial-closure proposal.')); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                    } // CHANGE
                } // CHANGE
                trade.lines.forEach((line, index) => { // CHANGE
                    const pending = trade.handovers.includes(index); // CHANGE
                    if (active && !pending && !trade.amendmentStage && !trade.handoverIntent && !trade.closure && !trade.affectedLines?.includes(index) && own(line.from)) { // CHANGE
                        actions.append(decision('I handed over ' + line.seeds + ' ' + (line.name || 'seeds'), 'trade.handover', { line: index, termsDigest: trade.termsDigest }, 'Record handover of the entire seed quantity on line ' + (index + 1) + '.')); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                    } // CHANGE
                    if (pending && !trade.receipts.includes(index) && own(line.to)) { // CHANGE
                        const receive = button('I received ' + line.seeds + ' ' + (line.name || 'seeds'), () => view.run(async () => { // CHANGE
                            const source = await root.trellisInventories.read({ garden: line.to }); if (disposed || !actions.isConnected) return; // CHANGE
                            const options = cropChoices(source.workspaceReferences || source.references), match = options.findIndex(row => row.cropRef === line.cropRef && row.varietyRef === line.varietyRef); // CHANGE
                            const crop = select([{ id: '', label: 'Choose the receiving variety' }, ...options.map((row, i) => ({ id: String(i), label: row.label }))], draft.receipt?.line === index && draft.receipt.terms === trade.termsDigest ? draft.receipt.crop : match < 0 ? '' : String(match), value => { draft.receipt = { line: index, terms: trade.termsDigest, crop: value }; }); // CHANGE
                            actions.append(exchangeField('Receiving variety · line ' + (index + 1), crop), button('Confirm receipt', () => view.run(() => { // CHANGE
                                const chosen = crop.value !== '' && options[Number(crop.value)]; if (!chosen) throw new Error('Choose the receiving crop and variety.'); // CHANGE
                                return submitTrade('trade.receive', { line: index, termsDigest: trade.termsDigest, cropRef: chosen.cropRef, varietyRef: chosen.varietyRef }); // CHANGE
                            }), "add", "Confirm receipt of this entire seed line using the selected receiving variety.")); crop.focus(); // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                        }), 'open'); receive.dataset.exchangeAction = 'trade.receive'; receive.dataset.exchangeLine = String(index); actions.append(receive); // CHANGE // CHANGE: shared button contract.
                    } // CHANGE
                }); // CHANGE
                if (!trade.fulfillment && !trade.amendment && !trade.amendmentStage && !trade.handovers.length && !trade.handoverIntent && ['accepted', 'paused'].includes(trade.status)) { // CHANGE
                    actions.append(button('Prepare changed quantities', () => { // CHANGE
                        const form = element('form'), quantities = trade.lines.map((line, index) => { // CHANGE
                            const quantity = input(draft.amendment?.terms === trade.termsDigest ? draft.amendment.quantities[index] : line.seeds, () => {}, 'number'); quantity.addEventListener('input', () => { draft.amendment = { terms: trade.termsDigest, quantities: quantities.map(field => field.value) }; }); quantity.min = '1'; quantity.step = '1'; quantity.required = true; // CHANGE
                            form.append(exchangeField('Whole seed count · line ' + (index + 1), quantity)); return quantity; // CHANGE
                        }); // CHANGE
                        form.append(button('Submit proposed quantities', () => form.requestSubmit(), "add", "Submit the reviewed whole-seed quantities as an agreement amendment.")); // CHANGE // CHANGE: shared button contract. // CHANGE: P2 tooltip scope and prerequisites.
                        form.addEventListener('submit', event => { // CHANGE
                            event.preventDefault(); void view.run(() => submitTrade('trade.amend', { lines: trade.lines.map((line, index) => ({ ...line, seeds: Number(quantities[index].value) })) })); // CHANGE
                        }); // CHANGE
                        actions.append(form); quantities[0]?.focus(); // CHANGE
                    }, "open")); // CHANGE // CHANGE: shared button contract.
                } // CHANGE
                if (trade.amendment) { // CHANGE
                    actions.append(element('p', 'Proposed quantities · ' + trade.amendment.terms.lines.map(line => line.seeds).join(', '))); // CHANGE
                    const ownProposal = trade.amendment.proposedBy === identityId; // CHANGE
                    if (!ownProposal && !trade.amendment.approvals.includes(identityId)) actions.append(decision('Accept proposed quantities', 'trade.amend.accept', { proposalId: trade.amendment.id }, "Accept the proposed whole-seed quantities for this agreement.")); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                    actions.append(decision(ownProposal ? 'Withdraw proposed changes' : 'Decline proposed changes', ownProposal ? 'trade.amend.withdraw' : 'trade.amend.decline', { proposalId: trade.amendment.id }, ownProposal ? 'Withdraw your proposed quantity changes.' : 'Decline the other party’s proposed quantity changes.')); // CHANGE // CHANGE: P2 tooltip scope and prerequisites.
                } // CHANGE
                if (trade.amendmentStage) actions.append(element('p', 'The amendment is waiting for source accounting.')); // CHANGE
                if (trade.amendmentReason) actions.append(element('p', trade.amendmentReason)); // CHANGE
                appendTradeTracking(); // CHANGE
            } // CHANGE
            function completed() { root.localStorage.removeItem(trackingKey); submitted = null; checked = false; if (message.value === originalText) message.value = ''; draft.message = message.value; delete draft.messageOriginal; originalText = null; controls(); } // NEW
            async function deliver() { // NEW
                try { const result = await service.command({ kind: 'message', target: reference.id, operationId: submitted.operationId, data: { text: originalText } }); if (disposed) return; if (['accepted', 'resolved'].includes(result.state)) { completed(); await readMessages(); status.textContent = 'Private message accepted.'; } else status.textContent = 'Message confirmation pending. Check status before retrying.'; checked = false; controls(); } // NEW // CHANGE: plain-language UI.
                catch (error) { checked = false; if (!disposed) { status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; controls(); } throw error; } // NEW // CHANGE: plain-language UI.
            } // NEW
            async function begin() { // NEW
                await available(); if (submitted) throw new Error('Resolve the submitted message before sending another.'); if (!message.value.trim()) throw new Error('Enter a private message.'); // NEW
                const id = root.crypto.randomUUID(); root.localStorage.setItem(trackingKey, JSON.stringify({ operationId: id })); submitted = { operationId: id }; originalText = message.value; draft.messageOriginal = { operationId: id, text: originalText }; checked = false; controls(); // NEW
                try { await deliver(); } catch (error) { if (['EXCHANGE_NOT_QUALIFIED', 'EXCHANGE_UNSUPPORTED', 'EXCHANGE_INVALID_MESSAGE', 'EXCHANGE_COMMAND_REJECTED'].includes(error.code) || !useActivity && ['EXCHANGE_OFFLINE', 'EXCHANGE_ACCESS_DENIED', 'EXCHANGE_ACCESS_UNAVAILABLE'].includes(error.code)) { root.localStorage.removeItem(trackingKey); submitted = null; delete draft.messageOriginal; originalText = null; controls(); } throw error; } // NEW
            } // NEW
            async function checkOutcome() { // NEW
                if (!submitted) return; await available(); const result = await service.operationStatus({ agreementId: reference.id, operationId: submitted.operationId }); if (disposed) return; // NEW
                checked = !useActivity || result.state === 'unknown'; if (['accepted', 'resolved'].includes(result.state)) { completed(); await readMessages(); status.textContent = 'The private message was already accepted.'; } else if (['rejected', 'conflict'].includes(result.state) || useActivity && result.state === 'unknown' && originalText === null) { root.localStorage.removeItem(trackingKey); submitted = null; delete draft.messageOriginal; originalText = null; status.textContent = 'The private message was rejected. Your current draft is preserved.'; } else status.textContent = 'No confirmation yet. Reconnect, then check message status.'; controls(); // NEW // CHANGE: plain-language UI.
            } // NEW
            let recovering = false; // NEW
            async function recoverPending() { // NEW
                if (recovering || disposed || !online) return; recovering = true; // NEW
                try { if (tradeTracking) await tradeOutcome(); if (submitted) await checkOutcome(); } catch (error) { if (!disposed) status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; } finally { recovering = false; } // NEW // CHANGE: plain-language UI.
            } // NEW
            cards.set(reference.id, { article, openButton: open, open: openCard, dirty: () => !!message.value || !!tradeTracking, clear() { message.value = ''; messages.clear(); tradeOriginal = null; }, async update() { // CHANGE
                if (body.hidden || disposed) return; const wasOnline = online; // NEW
                try { await available(); if (useActivity && !wasOnline) await recoverPending(); } catch (error) { if (!disposed) { online = false; status.textContent = root.TrellisUIMessages?.errorMessage(error, "Could not complete this inventory or Exchange action.") || error.message; controls(); } } // CHANGE // CHANGE: plain-language UI.
            } }); controls(); // NEW
        } // NEW
        references.forEach(mount); const refreshList = button('Refresh seed agreements', () => view.run(async () => { const current = await service.list(); if (!disposed) (current.agreements || []).forEach(mount); })); section.append(refreshList); // NEW
        const statusDispose = service.onStatus?.(() => { for (const card of cards.values()) void card.update(); }); if (statusDispose) view.onClose(statusDispose); // NEW
        const lockedDispose = root.trellisIdentity?.onLocked?.(lock); if (lockedDispose) view.onClose(lockedDispose); // NEW
        const identityDispose = root.trellisIdentity?.onStatus?.(() => { void root.trellisIdentity.getSession().then(session => { if (session?.identityId !== identityId) lock(); }).catch(lock); }); if (identityDispose) view.onClose(identityDispose); // NEW
        view.onClose(() => { disposed = true; }); return { open(reference, action, line, slot) { mount(reference); slot?.attach(section); return cards.get(reference.id)?.open(action, line, slot); }, dirty: () => [...cards.values()].some(card => card.dirty()) }; // NEW
    } // NEW
    root.trellisExchange?.onOpenActivity?.(agreementId => { void openExchange({ activity: true, agreementId }).catch(showError); }); // NEW
    root.trellisIdentity?.onLocked?.(() => { exchangeDrafts.clear(); draftIdentity = undefined; }); // CHANGE
    root.trellisIdentity?.onStatus?.(() => { const identity = draftIdentity; if (identity) void root.trellisIdentity.getSession().then(session => { if (draftIdentity === identity && session?.identityId !== identity) { exchangeDrafts.clear(); draftIdentity = undefined; } }).catch(() => { if (draftIdentity === identity) { exchangeDrafts.clear(); draftIdentity = undefined; } }); }); // NEW // NEW
    async function openSeedSourcing(options) {
        const workspace = options.ui.editor.graph.__trellisOwnerWorkspace;
        if (!workspace) throw new Error('Open an owner year plan first.');
        workspace.assertCurrent();
        const view = modal('Seed sourcing · ' + options.year, options);
        const lock = root.trellisIdentity?.onLocked?.(view.destroy); if (lock) view.onClose(lock);
        const clear = root.trellisIdentity?.onStatus?.(() => {
            try { workspace.assertCurrent(); } catch (_) { view.destroy(); }
            if (workspace.managed) void root.trellisIdentity.getSession().then(current => {
                if (current?.identityId !== workspace.snapshot.owner.ownerIdentityId) view.destroy();
            }).catch(view.destroy);
        }); if (clear) view.onClose(clear);
        await view.run(() => root.TrellisSeedMatching.plan({ view, workspace, options, button, thumbnail: cropThumbnail, cropChoices, openExchange }));
    }
    function seedName(workspace, source) {
        if (!workspace || !source) return '';
        try {
            workspace.assertCurrent();
            return cropChoices(workspace.snapshot.workspaceReferences || workspace.snapshot.references).find(c=>S.key(c)===S.key(source))?.label;
        } catch (_) { return ''; }
    }
    root.TrellisInventories = Object.freeze({ showMenu, closeMenu, seedName, openSeedSourcing: options => openSeedSourcing(options).catch(showError), bindExchangeButton, openSeeds: options => openSeeds(options).catch(showError), openExchange: options => openExchange(options).catch(showError), openResource: async (ui, reference) => (await loadEvents()).openResource(ui, reference) }); // CHANGE: internal links reuse the same mounted Exchange and normal project-opening workflow.
    root.dispatchEvent(new CustomEvent('trellisInventoriesReady')); // NEW: a constructor-time splash can bind after plugins finish loading.
})(window); // NEW
