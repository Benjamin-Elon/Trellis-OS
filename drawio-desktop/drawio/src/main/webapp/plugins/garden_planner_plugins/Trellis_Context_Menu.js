/**
 * Trellis Plugin: Deterministic Context Menu Dispatcher
 *
 * - Provides window.TrellisContextMenu for Trellis-owned context menu contributors.
 * - Calls the host editor's original popup factory once, then runs Trellis contributors in priority order.
 * - Keeps contributor ordering independent of plugin script load timing.
 */
(function () {
    if (typeof window === 'undefined') return;

    function createTrellisContextMenuRegistry() {
        const contributorsById = Object.create(null);
        const handlers = new WeakMap(); let current = null; // CHANGE: factories and graph-capturing contributors belong to their handler.

        function getOrderedContributors(entry = current) { // CHANGE
            const contributors = Object.assign(Object.create(null), contributorsById, entry?.contributors); // CHANGE: pre-install registrations remain defaults.
            return Object.keys(contributors) // CHANGE
                .map(function (id) { return contributors[id]; }) // CHANGE
                .sort(function (a, b) {
                    const priorityDelta = Number(a.priority || 0) - Number(b.priority || 0);
                    return priorityDelta || String(a.id).localeCompare(String(b.id));
                });
        }

        return {
            install: function (ui) {
                const graph = ui && ui.editor && ui.editor.graph;
                const nextPopupMenuHandler = graph && graph.popupMenuHandler;
                if (!nextPopupMenuHandler) return this;

                let entry = handlers.get(nextPopupMenuHandler); // CHANGE
                if (!entry) { // CHANGE: capture a host factory exactly once, even after installing another editor.
                    entry = { editorUi: ui, baseFactory: nextPopupMenuHandler.factoryMethod, contributors: Object.create(null) }; handlers.set(nextPopupMenuHandler, entry); // CHANGE
                    nextPopupMenuHandler.factoryMethod = function (menu, cell, evt) { // CHANGE
                        if (typeof entry.baseFactory === 'function') entry.baseFactory.apply(this, arguments); // CHANGE
                        getOrderedContributors(entry).forEach(function (contributor) { // CHANGE
                            try { contributor.addItems(menu, cell, evt, entry.editorUi); } // CHANGE
                            catch (error) { window.console?.error('Trellis context menu contributor error:', contributor.id, error); } // CHANGE
                        }); // CHANGE
                    }; // CHANGE
                    nextPopupMenuHandler.__trellisContextMenuDispatcherInstalled = true; // CHANGE
                } // CHANGE
                entry.editorUi = ui; current = entry; // CHANGE: legacy install(ui); register(...) pairs remain scoped to that editor.
                return this;
            },

            register: function (contributor) {
                if (!contributor || !contributor.id || typeof contributor.addItems !== 'function') return;
                (current ? current.contributors : contributorsById)[String(contributor.id)] = { // CHANGE
                    id: String(contributor.id),
                    priority: Number(contributor.priority || 0),
                    addItems: contributor.addItems
                };
            },

            _getOrderedIdsForTests: function () {
                return getOrderedContributors().map(function (contributor) { return contributor.id; });
            }
        };
    }

    window.TrellisContextMenu = window.TrellisContextMenu || createTrellisContextMenuRegistry();

    if (typeof Draw !== 'undefined' && Draw.loadPlugin) {
        Draw.loadPlugin(function (ui) {
            window.TrellisContextMenu.install(ui);
        });
    }
})();
