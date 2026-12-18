/** Common editor dialog and context-menu plumbing, independent of feature state. */
(function (root) {
    'use strict';
    const dialogZ = 2000000000;
    function elevateDialog(ui) {
        const dialog = ui?.dialog;
        if (dialog?.bg?.style) dialog.bg.style.zIndex = String(dialogZ - 1);
        if (dialog?.container?.style) dialog.container.style.zIndex = String(dialogZ);
    }

    // Contributors can arrive before the registry when loading a saved plugin selection.
    let waiting;
    function registerContextMenu(ui, contributor) {
        function install() {
            if (!root.TrellisContextMenu) return;
            root.TrellisContextMenu.install(ui);
            root.TrellisContextMenu.register(contributor);
        }
        if (root.TrellisContextMenu) return install();
        if (waiting) { waiting.push(install); return; }
        if (typeof mxscript !== 'function') return;
        const callbacks = waiting = [install];
        function finish() {
            if (callbacks !== waiting) return;
            waiting = null;
            for (const callback of callbacks) callback();
        }
        mxscript('plugins/garden_planner_plugins/Trellis_Context_Menu.js', finish, null, null, true, finish);
    }
    root.TrellisPluginUI = Object.freeze({ dialogZ, elevateDialog, registerContextMenu });
})(window);
