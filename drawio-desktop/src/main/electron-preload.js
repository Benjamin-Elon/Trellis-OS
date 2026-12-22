// Trellis changes: preload file-system bridge, file-watch listener cleanup, and app-info/release bridge for renderer plugins.
console.log('[Preload] Script running');

const {
    contextBridge,
    ipcRenderer
} = require("electron");

let reqId = 1;
const documentRequestPrefix = 'trellis:' + globalThis.crypto.randomUUID() + ':'; // NEW: a delayed old-document reply must never resolve a new-document request with the same counter.
const loadingConnection = ipcRenderer.invoke('trellisLoading', { method: 'connect', documentId: documentRequestPrefix }).catch(error => { // CHANGE
    if (/No handler registered for ['"]trellisLoading['"]/.test(error.message || '')) { console.warn('Trellis loading scheduling is unavailable until the application is fully restarted.'); return null; } // NEW: a renderer reload can pick up new sources while an older main process is still running.
    throw error; // NEW: invalid senders and retired document capabilities remain errors.
}); // NEW
loadingConnection.catch(error => console.warn('Trellis loading connection:', error.message)); // NEW
contextBridge.exposeInMainWorld('trellisLoading', { // NEW
    async request(method, payload = {}) { if (!['begin', 'pause', 'resume', 'finish', 'state'].includes(method)) throw new Error('Unsupported loading operation.'); const connection = await loadingConnection; if (!connection) return { id: null, supported: false }; return ipcRenderer.invoke('trellisLoading', { ...payload, method, session: connection.session }); }, // CHANGE
    onState(callback) { // NEW
        const publish = ({ visible, minimized, running }) => callback({ visible, minimized, running }); // NEW: document capabilities remain inside the isolated preload.
        let active = true; const listener = (_event, value) => { void loadingConnection.then(connection => { if (active && connection && value.session === connection.session) publish(value); }).catch(() => {}); }; // CHANGE
        ipcRenderer.on('trellisLoadingState', listener); void loadingConnection.then(value => { if (active && value) publish(value); }).catch(() => {}); // CHANGE
        return () => { active = false; ipcRenderer.removeListener('trellisLoadingState', listener); }; // NEW
    } // NEW
}); // NEW
let reqInfo = {};
let fileChangedListeners = {};
let msgListeners = {};

function ensureMsgListener(action) {
	if (msgListeners[action] != null) return;

	msgListeners[action] = [];

	ipcRenderer.on(action, function(event, args)
	{
		var listeners = msgListeners[action];

		if (action === 'isModified' && listeners.length === 0)
		{
			const payload = typeof args === 'object' && args ? args : { uniqueId: args }; // NEW
			if (payload.phase !== 'cancel') ipcRenderer.send('isModified-result', { isModified: false, draftPath: null, uniqueId: payload.uniqueId, snapshotId: 'preload-empty', snapshotValid: payload.snapshotId === 'preload-empty' }); // CHANGE: startup dialogs preserve the bounded private close handshake.
			return;
		}

		for (var i = 0; i < listeners.length; i++)
		{
			listeners[i](args);
		}
	});
}

ensureMsgListener('isModified'); // Trellis compatibility: startup dialogs still need the window close handshake.

// (ADD)
function requestViaIPC(msg, callback, error, onDirectory) {
  msg.reqId = documentRequestPrefix + reqId++; // CHANGE: callback-owned requests always use this document's namespace, including callers supplying an old ID.
  reqInfo[msg.reqId] = { callback, error, onDirectory };
  if (msg.action === 'watchFile') {
    fileChangedListeners[msg.path] = msg.listener;
    delete msg.listener;
  }
  else if (msg.action === 'unwatchFile') {
    delete fileChangedListeners[msg.path];
  }
  ipcRenderer.send('rendererReq', msg);
}


// Single, merged response handler
ipcRenderer.on('mainResp', (event, resp) => {
	try {
	  if (typeof resp.reqId === 'string' && resp.reqId.startsWith('trellis:') && !resp.reqId.startsWith(documentRequestPrefix)) return; // NEW: do not forward retired identity responses into the replacement document either.
	  const cbEntry = reqInfo[resp.reqId];
	  if (cbEntry) {
		// Classic window.electron.request(...) path (core editor)
		if (resp.error) cbEntry.error(resp.msg, resp.e);
		else cbEntry.callback(resp.data);
		delete reqInfo[resp.reqId];
	  } else {
		// No pending callback: assume postMessage-originated request
		window.postMessage(
		  { reqId: resp.reqId, data: resp.data, error: resp.error || null },
		  '*'
		);
	  }
	} catch (e) {
	  console.error('[Preload] mainResp handling error:', e);
	}
  });
  

ipcRenderer.on('fileChanged', (event, resp) => 
{
	var listener = fileChangedListeners[resp.path];
	
	if (listener)
	{
		listener(resp.curr, resp.prev);
	}
});

contextBridge.exposeInMainWorld(
	'electron', {
	  // simplified: use shared helper
	  request: (msg, callback, error) => requestViaIPC(msg, callback, error),
  
	  registerMsgListener: function(action, callback)
	  {
		ensureMsgListener(action);
		msgListeners[action].push(callback); // Trellis compatibility: keep a single preload listener per main-process action.
	  },
	  sendMessage: function(action, args)
	  {
		ipcRenderer.send(action, args);
	  },
	  listenOnce: function(action, callback)
	  {
		ipcRenderer.once(action, function(event, args)
		{
		  callback(args);
		});
	  }
	}
  );

contextBridge.exposeInMainWorld('trellisApp', {
	getInfo() {
		return new Promise((resolve, reject) => {
			requestViaIPC(
				{ action: 'getTrellisAppInfo' },
				(data) => resolve(data || {}),
				(msg) => reject(new Error(msg || 'getTrellisAppInfo failed'))
			);
		});
	},
	getReleases() {
		return new Promise((resolve, reject) => {
			requestViaIPC(
				{ action: 'getTrellisReleases' },
				(data) => resolve(Array.isArray(data) ? data : []),
				(msg) => reject(new Error(msg || 'getTrellisReleases failed'))
			);
		});
	},
	restoreBuiltInDatabase() {
		return new Promise((resolve, reject) => {
			requestViaIPC(
				{ action: 'restoreBuiltInTrellisDatabase' },
				(data) => resolve(data || {}),
				(msg) => reject(new Error(msg || 'restoreBuiltInTrellisDatabase failed'))
			);
		});
	},
	getDatabaseInfo() {
		return new Promise((resolve, reject) => {
			requestViaIPC(
				{ action: 'getTrellisDatabaseInfo' },
				(data) => resolve(data || {}),
				(msg) => reject(new Error(msg || 'getTrellisDatabaseInfo failed'))
			);
		});
	}
});

contextBridge.exposeInMainWorld('trellisShare', {
	listCanvases: () => sharingRequest('listCanvases'), // NEW: read the registry without an open graph.
	setContext: payload => sharingRequest('setContext', payload), // NEW
	setupCanvas: payload => sharingRequest('setupCanvas', payload), // NEW
	reshareCanvas: payload => sharingRequest('reshareCanvas', payload), // CHANGE: reviewed retained-project cutover.
	createInviteBlock: payload => sharingRequest('createInviteBlock', payload), // NEW
	createDeviceInvite: payload => sharingRequest('createDeviceInvite', payload), // NEW
	joinCanvas: payload => sharingRequest('joinCanvas', payload), // NEW
	requestMembership: payload => sharingRequest('requestMembership', payload), // NEW
	collaborationAction: payload => sharingRequest('collaborationAction', payload), // NEW: file-bound object coordination.
	activityAction: payload => sharingRequest('activityAction', payload), // NEW: independent signed status messages.
	editingDiagnostic: payload => sharingRequest('editingDiagnostic', payload), // CHANGE: bounded operational events never carry editor field values.
	onActivity(listener) { // NEW
		if (typeof listener !== 'function') throw new Error('An activity listener is required.'); // NEW
		const receive = (_event, snapshot) => listener(snapshot); // NEW
		ipcRenderer.on('trellisShareActivity', receive); // NEW
		return () => ipcRenderer.removeListener('trellisShareActivity', receive); // NEW
	}, // NEW
	listRequests: payload => sharingRequest('listRequests', payload), // NEW
	getStatus: () => sharingRequest('getStatus', {}), // NEW
	setPaused: payload => sharingRequest('setPaused', payload), // NEW
	storeCropArtwork: payload => sharingRequest('storeCropArtwork', payload),
	saveAsset: payload => sharingRequest('saveAsset', payload), // NEW
	exportHistory: payload => sharingRequest('exportHistory', payload), // NEW
	importHistory: payload => sharingRequest('importHistory', payload), // NEW
	historyStorage: payload => sharingRequest('historyStorage', payload), // NEW
	recovery: payload => sharingRequest('recovery', payload), // NEW
	onStatus(listener) { // NEW: return explicit subscription cleanup to each plugin.
		if (typeof listener !== 'function') throw new Error('A sharing status listener is required.');
		const receive = (_event, status) => listener(status);
		ipcRenderer.on('trellisShareStatus', receive);
		return () => ipcRenderer.removeListener('trellisShareStatus', receive);
	},
	getSyncthingShareInfo(opts = {}) {
		return new Promise((resolve, reject) => {
			requestViaIPC(
				{ action: 'getTrellisSyncthingShareInfo', diagramPath: opts.diagramPath || null },
				(data) => resolve(data || {}),
				(msg) => reject(new Error(msg || 'getTrellisSyncthingShareInfo failed'))
			);
		});
	},
	openEmailDraft(payload = {}) {
		return new Promise((resolve, reject) => {
			requestViaIPC(
				{ action: 'openTrellisEmailDraft', to: payload.to || '', subject: payload.subject || '', body: payload.body || '' },
				(data) => resolve(data || {}),
				(msg) => reject(new Error(msg || 'openTrellisEmailDraft failed'))
			);
		});
	}
});
function sharingRequest(method, payload = {}) { // NEW
	return new Promise((resolve, reject) => requestViaIPC({ action: 'trellisShare', method, payload }, resolve, message => reject(new Error(message || 'Sharing request failed'))));
}
/** Fixed identity/library operations reuse the existing request/response transport. */ // NEW
function identityRequest(action, method, payload = {}, onDirectory) {
	return new Promise((resolve, reject) => requestViaIPC({ action, method, payload }, resolve, (message, details) => {
		// contextBridge also strips custom Error fields. Send the cursor failure as plain data across both boundaries.
		if (action === 'trellisGardenCommunities' && method === 'browse' && details?.code === 'PROOF_ROOT_CHANGED') {
			return reject({ message, code: details.code });
		}
		const error = new Error(message || 'Trellis request failed');
		if (['trellisExchange', 'trellisMemberHub', 'trellisJournal', 'trellisEvents'].includes(action) && typeof details?.code === 'string') error.code = details.code;
		reject(error);
	}, onDirectory));
}
contextBridge.exposeInMainWorld('trellisCityData', { // NEW: results contain no credentials or raw daily history.
    address: payload => identityRequest('trellisCityData', 'address', payload), // NEW: manual Photon searches only.
    climate: payload => identityRequest('trellisCityData', 'climate', payload), // NEW: keyless historical data only.
    lookup: payload => identityRequest('trellisCityData', 'lookup', payload), // NEW
    generate: payload => identityRequest('trellisCityData', 'generate', payload), // NEW
    cancel: payload => identityRequest('trellisCityData', 'cancel', payload), // NEW
    onProgress(listener) { // NEW
        if (typeof listener !== 'function') throw new Error('A city progress listener is required.'); // NEW
        const receive = (_event, value) => listener(value); ipcRenderer.on('trellisCityDataProgress', receive); // NEW
        return () => ipcRenderer.removeListener('trellisCityDataProgress', receive); // NEW
    } // NEW
}); // NEW
contextBridge.exposeInMainWorld('trellisCropData', { // NEW: credentials never enter the renderer.
    suggest: payload => identityRequest('trellisCropData', 'suggest', payload), // NEW
    illustrate: payload => identityRequest('trellisCropData', 'illustrate', payload),
    generate: payload => identityRequest('trellisCropData', 'generate', payload), // NEW
    cancel: payload => identityRequest('trellisCropData', 'cancel', payload), // NEW
    onProgress(listener) { // NEW
        if (typeof listener !== 'function') throw new Error('A crop progress listener is required.'); // NEW
        const receive = (_event, value) => listener(value); ipcRenderer.on('trellisCropDataProgress', receive); // NEW
        return () => ipcRenderer.removeListener('trellisCropDataProgress', receive); // NEW
    } // NEW
}); // NEW
contextBridge.exposeInMainWorld('trellisApiKeys', { // NEW: deliberately no read/export method.
    status: () => identityRequest('trellisApiKeys', 'status'),
    save: payload => identityRequest('trellisApiKeys', 'save', payload),
    remove: payload => identityRequest('trellisApiKeys', 'remove', payload)
});
contextBridge.exposeInMainWorld('trellisInvitations', { // NEW
    reviewCommunity: payload => identityRequest('trellisInvitations', 'reviewCommunity', payload),
    joinCommunity: payload => identityRequest('trellisInvitations', 'joinCommunity', payload),
    describe: payload => identityRequest('trellisInvitations', 'describe', payload), // NEW
    classify: payload => identityRequest('trellisInvitations', 'classify', payload), // NEW
    preview: payload => identityRequest('trellisInvitations', 'preview', payload), // NEW
    createProject: payload => identityRequest('trellisInvitations', 'createProject', payload), // NEW
    createCommunity: payload => identityRequest('trellisInvitations', 'createCommunity', payload), // NEW
    accept: payload => identityRequest('trellisInvitations', 'accept', payload), // NEW
    poll: payload => identityRequest('trellisInvitations', 'poll', payload), // NEW
    approve: payload => identityRequest('trellisInvitations', 'approve', payload), // NEW
    list: () => identityRequest('trellisInvitations', 'list'), // NEW
    revoke: payload => identityRequest('trellisInvitations', 'revoke', payload), // NEW
}); // NEW
contextBridge.exposeInMainWorld('trellisConnections', { // NEW
    status: () => identityRequest('trellisConnections', 'status'),
    resume: payload => identityRequest('trellisConnections', 'resume', payload), // NEW // NEW
    begin: payload => identityRequest('trellisConnections', 'begin', payload), // NEW
    connect: payload => identityRequest('trellisConnections', 'connect', payload), // NEW
    poll: payload => identityRequest('trellisConnections', 'poll', payload), // NEW
    approve: payload => identityRequest('trellisConnections', 'approve', payload), // NEW
    cancel: payload => identityRequest('trellisConnections', 'cancel', payload), // NEW
    takeLink: payload => identityRequest('trellisConnections', 'takeLink', payload),
    onLink(listener) { const receive = () => listener(); ipcRenderer.on('trellisConnectionLink', receive); return () => ipcRenderer.removeListener('trellisConnectionLink', receive); } // NEW
}); // NEW
// Each registration owns its own disposer, even for repeated callbacks.
// Only data crosses the bridge. Never forward Electron's event object.
function identitySubscriptions(channel, withPayload) {
	const subscriptions = new Set();
	const report = error => console.error('Identity subscriber failed', channel, error);
	function receive(_event, data) {
		for (const subscription of [...subscriptions]) {
			if (!subscriptions.has(subscription)) continue;
			try {
				const result = withPayload ? subscription(data) : subscription();
				if (result && typeof result.then === 'function') Promise.resolve(result).catch(report);
			} catch (error) { report(error); }
		}
	}
	return listener => {
		if (typeof listener !== 'function') throw new TypeError('An identity listener is required.');
		const subscription = (...args) => listener(...args);
		if (!subscriptions.size) ipcRenderer.on(channel, receive);
		subscriptions.add(subscription);
		return () => {
			if (subscriptions.delete(subscription) && !subscriptions.size) ipcRenderer.removeListener(channel, receive);
		};
	};
}

contextBridge.exposeInMainWorld('trellisIdentity', {
    startupSession: typeof ipcRenderer.sendSync === 'function' ? ipcRenderer.sendSync('trellisPreferenceSession') : null, // NEW: a read-only native snapshot also covers source-mode parser initialization.
    taskReadState: payload => identityRequest('trellisIdentity', 'taskReadState', payload), // NEW
    onDevicePreferences(listener) { const receive=(_event,value) => listener(value); ipcRenderer.on('trellisNativePreferences',receive); return () => ipcRenderer.removeListener('trellisNativePreferences',receive); }, // NEW
    devicePreferences: payload => identityRequest('trellisIdentity', 'devicePreferences', payload), // NEW
    getProfileSyncStatus: () => identityRequest('trellisIdentity', 'getProfileSyncStatus'), // NEW
    retryProfileSync: () => identityRequest('trellisIdentity', 'retryProfileSync'), // NEW
    onProfileSyncStatus(listener) { // NEW
        if (typeof listener !== 'function') throw new Error('A profile status listener is required.'); // NEW
        const receive = (_event, value) => listener(value); ipcRenderer.on('trellisProfileSyncStatus', receive); return () => ipcRenderer.removeListener('trellisProfileSyncStatus', receive); // NEW
    }, // NEW // NEW
	getProfile: payload => identityRequest('trellisIdentity', 'getProfile', payload), // NEW
	saveProfile: payload => identityRequest('trellisIdentity', 'saveProfile', payload), // NEW
	getStartupState: () => identityRequest('trellisIdentity', 'getStartupState'), // NEW
	acceptLicense: payload => identityRequest('trellisIdentity', 'acceptLicense', payload), // NEW
	list: () => identityRequest('trellisIdentity', 'list'),
	getSession: () => identityRequest('trellisIdentity', 'getSession'),
	create: payload => identityRequest('trellisIdentity', 'create', payload),
	unlock: payload => identityRequest('trellisIdentity', 'unlock', payload),
	lock: () => identityRequest('trellisIdentity', 'lock'),
	getDevices: () => identityRequest('trellisIdentity', 'getDevices'),
	changePassword: payload => identityRequest('trellisIdentity', 'changePassword', payload),
	removeDevice: payload => identityRequest('trellisIdentity', 'removeDevice', payload),
	onStatus: identitySubscriptions('trellisIdentityStatus', true),
	onLocked: identitySubscriptions('trellisIdentityLocked', false)
});
contextBridge.exposeInMainWorld('trellisGardenJoin', { // NEW
	preview: payload => identityRequest('trellisGardenJoin', 'preview', payload), // NEW
	openFile: () => identityRequest('trellisGardenJoin', 'openFile'), // NEW
	start: payload => identityRequest('trellisGardenJoin', 'start', payload), // NEW
	list: payload => identityRequest('trellisGardenJoin', 'list', payload), // NEW
	resume: payload => identityRequest('trellisGardenJoin', 'resume', payload), // NEW
	prepareOpen: payload => identityRequest('trellisGardenJoin', 'prepareOpen', payload), // NEW
	prepare: payload => identityRequest('trellisGardenJoin', 'prepare', payload), // NEW
	complete: payload => identityRequest('trellisGardenJoin', 'complete', payload) // NEW
}); // NEW
contextBridge.exposeInMainWorld('trellisInviteMail', { // NEW
	status: () => identityRequest('trellisInviteMail', 'status'), // NEW
	begin: payload => identityRequest('trellisInviteMail', 'begin', payload), // NEW
	confirm: payload => identityRequest('trellisInviteMail', 'confirm', payload), // NEW
	prepare: payload => identityRequest('trellisInviteMail', 'prepare', payload), // NEW
	send: payload => identityRequest('trellisInviteMail', 'send', payload), // NEW
	clear: payload => identityRequest('trellisInviteMail', 'clear', payload) // NEW
}); // NEW
contextBridge.exposeInMainWorld('trellisGardenCommunities', {
    membership: payload => identityRequest('trellisGardenCommunities', 'membership', payload), // NEW
    coordination: payload => identityRequest('trellisGardenCommunities', 'coordination', payload), // NEW // NEW
	image: payload => identityRequest('trellisGardenCommunities', 'image', payload), // NEW
	browse: payload => identityRequest('trellisGardenCommunities', 'browse', payload), // NEW
	list: payload => identityRequest('trellisGardenCommunities', 'list', payload), // CHANGE: narrow optional browsing scope.
	create: payload => identityRequest('trellisGardenCommunities', 'create', payload), // NEW
	update: payload => identityRequest('trellisGardenCommunities', 'update', payload), // NEW
	addGarden: payload => identityRequest('trellisGardenCommunities', 'addGarden', payload), // NEW
	decideAdmission: payload => identityRequest('trellisGardenCommunities', 'decideAdmission', payload), // NEW
	detachGarden: payload => identityRequest('trellisGardenCommunities', 'detachGarden', payload), // NEW
	describeGarden: payload => identityRequest('trellisGardenCommunities', 'describeGarden', payload), // NEW
	setAdministrators: payload => identityRequest('trellisGardenCommunities', 'setAdministrators', payload), // NEW
	requestAccess: payload => identityRequest('trellisGardenCommunities', 'requestAccess', payload), // NEW
	decideAccess: payload => identityRequest('trellisGardenCommunities', 'decideAccess', payload), // NEW
	listRequests: () => identityRequest('trellisGardenCommunities', 'listRequests'), // NEW
	listDirectoryReviews: payload => identityRequest('trellisGardenCommunities', 'listDirectoryReviews', payload), // CHANGE
	resolveDirectoryReview: payload => identityRequest('trellisGardenCommunities', 'resolveDirectoryReview', payload), // CHANGE
	requestBackup: payload => identityRequest('trellisGardenCommunities', 'requestBackup', payload), // CHANGE
	decideBackup: payload => identityRequest('trellisGardenCommunities', 'decideBackup', payload), // CHANGE
	listBackups: payload => identityRequest('trellisGardenCommunities', 'listBackups', payload), // CHANGE
	onStatus(listener) { const receive = () => listener(); ipcRenderer.on('trellisGardenCommunitiesStatus', receive); return () => ipcRenderer.removeListener('trellisGardenCommunitiesStatus', receive); } // NEW
}); // NEW
contextBridge.exposeInMainWorld('trellisMapStorage', {
    onLibraryChange(listener) {
        const receive=(_event,id)=>listener(id);
        ipcRenderer.on('trellisLibraryMapChanged',receive);
        return ()=>ipcRenderer.removeListener('trellisLibraryMapChanged',receive);
    },
    request: (method, payload) => ipcRenderer.invoke('trellisMapStorage', method, payload) }); // NEW
contextBridge.exposeInMainWorld('trellisGardenLibrary', {
    projectImages: payload => identityRequest('trellisGardenLibrary', 'projectImages', payload), // NEW
    setProjectImage: payload => identityRequest('trellisGardenLibrary', 'setProjectImage', payload), // NEW
    preview: payload => identityRequest('trellisGardenLibrary', 'preview', payload), // NEW: read-only visual projection for visible library entries.
    onOpenProgress(listener) { const receive = (_event, value) => listener(value); ipcRenderer.on('trellisGardenOpenProgress', receive); return () => ipcRenderer.removeListener('trellisGardenOpenProgress', receive); }, // NEW
    detachOpenProgress: requestId => ipcRenderer.send('trellisGardenOpenProgressCancel', requestId), // NEW
	saveLocalProject: payload => identityRequest('trellisGardenLibrary', 'saveLocalProject', payload),
    prepareOpen: payload => identityRequest('trellisGardenLibrary', 'prepareOpen', payload), // NEW: selected-garden verification retains account ownership. // NEW
    recipeSources: () => identityRequest('trellisGardenLibrary', 'recipeSources'), recipeSource: payload => identityRequest('trellisGardenLibrary', 'recipeSource', payload), // CHANGE
    referenceTemplates: () => identityRequest('trellisGardenLibrary', 'referenceTemplates'), sendReferenceProposal: payload => identityRequest('trellisGardenLibrary', 'sendReferenceProposal', payload), // NEW
	dismissAccessNotice: payload => identityRequest('trellisGardenLibrary', 'dismissAccessNotice', payload), // NEW
	list: payload => identityRequest('trellisGardenLibrary', 'list', payload), // CHANGE: optional targeted read after an edit.
	create: payload => identityRequest('trellisGardenLibrary', 'create', payload),
	completeStarter: payload => identityRequest('trellisGardenLibrary', 'completeStarter', payload), // NEW
	importCurrent: payload => identityRequest('trellisGardenLibrary', 'importCurrent', payload),
	rename: payload => identityRequest('trellisGardenLibrary', 'rename', payload),
	setSuffix: payload => identityRequest('trellisGardenLibrary', 'setSuffix', payload), // NEW
	onNaming(listener) { // NEW
		const receive = async (_event, payload) => { // NEW
			try { const result = await listener(payload); if (payload.uniqueId) ipcRenderer.send('trellisProjectNaming-result', { ...result, uniqueId: payload.uniqueId }); } // NEW
			catch (error) { if (payload.uniqueId) ipcRenderer.send('trellisProjectNaming-result', { uniqueId: payload.uniqueId, error: error.message }); } // NEW
		}; // NEW
		ipcRenderer.on('trellisProjectNaming', receive); return () => ipcRenderer.removeListener('trellisProjectNaming', receive); // NEW
	}, // NEW
	duplicate: payload => identityRequest('trellisGardenLibrary', 'duplicate', payload),
	download: payload => identityRequest('trellisGardenLibrary', 'download', payload),
	setOffline: payload => identityRequest('trellisGardenLibrary', 'setOffline', payload),
	removeLocal: payload => identityRequest('trellisGardenLibrary', 'removeLocal', payload), // CHANGE
	actions: payload => identityRequest('trellisGardenLibrary', 'actions', payload), // NEW
	trash: payload => identityRequest('trellisGardenLibrary', 'trash', payload), // NEW
	restore: payload => identityRequest('trellisGardenLibrary', 'restore', payload), // NEW
	purge: payload => identityRequest('trellisGardenLibrary', 'purge', payload), // NEW
	leave: payload => identityRequest('trellisGardenLibrary', 'leave', payload), // NEW
	listTrash: () => identityRequest('trellisGardenLibrary', 'listTrash'), // NEW
	onRetiring(listener) { // NEW
		const receive = async (_event, payload) => { // NEW
			try { ipcRenderer.send('trellisProjectRetiring-result', { ...await listener(payload), uniqueId: payload.uniqueId }); } // NEW
			catch (error) { ipcRenderer.send('trellisProjectRetiring-result', { uniqueId: payload.uniqueId, error: error.message }); } // NEW
		}; // NEW
		ipcRenderer.on('trellisProjectRetiring', receive); return () => ipcRenderer.removeListener('trellisProjectRetiring', receive); // NEW
	}, // NEW
	listLocal: () => identityRequest('trellisGardenLibrary', 'listLocal'), // NEW
	selectLocalFolder: () => identityRequest('trellisGardenLibrary', 'selectLocalFolder'), // NEW
	cities: () => identityRequest('trellisGardenLibrary', 'cities'), // NEW
	getCurrencyPreference: () => identityRequest('trellisGardenLibrary', 'getCurrencyPreference'),
	setCurrencyPreference: payload => identityRequest('trellisGardenLibrary', 'setCurrencyPreference', payload),
	getReferenceCity: () => identityRequest('trellisGardenLibrary', 'getReferenceCity'), // NEW
	setReferenceCity: payload => identityRequest('trellisGardenLibrary', 'setReferenceCity', payload) // NEW
});
contextBridge.exposeInMainWorld('trellisInventories', { // NEW
    procurementRead: payload => identityRequest('trellisInventories', 'procurementRead', payload), // NEW
    procurementMatches: payload => identityRequest('trellisInventories', 'procurementMatches', payload),
    procurementCommand: payload => identityRequest('trellisInventories', 'procurementCommand', payload), // NEW
    procurementCatalogues: payload => identityRequest('trellisInventories', 'procurementCatalogues', payload), // NEW
    procurementPublish: payload => identityRequest('trellisInventories', 'procurementPublish', payload), // NEW
    list: () => identityRequest('trellisInventories', 'list'), // NEW
    read: payload => identityRequest('trellisInventories', 'read', payload), // NEW
    saveSeeds: payload => identityRequest('trellisInventories', 'saveSeeds', payload), // NEW
    approveEquipment: payload => identityRequest('trellisInventories', 'approveEquipment', payload),
    saveEquipment: payload => identityRequest('trellisInventories', 'saveEquipment', payload), // CHANGE
    savePlan: payload => identityRequest('trellisInventories', 'savePlan', payload), // CHANGE: the shared annual plan is private accepted owner state.
    csaPreview: payload => identityRequest('trellisInventories', 'csaPreview', payload) // NEW
}); // NEW
contextBridge.exposeInMainWorld('trellisJournal', Object.fromEntries(['summary', 'markRead', 'markAllRead', 'read', 'list', 'entry', 'upload', 'media', 'saveDraft', 'publish', 'unpublish', 'remove', 'operationStatus', 'recovery'].map(method => [method, payload => identityRequest('trellisJournal', method, payload)]))); // CHANGE
contextBridge.exposeInMainWorld('trellisEvents', Object.fromEntries(['status', 'list', 'read', 'roster', 'command', 'upload', 'media', 'recovery', 'resolveLink', 'resources', 'announcementTargets', 'announce', 'contact', 'operationStatus'].map(method => [method, payload => identityRequest('trellisEvents', method, payload)]))); // NEW: project roles and paths are verified natively.
contextBridge.exposeInMainWorld('trellisMemberHub', { // NEW: native authority remains behind a narrow method allowlist.
    ...Object.fromEntries(['summary', 'inbox', 'members', 'directory', 'memberDetails', 'answerInquiry', 'renameConversation', 'conversation', 'startConversation', 'messageDraft', 'send', 'edit', 'beginEdit', 'renewEdit', 'endEdit', 'remove', 'markRead', 'setMuted', 'cancelQueued', 'operationStatus', 'notificationPreferences', 'refresh'].map(method => [method, payload => identityRequest('trellisMemberHub', method, payload)])), // CHANGE
    onStatus(listener) { const receive = () => listener(); ipcRenderer.on('trellisMemberHubStatus', receive); return () => ipcRenderer.removeListener('trellisMemberHubStatus', receive); },
    onOpen(listener) { const receive = (_event, target) => listener(target); ipcRenderer.on('trellisMemberHubOpen', receive); return () => ipcRenderer.removeListener('trellisMemberHubOpen', receive); }
}); // NEW
contextBridge.exposeInMainWorld('trellisContributions', {
    overview: payload => identityRequest('trellisContributions', 'overview', payload),
    command: payload => identityRequest('trellisContributions', 'command', payload)
});
ipcRenderer.on('trellisCsaDirectory', (_event, result) => {
    if (result.reqId?.startsWith(documentRequestPrefix)) reqInfo[result.reqId]?.onDirectory?.(result.data);
});
contextBridge.exposeInMainWorld('trellisExchange', { // NEW
    status: payload => identityRequest('trellisExchange', 'status', payload), // CHANGE // NEW
    list: payload => identityRequest('trellisExchange', 'list', payload), // NEW
    command: payload => identityRequest('trellisExchange', 'command', payload), // NEW
    estimate: payload => identityRequest('trellisExchange', 'estimate', payload), // CHANGE
    operationStatus: payload => identityRequest('trellisExchange', 'operationStatus', payload), // NEW
    inbox: payload => identityRequest('trellisExchange', 'inbox', payload), // NEW
    thread: payload => identityRequest('trellisExchange', 'thread', payload), // NEW
    markRead: payload => identityRequest('trellisExchange', 'markRead', payload), // NEW
    shippingQuote: payload => identityRequest('trellisExchange', 'shippingQuote', payload),
    setup: payload => identityRequest('trellisExchange', 'setup', payload || {}),
    settings: payload => identityRequest('trellisExchange', 'settings', payload),
    seedMatches: payload => identityRequest('trellisExchange', 'seedMatches', payload),
    csaMatches: (payload, onDirectory) => identityRequest('trellisExchange', 'csaMatches', payload, onDirectory),
    csaList: payload => identityRequest('trellisExchange', 'csaList', payload), // NEW
    csaRead: payload => identityRequest('trellisExchange', 'csaRead', payload), // NEW
    csaPending: payload => identityRequest('trellisExchange', 'csaPending', payload), // NEW
    csaRetry: payload => identityRequest('trellisExchange', 'csaRetry', payload), // NEW
    activityHistory: payload => identityRequest('trellisExchange', 'activityHistory', payload), // NEW
    ackActivity: payload => identityRequest('trellisExchange', 'ackActivity', payload), // NEW
    onOpenActivity(listener) { const receive = (_event, agreementId) => listener(agreementId); ipcRenderer.on('trellisExchangeOpenActivity', receive); return () => ipcRenderer.removeListener('trellisExchangeOpenActivity', receive); }, // NEW
    notifications: payload => identityRequest('trellisExchange', 'notifications', payload), // CHANGE
    onStatus(listener) { const receive = () => listener(); ipcRenderer.on('trellisExchangeStatus', receive); return () => ipcRenderer.removeListener('trellisExchangeStatus', receive); } // NEW
}); // NEW
contextBridge.exposeInMainWorld('trellisField', { status: () => identityRequest('trellisField', 'status', {}) }); // CHANGE: automatic providers own transfers and commits.

  

contextBridge.exposeInMainWorld(
    'process', {
		type: process.type,
		versions: process.versions
	}
);

// (ADD) fsBridge: promise-based wrappers over your existing IPC actions
contextBridge.exposeInMainWorld('fsBridge', {
	readText(absPath) {
		return new Promise((resolve, reject) => {
		  requestViaIPC(
			{ action: 'readFile', filename: absPath, encoding: 'utf8' },
			(data) => resolve(({ ok: true, data })),    // wrap result
			(msg) => reject(new Error(msg || 'readText failed')) // clearer error
		  );
		});
	  },

	writeText(absPath, content) {
		return new Promise((resolve, reject) => {
		requestViaIPC(
			{ action: 'writeFile', path: absPath, data: String(content ?? ''), enc: 'utf8' },
			() => resolve(({ ok: true })),  // wrap result
			(msg) => reject(new Error(msg || 'writeFile failed'))
		);
		});
	},

	async openAndReadText(filters = [{ name: 'Text', extensions: ['txt','log','md','json','csv'] }]) {
		const filePaths = await new Promise((resolve, reject) => {
			requestViaIPC(
				{ action: 'showOpenDialog', filters, properties: ['openFile'] },
				(paths) => resolve(Array.isArray(paths) ? paths : []),
				(msg) => reject(new Error(msg || 'showOpenDialog failed'))
			  );

		});
	  
		if (!filePaths.length) return ({ ok: false, canceled: true }); // resolve canceled
	  
		const filePath = filePaths[0];
		const data = await new Promise((resolve, reject) => {
		  requestViaIPC(
			{ action: 'readFile', filename: filePath, encoding: 'utf8' },
			(txt) => resolve(txt),
			(msg) => reject(new Error(msg || 'openAndReadText failed')) // consistent msg
		  );
		});
	  
		return ({ ok: true, filePath, data }); // include ok flag
	  },

	  

	  unwatchFile(absPath) {
		return new Promise((resolve, reject) => {
		  requestViaIPC(
			{ action: 'unwatchFile', path: absPath },
			() => resolve(({ ok: true })),  // return {ok:true}
			(msg) => reject(new Error(msg || 'unwatchFile failed'))
		  );
		});
	  },
	  
	  // ( ADD) keep parity with unwatch
	  watchFile(absPath, listener) {
		if (typeof listener !== 'function') return;
		requestViaIPC({ action: 'watchFile', path: absPath, listener }, () => {}, () => {});
	  },
    });



contextBridge.exposeInMainWorld('trellisReferenceDatabase', { request(method, payload = {}) { return new Promise((resolve, reject) => requestViaIPC({ action: 'trellisReferences', method, payload }, resolve, message => reject(new Error(message)))); } }); // NEW: fixed in-memory reference API, separate from the local maintenance database.
contextBridge.exposeInMainWorld('trellisHistory', { request(method, payload = {}) { return new Promise((resolve, reject) => requestViaIPC({ action: 'trellisHistory', method, payload }, resolve, message => reject(new Error(message)))); } }); // NEW: document-scoped operations; no renderer SQL or destructive migration commands.
// (ADD): SQLite bridge
contextBridge.exposeInMainWorld('dbBridge', {
	/**
	 * Open a database and receive a handle id.
	 * @param {string} dbPath absolute path to .sqlite/.db
	 * @param {object} [opts] { readOnly?: boolean, pragma?: object }
	 * @returns {Promise<{ ok: true, dbId: string }>}
	 */
	resolvePath(opts = {}) {
		return new Promise((resolve, reject) => {
		  requestViaIPC(
			{
			  action: 'dbResolvePath',
			  seedRelPath: (opts.seedRelPath == null) ? null : String(opts.seedRelPath),
			  dbName: String(opts.dbName || 'Trellis_database.sqlite'),
			  reset: !!opts.reset,
			  createIfMissing: !!opts.createIfMissing
			},
			(data) => resolve({ ok: true, dbPath: data.dbPath }),
			(msg)  => reject(new Error(msg || 'dbResolvePath failed'))
		  );
		});
	  },	  
	  

	open(dbPath, opts = {}) {
	  return new Promise((resolve, reject) => {
		requestViaIPC(
		  { action: 'dbOpen', dbPath, readOnly: !!opts.readOnly, fileMustExist: opts.fileMustExist !== false, pragma: opts.pragma || null },
		  (data) => resolve({ ok: true, dbId: data.dbId }),
		  (msg)  => reject(new Error(msg || 'dbOpen failed'))
		);
	  });
	},
  
	/**
	 * Close a previously opened database.
	 */
	close(dbId) {
	  return new Promise((resolve, reject) => {
		requestViaIPC(
		  { action: 'dbClose', dbId },
		  () => resolve({ ok: true }),
		  (msg) => reject(new Error(msg || 'dbClose failed'))
		);
	  });
	},
  
	/**
	 * Run a SELECT and get all rows.
	 * @returns {Promise<{ ok:true, rows:any[] }>}
	 */
	query(dbId, sql, params = undefined) {
	  return new Promise((resolve, reject) => {
		requestViaIPC(
		  { action: 'dbQuery', dbId, sql, params },
		  (rows) => resolve({ ok: true, rows }),
		  (msg)  => reject(new Error(msg || 'dbQuery failed'))
		);
	  });
	},
  
	/**
	 * Run an INSERT/UPDATE/DELETE.
	 * @returns {Promise<{ ok:true, changes:number, lastInsertRowid:string }>}
	 */
	exec(dbId, sql, params = undefined) {
	  return new Promise((resolve, reject) => {
		requestViaIPC(
		  { action: 'dbExec', dbId, sql, params },
		  (info) => resolve({ ok: true, changes: info.changes, lastInsertRowid: info.lastInsertRowid }),
		  (msg)   => reject(new Error(msg || 'dbExec failed'))
		);
	  });
	},
  
	/**
	 * Read a pragma value, e.g. journal_mode.
	 * @returns {Promise<{ ok:true, value:any }>}
	 */
	pragma(dbId, name) {
	  return new Promise((resolve, reject) => {
		requestViaIPC(
		  { action: 'dbPragma', dbId, name },
		  (value) => resolve({ ok: true, value }),
		  (msg)   => reject(new Error(msg || 'dbPragma failed'))
		);
	  });
	}
  });
	
  
console.log('[Preload] window.electron and fsBridge exposed');

// =======================================================
// (ADD) : postMessage bridge for contextIsolation=true
// =======================================================
window.addEventListener('message', (event) => {
	// Only accept messages from same window
	if (event.source !== window) return;
	const msg = event.data;
	if (!msg || typeof msg.type !== 'string') return;
  
	// 1. Handle electron requests from injected bridge
	if (msg.type === 'electron-request') {
		try {
		  const payload = msg.args && typeof msg.args === 'object' ? msg.args : {};
		  // payload must include reqId (injector supplies it)
		  ipcRenderer.send('rendererReq', payload);
		} catch (e) {
		  console.error('[PreloadBridge] Failed to forward electron-request:', e);
		}
	  }


	// 2. Handle fs-readText (example action)
	if (msg.type === 'fs-readText') {
	  try {
		const { path, reqId } = msg;
		ipcRenderer.send('rendererReq', { action: 'readFile', filename: path, encoding: 'utf8', reqId });
	  } catch (e) {
		console.error('[PreloadBridge] Failed to forward fs-readText:', e);
	  }
	}
  });

  console.log('[PreloadBridge] postMessage bridge active');
