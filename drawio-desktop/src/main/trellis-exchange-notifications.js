/** Local notification preferences and authorized click routing; OS delivery stays at the Electron boundary. */ // NEW
import { createExchangeAlertTracker } from './trellis-exchange-activity-index.js'; // NEW

export function createExchangeNotifications({ store, Notification, session, acceptsWork, windows, canNotifyWindow, isReadyWindow, createWindow, bindWindowLoad, now = Date.now, onError = () => {} }) { // NEW
    const alerts = createExchangeAlertTracker({ now }), active = new Set(); // NEW
    const current = captured => { const value = session(); return acceptsWork() && value?.identityId === captured.identityId && value.generation === captured.generation; }; // NEW
    /** Opting in starts a fresh baseline; preference changes never announce the existing backlog. */ // NEW
    function preferences(identityId, desktop) { // NEW
        const key = Buffer.from(identityId).toString('base64url'); // NEW
        if (desktop !== undefined && (store.get(key) === true) !== desktop) { store.set(key, desktop); alerts.arrivals({ identityId }, false, []); } // NEW
        return { desktop: store.get(key) === true }; // NEW
    } // NEW
    /** Refreshes can cross logout or restart boundaries, so dispatch and delayed clicks recheck the captured session. */ // NEW
    async function poll(refresh) { // NEW
        if (!session() || !acceptsWork()) return; // NEW
        const { session: confirmed, rows, complete } = await refresh(); // NEW
        if (!current(confirmed)) return; // NEW
        const arrived = alerts.arrivals(confirmed, preferences(confirmed.identityId).desktop, rows || [], complete); // NEW
        if (!arrived.length || !Notification.isSupported()) return; // NEW
        const notification = new Notification({ title: 'Trellis', body: 'You have new Grand Exchange activity.' }); active.add(notification); // NEW
        notification.on('close', () => active.delete(notification)); // NEW
        notification.on('failed', (_event, reason) => { active.delete(notification); onError(new Error(reason || 'Windows notification delivery failed.')); }); // NEW
        notification.on('click', () => { // NEW
            if (!current(confirmed)) return; // NEW
            const existing = windows().find(win => canNotifyWindow(win) && isReadyWindow(win)), win = existing || createWindow(); // NEW
            const open = () => { if (current(confirmed) && canNotifyWindow(win)) win.webContents.send('trellisExchangeOpenActivity', arrived[0]); }; // NEW
            if (existing) open(); else bindWindowLoad(win, open); // NEW
            if (win.isMinimized()) win.restore(); win.show(); win.focus(); // NEW
        }); // NEW
        notification.show(); return notification; // NEW
    } // NEW
    return { preferences, poll, close() { for (const notification of active) notification.close(); active.clear(); } }; // NEW
} // NEW
