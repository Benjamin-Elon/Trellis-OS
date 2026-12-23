import { gardenDraftsDisabled } from './trellis-draft-policy.js'; // CHANGE
import './trellis-asset-scheme.cjs'; // NEW
import { prepareExportAssets } from './trellis-export-assets.js'; // NEW
import { createAssetBroker, saveReceivedAsset } from './trellis-asset-policy.js'; // NEW
import { readBounded, readPhoto, LIMITS, diagnostic, parseJson, textLimit, validateJson } from './trellis-input-policy.js'; // NEW
// Trellis changes: file-system/database bridges, file-watch lifecycle management, forked support/update URLs, updater guards, app-info/release metadata.
/*
 * Trellis update progress change (2026-06-24):
 * Download-only updater progress uses guarded helpers with indeterminate fallback,
 * percent/speed detail text, and controlled cleanup/error UI.
 */

import {mapNetwork,mapTransport} from './trellis-map-network.js';
import { createLibraryMaps } from './trellis-library-maps.js';
import { createMapManager, mapAccess } from './trellis-map-manager.js'; // NEW
import fs from 'fs';
import { randomUUID } from 'node:crypto'; // NEW: independent restores retain distinct recovery files even within one clock tick.
import { promises as fsProm } from 'fs';
import { createNativeFileWriter } from './trellis-native-file-writer.js'; // CHANGE
import { diagramDocument } from './trellis-share-protocol.js'; // NEW
import { createServiceWork, waitUntil } from './trellis-service-work.js';
import path from 'path';
import url, { fileURLToPath } from 'url'; // CHANGE: validate file requests before allowing local resources.
import {
	Menu as menu, shell, dialog, session, screen, net,
	clipboard, nativeImage, ipcMain, app, BrowserWindow, Tray, safeStorage, protocol, Notification // CHANGE: OS-protect temporary device pairing credentials.
} from 'electron';
import crc from 'crc';
import zlib from 'zlib';
import log from 'electron-log';
import { program } from 'commander';
import elecUpPkg from 'electron-updater';
const { autoUpdater } = elecUpPkg;
import { PDFDocument } from '@cantoo/pdf-lib';
import Store from 'electron-store';
import ProgressBar from 'electron-progressbar';
import contextMenu from 'electron-context-menu';
import { spawn } from 'child_process';
import { disableUpdate as disUpPkg } from './disableUpdate.js';
import { createFileWatchRegistry } from './fileWatchRegistry.js';
import { createTrellisSplashBackgroundSelector } from './trellis-splash-backgrounds.js';
import { createSyncthingService } from './trellis-syncthing-service.js'; // NEW
import { createWindowsSyncNotice } from './trellis-windows-sync.js';
import { createSharingTray, createSharingGroup, setSharingStartup } from './trellis-sharing-tray.js'; // NEW
import { assertSharingFileAccess } from './trellis-sharing-files.js'; // NEW: generic filesystem IPC must not expose service credentials.
import { createIdentityService } from './trellis-identity-service.js';
import { createProfileSyncService } from './trellis-profile-sync-service.js'; // NEW // NEW
import { createCityDataService } from './trellis-city-data-service.js'; // NEW: desktop weather generation requires no Python runtime.
import { createCropDataService } from './trellis-crop-data-service.js'; // NEW: native crop generation uses private profile credentials.
import { createGardenLibraryService } from './trellis-garden-library-service.js'; // NEW
import { createGardenJoinService, invitationFileExtension, isInvitationFile, readGardenInvitationFile } from './trellis-garden-join-service.js'; // CHANGE
import { createInviteMail } from './trellis-invite-mail.js'; // NEW
import { createGardenCommunityService } from './trellis-garden-community-service.js'; // NEW
import { createFieldWorker } from './trellis-field-worker.js'; // NEW
import { createFieldService } from './trellis-field-service.js'; // NEW
import { createDeviceConnections } from './trellis-device-connections.js'; // NEW
import { createInvitationExchanges } from './trellis-invitation-exchanges.js'; // NEW
import { createInventoryService } from './trellis-inventory-service.js'; // NEW
import { createCsaService } from './trellis-csa-service.js'; // NEW
import { createExchangeService } from './trellis-exchange-service.js'; // NEW
import { createContributions } from './trellis-contributions.js';
import { contributionCheckout } from './trellis-contribution-checkout.js';
let contributionService;
import { createJournalService } from './trellis-journal-service.js'; // NEW
import { createEventsService } from './trellis-events-service.js'; // NEW
import { createMemberHubService } from './trellis-member-hub-service.js'; // NEW
import { createMobileGateway } from './trellis-mobile-gateway.js'; // NEW
import { createExchangeNotifications } from './trellis-exchange-notifications.js'; // CHANGE
import { createExchangeCoordinator } from './trellis-exchange-coordinator.js'; // NEW
import { createExchangeRates } from './trellis-exchange-rates.js'; // NEW
import { EventEmitter } from 'node:events'; // NEW
import { createLifecycleCoordinator, requestWindowReply, cleanupClosedWindow, lastWindowPolicy } from './trellis-lifecycle.js'; // NEW
import { createLoadingController } from './trellis-loading.js'; // NEW
import { developmentLaunch, handleDevelopmentRestart, attachDevelopmentTerminal } from './trellis-development.js';

const loadingWindows = new Map(); // NEW: only editor windows may acquire temporary full-speed scheduling.
// Regional data stays local to one signed-in identity and one open project. // NEW
let membershipSequence = 0; // NEW
/** Diagnostic event fields are fixed at call sites. Never include paths, coordinates or account identifiers. */ // NEW
function traceMembership(phase, fields) {
    if (process.env.TRELLIS_MEMBERSHIP_TRACE === '1') console.info('MEMBERSHIP',JSON.stringify({time:Date.now(),id:++membershipSequence,phase,...fields}));
}
const mapOnline=()=>net.isOnline();
const pendingMapUpdates=new Map();
function notifyLibraryMap(identity,id) {
    if(identityService?.session()?.identityId!==identity || pendingMapUpdates.has(id)) return;
    pendingMapUpdates.set(id,setTimeout(()=>{
        pendingMapUpdates.delete(id);
        if(identityService?.session()?.identityId!==identity) return;
        for(const win of windowsRegistry) if(canNotifyWindow(win)) win.webContents.send('trellisLibraryMapChanged',id);
    },200).unref());
}
// A Windows cost check owns a short-lived PowerShell process. Finish outstanding
// checks on Quit without waiting for any map downloads or starting another probe.
const mapCostChecks = createServiceWork('Map network checks');
const networkCost = mapNetwork(mapOnline);
const regionalMaps=createMapManager({notify:notifyLibraryMap,online:mapOnline,
    networkCost: (...args) => mapCostChecks.stopped ? Promise.resolve('offline') : mapCostChecks.track(() => networkCost(...args)),
    diagnostic:(event,detail)=>log.info('Regional maps:',event,detail),
    fetchMap:mapTransport(session)});
const mapAuthorization=createServiceWork('Map authorization');
const libraryMaps=createLibraryMaps({
    manager:regionalMaps, library:()=>gardenLibraryService, track:work=>mapAuthorization.track(work),
    session:()=>lifecycle.acceptsWork?identityService?.session():null,
    base:()=>path.join(app.getPath('userData'),'trellis-maps'),
    opened:file=>[...sharingWindowPaths.values()].includes(file),notify:notifyLibraryMap
});
ipcMain.handle('trellisMapStorage', async (event, method, payload) => {
    if (!lifecycle.acceptsWork || event.sender.isDestroyed()) return null;
    if (!validateSender(event.senderFrame) || event.senderFrame !== event.sender.mainFrame) throw Error('Invalid map sender.');
    const session = identityService?.session(), file = sharingWindowPaths.get(event.sender.id);
    if(method==='activity') {libraryMaps.activity(payload);return true;}
    if(method==='libraryTile' || method==='footprint') return libraryMaps.read(method,payload);
    if(method==='resume' && (!session?.identityId || !file)) return false; // NEW
    if (!session?.identityId || !file) throw Error('Open a saved project to use regional maps.');
    const current = () => lifecycle.acceptsWork && !event.sender.isDestroyed() && session.identityId === identityService?.session()?.identityId &&
        session.generation === identityService?.session()?.generation && sharingWindowPaths.get(event.sender.id) === file;
    const senderId=event.sender.id;
    const access=()=>mapAuthorization.track(async()=>{
        if(!current()) throw Object.assign(Error('Map session expired.'),{code:'ABORT_ERR'});
        const service=await getScopedSharingService(senderId,file);
        mapAuthorization.assertActive();
        if(!current()) throw Object.assign(Error('Map session expired.'),{code:'ABORT_ERR'});
        const {state,managed}=await service.mapDocument(senderId,file);
        mapAuthorization.assertActive();
        return mapAccess(state,session.identityId,managed);
    });
    if(method!=='tile' && method!=='range') traceMembership('storage',{window:event.sender.id,generation:session.generation}); // NEW
    const result = await regionalMaps.request({
        base:path.join(app.getPath('userData'),'trellis-maps'), identity:session.identityId, access, current,
        choose:()=>showOpenDialog(undefined,[{name:'Offline raster map',extensions:['pmtiles','mbtiles']}],['openFile'])
    },method,payload).catch(error=>{
        if (!current() && (error.code==='ABORT_ERR' || error.message==='Map session expired.' || error.message==='Expired map request.')) return null;
        throw error;
    });
    return current() ? result : null;
});
ipcMain.handle('trellisLoading', (event, input) => { // NEW
    if (!validateSender(event.senderFrame) || event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid loading sender.'); // NEW
    const controller = loadingWindows.get(event.sender.id); if (!controller) throw new Error('Loading window is unavailable.'); // NEW
    return controller.request(input); // NEW
}); // NEW

// (ADD): SQLite
import Database from 'better-sqlite3';
import { createHistoryService } from './trellis-history-service.js'; // NEW
let historyService = null; // NEW
/** One main-process connection serializes all document history and compaction. */ // NEW
function getHistoryService() { // NEW
    if (!historyService) historyService = createHistoryService({ Database, dbPath: getLiveDbPath('Trellis_history.sqlite'), beforeOpen: () => closeRegisteredDbsForPath(getLiveDbPath('Trellis_history.sqlite')) }); // NEW
    return historyService; // NEW
} // NEW
import { createReferenceDatabaseService } from './trellis-reference-database.js'; // NEW
const referenceDatabases = createReferenceDatabaseService({ Database, readDefaults: () => new Database(ensureSeededDb(TRELLIS_BUILT_IN_DB_REL_PATH, getLiveDbPath()), { readonly: true, fileMustExist: true }) }); // CHANGE: materialize ASAR catalog bytes before native SQLite opens its read-only defaults.

const fileWatchRegistry = createFileWatchRegistry();
let sharingService = null; // NEW
let sharingTray = null; // NEW
let sharingTrayCreation = null; // NEW: concurrent Share/Join requests must not create duplicate trays.
const sharingEvents = new EventEmitter(); // CHANGE: one tray subscription observes all transports.
let configuredIdentities = []; // NEW: installed, non-revoked identities determine background eligibility.
let backgroundReady = null, backgroundFailureShown = false, identityRefreshTask = null, backgroundInitializing = false; // NEW
const sharingWindowPaths = new Map(); // NEW: bind sharing IPC to the caller's watched document.
const sharingWindowServices = new Map(); // NEW: scoped status routing reuses a validated identity generation instead of scanning its catalog on each heartbeat.
const assetContexts = new Map(); // NEW
const assetBroker = createAssetBroker({ currentContext: id => sharingWindowPaths.has(id) ? JSON.stringify([sharingWindowPaths.get(id), assetContexts.get(id)]) : null, readImage: async (id, input) => (await getScopedSharingService(id)).readAsset(id, input, true) }); // NEW
const identityTransports = new Map(); // NEW: each identity has a separate daemon and registry.
let profileSyncService = null; // NEW
let identityService = null, gardenLibraryService = null, gardenJoinService = null, gardenCommunityService = null, fieldService = null, inventoryService = null, exchangeService = null, memberHubService = null, journalService = null, eventsService = null, identityRefreshTimer = null; // CHANGE
let inviteMailService = null;
let developmentMarketMode, developmentMarket;
function marketplaceRequest(args, native, onDirectory) {
    return developmentMarket ? developmentMarket.request(args, native, onDirectory) : native();
} // NEW
let cityDataService = null; // NEW
let cropDataService = null; // NEW
/** Crop jobs use the same nonsecret model configuration as city generation. */ // NEW
async function getCropDataService() { // NEW
    const identities = await getIdentityService(); // NEW
    cropDataService ||= createCropDataService({ identities, readConfig: async () => { // NEW
        const config = JSON.parse(await readBounded(path.resolve(__dirname, '../../trellis_seed.config.json'), 65536)); // NEW
        return { openai_model: config.openai_model, openai_reasoning_effort: config.openai_reasoning_effort }; // NEW
    } }); // NEW
    return cropDataService; // NEW
} // NEW
/** Lazy construction binds weather jobs to the existing authenticated identity service. */ // NEW
async function getCityDataService() { // NEW
    const identities = await getIdentityService(); // NEW
    cityDataService ||= createCityDataService({ identities, readConfig: async () => { // NEW
        const config = JSON.parse(await readBounded(path.resolve(__dirname, '../../trellis_seed.config.json'), 65536)); // NEW
        return { openai_model: config.openai_model, openai_reasoning_effort: config.openai_reasoning_effort }; // NEW: only nonsecret model settings enter generation.
    } }); // NEW
    return cityDataService; // NEW
} // NEW

try {
	const drawioUserDataPath = path.join(app.getPath('appData'), 'draw.io'); // CHANGE: preserve the existing legacy runtime profile.

	if (!fs.existsSync(drawioUserDataPath)) {
		fs.mkdirSync(drawioUserDataPath, { recursive: true }); // Trellis release: ensure electron-store and Chromium can use the compatibility path.
	}

	app.setPath('userData', drawioUserDataPath); // CHANGE: keep plugins, localStorage, drafts, and settings under the old profile.
}
catch (e) {
	console.error('Failed to preserve legacy userData path:', e); // CHANGE: launch with Electron default if compatibility pin fails.
}

let store;

try {
	store = new Store();
}
catch (e) {
	console.error('Failed to initialize electron-store:', e);
	store = null;
}

// (ADD): keep track of open DBs by an id (string)
const dbRegistry = new Map();
const dbRegistryPaths = new Map();
const TRELLIS_BUILT_IN_DB_REL_PATH = '../../trellis_database/Trellis_database.sqlite';
/** Generate a simple id; you can replace with something stronger if needed */
function makeDbId() {
	return Math.random().toString(36).slice(2);
}

//(ADD)
function getLiveDbPath(dbName = 'Trellis_database.sqlite') {
	const dir = path.join(getAppDataFolder(), 'trellis_database');
	if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
	return path.join(dir, dbName);
}

// (ADD)
function ensureSeededDb(seedRelPath, livePath) {
	// seedRelPath is repo-relative to electron.js directory OR absolute
	const seedAbs = path.resolve(__dirname, seedRelPath);

	if (!fs.existsSync(seedAbs)) throw new Error('Seed DB missing');
	if (fs.existsSync(livePath)) return livePath;

	const parent = path.dirname(livePath);
	if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });

	fs.copyFileSync(seedAbs, livePath);
	return livePath;
}

function ensureCreatedDb(livePath) {
	const parent = path.dirname(livePath);
	if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
	if (!fs.existsSync(livePath)) fs.closeSync(fs.openSync(livePath, 'a'));
	return livePath;
}

function compareDbPath(dbPath) {
	const resolved = path.resolve(dbPath);
	return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function closeRegisteredDbsForPath(dbPath) {
	const wanted = compareDbPath(dbPath);
	for (const [dbId, registeredPath] of dbRegistryPaths.entries()) {
		if (compareDbPath(registeredPath) !== wanted) continue;
		const db = dbRegistry.get(dbId);
		if (db) db.close();
		dbRegistry.delete(dbId);
		dbRegistryPaths.delete(dbId);
	}
}

function trellisDbBackupPath(dbPath) {
	const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
	const parsed = path.parse(dbPath);
	return path.join(parsed.dir, `${parsed.name}.${stamp}.${randomUUID()}.bak${parsed.ext}`); // CHANGE
}

function restoreBuiltInTrellisDatabase(options) {
	options = options || {};
	const dbName = String(options.dbName || 'Trellis_database.sqlite');
	const sourceRelPath = String(options.seedRelPath || TRELLIS_BUILT_IN_DB_REL_PATH);
	const sourcePath = path.resolve(__dirname, sourceRelPath);
	if (!fs.existsSync(sourcePath)) throw new Error(`Built-in Trellis database missing: ${sourcePath}`);
	const dbPath = getLiveDbPath(dbName);
	const parent = path.dirname(dbPath);
	if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
	closeRegisteredDbsForPath(dbPath);
	const backupPath = fs.existsSync(dbPath) ? trellisDbBackupPath(dbPath) : null;
	let backedUp = false; // NEW: a failed exclusive creation must never restore somebody else's existing backup.
	try {
		if (backupPath) { fs.copyFileSync(dbPath, backupPath, fs.constants.COPYFILE_EXCL); backedUp = true; } // CHANGE
		fs.copyFileSync(sourcePath, dbPath);
		return { dbPath, backupPath, sourcePath };
	} catch (e) {
		try {
			if (backedUp && fs.existsSync(backupPath) && fs.existsSync(dbPath)) { // CHANGE
				fs.copyFileSync(backupPath, dbPath);
			}
		} catch (_) { }
		throw e;
	}
}

function readTrellisDatabaseInfo(dbPath) {
	const info = { path: dbPath, exists: fs.existsSync(dbPath), sizeBytes: 0, modifiedAt: null, plantCount: 0, visiblePlantCount: 0 }; // CHANGE: restore UI needs lightweight DB metadata.
	if (!info.exists) return info;
	try {
		const stat = fs.statSync(dbPath);
		info.sizeBytes = stat.size;
		info.modifiedAt = stat.mtime.toISOString();
		const db = new Database(dbPath, { readonly: true, fileMustExist: true });
		try {
			info.plantCount = Number(db.prepare('SELECT COUNT(*) AS count FROM Plants').get().count || 0);
			info.visiblePlantCount = Number(db.prepare('SELECT COUNT(*) AS count FROM Plants WHERE abbr IS NOT NULL').get().count || 0);
		}
		finally {
			db.close();
		}
	}
	catch (e) {
		info.error = e && e.message ? e.message : String(e);
	}
	return info;
}

function getTrellisDatabaseInfo(options) {
	options = options || {};
	const dbName = String(options.dbName || 'Trellis_database.sqlite');
	const sourceRelPath = String(options.seedRelPath || TRELLIS_BUILT_IN_DB_REL_PATH);
	const sourcePath = path.resolve(__dirname, sourceRelPath);
	const livePath = getLiveDbPath(dbName);
	return {
		live: readTrellisDatabaseInfo(livePath),
		builtin: readTrellisDatabaseInfo(sourcePath)
	};
}

// (ADD): validate DB path and allow read-only open by default
function validateDbPath(dbPath) {
	const abs = path.resolve(dbPath);
	if (abs.startsWith(appBaseDir)) throw new Error('DB path not permitted');
	if (!fs.existsSync(abs)) throw new Error('DB file not found');
	return abs;
}

const disableUpdate = disUpPkg() ||
	process.env.DRAWIO_DISABLE_UPDATE === 'true' ||
	process.argv.indexOf('--disable-update') !== -1 ||
	fs.existsSync('/.flatpak-info'); //This file indicates running in flatpak sandbox
const silentUpdate = !disableUpdate && (process.env.DRAWIO_SILENT_UPDATE === 'true' ||
	process.argv.indexOf('--silent-update') !== -1);
autoUpdater.logger = log
autoUpdater.logger.transports.file.level = 'info'; // CHANGE: preserve shutdown phases and owned-child outcomes in the existing rotating log.
autoUpdater.logger.transports.console.level = 'error'
autoUpdater.autoDownload = silentUpdate
autoUpdater.autoInstallOnAppQuit = silentUpdate
const trellisReleaseUrl = 'https://github.com/Benjamin-Elon/trellis-studio'; // Trellis release: single source for public release links.
const trellisSupportUrl = `${trellisReleaseUrl}/issues`; // Trellis release: keep support links on the fork.
const trellisCommunityDirectoryUrl = 'https://mysterylawns.org/communities';
const trellisReleasesApiUrl = 'https://api.github.com/repos/Benjamin-Elon/trellis-studio/releases?per_page=10';
const trellisReleasesTimeoutMs = 15000;
const trellisUpdateProgressTitle = 'TrellisOS Update'; // CHANGE: TrellisOS branding.
const trellisUpdateProgressText = 'Downloading TrellisOS update...'; // CHANGE: TrellisOS branding.
let trellisUpdateDownloadInProgress = false;
let trellisUpdateProgressBar = null;
let trellisUpdateProgressIsDeterminate = false;

function canCheckForUpdates() {
	return !disableUpdate && app.isPackaged; // Trellis release: dev runs do not have packaged updater metadata.
}

function checkForTrellisUpdates() {
	if (!canCheckForUpdates()) return false; // Trellis release: avoid missing app-update.yml errors outside packaged builds.

	try {
		const updateCheck = autoUpdater.checkForUpdates();

		if (updateCheck != null && typeof updateCheck.catch === 'function') {
			updateCheck.catch(e => log.error('@update-check-error@\n', e));
		}

		return true;
	}
	catch (e) {
		log.error('@update-check-error@\n', e);
		return false;
	}
}

function roundTrellisUpdatePercent(percent) {
	if (typeof percent !== 'number' || !Number.isFinite(percent)) return null;

	return Math.max(0, Math.min(100, Math.round(percent * 100) / 100));
}

function formatTrellisUpdateSpeed(bytesPerSecond) {
	if (typeof bytesPerSecond !== 'number' || !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '';

	const kilobytesPerSecond = bytesPerSecond / 1024;

	if (kilobytesPerSecond < 1024) {
		return `${Math.round(kilobytesPerSecond * 10) / 10} KB/s`;
	}

	return `${Math.round((kilobytesPerSecond / 1024) * 10) / 10} MB/s`;
}

function formatTrellisDownloadDetail(progressInfo) {
	const percent = roundTrellisUpdatePercent(progressInfo?.percent);

	if (percent == null) return 'Downloading update...';

	const speed = formatTrellisUpdateSpeed(progressInfo?.bytesPerSecond);

	return speed ? `${percent}% downloaded - ${speed}` : `${percent}% downloaded`;
}

function createTrellisUpdateProgressBar(options = {}) {
	return new ProgressBar({
		indeterminate: options.indeterminate !== false,
		initialValue: options.initialValue || 0,
		closeOnComplete: false,
		title: trellisUpdateProgressTitle,
		text: options.text || trellisUpdateProgressText,
		detail: options.detail || 'Downloading update...',
		browserWindow: {
			closable: options.closable === true,
		},
	});
}

function closeTrellisUpdateProgressBar() {
	if (trellisUpdateProgressBar == null) return;

	try {
		trellisUpdateProgressBar.close();
	}
	catch (e) {
		log.error('@update-progress-close-error@\n', e);
	}

	trellisUpdateProgressBar = null;
	trellisUpdateProgressIsDeterminate = false;
}

function beginTrellisUpdateDownload() {
	closeTrellisUpdateProgressBar();
	trellisUpdateDownloadInProgress = true;
	trellisUpdateProgressIsDeterminate = false;
	trellisUpdateProgressBar = createTrellisUpdateProgressBar();
}

function showTrellisUpdateDownloadError(e) {
	if (!trellisUpdateDownloadInProgress) return;

	const message = e && e.message ? e.message : e;
	trellisUpdateDownloadInProgress = false;
	closeTrellisUpdateProgressBar();
	trellisUpdateProgressBar = createTrellisUpdateProgressBar({
		closable: true,
		indeterminate: false,
		initialValue: 100,
		text: 'TrellisOS update failed.', // CHANGE: TrellisOS branding.
		detail: `Error occurred while downloading update. ${message}`,
	});
}

function showTrellisUpdateDownloadProgress(progressInfo) {
	if (!trellisUpdateDownloadInProgress || silentUpdate) return;

	const percent = roundTrellisUpdatePercent(progressInfo?.percent);

	if (percent == null) return;

	const detail = formatTrellisDownloadDetail(progressInfo);

	if (!trellisUpdateProgressIsDeterminate) {
		closeTrellisUpdateProgressBar();
		trellisUpdateProgressIsDeterminate = true;
		trellisUpdateProgressBar = createTrellisUpdateProgressBar({
			indeterminate: false,
			initialValue: percent,
			detail,
		});
		const progressBar = trellisUpdateProgressBar;

		progressBar.on('ready', function () {
			if (trellisUpdateProgressBar !== progressBar || !trellisUpdateDownloadInProgress) return;

			progressBar.detail = detail;
			progressBar.value = percent;
		});
		return;
	}

	trellisUpdateProgressBar.detail = detail;
	trellisUpdateProgressBar.value = percent;
}

function finishTrellisUpdateDownload() {
	trellisUpdateDownloadInProgress = false;
	closeTrellisUpdateProgressBar();
}

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));

//Command option to disable hardware acceleration
if (process.argv.indexOf('--disable-acceleration') !== -1) {
	app.disableHardwareAcceleration();
}

// Configure context menu for text fields
contextMenu({
	showCopyImage: true,
	showSaveImage: true,
	showSaveImageAs: true,
	showLookUpSelection: false,
	showSearchWithGoogle: false,
	showCopyLink: false,
	showSelectAll: true,
	append: (defaultActions, params, browserWindow) => [
		{
			label: 'Paste and Match Style',
			// Only show this item when there's a text in the clipboard
			visible: clipboard.availableFormats().includes('text/plain'),
			click: () => {
				// Execute the paste command in the focused window
				browserWindow.webContents.pasteAndMatchStyle();
			}
		}
	]
});

const __DEV__ = process.env.DRAWIO_ENV === 'dev'

let windowsRegistry = []
let cmdQPressed = false
const lifecycle = createLifecycleCoordinator({ // NEW
	getWindows: () => windowsRegistry.slice(), prepare: prepareWindowClose, validate: validateWindowClose, release: releaseWindowClose, discard: discardWindowDraft, // NEW
	commit: async (win, approval) => { await discardWindowDraft(win, approval); if (!win.isDestroyed()) win.destroy(); }, // NEW
	destroy: win => { if (!win.isDestroyed()) win.destroy(); }, stop: stopTrellisResources, exit: () => app.quit(), // NEW
	handoff: options => sharingGroup.handoffCoordinators(options), // NEW: preserve transports until every coordinating project has attempted successor handoff.
	confirmHandoff: async result => { const answer = await dialog.showMessageBox({ type: 'question', title: 'Keep sharing available', message: 'Some projects are still switching to another sharing computer.', detail: result?.reason || 'Keep Trellis running so others can keep working while sharing switches computers, or quit anyway.', buttons: ['Quit anyway', 'Keep running in the background'], defaultId: 1, cancelId: 1 }); return answer.response === 0 ? 'quit' : 'background'; }, // NEW // CHANGE: plain-language UI.
	keepRunning: () => ensureSharingTray(), // NEW: canceled Quit retains the open documents and background coordination.
	onHandoffError: error => log.warn('Coordinator handoff:', error.message), // NEW: one fallback dialog handles a transport failure without a second close-error prompt.
	onState: (state, reason) => { cmdQPressed = state === 'stopping services' || state === 'ready to exit'; log.info('Trellis lifecycle:', state, reason); }, // NEW
	onError: error => { log.error('Trellis shutdown:', error.message); if (lifecycle.acceptsWork) dialog.showErrorBox('Trellis could not close', error.message); } // NEW
}); // NEW
let closeRequestSequence = 0; // NEW
let firstWinFilePath = null
let startupOpenRejected = false; // NEW: coalesce notices for additional native opens before a window can exist.
const readyEditorWindows = new WeakSet(), busyEditorWindows = new WeakSet(); // NEW: readiness and rejected requests never retain closed editors.
const pendingInvitationFiles = new WeakMap(); // NEW: retain native opens while the editor or the file picker is busy.
const isMac = process.platform === 'darwin'
const isWin = process.platform === 'win32'
let developmentSession = false;
let activeDevicePreferences = {}, devicePreferenceOwner = ''; // NEW
let enableSpellCheck = false; // CHANGE: a previous user's preference is never loaded before authentication.
enableSpellCheck = enableSpellCheck != null ? enableSpellCheck : isMac;
let enableStoreBkp = store != null ? (store.get('enableStoreBkp') != null ? store.get('enableStoreBkp') : true) : false;
let dialogOpen = false;
let enablePlugins = true;
const codeDir = path.join(__dirname, '/../../drawio/src/main/webapp');
const syncNotice = createWindowsSyncNotice({
    app, store, dialog, icon: path.join(codeDir, 'images/window-icon.png'),
    getWindow: () => BrowserWindow.getFocusedWindow() || windowsRegistry.find(win => !win.isDestroyed() && win.isVisible()),
    onError: error => log.warn('Sync notice preferences:', error.message)
});
const getTrellisSplashBackground = createTrellisSplashBackgroundSelector(
	path.join(codeDir, 'images', 'trellis-splash'));
const codeUrl = url.pathToFileURL(codeDir).href.replace(/\/.\:\//, str => str.toUpperCase()); // Fix for windows drive letter
// Production app uses asar archive, so we need to go up two more level. It's extra cautious since asar is read-only anyway.
const appBaseDir = path.join(__dirname, __dirname.endsWith(path.join('resources', 'app.asar', 'src', 'main')) ?
	'/../../../../' : '/../../');
let appZoom = 1;
// Disabled by default
let isGoogleFontsEnabled = store != null ? (store.get('isGoogleFontsEnabled') != null ? store.get('isGoogleFontsEnabled') : false) : false;

//Read config file
var queryObj = {
	'dev': __DEV__ ? 1 : 0,
	'test': __DEV__ ? 1 : 0,
	'gapi': 0,
	'db': 0,
	'od': 0,
	'gh': 0,
	'gl': 0,
	'tr': 0,
	'browser': 0,
	'picker': 0,
	'mode': 'device',
	'export': 'https://convert.diagrams.net/node/export',
	'disableUpdate': disableUpdate ? 1 : 0,
	'canCheckForUpdates': canCheckForUpdates() ? 1 : 0,
	'enableSpellCheck': enableSpellCheck ? 1 : 0,
	'enableStoreBkp': enableStoreBkp ? 1 : 0,
	'isGoogleFontsEnabled': isGoogleFontsEnabled ? 1 : 0
};

try {
	if (fs.existsSync(process.cwd() + '/urlParams.json')) {
		let urlParams = JSON.parse(fs.readFileSync(process.cwd() + '/urlParams.json'));

		for (var param in urlParams) {
			queryObj[param] = urlParams[param];
		}
	}
}
catch (e) {
	console.log('Error in urlParams.json file: ' + e.message);
}

// Trying sandboxing the renderer for more protection
//app.enableSandbox(); // This maybe the reason snap stopped working

// Only allow request from the app code itself
function validateSender(frame) {
	try { return !!frame && !frame.isDestroyed?.() && typeof frame.url === 'string' && frame.url.replace(/\/.\:\//, str => str.toUpperCase()).startsWith(codeUrl); } // CHANGE: disposed IPC frames have no usable URL.
	catch (_) { return false; } // NEW
}

/** Read the already authenticated owner before parser-time editor initialization; never unlock or load credentials here. */ // NEW
ipcMain.on('trellisPreferenceSession', event => { const session=validateSender(event.senderFrame) ? identityService?.session() : null; event.returnValue=session ? { identityId:session.identityId, generation:session.generation } : null; }); // NEW

function isWithinDisplayBounds(pos) {
	const displays = screen.getAllDisplays();

	return displays.reduce((result, display) => {
		const area = display.workArea
		return (
			result ||
			(pos.x >= area.x &&
				pos.y >= area.y &&
				pos.x < area.x + area.width &&
				pos.y < area.y + area.height)
		)
	}, false)
}

function createWindow(opt = {}) {
	if (!lifecycle.acceptsWindows) return null; // NEW: confirmations and committed shutdown cannot acquire new windows.
	const existing = windowsRegistry.find(win => !win.isDestroyed()); // NEW: all normal editor creation obeys the same single-window limit.
	if (existing) return existing; // NEW: a crashed renderer still owns its editor window.
	let lastWinSizeStr = (store && store.get('lastWinSize')) || '1200,800,0,0,false,false';
	let lastWinSize = lastWinSizeStr ? lastWinSizeStr.split(',') : [1200, 800];

	// TODO On some Mac OS, double click the titlebar set incorrect window size
	if (lastWinSize[0] < 500) {
		lastWinSize[0] = 500;
	}

	if (lastWinSize[1] < 500) {
		lastWinSize[1] = 500;
	}

	let options = Object.assign(
		{
			backgroundColor: '#FFF',
			width: parseInt(lastWinSize[0]),
			height: parseInt(lastWinSize[1]),
			icon: `${codeDir}/images/window-icon.png`, // Trellis change: force the small-design mark for title-bar and taskbar placements.
			webviewTag: false,
			webSecurity: true,
			webPreferences: {
				preload: `${__dirname}/electron-preload.js`,
				spellcheck: enableSpellCheck,
				contextIsolation: true,
				disableBlinkFeatures: 'Auxclick' // Is this needed?
			}
		}, opt)

	if (lastWinSize[2] != null) {
		options.x = parseInt(lastWinSize[2]);
	}

	if (lastWinSize[3] != null) {
		options.y = parseInt(lastWinSize[3]);
	}

	if (!isWithinDisplayBounds(options)) {
		options.x = null;
		options.y = null;
	}

	let mainWindow = new BrowserWindow(options)
	const contentsId = mainWindow.webContents.id; // NEW: the getter is invalid after Electron destroys the window.
	const loading = createLoadingController({ window: mainWindow, Notification, onError: error => log.warn('Loading attention:', error.message), onState: state => { if (!mainWindow.webContents.isDestroyed()) mainWindow.webContents.send('trellisLoadingState', state); } }); loadingWindows.set(contentsId, loading); // NEW
	mainWindow.once('closed', () => { loading.dispose(); loadingWindows.delete(contentsId); }); // NEW
	windowsRegistry.push(mainWindow)

	if (lastWinSize[4] === 'true') {
		mainWindow.maximize()
	}

	if (lastWinSize[5] === 'true') {
		mainWindow.setFullScreen(true);
	}

	if (__DEV__) {
		console.log('createWindow', opt)
	}

	//Cannot be read before app is ready
	queryObj['appLang'] = app.getLocale();

	let ourl = url.format(
		{
			pathname: `${codeDir}/index.html`,
			protocol: 'file:',
			query: queryObj,
			slashes: true
		})

	mainWindow.loadURL(ourl)

	if (__DEV__) {
		mainWindow.webContents.openDevTools()
	}

	const openDevTools = e => { // CHANGE: this listener belongs to exactly one live window.
		if (mainWindow.isDestroyed() || e.sender.id !== contentsId || !validateSender(e.senderFrame)) return; // NEW
		mainWindow.webContents.openDevTools(); // CHANGE
	}; // NEW
	ipcMain.on('openDevTools', openDevTools); // CHANGE

	function rememberWinSize(win) {
		if (store != null) {
			const size = win.getSize();
			const pos = win.getPosition();
			store.set('lastWinSize', size[0] + ',' + size[1] + ',' + pos[0] + ',' + pos[1] + ',' + win.isMaximized() + ',' + win.isFullScreen());
		}
	}

	mainWindow.on('maximize', function () {
		if (canNotifyWindow(mainWindow)) mainWindow.webContents.send('maximize'); // CHANGE: late native events cannot target a disposed renderer.
	});

	mainWindow.on('unmaximize', function () {
		if (canNotifyWindow(mainWindow)) mainWindow.webContents.send('unmaximize'); // CHANGE
	});

	mainWindow.on('resize', function () {
		if (canNotifyWindow(mainWindow)) mainWindow.webContents.send('resize'); // CHANGE
	});

	mainWindow.on('close', event => { // CHANGE: the coordinator owns confirmation and destruction.
		if (lifecycle.state === 'ready to exit') return; // NEW
		event.preventDefault(); // NEW
		if (lifecycle.acceptsWindows) { // CHANGE
			try { rememberWinSize(mainWindow); } catch (error) { log.warn('Window preferences:', error.message); } // NEW: a preference-write failure must not prevent document confirmation.
			if (developmentSession) void lifecycle.requestQuit('development window closed');
			else void lifecycle.requestClose(mainWindow);
		} // NEW
	}); // CHANGE
	mainWindow.on('closed', () => {
		inviteMailService?.clear(contentsId); // NEW
		assetBroker.revoke(contentsId); assetContexts.delete(contentsId); // NEW // CHANGE: cleanup never reads a destroyed webContents getter.
		cleanupClosedWindow({ window: mainWindow, contentsId, windows: windowsRegistry, watches: fileWatchRegistry, paths: sharingWindowPaths, // NEW
			services: [sharingService, ...identityTransports.values()].filter(Boolean), disposers: [() => ipcMain.removeListener('openDevTools', openDevTools)], onError: error => log.warn('Window cleanup:', error.message) }); // NEW
		regionalMaps.cancelExpired();
	}); // CHANGE

	bindWindowLoad(mainWindow, () => { // NEW: every editor, including tray and dock reopenings, owns one readiness signal.
		readyEditorWindows.add(mainWindow); // NEW
		const rejected = busyEditorWindows.delete(mainWindow) || startupOpenRejected; startupOpenRejected = false; // NEW
		if (rejected) mainWindow.webContents.send('trellisEditorBusy'); // NEW
		void deliverInvitationFiles(mainWindow); // NEW
	}); // NEW
	return mainWindow
}

/** Report a rejected request without replacing the editor's active dialog. */ // NEW
function reportEditorBusy(win) { // NEW
	if (!win || win.isDestroyed()) return; // NEW
	if (readyEditorWindows.has(win) && canNotifyWindow(win)) win.webContents.send('trellisEditorBusy'); // NEW
	else busyEditorWindows.add(win); // NEW: only the notice waits for startup, never the rejected open request.
} // NEW

/** Route attachment opens to the Join guide without navigating away from the editor. */ // NEW
async function deliverInvitationFiles(win) { // NEW
	const files = pendingInvitationFiles.get(win); // NEW
	if (!files || files.reading || dialogOpen || !readyEditorWindows.has(win) || !canNotifyWindow(win)) return; // NEW
	files.reading = true; // NEW
	try { // NEW
		while (files.paths.size && !dialogOpen && canNotifyWindow(win)) { // NEW
			const filename = files.paths.values().next().value; // NEW
			let invitation; // NEW
			try { invitation = { text: await readUserInvitationFile(filename) }; } // NEW
			catch (error) { invitation = { error: error.message }; } // NEW
			if (dialogOpen || !canNotifyWindow(win)) break; // NEW
			files.paths.delete(filename); // NEW
			win.webContents.send('trellisEditorOpen', { invitation }); // CHANGE: retain late invitation delivery across preference reload.
		} // NEW
	} finally { files.reading = false; } // NEW
} // NEW

/** Reuse one editor for desktop launches, native file opens, New, and tray navigation. */ // NEW
function requestEditorOpen(filename, create = false) { // NEW
	if (!lifecycle.acceptsWindows) return null; // NEW
	const existing = windowsRegistry.find(win => !win.isDestroyed()); // NEW
	const win = existing || createWindow(); if (!win) return null; // NEW
	if (win.isMinimized()) win.restore(); win.show(); win.focus(); // NEW
	if (!filename && !create) return win; // NEW: a plain relaunch only brings the current work forward.
	if (isInvitationFile(filename)) { // NEW
		if (!pendingInvitationFiles.has(win)) pendingInvitationFiles.set(win, { paths: new Set(), reading: false }); // NEW
		pendingInvitationFiles.get(win).paths.add(filename); // NEW
		void deliverInvitationFiles(win); // NEW
		return win; // NEW
	} // NEW
	const send = () => { const intent = { ...(filename ? { path: filename } : {}), ...(create ? { create: true } : {}) }; win.webContents.send('trellisEditorOpen', intent); }; // CHANGE: retain a late native opening while preference reload owns startup.
	if (!existing) bindWindowLoad(win, send); // NEW: only the request that creates an editor may await its initial load.
	else if (dialogOpen || !readyEditorWindows.has(win) || !canNotifyWindow(win)) reportEditorBusy(win); // NEW
	else send(); // NEW: renderer checks dialogs, saves and document changes before switching.
	return win; // NEW
} // NEW

function isPluginsEnabled() {
	return enablePlugins;
}
// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
	protocol.handle('trellis-asset', request => assetBroker.response(request)); // NEW
	// AFTER app.whenReady
	const pluginFolder = path.join(getAppDataFolder(), 'plugins');
	try {
		if (!fs.existsSync(pluginFolder)) {
			fs.mkdirSync(pluginFolder, { recursive: true });
		}
	} catch (e) {
		console.error('Plugin folder creation failed:', e);
	}

	// (ADD) Always set enablePlugins = true
	enablePlugins = true;

	// Enforce our CSP on all contents
	session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
		callback({
			responseHeaders: {
				...details.responseHeaders,
				// Replace the first sha with the one of the current version shown in the console log (the second one is for the second script block which is rarely changed)
				// 3rd sha is for electron-progressbar
				'Content-Security-Policy': ["default-src 'self'; script-src 'self' 'sha256-f6cHSTUnCvbQqwa6rKcbWIpgN9dLl0ROfpEKTQUQPr8=' 'sha256-6g514VrT/cZFZltSaKxIVNFF46+MFaTSDTPB8WfYK+c=' 'sha256-ZQ86kVKhLmcnklYAnUksoyZaLkv7vvOG9cc/hBJAEuQ='; connect-src 'self' data:; img-src 'self' data: trellis-asset:; media-src file:; font-src 'self'; frame-src 'none'; style-src 'self' 'unsafe-inline'; base-uri 'none'; child-src 'self'; object-src 'none';"] // CHANGE: the request filter below limits file-based media to shipped narration.
			}
		})
	});

	const pluginsCodeUrl = url.pathToFileURL(path.join(getAppDataFolder(), '/plugins/')).href.replace(/\/.\:\//, str => str.toUpperCase());

	// Enforce loading file only from our app directory
	session.defaultSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, async (details, callback) => { // CHANGE: only registered shared images may load outside application directories.
		const media = details.resourceType === 'media'; // NEW
		if (media && !/^file:/i.test(details.url)) { callback({ cancel: true }); return; } // NEW
		const contents = details.webContents; // NEW
		// NEW: DevTools' native remote contents exist before the editor's devToolsWebContents association is available.
		const bundledDevTools = /^devtools:\/\/devtools\/bundled\//.test(details.url); // NEW
		const devToolsTheme = details.resourceType === 'stylesheet' && /^devtools:\/\/theme\/colors\.css(?:\?|$)/.test(details.url); // NEW: Chromium supplies DevTools' generated theme outside the bundle host.
		if ((bundledDevTools || devToolsTheme) && contents && !contents.isDestroyed() && contents.getType() === 'remote') { // NEW
			callback({}); // NEW
			return; // NEW
		} // NEW
		if (/^trellis-asset:/i.test(details.url)) { callback({ cancel: !assetBroker.authorize(details.webContentsId, details.url, details.resourceType) }); return; } // NEW
		if (!/^file:/i.test(details.url)) { const permitted = /^(?:data:|blob:|about:)/i.test(details.url); callback({ cancel: !permitted }); return; } // NEW: includes loopback, private-network and redirect requests.
		const url = details.url.replace(/\/.\:\//, str => str.toUpperCase());
		try {
			const filename = fileURLToPath(details.url); // CHANGE
			if (media) { // NEW: accept only direct clip files, even when an in-tree path is a symlink.
				const relative = path.relative(path.join(codeDir, 'audio', 'narration'), filename); // NEW
				if (!/^clip-\d+\.mp3$/.test(relative)) { callback({ cancel: true }); return; } // NEW
				const installedNarration = path.join(await fsProm.realpath(codeDir), 'audio', 'narration'); // NEW
				if (path.relative(installedNarration, await fsProm.realpath(filename)) !== relative) { callback({ cancel: true }); return; } // NEW
			} // NEW
			await assertSharingFileAccess(filename, path.join(app.getPath('userData'), 'trellis-sharing')); // CHANGE: private files cannot be fetched through a plugin-directory alias.
			await assertSharingFileAccess(filename, path.join(app.getPath('userData'), 'trellis-identities')); // CHANGE: encrypted identity credentials remain inaccessible through file requests too.
			if (url.startsWith(codeUrl) || isPluginsEnabled() && url.startsWith(pluginsCodeUrl)) { callback({}); return; }
			// CHANGE: managed images use verified protocol bytes, never a raw file exception.
			// CHANGE: blocked resource URLs may contain private paths; do not log them.
			callback({ cancel: true });
		} catch (_) { callback({ cancel: true }); } // CHANGE: fail closed on path validation errors.
	});

	ipcMain.on('newfile', e => { // CHANGE: legacy New requests use the existing creation view.
		if (!validateSender(e.senderFrame)) return null;
		requestEditorOpen(null, true); // CHANGE
	})

	let argv = process.argv

	// https://github.com/electron/electron/issues/4690#issuecomment-217435222
	if (process.defaultApp != true) {
		argv.unshift(null)
	}

	var validFormatRegExp = /^(pdf|svg|png|jpeg|jpg|xml)$/;
	var themeRegExp = /^(dark|light)$/;
	var linkTargetRegExp = /^(auto|new-win|same-win)$/;

	function argsRange(val) {
		return val.split('..').map(n => parseInt(n, 10) - 1);
	}

	try {
		program.allowExcessArguments();
		program
			.version(app.getVersion())
			.usage('[options] <input file/folder>')
			.argument('[input file/folder]', 'input diagram file or a folder with diagram files') // CHANGE
			.allowUnknownOption() //-h and --help are considered unknown!!
			.option('-c, --create', 'creates a new empty file if no file is passed')
			.option('--trellis-background', 'start managed garden project syncing in the tray') // CHANGE: project terminology.
			.option('-k, --check', 'does not overwrite existing files')
			.option('-x, --export', 'export the input file/folder based on the given options')
			.option('-r, --recursive', 'for a folder input, recursively convert all files in sub-folders also')
			.option('-o, --output <output file/folder>', 'specify the output file/folder. If omitted, the input file name is used for output with the specified format as extension')
			.option('-f, --format <format>',
				'if output file name extension is specified, this option is ignored (file type is determined from output extension, possible export formats are pdf, png, jpg, svg, and xml)',
				validFormatRegExp, 'pdf')
			.option('-q, --quality <quality>',
				'output image quality for JPEG (default: 90)', parseInt)
			.option('-t, --transparent',
				'set transparent background for PNG')
			.option('-e, --embed-diagram',
				'includes a copy of the diagram (for PNG, SVG and PDF formats only)')
			.option('--embed-svg-images',
				'Embed Images in SVG file (for SVG format only)')
			.option('--embed-svg-fonts <true/false>',
				'Embed Fonts in SVG file (for SVG format only). Default is true', function (x) { return x === 'true' }, true)
			.option('-b, --border <border>',
				'sets the border width around the diagram (default: 0)', parseInt)
			.option('-s, --scale <scale>',
				'scales the diagram size', parseFloat)
			.option('--width <width>',
				'fits the generated image/pdf into the specified width, preserves aspect ratio.', parseInt)
			.option('--height <height>',
				'fits the generated image/pdf into the specified height, preserves aspect ratio.', parseInt)
			.option('--crop',
				'crops PDF to diagram size')
			.option('-a, --all-pages',
				'export all pages (for PDF format only)')
			.option('-p, --page-index <pageIndex>',
				'selects a specific page (1-based); if not specified and the format is an image, the first page is selected', (i) => parseInt(i) - 1)
			.option('-l, --layers <comma separated layer indexes>',
				'selects which layers to export (applies to all pages), if not specified, all layers are selected')
			.option('-g, --page-range <from>..<to>',
				'selects a page range (1-based, for PDF format only)', argsRange)
			.option('-u, --uncompressed',
				'Uncompressed XML output (for XML format only)')
			.option('-z, --zoom <zoom>',
				'scales the application interface', parseFloat)
			.option('--svg-theme <theme>',
				'Theme of the exported SVG image (dark, light, auto [default])', themeRegExp, 'auto')
			.option('--svg-links-target <target>',
				'Target of links in the exported SVG image (auto [default], new-win, same-win)', linkTargetRegExp, 'auto')
			.option('--enable-plugins',
				'Enable Plugins')
			.parse(argv)
	}
	catch (e) {
		//On parse error, return [exit and commander will show the error message]
		return;
	}

	var options = program.opts();
	enablePlugins = true

	if (options.zoom != null) {
		appZoom = options.zoom;
	}

	//Start export mode?
	if (options.export) {
		var dummyWin = new BrowserWindow({
			show: false,
			webPreferences: {
				preload: `${__dirname}/electron-preload.js`,
				contextIsolation: true,
				disableBlinkFeatures: 'Auxclick' // Is this needed?
			}
		});

		windowsRegistry.push(dummyWin);

		/*ipcMain.on('log', function(event, msg)
		{
			console.log(msg);
		});*/

		try {
			//Prepare arguments and confirm it's valid
			var format = null;
			var outType = null;

			//Format & Output
			if (options.output) {
				try {
					var outStat = fs.statSync(options.output);

					if (outStat.isDirectory()) {
						outType = { isDir: true };
					}
					else //If we can get file stat, then it exists
					{
						throw 'Error: Output file already exists';
					}
				}
				catch (e) //on error, file doesn't exist and it is not a dir
				{
					outType = { isFile: true };

					format = path.extname(options.output).substr(1);

					if (!validFormatRegExp.test(format)) {
						format = null;
					}
				}
			}

			if (format == null) {
				format = options.format;
			}

			let from = null, to = null;

			if (options.pageIndex != null && options.pageIndex >= 0) {
				from = options.pageIndex;
				to = options.pageIndex;
				options.allPages = false;
			}
			else if (options.pageRange && options.pageRange.length == 2) {
				const [rangeFrom, rangeTo] = options.pageRange;

				if (rangeFrom >= 0 && rangeTo >= 0 && rangeFrom <= rangeTo) {
					from = rangeFrom;
					to = rangeTo;
					options.allPages = false;
				}
				else {
					console.error('Invalid page range: must be non-negative and from ≤ to');
					process.exit(1);
				}
			}

			var expArgs = {
				format: format,
				w: options.width > 0 ? options.width : null,
				h: options.height > 0 ? options.height : null,
				bg: options.transparent ? 'none' : '#ffffff',
				from: from,
				to: to,
				allPages: format == 'pdf' && options.allPages,
				scale: (options.scale || 1),
				embedXml: options.embedDiagram ? '1' : '0',
				embedImages: options.embedSvgImages ? '1' : '0',
				embedFonts: options.embedSvgFonts ? '1' : '0',
				jpegQuality: options.quality,
				uncompressed: options.uncompressed,
				theme: options.svgTheme,
				linkTarget: options.svgLinksTarget,
				crop: (options.crop && format == 'pdf') ? '1' : '0'
			};

			options.border = options.border > 0 ? options.border : 0;

			if (format === 'pdf') {
				expArgs.pageMargin = options.border;
			}
			else {
				expArgs.border = options.border;
			}

			if (options.layers) {
				expArgs.extras = JSON.stringify({ layers: options.layers.split(',') });
			}

			var paths = program.args;

			// Remove --no-sandbox arg from the paths
			if (Array.isArray(paths)) {
				paths = paths.filter(function (path) { return path != null && path != '--no-sandbox'; });
			}

			// If a file is passed 
			if (paths !== undefined && paths[0] != null) {
				var inStat = null;

				try {
					inStat = fs.statSync(paths[0]);
				}
				catch (e) {
					throw 'Error: input file/directory not found';
				}

				var files = [];

				function addDirectoryFiles(dir, isRecursive) {
					fs.readdirSync(dir).forEach(function (file) {
						var filePath = path.join(dir, file);
						var stat = fs.statSync(filePath);

						if (stat.isFile() && path.basename(filePath).charAt(0) != '.') {
							files.push(filePath);
						}
						if (stat.isDirectory() && isRecursive) {
							addDirectoryFiles(filePath, isRecursive)
						}
					});
				}

				if (inStat.isFile()) {
					files.push(paths[0]);
				}
				else if (inStat.isDirectory()) {
					addDirectoryFiles(paths[0], options.recursive);
				}

				if (files.length > 0) {
					var fileIndex = 0;

					function processOneFile() {
						var curFile = files[fileIndex];

						try {
							var ext = path.extname(curFile);

							let fileContent = fs.readFileSync(curFile, ext === '.png' || ext === '.vsdx' ? null : 'utf-8');

							if (ext === '.vsdx') {
								dummyWin.loadURL(`file://${codeDir}/vsdxImporter.html`);

								const contents = dummyWin.webContents;

								contents.on('did-finish-load', function () {
									contents.send('import', fileContent);

									ipcMain.once('import-success', function (e, xml) {
										if (!validateSender(e.senderFrame)) return null;

										expArgs.xml = xml;
										startExport();
									});

									ipcMain.once('import-error', function (e) {
										if (!validateSender(e.senderFrame)) return null;

										console.error('Error: cannot import VSDX file: ' + curFile);
										next();
									});
								});
							}
							else {
								if (ext === '.csv') {
									expArgs.csv = fileContent;
								}
								else if (ext === '.png') {
									expArgs.xmlEncoded = true;
									expArgs.xml = Buffer.from(fileContent).toString('base64');
								}
								else {
									expArgs.xml = fileContent;
								}

								startExport();
							}

							function next() {
								fileIndex++;

								if (fileIndex < files.length) {
									processOneFile();
								}
								else {
									cmdQPressed = true;
									dummyWin.destroy();
								}
							};

							function startExport() {
								var mockEvent = {
									reply: function (msg, data) {
										try {
											if (data == null || data.length == 0) {
												console.error('Error: Export failed: ' + curFile);
											}
											else if (msg == 'export-success') {
												var outFileName = null;

												if (outType != null) {
													if (outType.isDir) {
														outFileName = path.join(options.output, path.basename(curFile,
															path.extname(curFile))) + '.' + format;
													}
													else {
														outFileName = options.output;
													}
												}
												else if (inStat.isFile()) {
													outFileName = path.join(path.dirname(paths[0]), path.basename(paths[0],
														path.extname(paths[0]))) + '.' + format;

												}
												else //dir
												{
													outFileName = path.join(path.dirname(curFile), path.basename(curFile,
														path.extname(curFile))) + '.' + format;
												}

												try {
													var counter = 0;
													var realFileName = outFileName;

													if (program.rawArgs.indexOf('-k') > -1 || program.rawArgs.indexOf('--check') > -1) {
														while (fs.existsSync(realFileName)) {
															counter++;
															realFileName = path.join(path.dirname(outFileName), path.basename(outFileName,
																path.extname(outFileName))) + '-' + counter + path.extname(outFileName);
														}
													}

													fs.writeFileSync(realFileName, data, null, { flag: 'wx' });
													console.log(curFile + ' -> ' + realFileName);
												}
												catch (e) {
													console.error('Error writing to file: ' + outFileName);
												}
											}
											else {
												console.error('Error: ' + data + ': ' + curFile);
											}

											next();
										}
										finally {
											mockEvent.finalize();
										}
									}
								};

								exportDiagram(mockEvent, expArgs, true);
							};
						}
						catch (e) {
							console.error('Error reading file: ' + curFile);
							next();
						}
					}

					processOneFile();
				}
				else {
					throw 'Error: input file/directory not found or directory is empty';
				}
			}
			else {
				throw 'Error: An input file must be specified';
			}
		}
		catch (e) {
			console.error(e);

			cmdQPressed = true;
			dummyWin.destroy();
		}

		return;
	}
	else if (program.rawArgs.indexOf('-h') > -1 || program.rawArgs.indexOf('--help') > -1 || program.rawArgs.indexOf('-V') > -1 || program.rawArgs.indexOf('--version') > -1) //To prevent execution when help/version arg is used
	{
		app.quit();
		return;
	}

	// Only the eventual owner should open a development launch's file or invitation.
	const development = developmentLaunch(app, options.trellisBackground);
    if (development && !app.isPackaged) developmentMarketMode = process.env.TRELLIS_DEVELOPMENT_MARKET || 'resume';
    delete process.env.TRELLIS_DEVELOPMENT_MARKET;
	const gotTheLock = app.requestSingleInstanceLock(development ?
		{ trellisDevelopment: development } : { args: program.args });

	if (!gotTheLock) {
		if (development) process.send('trellis:duplicate');
		app.quit()
		return; // NEW: the second instance must never start another synchronization process.
	}
	else {
		app.on('second-instance', (event, commandLine, workingDirectory, additionalData) => { // CHANGE
			if (handleDevelopmentRestart(additionalData?.trellisDevelopment, app, lifecycle)) return;
			const argument = additionalData?.args?.[0]; // CHANGE: use the same first input selected by initial argument loading.
            if (queueConnectionLink(commandLine.find(value => /^trellis:\/\/(?:connect#|community\/)/.test(value)) || argument)) {
                requestEditorOpen();
                return;
            }
			const potFile = argument && !argument.startsWith('-') ? path.resolve(workingDirectory, argument) : null; // NEW
			requestEditorOpen(potFile); // CHANGE: failed reads remain visible through the guarded opening flow.
		})
	}

	// Prevent the first window, including one opened from the tray, from inheriting Electron's default menu.
	if (!isMac) menu.setApplicationMenu(null)
	if (development) {
		developmentSession = true;
		attachDevelopmentTerminal(lifecycle);
	}

	const background = initializeBackgroundSync(); // CHANGE: resume installed identity transports while credentials remain locked.
	if (options.trellisBackground && !firstWinFilePath && (!program.args || !program.args.length)) { // CHANGE: an initial OS file opening takes precedence over background-only startup.
		background.then(async () => { // NEW
			await ensureSharingTray(); // NEW
			if (!lifecycle.acceptsWindows) return; // NEW
			if (hasConfiguredSync() && !sharingTray) await quitWithoutTray(); // NEW
			else if (!hasConfiguredSync()) await lifecycle.requestQuit('background startup without configured sync'); // NEW
		}).catch(error => { log.error('Background startup:', error.message); void quitWithoutTray(); }); // NEW
		return; // CHANGE
	} // CHANGE
	background.catch(error => log.warn('Background startup:', error.message)); // CHANGE
	let win = createWindow()
	if (app.isPackaged) app.setAsDefaultProtocolClient('trellis'); // NEW

	bindWindowLoad(win, () => { // CHANGE
		if (firstWinFilePath != null) { program.args = program.args || []; program.args.push(firstWinFilePath); } // NEW
		if (queueConnectionLink(program.args?.[0])) program.args.shift(); // NEW: connection URLs must never be interpreted as diagram paths.
		const invitationPath = isInvitationFile(program.args?.[0]) ? path.resolve(program.args[0]) : null; // NEW
		win.webContents.send('args-obj', { args: invitationPath ? [] : program.args, create: options.create }); // CHANGE: an invitation is never loaded as a diagram.
		if (invitationPath) requestEditorOpen(invitationPath); // NEW
	}); // CHANGE


	function toggleStoreBkp(e) {
		if (e != null && !validateSender(e.senderFrame)) return null;

		if (store != null) {
			enableStoreBkp = !enableStoreBkp;
			store.set('enableStoreBkp', enableStoreBkp);
		}
	};

	ipcMain.on('toggleStoreBkp', toggleStoreBkp);

	function toggleGoogleFonts(e) {
		if (e != null && !validateSender(e.senderFrame)) return null;

		if (store != null) {
			isGoogleFontsEnabled = !isGoogleFontsEnabled;
			store.set('isGoogleFontsEnabled', isGoogleFontsEnabled);
		}
	}

	ipcMain.on('toggleGoogleFonts', toggleGoogleFonts);

	function toggleFullscreen(e) {
		if (e != null && !validateSender(e.senderFrame)) return null;

		let win = BrowserWindow.getFocusedWindow();

		if (win != null) {
			win.setFullScreen(!win.isFullScreen());
		}
	};

	ipcMain.on('toggleFullscreen', toggleFullscreen);

	let updateNoAvailAdded = false;

	function checkForUpdatesFn(e) {
		if (e != null && e.senderFrame != null &&
			!validateSender(e.senderFrame)) return null;

		if (!canCheckForUpdates()) return;

		const updateCheckStarted = checkForTrellisUpdates(); // Trellis release: use electron-builder metadata instead of a hard-coded feed.

		if (!updateCheckStarted) return;

		if (store != null) {
			store.set('dontCheckUpdates', false);
		}

		if (!updateNoAvailAdded) {
			updateNoAvailAdded = true;
			autoUpdater.on('update-not-available', (info) => {
				dialog.showMessageBox(
					{
						type: 'info',
						title: 'No updates found',
						message: 'Your application is up-to-date',
					})
			})
		}
	};

	var zoomSteps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1,
		1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

	// Zooms to the next zoom step
	function zoomInFn() {
		var zoomFactor = win.webContents.zoomFactor;
		var newZoomFactor = zoomSteps[zoomSteps.length - 1];

		for (var i = 0; i < zoomSteps.length; i++) {
			if (zoomSteps[i] - zoomFactor > 0.01) {
				newZoomFactor = zoomSteps[i];
				break;
			}
		}

		win.webContents.zoomFactor = newZoomFactor;
	};

	// Zooms to the previous zoom step
	function zoomOutFn() {
		var zoomFactor = win.webContents.zoomFactor;
		var newZoomFactor = zoomSteps[0];

		for (var i = zoomSteps.length - 1; i >= 0; i--) {
			if (zoomSteps[i] - zoomFactor < -0.01) {
				newZoomFactor = zoomSteps[i];
				break;
			}
		}

		win.webContents.zoomFactor = newZoomFactor;
	};

	// Resets the zoom factor
	function resetZoomFn() {
		win.webContents.zoomFactor = 1;
	};

	let zoomIn = {
		label: 'Zoom In',
		click: zoomInFn
	};

	let zoomOut = {
		label: 'Zoom Out',
		click: zoomOutFn
	};

	let resetZoom = {
		label: 'Actual Size',
		click: resetZoomFn
	};

	ipcMain.on('checkForUpdates', checkForUpdatesFn);
	ipcMain.on('zoomIn', zoomInFn);
	ipcMain.on('zoomOut', zoomOutFn);
	ipcMain.on('resetZoom', resetZoomFn);

	if (isMac) {
		let template = [{
			label: app.name,
			submenu: [
				{
					label: 'About ' + app.name,
					click() { shell.openExternal(trellisReleaseUrl); } // Trellis release: point About to this project.
				},
				{
					label: 'Support',
					click() { shell.openExternal(trellisSupportUrl); } // Trellis release: point Support to this project.
				},
				resetZoom,
				zoomIn,
				zoomOut,
				{ type: 'separator' },
				{ role: 'hide' },
				{ role: 'hideothers' },
				{ role: 'unhide' },
				{ type: 'separator' },
				{ role: 'quit' }
			]
		}, {
			label: 'Edit',
			submenu: [
				{ role: 'undo' },
				{ role: 'redo' },
				{ type: 'separator' },
				{ role: 'cut' },
				{ role: 'copy' },
				{ role: 'paste' },
				{ role: 'pasteAndMatchStyle' },
				{ role: 'selectAll' }
			]
		}]

		const menuBar = menu.buildFromTemplate(template)
		menu.setApplicationMenu(menuBar)
	}

	if (store == null || (!disableUpdate && !store.get('dontCheckUpdates'))) {
		checkForTrellisUpdates() // Trellis release: packaged builds use generated GitHub updater metadata.
	}
})

/** Last-window close remains reachable in the tray, or exits with one explanation. */ // NEW
app.on('window-all-closed', () => { // CHANGE
	if (!lifecycle.acceptsWindows) return; // NEW
	if (cmdQPressed) { void lifecycle.requestQuit('command-line completion'); return; } // NEW: completed CLI exports must not start background sharing.
	void handleLastWindowClosed(); // NEW
}); // CHANGE
async function handleLastWindowClosed() { // NEW
	await initializeBackgroundSync().catch(error => log.warn('Background sync:', error.message)); // NEW
	if (!lifecycle.acceptsWindows || windowsRegistry.length) return; // NEW
	await ensureSharingTray(); // NEW
	const policy = lastWindowPolicy({ platform: process.platform, configuredSync: hasConfiguredSync(), trayAvailable: !!sharingTray }); // NEW
	if (policy === 'explain and quit') await quitWithoutTray(); // NEW
	else if (policy === 'quit') await lifecycle.requestQuit('last window'); // NEW
} // NEW

app.on('activate', function () {
	if (__DEV__) {
		console.log('app on activate', windowsRegistry.length)
	}

	// On OS X it's common to re-create a window in the app when the
	// dock icon is clicked and there are no other windows open.
	requestEditorOpen(); // CHANGE: dock activation restores the existing editor or creates its sole replacement.
})

app.on('open-file', function (event, filePath) { // CHANGE: register directly so delayed initialization also receives native opens.
	event.preventDefault(); // CHANGE
	if (!app.isReady()) { if (firstWinFilePath == null) firstWinFilePath = filePath; else startupOpenRejected = true; return; } // CHANGE: only the first native opening waits for initial startup.
	requestEditorOpen(filePath); // CHANGE
}); // CHANGE

app.on('web-contents-created', (event, contents) => {
    const assetOwner = contents.id; contents.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => { if (mainFrame && !inPlace) { assetBroker.revoke(assetOwner); assetContexts.delete(assetOwner); cityDataService?.cancel(assetOwner); cropDataService?.cancel(assetOwner); } }); contents.once('destroyed', () => { assetBroker.revoke(assetOwner); assetContexts.delete(assetOwner); cityDataService?.cancel(assetOwner); cropDataService?.cancel(assetOwner); }); // CHANGE: navigation and renderer destruction also cancel weather jobs.
	// Disable navigation
	contents.on('will-navigate', (event, navigationUrl) => {
		event.preventDefault()
	})

	// Limit creation of new windows (we also override window.open)
	contents.setWindowOpenHandler(({ url }) => {
		// We allow external absolute URLs to be open externally (check openExternal for details) and also empty windows (url -> about:blank)
		if (url.startsWith('about:blank')) {
			return {
				action: 'allow',
				overrideBrowserWindowOptions: {
					fullscreenable: false,
					webPreferences: {
						contextIsolation: true
					}
				}
			}
		}
		else if (!openExternal(url)) {
			return { action: 'deny' }
		}
	})

	// Disable all webviews
	contents.on('will-attach-webview', (event, webPreferences, params) => {
		event.preventDefault()
	})
})

autoUpdater.on('error', e => { log.error('@error@\n', e); showTrellisUpdateDownloadError(e); })

autoUpdater.on('download-progress', showTrellisUpdateDownloadProgress)

autoUpdater.on('update-downloaded', (info) => {
	if (silentUpdate || !trellisUpdateDownloadInProgress) return;

	finishTrellisUpdateDownload();

	// Ask user to update the app
	dialog.showMessageBox(
		{
			type: 'question',
			buttons: ['Install', 'Later'],
			defaultId: 0,
			message: 'A new version of ' + app.name + ' has been downloaded',
			detail: 'It will be installed the next time you restart the application',
		}).then(result => {
			if (result.response === 0) {
				void lifecycle.requestQuit('install update', () => autoUpdater.quitAndInstall()); // CHANGE: updater bypasses Electron close hooks, so approve documents first.
			}
		})
})

autoUpdater.on('update-available', (a, b) => {
	if (silentUpdate) return;
	if (trellisUpdateDownloadInProgress) return;

	dialog.showMessageBox(
		{
			type: 'question',
			buttons: ['Ok', 'Cancel', 'Don\'t Ask Again'],
			title: 'Confirm Update',
			message: 'Update available.\n\nWould you like to download and install new version?',
			detail: 'You will be prompted to install the update after download.',
		}).then(result => {
			if (result.response === 0) {
				if (trellisUpdateDownloadInProgress) return;

				beginTrellisUpdateDownload();

				try {
					const updateDownload = autoUpdater.downloadUpdate();

					if (updateDownload != null && typeof updateDownload.catch === 'function') {
						updateDownload.catch(showTrellisUpdateDownloadError);
					}
				}
				catch (e) {
					showTrellisUpdateDownloadError(e);
				}
			}
			else if (result.response === 2 && store != null) {
				//save in settings don't check for updates
				store.set('dontCheckUpdates', true)
			}
		})
})

//Pdf export
const MICRON_TO_PIXEL = 264.58 		//264.58 micron = 1 pixel
const PIXELS_PER_INCH = 100.117		// Usually it is 100 pixels per inch but this give better results
const PNG_CHUNK_IDAT = 1229209940;
const LARGE_IMAGE_AREA = 30000000;

//NOTE: Key length must not be longer than 79 bytes (not checked)
function writePngWithText(origBuff, key, text, compressed, base64encoded) {
	var isDpi = key == 'dpi';
	var inOffset = 0;
	var outOffset = 0;
	var data = text;
	var dataLen = isDpi ? 9 : key.length + data.length + 1; //we add 1 zeros with non-compressed data, for pHYs it's 2 of 4-byte-int + 1 byte

	//prepare compressed data to get its size
	if (compressed) {
		data = zlib.deflateRawSync(encodeURIComponent(text));
		dataLen = key.length + data.length + 2; //we add 2 zeros with compressed data
	}

	var outBuff = Buffer.allocUnsafe(origBuff.length + dataLen + 4); //4 is the header size "zTXt", "tEXt" or "pHYs"

	try {
		var magic1 = origBuff.readUInt32BE(inOffset);
		inOffset += 4;
		var magic2 = origBuff.readUInt32BE(inOffset);
		inOffset += 4;

		if (magic1 != 0x89504e47 && magic2 != 0x0d0a1a0a) {
			throw new Error("PNGImageDecoder0");
		}

		outBuff.writeUInt32BE(magic1, outOffset);
		outOffset += 4;
		outBuff.writeUInt32BE(magic2, outOffset);
		outOffset += 4;
	}
	catch (e) {
		log.error(e.message, { stack: e.stack });
		throw new Error("PNGImageDecoder1");
	}

	try {
		while (inOffset < origBuff.length) {
			var length = origBuff.readInt32BE(inOffset);
			inOffset += 4;
			var type = origBuff.readInt32BE(inOffset)
			inOffset += 4;

			if (type == PNG_CHUNK_IDAT) {
				// Insert zTXt chunk before IDAT chunk
				outBuff.writeInt32BE(dataLen, outOffset);
				outOffset += 4;

				var typeSignature = isDpi ? 'pHYs' : (compressed ? "zTXt" : "tEXt");
				outBuff.write(typeSignature, outOffset);

				outOffset += 4;

				if (isDpi) {
					var dpm = Math.round(parseInt(text) / 0.0254) || 3937; //One inch is equal to exactly 0.0254 meters. 3937 is 100dpi

					outBuff.writeInt32BE(dpm, outOffset);
					outBuff.writeInt32BE(dpm, outOffset + 4);
					outBuff.writeInt8(1, outOffset + 8);
					outOffset += 9;

					data = Buffer.allocUnsafe(9);
					data.writeInt32BE(dpm, 0);
					data.writeInt32BE(dpm, 4);
					data.writeInt8(1, 8);
				}
				else {
					outBuff.write(key, outOffset);
					outOffset += key.length;
					outBuff.writeInt8(0, outOffset);
					outOffset++;

					if (compressed) {
						outBuff.writeInt8(0, outOffset);
						outOffset++;
						data.copy(outBuff, outOffset);
					}
					else {
						outBuff.write(data, outOffset);
					}

					outOffset += data.length;
				}

				var crcVal = 0xffffffff;
				crcVal = crc.crcjam(typeSignature, crcVal);
				crcVal = crc.crcjam(data, crcVal);

				// CRC
				outBuff.writeInt32BE(crcVal ^ 0xffffffff, outOffset);
				outOffset += 4;

				// Writes the IDAT chunk after the zTXt
				outBuff.writeInt32BE(length, outOffset);
				outOffset += 4;
				outBuff.writeInt32BE(type, outOffset);
				outOffset += 4;

				origBuff.copy(outBuff, outOffset, inOffset);

				// Encodes the buffer using base64 if requested
				return base64encoded ? outBuff.toString('base64') : outBuff;
			}

			outBuff.writeInt32BE(length, outOffset);
			outOffset += 4;
			outBuff.writeInt32BE(type, outOffset);
			outOffset += 4;

			origBuff.copy(outBuff, outOffset, inOffset, inOffset + length + 4);// +4 to move past the crc

			inOffset += length + 4;
			outOffset += length + 4;
		}
	}
	catch (e) {
		log.error(e.message, { stack: e.stack });
		throw e;
	}
}

async function mergePdfs(pdfFiles, xml) {
	if (pdfFiles.length == 1) {
		// Converts to PDF 1.7 with compression
		const pdfDoc = await PDFDocument.load(pdfFiles[0]);
		pdfDoc.setCreator('diagrams.net');

		// KNOWN: Attachments produce smaller files but break
		// internal links in pdf-lib so using Subject for now
		if (xml != null) {
			pdfDoc.setSubject(encodeURIComponent(xml).
				replace(/\(/g, "\\(").replace(/\)/g, "\\)"));
		}

		const pdfBytes = await pdfDoc.save();

		return Buffer.from(pdfBytes);
	}

	try {
		const pdfDoc = await PDFDocument.create();
		pdfDoc.setCreator('diagrams.net');

		if (xml != null) {
			//Embed diagram XML as file attachment
			await pdfDoc.attach(Buffer.from(xml).toString('base64'), 'diagram.xml', {
				mimeType: 'application/vnd.jgraph.mxfile',
				description: 'Diagram Content'
			});
		}

		for (var i = 0; i < pdfFiles.length; i++) {
			const pdfFile = await PDFDocument.load(pdfFiles[i].buffer);
			const pages = await pdfDoc.copyPages(pdfFile, pdfFile.getPageIndices());
			pages.forEach(p => pdfDoc.addPage(p));
		}

		const pdfBytes = await pdfDoc.save();
		return Buffer.from(pdfBytes);
	}
	catch (e) {
		throw new Error('Error during PDF combination: ' + e.message);
	}
}

//TODO Use canvas to export images if math is not used to speedup export (no capturePage). Requires change to export3.html also
function exportDiagram(event, args, directFinalize) {
	if (event != null && event.senderFrame != null &&
		!validateSender(event.senderFrame)) return null;

	var browser = null;

	try {
		validateJson(args); textLimit(args.xml); if (args.extras) parseJson(args.extras, LIMITS.diagram); // NEW: bound export projections before delivery to the renderer.
		browser = new BrowserWindow({
			webPreferences: {
				preload: `${__dirname}/electron-preload.js`,
				backgroundThrottling: false,
				contextIsolation: true,
				disableBlinkFeatures: 'Auxclick', // Is this needed?
				offscreen: true,
			},
			show: false,
			frame: false,
			enableLargerThanScreen: true,
			transparent: args.format == 'png' && (args.bg == null || args.bg == 'none'),
			parent: windowsRegistry[0] //set parent to first opened window. Not very accurate, but useful when all visible windows are closed
		});

		browser.loadURL(`file://${codeDir}/export3.html`);

		const contents = browser.webContents;
		var from = args.from;
		var to = args.to;
		var pdfs = [];

		let visualXml; // NEW: render a copy while retaining original embedded XML.
		contents.on('did-finish-load', async function () {
			try { const callerId = event?.sender?.id, watched = sharingWindowPaths.get(callerId); let service, info; visualXml = await prepareExportAssets(args.xml, async relativePath => { if (!watched || sharingWindowPaths.get(callerId) !== watched) throw new Error('Garden changed during export.'); service ||= await getScopedSharingService(callerId, watched); info ||= await service.shareInfo({ diagramPath: watched }); return service.readAsset(callerId, { shareId: info.shareId, relativePath }, true); }); } catch (error) { browser.destroy(); replyToLiveFrame(event, 'export-error', diagnostic(error)); return; } // NEW

			//Set finalize here since it is call in the reply below
			function finalize() {
				browser.destroy();
			};

			if (directFinalize === true) {
				event.finalize = finalize;
			}
			else {
				//Destroy the window after response being received by caller
				ipcMain.once('export-finalize', finalize);
			}

			function renderingFinishHandler(e, renderInfo) {
				if (!validateSender(e.senderFrame)) return null;

				if (renderInfo == null) {
					replyToLiveFrame(event, 'export-error');
					return;
				}

				var pageCount = renderInfo.pageCount, bounds = null;
				//For some reason, Electron 9 doesn't send this object as is without stringifying. Usually when variable is external to function own scope
				try {
					bounds = JSON.parse(renderInfo.bounds);
				}
				catch (e) {
					bounds = null;
				}

				var pdfOptions = {};
				var hasError = false;

				if (bounds == null || bounds.width < 5 || bounds.height < 5) //very small page size never return from printToPDF
				{
					//A workaround to detect errors in the input file or being empty file
					hasError = true;
				}
				else {
					pdfOptions = {
						preferCSSPageSize: true,
						printBackground: true
					}
				}

				var base64encoded = args.base64 == '1';

				if (hasError) {
					replyToLiveFrame(event, 'export-error');
				}
				else if (args.format == 'png' || args.format == 'jpg' || args.format == 'jpeg') {
					//Adds an extra pixel to prevent scrollbars from showing
					var newBounds = { width: Math.ceil(bounds.width + bounds.x) + 1, height: Math.ceil(bounds.height + bounds.y) + 1 };
					browser.setBounds(newBounds);

					//TODO The browser takes sometime to show the graph (also after resize it takes some time to render)
					//	 	1 sec is most probably enough (for small images, 5 for large ones) BUT not a stable solution
					setTimeout(function () {
						browser.capturePage().then(function (img) {
							//Image is double the given bounds, so resize is needed!
							var tScale = 1;

							//If user defined width and/or height, enforce it precisely here. Height override width
							if (args.h) {
								tScale = args.h / newBounds.height;
							}
							else if (args.w) {
								tScale = args.w / newBounds.width;
							}

							newBounds.width *= tScale;
							newBounds.height *= tScale;
							img = img.resize(newBounds);

							var data = args.format == 'png' ? img.toPNG() : img.toJPEG(args.jpegQuality || 90);

							if (args.dpi != null && args.format == 'png') {
								data = writePngWithText(data, 'dpi', args.dpi);
							}

							if (args.embedXml == "1" && args.format == 'png') {
								data = writePngWithText(data, "mxGraphModel", args.xml, true,
									base64encoded);
							}
							else {
								if (base64encoded) {
									data = data.toString('base64');
								}
							}

							replyToLiveFrame(event, 'export-success', data);
						});
					}, bounds.width * bounds.height < LARGE_IMAGE_AREA ? 1000 : 5000);
				}
				else if (args.format == 'pdf') {
					if (args.print) {
						pdfOptions = {
							scaleFactor: args.pageScale,
							printBackground: true,
							pageSize: {
								width: args.pageWidth * MICRON_TO_PIXEL,
								//This height adjustment fixes the output. TODO Test more cases
								height: (args.pageHeight * 1.025) * MICRON_TO_PIXEL
							},
							margins: {
								marginType: 'none' // no margin
							}
						};

						contents.print(pdfOptions, (success, errorType) => {
							//Consider all as success
							replyToLiveFrame(event, 'export-success', {});
							// Notify the user with an error if it fails
							if (!success && errorType != 'Print job canceled') {
								dialog.showMessageBox(null, {
									type: 'error',
									title: 'Printing Error',
									message: 'There was an error printing. ' + errorType
								});
							}
						});
					}
					else {
						contents.printToPDF(pdfOptions).then(async (data) => {
							pdfs.push(data);
							to = to > pageCount ? pageCount : to;
							from++;

							if (from < to) {
								args.from = from;
								args.to = from;
								ipcMain.once('render-finished', renderingFinishHandler);
								contents.send('render', { ...args, xml: visualXml }); // CHANGE: safe visual projection only.
							}
							else {
								// TODO extract the correct xml if the source was a pnd file
								data = await mergePdfs(pdfs, args.embedXml == '1' ? args.xml : null);
								replyToLiveFrame(event, 'export-success', data);
							}
						})
							.catch((error) => {
								replyToLiveFrame(event, 'export-error', error);
							});
					}
				}
				else if (args.format == 'svg') {
					contents.send('get-svg-data');

					ipcMain.once('svg-data', (e, data) => {
						if (!validateSender(e.senderFrame)) return null;

						replyToLiveFrame(event, 'export-success', data);
					});
				}
				else {
					replyToLiveFrame(event, 'export-error', 'Error: Unsupported format');
				}
			};

			ipcMain.once('render-finished', renderingFinishHandler);

			if (args.format == 'xml') {
				ipcMain.once('xml-data', (e, data) => {
					if (!validateSender(e.senderFrame)) return null;

					replyToLiveFrame(event, 'export-success', data);
				});

				ipcMain.once('xml-data-error', (e) => {
					if (!validateSender(e.senderFrame)) return null;

					replyToLiveFrame(event, 'export-error');
				});
			}

			args.border = args.border || 0;
			args.scale = args.scale || 1;

			if (args.filename != null && args.filename != '') {
				var filename = decodeURIComponent(args.filename);

				if (filename.substring(filename.length - 4) == '.pdf') {
					filename = filename.substring(0, filename.length - 4);
				}

				if (filename.substring(filename.length - 7) == '.drawio') {
					filename = filename.substring(0, filename.length - 7);
				}

				args.fileTitle = filename;
			}

			contents.send('render', { ...args, xml: visualXml }); // CHANGE: safe visual projection only.
		});
	}
	catch (e) {
		if (browser != null) {
			browser.destroy();
		}

		replyToLiveFrame(event, 'export-error', e);
		console.log('export-error', e);
	}
};

ipcMain.on('export', exportDiagram);

//================================================================
// Renderer Helper functions
//================================================================

const { O_RDONLY } = fs.constants; // CHANGE: publication flags now belong to the shared filesystem writer.
const DRAFT_PREFEX = '.$';
const OLD_DRAFT_PREFEX = '~$';
const DRAFT_EXT = '.dtmp';

/**
 * Checks the file content type
 * Confirm content is xml, json, pdf, png, jpg, svg, vsdx ...
 */
function checkFileContent(body, enc) {
	if (body != null) {
		let head, headBinay;

		if (typeof body === 'string') {
			if (enc === 'base64') {
				headBinay = Buffer.from(body.substring(0, 22), 'base64');
				head = headBinay.toString();
			}
			else {
				head = body.substring(0, 16);
				headBinay = Buffer.from(head);
			}
		}
		else {
			head = new TextDecoder("utf-8").decode(body.subarray(0, 16));
			headBinay = body;
		}

		let c1 = head[0],
			c2 = head[1],
			c3 = head[2],
			c4 = head[3],
			c5 = head[4],
			c6 = head[5],
			c7 = head[6],
			c8 = head[7],
			c9 = head[8],
			c10 = head[9],
			c11 = head[10],
			c12 = head[11],
			c13 = head[12],
			c14 = head[13],
			c15 = head[14],
			c16 = head[15];

		let cc1 = headBinay[0],
			cc2 = headBinay[1],
			cc3 = headBinay[2],
			cc4 = headBinay[3],
			cc5 = headBinay[4],
			cc6 = headBinay[5],
			cc7 = headBinay[6],
			cc8 = headBinay[7],
			cc9 = headBinay[8],
			cc10 = headBinay[9],
			cc11 = headBinay[10],
			cc12 = headBinay[11],
			cc13 = headBinay[12],
			cc14 = headBinay[13],
			cc15 = headBinay[14],
			cc16 = headBinay[15];

		if (c1 == '<') {
			// text/html
			if (c2 == '!'
				|| ((c2 == 'h'
					&& (c3 == 't' && c4 == 'm' && c5 == 'l'
						|| c3 == 'e' && c4 == 'a' && c5 == 'd')
					|| (c2 == 'b' && c3 == 'o' && c4 == 'd'
						&& c5 == 'y')))
				|| ((c2 == 'H'
					&& (c3 == 'T' && c4 == 'M' && c5 == 'L'
						|| c3 == 'E' && c4 == 'A' && c5 == 'D')
					|| (c2 == 'B' && c3 == 'O' && c4 == 'D'
						&& c5 == 'Y')))) {
				return true;
			}

			// application/xml
			if (c2 == '?' && c3 == 'x' && c4 == 'm' && c5 == 'l'
				&& c6 == ' ') {
				return true;
			}

			// application/svg+xml
			if (c2 == 's' && c3 == 'v' && c4 == 'g' && c5 == ' ') {
				return true;
			}

			// Embed cases img and iframe
			if (c2 == 'i' && c3 == 'm' && c4 == 'g' && c5 == ' '
				|| (c2 == 'i' && c3 == 'f' && c4 == 'r' && c5 == 'a'
					&& c6 == 'm' && c7 == 'e' && c8 == ' ')) {
				return true;
			}
		}

		// big and little (identical) endian UTF-8 encodings, with BOM
		// application/xml
		if (cc1 == 0xef && cc2 == 0xbb && cc3 == 0xbf) {
			if (c4 == '<' && c5 == '?' && c6 == 'x') {
				return true;
			}
		}

		// big and little endian UTF-16 encodings, with byte order mark
		// application/xml
		if (cc1 == 0xfe && cc2 == 0xff) {
			if (cc3 == 0 && c4 == '<' && cc5 == 0 && c6 == '?' && cc7 == 0
				&& c8 == 'x') {
				return true;
			}
		}

		// application/xml
		if (cc1 == 0xff && cc2 == 0xfe) {
			if (c3 == '<' && cc4 == 0 && c5 == '?' && cc6 == 0 && c7 == 'x'
				&& cc8 == 0) {
				return true;
			}
		}

		// big and little endian UTF-32 encodings, with BOM
		// application/xml
		if (cc1 == 0x00 && cc2 == 0x00 && cc3 == 0xfe && cc4 == 0xff) {
			if (cc5 == 0 && cc6 == 0 && cc7 == 0 && c8 == '<' && cc9 == 0
				&& cc10 == 0 && cc11 == 0 && c12 == '?' && cc13 == 0
				&& cc14 == 0 && cc15 == 0 && c16 == 'x') {
				return true;
			}
		}

		// application/xml
		if (cc1 == 0xff && cc2 == 0xfe && cc3 == 0x00 && cc4 == 0x00) {
			if (c5 == '<' && cc6 == 0 && cc7 == 0 && cc8 == 0 && c9 == '?'
				&& cc10 == 0 && cc11 == 0 && cc12 == 0 && c13 == 'x'
				&& cc14 == 0 && cc15 == 0 && cc16 == 0) {
				return true;
			}
		}

		// application/pdf (%PDF-)
		if (cc1 == 37 && cc2 == 80 && cc3 == 68 && cc4 == 70 && cc5 == 45) {
			return true;
		}

		// image/png
		if ((cc1 == 137 && cc2 == 80 && cc3 == 78 && cc4 == 71 && cc5 == 13
			&& cc6 == 10 && cc7 == 26 && cc8 == 10) ||
			(cc1 == 194 && cc2 == 137 && cc3 == 80 && cc4 == 78 && cc5 == 71 && cc6 == 13 //Our embedded PNG+XML
				&& cc7 == 10 && cc8 == 26 && cc9 == 10)) {
			return true;
		}

		// image/jpeg
		if (cc1 == 0xFF && cc2 == 0xD8 && cc3 == 0xFF) {
			if (cc4 == 0xE0 || cc4 == 0xEE) {
				return true;
			}

			/**
			 * File format used by digital cameras to store images.
			 * Exif Format can be read by any application supporting
			 * JPEG. Exif Spec can be found at:
			 * http://www.pima.net/standards/it10/PIMA15740/Exif_2-1.PDF
			 */
			if ((cc4 == 0xE1) && (c7 == 'E' && c8 == 'x' && c9 == 'i'
				&& c10 == 'f' && cc11 == 0)) {
				return true;
			}
		}

		// image/webp
		if (cc1 == 0x52 && cc2 == 0x49 && cc3 == 0x46 && cc4 == 0x46)	//RIFF
		{
			if (cc9 == 0x57 && cc10 == 0x45 && cc11 == 0x42 && cc12 == 0x50) //WEBP
			{
				return true;
			}
		}

		// vsdx, vssx (also zip, jar, odt, ods, odp, docx, xlsx, pptx, apk, aar)
		if (cc1 == 0x50 && cc2 == 0x4B && cc3 == 0x03 && cc4 == 0x04) {
			return true;
		}
		else if (cc1 == 0x50 && cc2 == 0x4B && cc3 == 0x03 && cc4 == 0x06) {
			return true;
		}

		// json
		if (c1 == '{' || c1 == '[') {
			return true;
		}

		// mxfile, mxlibrary, mxGraphModel
		if (c1 == '<' && c2 == 'm' && c3 == 'x') {
			return true;
		}
	}

	return false;
};

function isConflict(origStat, stat) {
	return stat != null && origStat != null && stat.mtimeMs != origStat.mtimeMs;
};

function getDraftFileName(fileObject) {
	let filePath = fileObject.path;
	let draftFileName = '', counter = 1, uniquePart = '';

	do {
		draftFileName = path.join(path.dirname(filePath), DRAFT_PREFEX + path.basename(filePath) + uniquePart + DRAFT_EXT);
		uniquePart = '_' + counter++;
	} while (fs.existsSync(draftFileName));

	return draftFileName;
};

/** Resolve policy before native draft reads or writes, including signed-out and local-only projects. */ // CHANGE
async function disablesGardenDrafts(fileObject, xml) { // CHANGE
    const filename = fileObject?.path; // CHANGE
    const legacy = filename && /\.drawio$/i.test(filename) ? await getSharingService() : null; // CHANGE
    const canvases = filename ? (await Promise.all([legacy, ...identityTransports.values()].filter(Boolean).map(service => service.listCanvases()))).flat() : []; // CHANGE // CHANGE
    if (gardenDraftsDisabled({ filename, canvases })) return true; // CHANGE
    if (xml == null && filename && /\.(drawio|xml)$/i.test(filename)) { // CHANGE
        xml = await readBounded(filename, LIMITS.diagram).catch(error => { if (error.code === 'ENOENT') return ''; throw error; }); // CHANGE
    } // CHANGE // CHANGE
    return gardenDraftsDisabled({ filename, xml, canvases }); // CHANGE
} // CHANGE
async function getFileDrafts(fileObject) {
	let filePath = fileObject.path;
	let draftsPaths = [], drafts = [], draftFileName, counter = 1, uniquePart = '';

	do {
		draftsPaths.push(draftFileName);
		draftFileName = path.join(path.dirname(filePath), DRAFT_PREFEX + path.basename(filePath) + uniquePart + DRAFT_EXT);
		uniquePart = '_' + counter++;
	} while (fs.existsSync(draftFileName)); //TODO this assume continuous drafts names

	//Port old draft files to new prefex
	counter = 1;
	uniquePart = '';
	let draftExists = false;

	do {
		draftFileName = path.join(path.dirname(filePath), OLD_DRAFT_PREFEX + path.basename(filePath) + uniquePart + DRAFT_EXT);
		draftExists = fs.existsSync(draftFileName);

		if (draftExists) {
			const newDraftFileName = path.join(path.dirname(filePath), DRAFT_PREFEX + path.basename(filePath) + uniquePart + DRAFT_EXT);
			await fsProm.rename(draftFileName, newDraftFileName);
			draftsPaths.push(newDraftFileName);
		}

		uniquePart = '_' + counter++;
	} while (draftExists); //TODO this assume continuous drafts names

	//Skip the first null element
	for (let i = 1; i < draftsPaths.length; i++) {
		try {
			let stat = await fsProm.lstat(draftsPaths[i]);
			drafts.push({
				data: await fsProm.readFile(draftsPaths[i], 'utf8'),
				created: stat.ctimeMs,
				modified: stat.mtimeMs,
				path: draftsPaths[i]
			});
		}
		catch (e) { } // Ignore
	}

	return drafts;
};

async function saveDraft(fileObject, data) {
	var draftFileName = fileObject.draftFileName || getDraftFileName(fileObject);

	if (!checkFileContent(data) || path.resolve(draftFileName).startsWith(appBaseDir)) {
		throw new Error('Invalid file data');
	}
	else {
		await fsProm.writeFile(draftFileName, data, 'utf8');

		if (isWin) {
			try {
				// Add Hidden attribute:
				var child = spawn('attrib', ['+h', draftFileName]);
				child.on('error', function (err) {
					console.log('hiding draft file error: ' + err);
				});
			} catch (e) { }
		}

		return draftFileName;
	}
}

/** The filesystem owner shares resolved-path serialization across native saves and exports. */ // CHANGE
let nativeFileWriter; // CHANGE
function getNativeFileWriter() { // CHANGE
    if (!nativeFileWriter) nativeFileWriter = createNativeFileWriter({ // CHANGE
        backupsEnabled: () => enableStoreBkp, // CHANGE
        async assertAllowed(filename) { // CHANGE
            assertTrellisRunning(); // CHANGE
            if (path.resolve(filename).startsWith(appBaseDir)) throw new Error('Invalid file data'); // CHANGE
            await assertSharingFileAccess(filename, path.join(app.getPath('userData'), 'trellis-sharing')); // CHANGE
            await assertSharingFileAccess(filename, path.join(app.getPath('userData'), 'trellis-identities')); // CHANGE
            await assertProjectWriteAllowed(filename); // CHANGE
        }, // CHANGE
        hideBackup(filename) { // CHANGE
            if (!isWin) return; // CHANGE
            const child = spawn('attrib', ['+h', filename], { windowsHide: true }); // CHANGE
            child.on('error', error => log.warn('Backup hiding failed:', error.code || error.name)); // CHANGE
            child.on('exit', code => { if (code !== 0) log.warn('Backup hiding failed:', code); }); // CHANGE
        }, // CHANGE
        onWarning: error => log.warn('Backup hiding failed:', error.code || error.name) // CHANGE
    }); // CHANGE
    return nativeFileWriter; // CHANGE
} // CHANGE
async function saveFile(fileObject, data, origStat, overwrite, defEnc) { // CHANGE
    if (!checkFileContent(data) || path.resolve(fileObject.path).startsWith(appBaseDir)) throw new Error('Invalid file data'); // CHANGE
    return getNativeFileWriter().save(fileObject, data, origStat, overwrite, defEnc); // CHANGE
} // CHANGE
async function writeFile(filePath, data, enc) { // CHANGE
    const abs = path.resolve(filePath); // CHANGE
    if ((enc !== 'utf8' && !checkFileContent(data, enc)) || abs.startsWith(appBaseDir)) throw new Error('Invalid file data'); // CHANGE
    return getNativeFileWriter().write(filePath, data, enc); // CHANGE
} // CHANGE

function getAppDataFolder() {
	try {
		var appDataDir = app.getPath('appData');
		var drawioDir = appDataDir + '/draw.io';

		if (!fs.existsSync(drawioDir)) //Usually this dir already exists
		{
			fs.mkdirSync(drawioDir);
		}

		return drawioDir;
	}
	catch (e) { }

	return '.';
};

function getDocumentsFolder() {
	//On windows, misconfigured Documents folder cause an exception
	try {
		return app.getPath('documents');
	}
	catch (e) { }

	return '.';
};

function getPicturesFolder() {
	// On some systems, the configured Pictures folder can be unavailable.
	try {
		return app.getPath('pictures');
	}
	catch (e) { }

	return getDocumentsFolder();
}; // NEW

function checkFileExists(pathParts) {
	let filePath = path.join(...pathParts);
	return { exists: fs.existsSync(filePath), path: filePath };
};

async function showOpenDialog(defaultPath, filters, properties) {
	let win = BrowserWindow.getFocusedWindow();

	return dialog.showOpenDialog(win, {
		defaultPath: (typeof defaultPath === 'string' ? defaultPath : undefined),
		filters: filters,
		properties: properties
	});
};

async function showSaveDialog(defaultPath, filters) {
	let win = BrowserWindow.getFocusedWindow();

	return dialog.showSaveDialog(win, {
		defaultPath: defaultPath,
		filters: filters
	});
};

async function installPlugin(filePath) {
	if (!enablePlugins) return {};

	var pluginsDir = path.join(getAppDataFolder(), '/plugins');

	if (!fs.existsSync(pluginsDir)) {
		fs.mkdirSync(pluginsDir);
	}

	var pluginName = path.basename(filePath);
	var dstFile = path.join(pluginsDir, pluginName);

	if (fs.existsSync(dstFile)) {
		throw new Error('fileExists');
	}
	else {
		await fsProm.copyFile(filePath, dstFile);
	}

	return { pluginName: pluginName, selDir: path.dirname(filePath) };
}

function getPluginFile(plugin) {
	if (!enablePlugins) return null;

	const prefix = path.join(getAppDataFolder(), '/plugins/');
	const pluginFile = path.join(prefix, plugin);

	if (pluginFile.startsWith(prefix) && fs.existsSync(pluginFile)) {
		return pluginFile;
	}

	return null;
}

function uninstallPlugin(plugin) {
	const pluginFile = getPluginFile(plugin);

	if (pluginFile != null) {
		fs.unlinkSync(pluginFile);
	}
}

function dirname(path_p) {
	return path.dirname(path_p);
}

async function readFile(filename, encoding) {
	const abs = path.resolve(filename);
	if (abs.startsWith(appBaseDir)) throw new Error('This file is inside Trellis’s application folder. Copy it to Documents or another folder, then open the copy.'); // NEW: explain the existing protected-path rejection before reading or classifying content.
	const data = await readBounded(filename, LIMITS.diagram, encoding || null); // CHANGE: actual reads are bounded, including private documents.

	// Allow trusted text reads explicitly requested as UTF-8
	if (encoding === 'utf8' && !abs.startsWith(appBaseDir)) {
		return data;
	}

	if (checkFileContent(data, encoding) && !abs.startsWith(appBaseDir)) {
		return data;
	}

	throw new Error('Invalid file data');
}


async function fileStat(file) {
	return await fsProm.stat(file);
}

async function isFileWritable(file) {
	try {
		await fsProm.access(file, fs.constants.W_OK);
		return true;
	}
	catch (e) {
		return false;
	}
}

function clipboardAction(method, data) {
	if (method == 'writeText') {
		clipboard.writeText(data);
	}
	else if (method == 'readText') {
		return clipboard.readText();
	}
	else if (method == 'writeImage') {
		clipboard.write({
			image:
				nativeImage.createFromDataURL(data.dataUrl), html: '<img src="' +
					data.dataUrl + '" width="' + data.w + '" height="' + data.h + '">'
		});
	}
}

async function deleteFile(file) {
	// Reading the header of the file to confirm it is a file we can delete
	let fh = await fsProm.open(file, O_RDONLY).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); // CHANGE
	if (!fh) return; // NEW
	let buffer = Buffer.allocUnsafe(16);
	await fh.read(buffer, 0, 16);
	await fh.close();

	if (checkFileContent(buffer) && !path.resolve(file).startsWith(appBaseDir)) {
		await fsProm.unlink(file);
	}
}

function windowAction(method, win = BrowserWindow.getFocusedWindow()) { // CHANGE: IPC actions use their requesting window, including hidden editors.
	if (win?.isDestroyed()) return; // NEW

	if (win) {
		if (method == 'minimize') {
			win.minimize();
		}
		else if (method == 'maximize') {
			win.maximize();
		}
		else if (method == 'unmaximize') {
			win.unmaximize();
		}
		else if (method == 'close') {
			win.close();
		}
		else if (method == 'isMaximized') {
			return win.isMaximized();
		}
		else if (method == 'removeAllListeners') {
			win.removeAllListeners();
		}
	}
}

const allowedUrls = /^(?:https?|mailto|tel|callto):/i;

function openExternal(url) {
	//Only open http(s), mailto, tel, and callto links
	if (allowedUrls.test(url)) {
		shell.openExternal(url);
		return true;
	}

	return false;
}

function getTrellisAppInfo() {
	return {
		productName: app.name,
		version: app.getVersion(),
		repoUrl: trellisReleaseUrl,
		releasesUrl: `${trellisReleaseUrl}/releases`,
		issuesUrl: trellisSupportUrl,
		communityDirectoryUrl: trellisCommunityDirectoryUrl, // NEW: an absent directory keeps Browse communities visibly unavailable.
		isPackaged: app.isPackaged,
		canCheckForUpdates: canCheckForUpdates()
	};
}

/** Deferred IPC/export results must not target a destroyed or replaced renderer frame. */ // NEW
function replyToLiveFrame(event, channel, payload) { // NEW
	if (!('senderFrame' in event)) return event.reply(channel, payload); // NEW: preserve main-owned CLI export error propagation.
	try { // NEW
		if (event.sender?.isDestroyed?.() || ('senderFrame' in event && !validateSender(event.senderFrame))) return; // NEW
		event.reply(channel, payload); return true; // CHANGE: native reload must know its acknowledgement was sent.
	} catch (error) { log.warn('Renderer reply skipped:', error.message); } // NEW
} // NEW
/** A live window may have a disposed frame after renderer startup failure or crash. */ // NEW
function canNotifyWindow(win) { // NEW
	if (!lifecycle.acceptsWork || win.isDestroyed()) return false; // NEW
	try { const contents = win.webContents; return !contents.isDestroyed() && !contents.isCrashed() && !contents.mainFrame.isDestroyed(); } // NEW
	catch (_) { return false; } // NEW
} // NEW
/** Reject late background work once the quit transaction has committed. */ // NEW
function assertTrellisRunning() { if (!lifecycle.acceptsWork) throw new Error('Trellis is shutting down.'); } // NEW
function hasConfiguredSync() { return !!sharingService?.hasBackgroundWork() || configuredIdentities.length > 0; } // NEW
function configuredTransports() { return [sharingService?.hasBackgroundWork() ? sharingService : null, ...configuredIdentities.map(identity => identityTransports.get(identity.id))].filter(Boolean); } // NEW
const sharingGroup = createSharingGroup({ // NEW
	getServices: configuredTransports, canStart: () => lifecycle.acceptsWork, // NEW
	getIdentityStatuses: () => configuredIdentities.map(identity => ({ label: identity.username + ' identity', connectedCollaborators: null, ...(identityTransports.get(identity.id)?.backgroundStatus() || { state: 'initializing' }) })), // NEW
	subscribe: listener => { sharingEvents.on('status', listener); return () => sharingEvents.off('status', listener); } // NEW
}); // NEW
/** A background-only Windows/Linux session exits when its final configured share is retired. */ // NEW
function maybeFinishBackground() { // NEW
	if (sharingTray && process.platform !== 'darwin' && lifecycle.acceptsWindows && windowsRegistry.length === 0 && !hasConfiguredSync()) void lifecycle.requestQuit('no configured sync'); // NEW
} // NEW
/** Refresh the installed registry independently of unlocked credentials or daemon creation. */ // NEW
async function refreshConfiguredIdentities() { // NEW
	const identities = await getIdentityService(); // NEW
	const result = await identities.list(); // NEW
	assertTrellisRunning(); configuredIdentities = result.identities.filter(identity => !identity.error && !identity.revoked); sharingEvents.emit('status'); maybeFinishBackground(); // NEW
} // NEW
/** Serialize periodic refresh so a slow catalog operation cannot stack transports. */ // NEW
async function refreshIdentityBackground() { // NEW
	assertTrellisRunning(); await identityService.refresh(); // NEW
	await refreshConfiguredIdentities(); // NEW
	for (const identity of configuredIdentities) { assertTrellisRunning(); await gardenLibraryService.processDownloads(identity.id); await gardenCommunityService?.refresh(identity.id); await journalService?.refresh(identity.id).catch(error => log.warn('Journal synchronization:', error.message)); await eventsService?.refresh(identity.id).catch(error => log.warn('Event synchronization:', error.message)); } // CHANGE
	await ensureSharingTray(); // NEW
} // NEW
/** Startup and last-window close share one initialization of configured background owners. */ // NEW
function initializeBackgroundSync() { // NEW
	if (backgroundReady) return backgroundReady; // NEW
	backgroundInitializing = true; // NEW
	backgroundReady = (async () => { // CHANGE
		const started = performance.now(); // NEW
		const legacy = await getSharingService(); // NEW
		await refreshConfiguredIdentities(); // NEW
		log.info('Trellis startup:', { phase: 'account-registry', durationMs: performance.now() - started }); // NEW
		await ensureSharingTray(); // NEW: tray controls are ready before transport and content maintenance.
		log.info('Trellis startup:', { phase: 'tray-ready', durationMs: performance.now() - started }); // NEW
		await Promise.allSettled([legacy.hasBackgroundWork() ? legacy.start() : Promise.resolve(), refreshIdentityBackground()]); // NEW
		assertTrellisRunning(); await ensureSharingTray(); // NEW
		log.info('Trellis startup:', { phase: 'transports-ready', durationMs: performance.now() - started }); // NEW
	})().finally(() => { backgroundInitializing = false; }); // CHANGE
	return backgroundReady; // NEW
} // NEW
/** A missing tray never leaves an unreachable daemon behind after the final window closes. */ // NEW
async function quitWithoutTray() { // NEW
	if (!lifecycle.acceptsWork) return; // NEW
	if (!backgroundFailureShown) { // NEW
		backgroundFailureShown = true; dialog.showErrorBox('Background syncing unavailable', 'Trellis could not create its tray controls. Trellis will stop syncing and close. Saved changes will sync the next time you open it.'); // NEW
	} // NEW
	await lifecycle.requestQuit('tray unavailable'); // NEW
} // NEW
/** Window-load IPC is sender-scoped and removed when its owner closes. */ // NEW
function bindWindowLoad(win, callback) { // NEW
	const contents = win.webContents, senderId = contents.id; let loaded = false, ready = false, completed = false; // NEW
	const cleanup = () => { ipcMain.removeListener('app-load-finished', receive); contents.removeListener('did-finish-load', didLoad); win.removeListener('closed', cleanup); }; // NEW
	const finish = () => { if (completed || win.isDestroyed() || !loaded || !ready || !lifecycle.acceptsWork) return; completed = true; cleanup(); callback(); }; // NEW
	const receive = event => { if (event.sender.id !== senderId || !validateSender(event.senderFrame)) return; ready = true; finish(); }; // NEW
	const didLoad = () => { if (win.isDestroyed()) return; loaded = true; contents.zoomFactor = appZoom; contents.setVisualZoomLevelLimits(1, appZoom); finish(); }; // NEW
	ipcMain.on('app-load-finished', receive); contents.on('did-finish-load', didLoad); win.once('closed', cleanup); // NEW
} // NEW
/** Request a private document preparation step with bounded, correlated IPC. */ // NEW
function closeReply(win, phase, approval, timeoutMs = 1000) { // NEW
	return requestWindowReply({ ipcMain, window: win, channel: 'isModified', replyChannel: 'isModified-result', validateSender, timeoutMs, // NEW
		payload: { uniqueId: 'close-' + (++closeRequestSequence), phase, snapshotId: approval?.snapshotId } }); // NEW
} // NEW
/** Freeze only saves while all open handles and their drafts follow a local projection move. */ // NEW
const projectRenamePaths = new Map(); // NEW
async function prepareProjectionRename(input) { // NEW
	const canonical = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value); // NEW
	const targets = windowsRegistry.filter(win => !win.isDestroyed() && sharingWindowPaths.get(win.webContents.id) && canonical(sharingWindowPaths.get(win.webContents.id)) === canonical(input.oldPath)); // NEW
	const ask = (win, phase, extra = {}) => requestWindowReply({ ipcMain, window: win, channel: 'trellisProjectNaming', replyChannel: 'trellisProjectNaming-result', validateSender, timeoutMs: 5000, payload: { ...input, ...extra, phase, uniqueId: 'naming-' + (++closeRequestSequence) } }); // NEW
	const prepared = []; // NEW
	try { // NEW
		for (const win of targets) { const reply = await ask(win, 'prepare'); if (reply.error) throw new Error(reply.error); prepared.push(win); } // NEW
	} catch (error) { for (const win of targets) if (!win.isDestroyed()) win.webContents.send('trellisProjectNaming', { ...input, phase: 'cancel' }); throw error; } // NEW
	projectRenamePaths.set(input.oldPath, null); // NEW
	for (const win of prepared) fileWatchRegistry.unwatch(input.oldPath, win); // NEW
	return async outcome => { // NEW
		const errors = []; // CHANGE
		try { // NEW
			if (outcome.committed) { // NEW
				projectRenamePaths.delete(outcome.path); projectRenamePaths.set(input.oldPath, outcome.path); // CHANGE
				// CHANGE: obsolete garden drafts stay at their original paths after project rename.
			} else projectRenamePaths.delete(input.oldPath); // NEW
			for (const win of prepared) if (!win.isDestroyed()) { // NEW
				const watched = sharingWindowPaths.get(win.webContents.id); // NEW
				if (watched && canonical(watched) !== canonical(input.oldPath) && canonical(watched) !== canonical(outcome.path)) continue; // NEW: navigation to another document must not inherit this project's watcher.
				try { // NEW
					const nextPath = outcome.committed ? outcome.path : input.oldPath; // NEW
					sharingWindowPaths.set(win.webContents.id, nextPath); fileWatchRegistry.watch(nextPath, win); // NEW
					regionalMaps.cancelExpired();
					const reply = await ask(win, outcome.committed ? 'commit' : 'cancel', outcome); // NEW
					if (reply.error) throw new Error(reply.error); // NEW
				} catch (error) { errors.push(error); } // NEW: notify other prepared editors even if one editor fails to acknowledge.
			} // NEW
			if (errors.length) throw new Error('Filename update pending: ' + errors.map(error => error.message).join('; ')); // NEW
		} finally { for (const win of prepared) if (!win.isDestroyed()) win.webContents.send('trellisProjectNaming', { ...input, phase: 'cancel' }); } // NEW
	}; // NEW
} // NEW
/** Close the retired project in each window without writing its unfinished edits to disk. */ // CHANGE
async function prepareProjectRetirement(input) { // NEW
	let filename = input.path; // NEW
	if (!filename) { // NEW
		for (const service of [sharingService, ...identityTransports.values()].filter(Boolean)) { // NEW
			const canvas = (await service.listCanvases()).find(c => c.shareId === input.shareId); // NEW
			if (canvas) { filename = canvas.path; break; } // NEW
		} // NEW
	} // NEW
	if (!filename) return; // NEW
	const canonical = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value); // NEW
	const targets = windowsRegistry.filter(win => !win.isDestroyed() && sharingWindowPaths.get(win.webContents.id) && canonical(sharingWindowPaths.get(win.webContents.id)) === canonical(filename)); // NEW
	try { // NEW
		for (const win of targets) { // NEW
			const ask = phase => requestWindowReply({ ipcMain, window: win, channel: 'trellisProjectRetiring', replyChannel: 'trellisProjectRetiring-result', validateSender, timeoutMs: 10000, payload: { uniqueId: 'project-' + (++closeRequestSequence), phase, path: filename } }); // NEW
			const prepared = await ask('prepare'); if (prepared.error) throw new Error(prepared.error); // CHANGE
			const committed = await ask('commit'); if (committed.error) throw new Error(committed.error); // NEW
		} // NEW
	} finally { for (const win of targets) if (!win.isDestroyed()) win.webContents.send('trellisProjectRetiring', { phase: 'cancel', path: filename }); } // NEW
} // NEW
/** The local-file actions must never bypass synchronized project retirement. */ // NEW
async function assertStandaloneProject(filename) { // NEW
	await assertSharingFileAccess(filename, path.join(app.getPath('userData'), 'trellis-identities')); // NEW
	await assertSharingFileAccess(filename, path.join(app.getPath('userData'), 'trellis-sharing')); // NEW
	await assertSharingFileAccess(filename, path.join(app.getPath('userData'), 'garden-file-trash')); // NEW
	const canonical = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value); // NEW
	for (const service of [sharingService, ...identityTransports.values()].filter(Boolean)) { // NEW
		if ((await service.listCanvases()).some(canvas => canonical(canvas.path) === canonical(filename))) throw new Error('Use the identity library actions to delete or restore this synchronized project.'); // NEW
	} // NEW
} // NEW
/** Late editor saves cannot recreate files in a retired managed folder. */ // NEW
async function assertProjectWriteAllowed(filename) { // NEW
	if (typeof filename !== 'string') return; // NEW
	if (projectRenamePaths.has(filename) && projectRenamePaths.get(filename) !== filename) throw new Error('This project file is being renamed. Retry the save after its filename updates.'); // NEW
	const canonical = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value); // NEW
	for (const service of [sharingService, ...identityTransports.values()].filter(Boolean)) { // NEW
		if ((await service.listCanvases()).some(canvas => (canvas.retired || canvas.fenced) && canonical(canvas.path) === canonical(filename))) throw new Error('This project is retired. Restore it from Trash before saving or opening it.'); // NEW
	} // NEW
} // NEW
/** Keep all drafts and transports intact while asking the existing unsaved-change questions. */ // NEW
async function prepareWindowClose(win) { // NEW
	try { // NEW
		const reply = await closeReply(win, 'prepare');
		if (reply.error) throw new Error(reply.error); // NEW // NEW
		if (win.isDestroyed()) return reply; // NEW
		if (!reply.isModified) return reply; // NEW
        if (reply.garden) { // CHANGE
            const answer = await dialog.showMessageBox(win, { type: 'question', buttons: ['Cancel', 'Discard Changes', 'Save and Close'], defaultId: 0, cancelId: 0, title: 'Unsaved garden changes', message: 'Save or discard the unfinished changes before closing.' }); // CHANGE
            if (answer.response === 0) return null; // CHANGE
            if (answer.response === 1) return reply; // CHANGE
            const saved = await closeReply(win, 'save', reply, 60000); // CHANGE
            if (saved.error) await dialog.showMessageBox(win, { type: 'error', message: 'Could not save garden changes.', detail: saved.error }); // CHANGE
            return !saved.error && !saved.isModified ? saved : null; // CHANGE
        } // CHANGE
		const answer = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Cancel', 'Discard Changes'], defaultId: 0, cancelId: 0, title: 'Confirm', message: 'The document has unsaved changes. Do you really want to quit without saving?' }); // NEW
		return answer === 1 ? reply : null; // NEW
	} catch (error) { // NEW
		if (win.isDestroyed()) return { forced: true }; // NEW
		log.warn('Editor close check:', error.message); // NEW
		const answer = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Cancel', 'Close Anyway'], defaultId: 0, cancelId: 0, title: 'Confirm', message: 'Trellis could not check whether the current document has unsaved changes. Close anyway?' }); // NEW
		return answer === 1 ? { forced: true } : null; // NEW
	} // NEW
} // NEW
/** Seal only the exact renderer-local snapshot that the user approved. */ // NEW
async function validateWindowClose(win, approval) { // NEW
	if (approval.forced || win.isDestroyed()) return true; // NEW
	try { const reply = await closeReply(win, 'seal', approval); if (reply.error) throw new Error(reply.error); return !!reply.snapshotValid; } // NEW
	catch (error) { if (win.isDestroyed()) return true; throw error; } // NEW
} // NEW
function releaseWindowClose(win) { if (!win.isDestroyed()) win.webContents.send('isModified', { phase: 'cancel' }); } // NEW
/** Attempt draft cleanup after approval; cleanup warnings do not prevent an otherwise valid close. */ // CHANGE
async function discardWindowDraft(win, approval) { // NEW
	if (win.isDestroyed() || approval.forced) return; // NEW: Close Anyway retains the recoverable draft.
	const reply = await closeReply(win, 'discard', approval, 10000); // NEW
	if (reply.error) throw new Error('The document draft could not be removed: ' + reply.error); // NEW
	if (!reply.snapshotValid) throw new Error('The document changed during Quit. Review it and try again.'); // NEW
	if (reply.draftCleanupWarning) log.warn('Trellis draft cleanup: a recovery draft may remain.', reply.draftCleanupWarning); // NEW: report cleanup failures without another dialog or blocking close.
} // NEW
/** Remove the committed tray independently; failed native destruction is retried at final exit. */ // NEW
function disposeSharingTray(reason) { // NEW
	if (!sharingTray) return; // NEW
	log.info('Trellis tray:', { phase: 'disposing', pid: process.pid, reason }); // NEW
	try { // NEW
		sharingTray.dispose(); sharingTray = null; // NEW
		log.info('Trellis tray:', { phase: 'disposed', pid: process.pid, reason }); // NEW
	} catch (error) { // NEW
		log.error('Trellis tray:', { phase: 'cleanup failed', pid: process.pid, reason, error: error.message }); // NEW
		try { if (sharingTray.tray.isDestroyed()) { sharingTray = null; log.info('Trellis tray:', { phase: 'disposed', pid: process.pid, reason }); } } catch (inspectionError) { log.error('Trellis tray inspection:', inspectionError.message); } // NEW: preserve the controller for retry if native inspection also fails.
	} // NEW
} // NEW
/** Remove the tray once Quit commits, then stop transports and release local resources. */ // CHANGE
async function stopTrellisResources({ deadline }) { // CHANGE
    const failures = []; // CHANGE
    const attempt = action => { try { action(); } catch (error) { failures.push({ error, transport: false }); } }; // CHANGE
    attempt(() => disposeSharingTray('committed shutdown')); // CHANGE
    attempt(() => syncNotice?.dispose());
    attempt(() => inviteMailService?.clear()); // CHANGE
    attempt(() => clearInterval(identityRefreshTimer)); identityRefreshTimer = null; // CHANGE
    // Drain only native authorization reads. Network requests and file pickers cannot hold Quit open.
    attempt(() => libraryMaps.reset());
    attempt(() => regionalMaps.cancelExpired());
    try { await mapAuthorization.stop({deadline:Math.min(deadline,Date.now()+1500)}); }
    catch (error) { failures.push({error,transport:false}); }
    const owners = [{ service: mobileGatewayService, label: 'Community phone delivery' }, { service: deviceConnectionsService, label: 'Device connections' }, { service: invitationExchangesService, label: 'Invitation exchanges' }, { service: fieldWorker, label: 'Field renderer' }, { service: memberHubService, label: 'Member messages' }, { service: journalService, label: 'Journals' }, { service: eventsService, label: 'Events and courses' }, ...[sharingService, ...identityTransports.values()].filter(Boolean).map(service => ({ service, label: 'Owned transport', transport: true }))].filter(owner => owner.service); // CHANGE
    owners.push({ service: mapCostChecks, label: 'Map network checks' });
    await Promise.all(owners.map(async owner => { // CHANGE: every owner receives Stop before any drain is awaited.
        try { await waitUntil(Promise.resolve().then(() => owner.service.stop({ deadline })), deadline + (owner.transport ? 3000 : 0), owner.label); } // CHANGE
        catch (error) { failures.push({ error, transport: !!owner.transport }); attempt(() => log.error(owner.label + ' shutdown failed:', error?.code || error?.name || 'STOP_FAILED')); } // CHANGE
    })); // CHANGE
    for (const win of windowsRegistry) attempt(() => fileWatchRegistry.unwatchWindow(win)); // CHANGE
    attempt(() => gardenCommunityService?.close()); // NEW
    attempt(() => historyService?.close()); // CHANGE
    for (const [id, db] of dbRegistry) { attempt(() => db.close()); dbRegistry.delete(id); dbRegistryPaths.delete(id); } // CHANGE
    if (failures.length) { // CHANGE
        const message = failures.some(result => result.transport) ? 'An owned transport did not finish shutdown. See the shutdown log for its termination outcome.' : 'Trellis resource cleanup failure: ' + failures.map(result => result.error?.message || 'Cleanup failed').join('; '); // CHANGE
        throw new AggregateError(failures.map(result => result.error), message); // CHANGE: installer launch requires confirmed retirement of every owner.
    } // CHANGE
} // CHANGE

/** Keep operational timings useful without recording document contents or credentials. */ // NEW
function logCollaborationTiming(sample) { // NEW
	const { phase, durationMs, sequence, checkpointSequence, acceptedTailBytes, code, retryable } = sample; // NEW
	if (process.env.TRELLIS_CREATION_DIAGNOSTICS === '1') console.log('GARDEN_SAVE_TIMING:', JSON.stringify({ at: Date.now(), operationId: sample.operationId, phase, kind: sample.kind, durationMs, waitMs: sample.waitMs, sequence, checkpointSequence, acceptedTailBytes })); // NEW: opt-in numeric phase evidence correlates with first-save renderer timings without XML, paths, credentials or object identifiers.
	if (phase?.startsWith('peer ')) log.info('Trellis peer:', { phase, durationMs, code }); // CHANGE: no document, identity, or proposal content is logged.
	else if (phase === 'checkpoint-error') log.warn('Trellis checkpoint:', { phase, code, retryable }); // NEW
	else if (phase?.startsWith('activity-') || phase === 'editing-loss-cleanup') log.info('Trellis editing activity:', { phase, durationMs, code }); // CHANGE: diagnose heartbeat interruptions and cleanup without logging draft contents or object identities.
	else if (phase === 'checkpoint' || phase === 'read' && durationMs >= 250) log.info('Trellis verification:', { phase, durationMs, sequence, checkpointSequence, acceptedTailBytes }); // NEW
} // NEW
/** Deliver observations only to the document and identity currently bound to this transport. */ // NEW
function notifySharingWindows(service) { // NEW
	const session = identityService?.session(); // NEW
	for (const win of windowsRegistry) { // NEW
		if (!canNotifyWindow(win)) continue; // NEW
		const callerId = win.webContents.id, binding = sharingWindowServices.get(callerId); // NEW
		if (!binding || binding.service !== service || binding.path !== sharingWindowPaths.get(callerId) || binding.generation !== session?.generation || binding.identityId && binding.identityId !== session?.identityId) continue; // NEW
		win.webContents.send('trellisShareStatus', service.listStatus(callerId)); // NEW
	} // NEW
} // NEW
async function getSharingService() { // NEW: single service for all application windows.
	assertTrellisRunning(); // NEW
	if (!sharingService) {
		sharingService = createSyncthingService({ beforeLaunch: syncNotice?.beforeLaunch, fieldWorker: getFieldWorker(), getIdentitySession: () => identityService?.session(), // CHANGE: renderer project authors belong to the native identity.
 historyService: getHistoryService, listCities: async () => (await gardenLibraryService?.cities())?.cities || [], beforeProjectionRename: prepareProjectionRename, userDataPath: app.getPath('userData'), documentsPath: app.getPath('documents'), privatePaths: [path.join(app.getPath('userData'), 'trellis-sharing'), path.join(app.getPath('userData'), 'trellis-identities')], beforeStart: async () => { for (const identity of configuredIdentities) await gardenLibraryService?.fenceTransport(identity.id); }, binaryRoot: app.isPackaged ? path.join(process.resourcesPath, 'syncthing') : path.join(__dirname, '../../vendor/syncthing'), setStartup: enabled => setSharingStartup(app, enabled, store), canStart: () => lifecycle.acceptsWork, onCollaborationTiming: logCollaborationTiming, onLifecycle: entry => log.info('Syncthing lifecycle:', entry) }); // CHANGE // CHANGE: explicit asset import cannot copy identity credentials.
		sharingService.onStatus(status => {
			sharingEvents.emit('status'); maybeFinishBackground(); // CHANGE
			notifySharingWindows(sharingService); // CHANGE: another transport must not clear the open project's status.
		});
		sharingService.onActivity(() => { for (const win of windowsRegistry) if (canNotifyWindow(win)) { const snapshot = sharingService.activityForCaller(win.webContents.id); if (snapshot) win.webContents.send('trellisShareActivity', snapshot); } }); // NEW: activity never waits for journal/status polling.
	}
	await sharingService.initialize();
	return sharingService;
}
/** Own identity credentials and transfer services outside every renderer. */ // NEW
app.on('open-url', (event, url) => { if (queueConnectionLink(url)) event.preventDefault(); }); // NEW
function assertRememberedIdentityProtection() { // NEW: Linux's fallback is not secure enough for persistent login.
	if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) throw new Error('Operating-system credential protection is unavailable.'); // NEW
} // NEW

/** Use a packaged, approved Google desktop client or a locally configured pilot client. */ // NEW
async function getInviteMailService() { // NEW
	const identities = await getIdentityService(); // NEW
	if (inviteMailService) return inviteMailService; // NEW
    inviteMailService = createInviteMail({ identities, baseUrl: connectionBrokerUrl(),
        allowLoopback: !app.isPackaged && process.env.TRELLIS_BROKER_TEST_LOOPBACK === '1',
        reviewMail: async (...args) => (await getInvitationExchanges()).reviewMail(...args)
    }); // CHANGE: credentials remain at the hosted mail service.
	return inviteMailService; // NEW
} // NEW

/** Reuse the same private-file boundary for native and in-app invitation opens. */ // NEW
async function readUserInvitationFile(filename) { // NEW
	for (const folder of ['trellis-identities', 'trellis-sharing']) await assertSharingFileAccess(filename, path.join(app.getPath('userData'), folder)); // NEW
	return readGardenInvitationFile(filename); // NEW
} // NEW
    /** Session checks live in the identity queue; a late native preference read cannot apply to another user. */ // NEW
    function applyDevicePreferences(session, values) { // NEW
        const current=identityService?.session(); if (session?.identityId !== current?.identityId || session?.generation !== current?.generation) return; // NEW
        devicePreferenceOwner=session?.identityId || ''; activeDevicePreferences=values || {}; enableSpellCheck=activeDevicePreferences.spellcheck === true; // NEW
        queryObj.enableSpellCheck=enableSpellCheck ? 1 : 0; // NEW
        for (const win of windowsRegistry) if (canNotifyWindow(win)) { win.webContents.session.setSpellCheckerEnabled(enableSpellCheck); win.webContents.send('trellisNativePreferences', { spellcheck:enableSpellCheck, identityId:session?.identityId, generation:session?.generation }); } // NEW
    } // NEW

/** The same public HTTPS origin is baked into Android and desktop release configuration. */ // NEW
function connectionBrokerUrl() { // NEW
    if (process.env.TRELLIS_BROKER_URL) return process.env.TRELLIS_BROKER_URL; // NEW
    const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../trellis_seed.config.json'), 'utf8')); return config.exchange_broker_url || ''; // NEW
} // NEW
let fieldWorker; // NEW
function getFieldWorker() { return fieldWorker ||= createFieldWorker({ executable: process.execPath, packaged: app.isPackaged }); } // CHANGE
let deviceConnectionsService, invitationExchangesService, mobileGatewayService; // CHANGE
const pendingConnectionLinks = []; // NEW
/** The optional public carrier is initialized only when configured; existing local projects retain their normal startup. */ // NEW
async function pollMobileCommunities() {
    if (!identityService.session()) return;
    const baseUrl = connectionBrokerUrl(); if (!baseUrl) return;
    mobileGatewayService ||= createMobileGateway({ identities: identityService, communities: gardenCommunityService, directory: path.join(app.getPath('userData'), 'mobile-communities'), baseUrl, allowLoopback: !app.isPackaged && process.env.TRELLIS_BROKER_TEST_LOOPBACK === '1', protect(text) { assertRememberedIdentityProtection(); return safeStorage.encryptString(text).toString('base64'); }, unprotect(text) { assertRememberedIdentityProtection(); return safeStorage.decryptString(Buffer.from(text, 'base64')); }, onError: error => log.warn('Community phone delivery:', error.message) });
    await mobileGatewayService.poll();
} // NEW
async function getDeviceConnections() { // NEW
    const identities = await getIdentityService(); // NEW
    return deviceConnectionsService ||= createDeviceConnections({ root: path.join(app.getPath('userData'), 'trellis-identities', '.connections'), identities, baseUrl: connectionBrokerUrl(), allowLoopback: !app.isPackaged && process.env.TRELLIS_BROKER_TEST_LOOPBACK === '1', protect(text) { assertRememberedIdentityProtection(); return safeStorage.encryptString(text).toString('base64'); }, unprotect(text) { assertRememberedIdentityProtection(); return safeStorage.decryptString(Buffer.from(text, 'base64')); } }); // CHANGE
} // NEW
async function readReviewedProjectInvitation(callerId, invite, identity) { // NEW
    const filename = sharingWindowPaths.get(callerId), service = await getScopedSharingService(callerId, filename), owner = sharingWindowServices.get(callerId)?.identityId; // NEW
    if (!filename || sharingWindowPaths.get(callerId) !== filename || owner && owner !== identity.identityId) throw Error('Open the intended project with its authorized identity before sharing an invitation.'); // NEW
    return (await service.createInviteBlock(callerId, invite, { identityId: identity.identityId })).block; // NEW
} // NEW
async function getInvitationExchanges() { // NEW
    const identities = await getIdentityService(); // NEW
    return invitationExchangesService ||= createInvitationExchanges({ root: path.join(app.getPath('userData'), 'trellis-identities', '.invitations'), identities, communities: gardenCommunityService, joins: gardenJoinService, baseUrl: connectionBrokerUrl(), allowLoopback: !app.isPackaged && process.env.TRELLIS_BROKER_TEST_LOOPBACK === '1', readProjectInvitation: readReviewedProjectInvitation, async approveProject(callerId, invitation, reply, requestId, identityRequest) { return (await getScopedSharingService(callerId)).requestMembership(callerId, { shareId: invitation.shareId, operation: 'approve', reply, requestId, identityRequest }); }, async projectApprovalStatus(invitation, requestId) { const session = identities.session(); if (!session) return null; return (await identities.transport(session.identityId)).membershipOutcome({ shareId: invitation.shareId, requestId }); }, protect(text) { assertRememberedIdentityProtection(); return safeStorage.encryptString(text).toString('base64'); }, unprotect(text) { assertRememberedIdentityProtection(); return safeStorage.decryptString(Buffer.from(text, 'base64')); } }); // NEW
} // NEW
function queueConnectionLink(link) { // NEW
    if (typeof link !== 'string' || !/^trellis:\/\/(?:connect#|community\/)/.test(link) || link.length > 8192) return false; // NEW
    if (pendingConnectionLinks.length >= 8) return false; pendingConnectionLinks.push(link); // NEW
    for (const win of windowsRegistry) if (canNotifyWindow(win)) win.webContents.send('trellisConnectionLink'); // NEW
    return true; // NEW
} // NEW
async function getIdentityService() { // NEW
	assertTrellisRunning(); // NEW
	if (!identityService) {
		const root = path.join(app.getPath('userData'), 'trellis-identities');
		identityService = createIdentityService({
			root,
			listCities: async () => (await gardenLibraryService.cities()).cities, // NEW: library setup completes before identity creation requests run.
            beforeRemoveDevice: input => gardenCommunityService?.assertDeviceRemoval(input), // NEW: a phone alone cannot retain desktop-only community administration.
            communityContexts: identityId => gardenCommunityService?.memberContexts(identityId), // NEW: send only verified membership pins inside the device-targeted setup.
			protectPending(text) { if (!safeStorage.isEncryptionAvailable()) throw new Error('Operating-system credential protection is unavailable.'); return safeStorage.encryptString(text).toString('base64'); },
			unprotectPending(text) { return safeStorage.decryptString(Buffer.from(text, 'base64')); },
			protectSession(text) { assertRememberedIdentityProtection(); return safeStorage.encryptString(text).toString('base64'); }, // NEW: secrets stay in the main process.
			unprotectSession(text) { assertRememberedIdentityProtection(); return safeStorage.decryptString(Buffer.from(text, 'base64')); }, // NEW
			transportFactory: async (identityId, profileRoot) => {
				assertTrellisRunning(); // NEW
				if (!identityTransports.has(identityId)) {
					// Only the unpackaged IPC fixture supplies isolated loopback transport.
					const fixtureTransport = !app.isPackaged && typeof process.send === 'function' ? app.trellisHostedLocalTransport : undefined;
					const service = createSyncthingService({ ...fixtureTransport, identityId, beforeLaunch: syncNotice?.beforeLaunch, onProjectRevoked: projectId => regionalMaps.revoke(path.join(app.getPath('userData'),'trellis-maps'),identityId,projectId), fieldWorker: getFieldWorker(), onCreationTiming: process.env.TRELLIS_CREATION_DIAGNOSTICS === '1' ? sample => log.info('Garden setup:', sample) : undefined, getIdentitySession: () => identityService?.session(), historyService: getHistoryService, listCities: async () => (await gardenLibraryService?.cities())?.cities || [], beforeProjectionRename: prepareProjectionRename, userDataPath: profileRoot, profilePath: path.join(profileRoot, 'transport'), privatePaths: [root, path.join(app.getPath('userData'), 'trellis-sharing')], beforeStart: () => gardenLibraryService?.fenceTransport(identityId), documentsPath: app.getPath('documents'), canvasesRoot: path.join(app.getPath('documents'), 'Trellis', 'Garden Library', identityId), binaryRoot: app.isPackaged ? path.join(process.resourcesPath, 'syncthing') : path.join(__dirname, '../../vendor/syncthing'), setStartup: enabled => setSharingStartup(app, enabled, store), canStart: () => lifecycle.acceptsWork, onCollaborationTiming: logCollaborationTiming, onLifecycle: entry => log.info('Syncthing lifecycle:', entry) }); // CHANGE // CHANGE
					service.onStatus(() => { sharingEvents.emit('status'); maybeFinishBackground(); notifySharingWindows(service); for (const win of windowsRegistry) if (canNotifyWindow(win)) win.webContents.send('trellisIdentityStatus', { session: identityService.session() }); }); // CHANGE: identity notifications remain global; project observations belong to their bound windows.
					identityTransports.set(identityId, service);
					service.onActivity(() => { if (identityService?.session()?.identityId !== identityId) return; for (const win of windowsRegistry) if (canNotifyWindow(win)) { const snapshot = service.activityForCaller(win.webContents.id); if (snapshot) win.webContents.send('trellisShareActivity', snapshot); } }); // NEW
				}
				return identityTransports.get(identityId);
			},
			adoptTransport: async (provisionalId, identityId, profileRoot) => {
				await identityTransports.get(provisionalId)?.stop(); identityTransports.delete(provisionalId);
				const source = path.join(root, provisionalId, 'transport'), destination = path.join(profileRoot, 'transport');
				if (fs.existsSync(source) && !fs.existsSync(destination)) await fsProm.rename(source, destination);
			}
		});
		gardenLibraryService = createGardenLibraryService({ // CHANGE
			identities: identityService, legacyService: getSharingService, // CHANGE
            initializeMaps: (identity,projectId) => regionalMaps.initialize(path.join(app.getPath('userData'),'trellis-maps'),identity,projectId)
                .catch(()=>log.warn('Could not initialize local map defaults.')),
            onCreationTiming: process.env.TRELLIS_CREATION_DIAGNOSTICS === '1' ? sample => log.info('Garden creation:', sample) : undefined, // NEW
            listLegacyLocalCanvases: async () => { // CHANGE: inspect existing registration data before constructing an otherwise unused transport.
                const filename = path.join(app.getPath('userData'), 'trellis-sharing', 'canvases.json'); // CHANGE
                const saved = await fsProm.readFile(filename, 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return []; throw error; }); // CHANGE
                const entries = Array.isArray(saved) ? saved : saved?.version === 1 && Array.isArray(saved.entries) ? saved.entries.filter(canvas => !canvas.quarantined) : null; // CHANGE: inspect the compact local index without loading project records.
                if (!entries) throw new Error('Invalid sharing registry.'); // CHANGE
                if (!entries.some(canvas => canvas && (canvas.protocolVersion === undefined || canvas.protocolVersion === 1))) return []; // CHANGE
                return (await (await getSharingService()).listCanvases()).filter(canvas => canvas.localOnly); // CHANGE
            }, // CHANGE
			getTrashRoot: () => path.join(app.getPath('userData'), 'garden-file-trash'), beforeRetire: prepareProjectRetirement, // NEW
			validateStandalonePath: assertStandaloneProject, // NEW
			getLocalFolder: () => (devicePreferenceOwner === identityService?.session()?.identityId && activeDevicePreferences.localGardenProjectsFolder) || path.join(app.getPath('documents'), 'Trellis', 'Local Garden Projects'), // NEW
			setLocalFolder: async (folder, expected) => { const saved=await identityService.devicePreferences({ ...expected, patch:{localGardenProjectsFolder:folder} }); applyDevicePreferences(expected,saved); }, // CHANGE // NEW
			validateLocalPath: filename => assertSharingFileAccess(filename, path.join(app.getPath('userData'), 'trellis-identities')), // NEW
			listCities: () => { // NEW: read the existing live catalog without creating or migrating tables.
                const live = getLiveDbPath(), filename = fs.existsSync(live) ? live : ensureSeededDb(TRELLIS_BUILT_IN_DB_REL_PATH, live); // CHANGE: native SQLite cannot open a virtual ASAR member on a fresh installation.
				if (!fs.existsSync(filename)) return []; // NEW
				const database = new Database(filename, { readonly: true, fileMustExist: true }); // NEW
				try { return database.prepare('SELECT * FROM Cities ORDER BY city_name').all(); } finally { database.close(); } // NEW
			} // NEW
		}); // CHANGE
        profileSyncService = createProfileSyncService({ // NEW
            identities: identityService, library: gardenLibraryService, validatePath: assertStandaloneProject, // NEW
            isOpen: filename => [...sharingWindowPaths.values()].some(value => value && path.resolve(value).toLowerCase() === path.resolve(filename).toLowerCase()), // NEW
            onStatus: value => { for (const win of windowsRegistry) if (canNotifyWindow(win)) win.webContents.send('trellisProfileSyncStatus', value); } // NEW
        }); // NEW

		gardenJoinService = createGardenJoinService({ // NEW
			identities: identityService, library: gardenLibraryService, // NEW
			protect(text) { assertRememberedIdentityProtection(); return safeStorage.encryptString(text).toString('base64'); }, // NEW
			unprotect(text) { assertRememberedIdentityProtection(); return safeStorage.decryptString(Buffer.from(text, 'base64')); }, // NEW
			async validateWatchedPath(callerId, filename) { // NEW
				if (!filename || path.resolve(filename) !== path.resolve(sharingWindowPaths.get(callerId) || '')) throw new Error('Open the invited project in this window before finishing the join.'); // NEW
				await assertSharingFileAccess(filename, root); // NEW
			} // NEW
		}); // NEW
		gardenCommunityService = createGardenCommunityService({ Database, identities: identityService, library: gardenLibraryService, onCreationTiming: process.env.TRELLIS_COMMUNITY_CREATION_TIMING === '1' ? sample => console.log('COMMUNITY_CREATION_TIMING:', JSON.stringify(sample)) : undefined }); // CHANGE: explicit diagnostics are disabled during normal use.
		gardenCommunityService.onStatus(details => { if (details?.membershipChanged && identityService.session()?.identityId === details.identityId) memberHubService?.sourceChanged(); /* NEW */ for (const win of windowsRegistry) if (canNotifyWindow(win)) win.webContents.send('trellisGardenCommunitiesStatus'); }); // NEW
        journalService = createJournalService({ identities: identityService, library: gardenLibraryService, communities: gardenCommunityService, directory: path.join(app.getPath('userData'), 'journals'), protect(text) { assertRememberedIdentityProtection(); return safeStorage.encryptString(text).toString('base64'); }, unprotect(text) { assertRememberedIdentityProtection(); return safeStorage.decryptString(Buffer.from(text, 'base64')); }, onError: error => log.warn('Journals:', { phase: error.phase, code: error.code, recordId: error.recordId, retryable: error.retryable }) }); // NEW
		fieldService = createFieldService({ identities: identityService, library: gardenLibraryService }); // NEW
        const exchangeRates = createExchangeRates({ directory: path.join(app.getPath('userData'), 'exchange-rates') });
        inventoryService = createInventoryService({ identities: identityService, library: gardenLibraryService, communities: gardenCommunityService, rates: exchangeRates, readSeedTrades: (session, projectId) => exchangeService?.seedTrades(session, projectId) });
        const notifications = createExchangeNotifications({ store: new Store({ name: 'trellis-exchange-notifications' }), Notification, session: () => identityService.session(), acceptsWork: () => lifecycle.acceptsWork, windows: () => windowsRegistry, canNotifyWindow, isReadyWindow: win => readyEditorWindows.has(win), createWindow, bindWindowLoad, onError: error => log.warn('Exchange notification:', error.message) }); // CHANGE
        const notificationPreferences = notifications.preferences; // CHANGE
        memberHubService = createMemberHubService({ identities: identityService, library: gardenLibraryService, communities: gardenCommunityService, exchange: { inbox: input => exchangeService.inbox(input), refreshActivity: () => exchangeService.refreshActivity() }, directory: path.join(app.getPath('userData'), 'member-messages'), protect(text) { assertRememberedIdentityProtection(); return safeStorage.encryptString(text).toString('base64'); }, unprotect(text) { assertRememberedIdentityProtection(); return safeStorage.decryptString(Buffer.from(text, 'base64')); }, onError: error => log.warn('Member messages:', error.message), onDiagnostic: entry => log.info('Member message source:', entry), notify: target => { // CHANGE: source diagnostics expose only category, phase, and safe code.
            if (!Notification.isSupported() || identityService.session()?.identityId !== target.identityId) return;
            const notification = new Notification({ title: 'Trellis', body: target.workflow?.kind === 'change-rejection' ? 'Your changes were rejected. Open Messages to see the reason.' : 'You have new messages.' }); // CHANGE: rejection details remain inside the authenticated project view.
            notification.on('click', () => {
                const session = identityService.session(); if (!session || session.identityId !== target.identityId || session.generation !== target.generation) return;
                const existing = [...windowsRegistry].find(win => canNotifyWindow(win) && readyEditorWindows.has(win)), win = existing || createWindow();
                const open = () => { if (identityService.session()?.identityId === target.identityId && canNotifyWindow(win)) win.webContents.send('trellisMemberHubOpen', target); };
                if (existing) open(); else bindWindowLoad(win, open); if (win.isMinimized()) win.restore(); win.show(); win.focus();
            }); notification.show();
        } }); // NEW
        memberHubService.onStatus(() => { for (const win of windowsRegistry) if (canNotifyWindow(win)) win.webContents.send('trellisMemberHubStatus'); }); // NEW

        const csaService = createCsaService({ identities: identityService, communities: gardenCommunityService, inventories: inventoryService }); // NEW
        exchangeService = createExchangeService({ memberHub: memberHubService, inventories: inventoryService, csa: csaService, identities: identityService, library: gardenLibraryService, communities: gardenCommunityService, coordinator: createExchangeCoordinator({ memberHub: memberHubService, identities: identityService, communities: gardenCommunityService, inventories: inventoryService, csa: csaService, preferences: notificationPreferences }), rates: exchangeRates });
        eventsService = createEventsService({ identities: identityService, library: gardenLibraryService, communities: gardenCommunityService, memberHub: memberHubService, directory: path.join(app.getPath('userData'), 'events'), protect(text) { assertRememberedIdentityProtection(); return safeStorage.encryptString(text).toString('base64'); }, unprotect(text) { assertRememberedIdentityProtection(); return safeStorage.decryptString(Buffer.from(text, 'base64')); }, onError: error => log.warn('Events:', { phase: error.phase, code: error.code, recordId: error.recordId, retryable: error.retryable }) }); // NEW
        let checkout;
        try { checkout = contributionCheckout(process.env.TRELLIS_CONTRIBUTION_ORIGIN, url => shell.openExternal(url)); }
        catch { log.warn('Contribution checkout disabled. Check the configured origin.'); }
        contributionService = createContributions({ identities: identityService, exchange: exchangeService, library: gardenLibraryService, checkout });
        if (developmentMarketMode) {
            const { createDevelopmentMarket } = await import('./trellis-development-market.js');
            developmentMarket = createDevelopmentMarket({
                Database, root: path.join(app.getPath('userData'), 'development-exchange'), mode: developmentMarketMode,
                identities: identityService, inventory: inventoryService, library: gardenLibraryService,
                communitiesService: gardenCommunityService, exchange: exchangeService, csa: csaService,
                changed() { for (const win of windowsRegistry) if (canNotifyWindow(win)) win.webContents.send('trellisExchangeStatus'); }
            });
            app.once('will-quit', developmentMarket.close);
        }
        // Activity shares the identity background timer and never includes private text in the OS notification. // NEW
        async function pollExchangeActivity() { await notifications.poll(() => exchangeService.refreshActivity()); } // CHANGE
        exchangeService.onStatus(() => { memberHubService.sourceChanged(); for (const win of windowsRegistry) if (canNotifyWindow(win)) win.webContents.send('trellisExchangeStatus'); }); // CHANGE: invalidate Member hub before publishing the Exchange update.
		identityService.onChange((session, details) => {
            traceMembership('identity', { generation: session?.generation, signedIn: !!session, reason: details?.reason || Object.keys(details || {})[0] || 'authentication' }); // NEW
            libraryMaps.reset();
            regionalMaps.cancelExpired(); memberHubService?.invalidate(); /* NEW: clear private directory projections at every identity boundary. */ if (!session || devicePreferenceOwner !== session.identityId) { activeDevicePreferences={}; devicePreferenceOwner=''; enableSpellCheck=false; for (const win of windowsRegistry) if (canNotifyWindow(win)) win.webContents.session.setSpellCheckerEnabled(false); } if (session) void identityService.devicePreferences(session).then(values => applyDevicePreferences(session,values)).catch(error => log.warn('Personal native preferences:',error.message)); /* NEW */ if (profileSyncService && lifecycle.acceptsWork) void profileSyncService.refresh({ force: !!details?.profileChanged }).catch(error => log.warn('Profile publication:', error.message)); /* NEW */
            // CHANGE: a profile, task receipt or preference update has no effect on the signed caller.
            if (!details?.taskReadStateChanged && !details?.profileChanged && !details?.devicePreferencesChanged) {
                for (const service of [sharingService, ...identityTransports.values()].filter(Boolean)) service.cancelVerification();
                for (const owner of sharingWindowPaths.keys()) assetBroker.revoke(owner);
                assetContexts.clear();
            }
            if (lifecycle.acceptsWork) void refreshConfiguredIdentities().catch(error => log.warn('Identity registry:', error.message)); sharingEvents.emit('status'); for (const win of windowsRegistry) if (canNotifyWindow(win)) win.webContents.send('trellisIdentityStatus', { session, ...details }); }); // CHANGE: retain the reason for forced logout.
		identityRefreshTimer = setInterval(() => { // CHANGE: never overlap refresh or acquire transports during committed Quit.
			if (!lifecycle.acceptsWork || identityRefreshTask || backgroundInitializing) return; // NEW
            void contributionService.poll().catch(() => log.warn('Unable to process a linked contribution request.'));
			identityRefreshTask = refreshIdentityBackground().then(() => profileSyncService.refresh()).then(() => memberHubService.poll()).then(() => pollExchangeActivity()).then(() => fieldService.refresh())
                .then(() => inventoryService?.resumeTransfers().catch(() => log.warn('Supply transfers will be checked on the next refresh.')))
                .then(async () => {
                    if (!identityService.session() || !connectionBrokerUrl()) return;
                    try { await (await getInvitationExchanges()).pollAll(); }
                    catch (error) { log.warn('Invitation sync:', error.message); }
                    await pollMobileCommunities();
                }).catch(error => log.warn('Identity sync:', error.message)).finally(() => { identityRefreshTask = null; });
		}, 5000); // CHANGE
		identityRefreshTimer.unref();
	}
	await identityService.initialize();
    if (profileSyncService && lifecycle.acceptsWork) void profileSyncService.refresh().catch(error => log.warn('Profile publication:', error.message)); // NEW
	return identityService;
}
/** Select a daemon from the watched file, never a renderer-supplied identity. */ // NEW
async function getScopedSharingService(callerId, diagramPath) { // NEW
	const watched = diagramPath || sharingWindowPaths.get(callerId);
	const cached = sharingWindowServices.get(callerId), session = identityService?.session(); // NEW
	if (cached && cached.path === watched && cached.generation === session?.generation && (!cached.identityId || cached.identityId === session?.identityId && cached.generation === session.generation)) return cached.service; // NEW
	if (watched) {
		const libraryRoot = path.resolve(app.getPath('documents'), 'Trellis', 'Garden Library');
		const relative = path.relative(libraryRoot, path.resolve(watched));
		if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
			const identityId = relative.split(path.sep)[0], identities = await getIdentityService();
			if ((await identities.list()).identities.some(entry => entry.id === identityId)) { const service = await identities.transport(identityId), active = identities.session(); sharingWindowServices.set(callerId, { path: watched, identityId, generation: active?.generation, service }); return service; } // CHANGE
		}
	}
	const service = await getSharingService(); sharingWindowServices.set(callerId, { path: watched, generation: session?.generation, service }); return service; // CHANGE
}
/** Reuse the existing renderer modification handshake across all editor windows. */ // NEW
async function lockIdentitySafely() { // CHANGE
    const approved = [], sealed = []; // CHANGE
    try { // CHANGE
        for (const win of windowsRegistry) { // CHANGE
            if (win.isDestroyed()) continue; // CHANGE
            const uniqueId = 'identity-lock-' + (++closeRequestSequence); // CHANGE
            let reply = await requestWindowReply({ ipcMain, window: win, channel: 'isModified', replyChannel: 'isModified-result', payload: { uniqueId, phase: 'prepare' }, validateSender, timeoutMs: 10000 }); // CHANGE
            if (win.isDestroyed()) continue; // CHANGE
            if (reply.error) throw new Error('Cannot check unsaved changes before logging out: ' + reply.error); // CHANGE
            if (reply.isModified) { // CHANGE
				const buttons = ['Cancel', 'Discard Changes and Log Out', 'Save and Log Out']; // CHANGE: standalone projects have the same logout choices.
                const answer = await dialog.showMessageBox(win, { type: 'question', buttons, defaultId: 0, cancelId: 0, title: 'Log out of Trellis', message: 'This window has unsaved changes. Save them before logging out, or discard them.' }); // CHANGE
                if (win.isDestroyed()) continue; // CHANGE
				if (answer.response === 2) { // CHANGE
                    reply = await closeReply(win, 'save', reply, 60000); // CHANGE
                    if (reply.error) throw new Error('Could not save garden changes: ' + reply.error); // CHANGE
                    if (reply.isModified) return { ok: false, canceled: true }; // CHANGE
                } else if (answer.response !== 1) return { ok: false, canceled: true }; // CHANGE
            } // CHANGE
			approved.push([win, reply]); // CHANGE: seal standalone documents against edits and late draft timers too.
        } // CHANGE
        for (const [win, reply] of approved) { // CHANGE
            if (win.isDestroyed()) continue; // CHANGE
            sealed.push(win); // CHANGE
            if (!await validateWindowClose(win, reply)) throw new Error('A garden changed during logout. Review it and try again.'); // CHANGE
        } // CHANGE
        await (await getIdentityService()).lock(); // CHANGE
        for (const win of windowsRegistry) if (canNotifyWindow(win)) win.webContents.send('trellisIdentityLocked'); // CHANGE
        return { ok: true }; // CHANGE
    } finally { // CHANGE
        for (const win of sealed) releaseWindowClose(win); // CHANGE
    } // CHANGE
} // CHANGE
/** One aggregate tray remains useful for legacy shares and locked identity libraries. */ // NEW
async function ensureSharingTray() { // CHANGE
	if (!lifecycle.acceptsWork || sharingTray || backgroundFailureShown || !hasConfiguredSync()) return; // NEW
	if (sharingTrayCreation) return sharingTrayCreation; // CHANGE
	sharingTrayCreation = (async () => { // CHANGE
		try { // NEW
			const tray = await createSharingTray({ app, Tray, Menu: menu, nativeImage, service: sharingGroup, store, iconPath: path.join(codeDir, 'images/window-icon.png'), openWindow: diagramPath => { // CHANGE
				requestEditorOpen(diagramPath); // CHANGE: tray navigation shares the same editor and replacement safeguards.
			} }); // NEW
			log.info('Trellis tray:', { phase: 'created', pid: process.pid, reason: 'configured sharing' }); // NEW
			sharingTray = tray; if (!lifecycle.acceptsWork) disposeSharingTray('late creation'); // CHANGE: retain failed late disposal for final-exit retries.
		} catch (error) { log.error('Sharing tray unavailable:', error.message); void quitWithoutTray(); } // CHANGE
	})().finally(() => { sharingTrayCreation = null; }); // CHANGE
	return sharingTrayCreation; // CHANGE
} // CHANGE
async function getTrellisSyncthingShareInfo(args, callerId) { // CHANGE: real managed-share lookup replaces unavailable stub.
	const result = await (await getScopedSharingService(callerId, args.diagramPath)).shareInfo(args); // CHANGE
	if (result.assetBaseUrl && sharingWindowPaths.get(callerId) === args.diagramPath) result.assetBaseUrl = assetBroker.baseUrl(callerId, result.shareId); else delete result.assetBaseUrl; return result; // NEW // CHANGE: identity gardens use their scoped daemon.
}
app.on('before-quit', event => { // CHANGE: approve every document before stopping any service.
	if (lifecycle.state === 'ready to exit') return; // NEW
	event.preventDefault(); void lifecycle.requestQuit('explicit quit'); // CHANGE
}); // CHANGE
app.on('will-quit', () => { for (const loading of loadingWindows.values()) loading.dispose(); loadingWindows.clear(); disposeSharingTray('will-quit'); }); // CHANGE: release temporary scheduling after approved shutdown.
app.on('quit', () => disposeSharingTray('quit')); // NEW: app.exit bypasses will-quit but still emits quit.

async function openTrellisEmailDraft(args) { // CHANGE: await the email-specific handoff without changing other external links.
	const source = args || {};
	const to = String(source.to || '').trim();
	const subject = String(source.subject || 'Trellis garden project invite'); // CHANGE: project terminology.
	const body = String(source.body || '');
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { ok: false, reason: 'A valid recipient email is required.' };
	const url = 'mailto:' + encodeURIComponent(to) + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
	if (process.platform === 'win32' && url.length > 2081) return { ok: false, reason: 'This invitation is too long for a Windows email link. Use Copy Invitation and paste it into a new email.' }; // NEW
	try { // NEW
		await shell.openExternal(url); // NEW: a successful handoff cannot confirm that a compose window appeared.
		return { ok: true }; // NEW
	} catch (_) { // NEW
		return { ok: false, reason: 'Your mail app could not be opened. Check your default email app, see Email didn’t open?, or use Copy Invitation.' }; // NEW
	} // NEW
}

async function getTrellisReleases() {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), trellisReleasesTimeoutMs);

	try {
		const response = await fetch(trellisReleasesApiUrl, {
			headers: { Accept: 'application/vnd.github+json' },
			signal: controller.signal
		});

		if (!response.ok) throw new Error(`GitHub releases request failed: ${response.status}`);

		const releases = await response.json();
		if (!Array.isArray(releases)) throw new Error('GitHub releases response was not an array');
		return releases;
	}
	finally {
		clearTimeout(timeout);
	}
}

function getRequestWindow(event) {
	return event != null ? BrowserWindow.fromWebContents(event.sender) : null;
}

function watchFile(filePath, win) {
	return fileWatchRegistry.watch(filePath, win);
}

function unwatchFile(filePath, win) {
	fileWatchRegistry.unwatch(filePath, win);
}

/** Progress subscriptions are scoped to the requesting renderer and never own verification. */ // NEW
const gardenOpenProgress = new Map(); // NEW
ipcMain.on('trellisGardenOpenProgressCancel', (event, requestId) => { // NEW
    if (validateSender(event.senderFrame) && typeof requestId === 'string') gardenOpenProgress.get(event.sender.id + ':' + requestId)?.abort(); // NEW
}); // NEW
ipcMain.on("rendererReq", async (event, args) => {
	if (!validateSender(event.senderFrame)) return null;
    const requestId = args.action === 'trellisGardenLibrary' && args.method === 'prepareOpen' ? args.payload?.requestId : null; // NEW
    const progressKey = typeof requestId === 'string' && requestId.length <= 128 ? event.sender.id + ':' + requestId : null; // NEW
    const progressController = progressKey ? new AbortController() : null, stopProgress = () => progressController?.abort(); // NEW
    if (progressKey) { gardenOpenProgress.get(progressKey)?.abort(); gardenOpenProgress.set(progressKey, progressController); event.sender.once('destroyed', stopProgress); } // NEW

	try {
        if (!lifecycle.acceptsWork) traceMembership('shutdown-request', { // NEW: classify only known bridge calls.
            channel:['trellisIdentity','trellisShare','trellisGardenLibrary','trellisGardenCommunities','trellisField','trellisReferences','fileStat','watchFile'].includes(args.action) ? args.action : 'other',
            method:['list','status','getSession','setContext','collaborationAction','shareInfo','getProfile','getPreferences','devicePreferences','taskReadState','historyStorage','activityAction','editingDiagnostic','listCanvases','recovery','getInfo'].includes(args.method) ? args.method : 'other'
        });
		assertTrellisRunning(); // NEW: late renderer commands cannot acquire resources after shutdown commits.
		let ret = null; // CHANGE: preference changes no longer replace the renderer.
		const profile = path.join(app.getPath('userData'), 'trellis-sharing'); // NEW: retain ordinary filesystem APIs while protecting the service profile.
		const paths = [args.path, args.filename, args.file, args.filePath, args.dbPath, args.fileObject?.path];
		if (typeof args.seedRelPath === 'string') paths.push(path.resolve(__dirname, args.seedRelPath));
		if (typeof args.dbName === 'string') paths.push(getLiveDbPath(args.dbName));
		if (Array.isArray(args.pathParts) && args.pathParts.every(part => typeof part === 'string')) paths.push(path.join(...args.pathParts));
		if (typeof args.plugin === 'string') paths.push(path.join(getAppDataFolder(), 'plugins', args.plugin));
		for (const filename of paths) { await assertSharingFileAccess(filename, profile); await assertSharingFileAccess(filename, path.join(app.getPath('userData'), 'trellis-identities')); } // CHANGE: generic IPC cannot read pairing or identity credentials.

		assertTrellisRunning(); // NEW: path validation may have overlapped committed Quit.
		if (['getFileDrafts', 'saveFile', 'saveDraft', 'watchFile'].includes(args.action) || args.action === 'readFile' && /\.(drawio|xml)$/i.test(args.filename || '') || args.action === 'writeFile' && /\.(drawio|xml)$/i.test(args.path || '')) await (await getIdentityService()).requireReadySession(); // NEW: generic IPC cannot bypass project login/licensing.
		if (['saveFile', 'writeFile', 'saveDraft', 'watchFile'].includes(args.action)) await assertProjectWriteAllowed(args.path || args.fileObject?.path); // NEW
		// Validate standalone project XML before touching backups, drafts or the requested destination.
		if (['saveFile', 'writeFile', 'saveDraft'].includes(args.action) && args.data != null) { // NEW
			const encoding = args.defEnc || args.enc || args.fileObject?.encoding; // NEW
			const text = typeof args.data === 'string' && encoding !== 'base64'; // NEW
			const header = text ? args.data : Buffer.from(args.data.slice(0, 512), encoding).toString('utf8'); // NEW: avoid decoding binary exports in full.
			if (/^\s*(?:<\?xml[^>]*>\s*)?<mxfile\b/.test(header)) diagramDocument(text ? args.data : Buffer.from(args.data, encoding).toString('utf8')); // NEW
		} // NEW
		switch (args.action) {
			case 'saveFile':
				ret = await saveFile(args.fileObject, args.data, args.origStat, args.overwrite, args.defEnc);
				break;
			case 'writeFile':
				ret = await writeFile(args.path, args.data, args.enc);
				break;
			case 'saveDraft':
				ret = await disablesGardenDrafts(args.fileObject, args.data) ? null : await saveDraft(args.fileObject, args.data); // CHANGE
				break;
			case 'getDraftPolicy': // CHANGE
				ret = { disabled: await disablesGardenDrafts(args.fileObject, args.data) }; break; // CHANGE
			case 'getFileDrafts':
				ret = await disablesGardenDrafts(args.fileObject, args.data) ? [] : await getFileDrafts(args.fileObject); // CHANGE
				break;
			case 'getDocumentsFolder':
				ret = await getDocumentsFolder();
				break;
			case 'getPicturesFolder':
				ret = await getPicturesFolder();
				break; // NEW
			case 'checkFileExists':
				ret = await checkFileExists(args.pathParts);
				break;
			case 'showOpenDialog':
				dialogOpen = true;
				try { ret = (await showOpenDialog(args.defaultPath, args.filters, args.properties)).filePaths; } // CHANGE
				finally { dialogOpen = false; for (const win of windowsRegistry) void deliverInvitationFiles(win); } // CHANGE
				break;
			case 'showSaveDialog':
				dialogOpen = true;
				try { const result = await showSaveDialog(args.defaultPath, args.filters); ret = result.canceled ? null : result.filePath; } // CHANGE
				finally { dialogOpen = false; for (const win of windowsRegistry) void deliverInvitationFiles(win); } // CHANGE
				break;
			case 'installPlugin':
				ret = await installPlugin(args.filePath);
				break;
			case 'uninstallPlugin':
				ret = await uninstallPlugin(args.plugin);
				break;
			case 'getPluginFile':
				ret = await getPluginFile(args.plugin);
				break;
			case 'isPluginsEnabled':
				ret = enablePlugins;
				break;
			case 'dirname':
				ret = await dirname(args.path);
				break;
			case 'readFile':
				ret = await readFile(args.filename, args.encoding);
				break;
			case 'readPhoto':
				ret = await readPhoto(args.filename, appBaseDir);
				break;
			case 'clipboardAction':
				ret = await clipboardAction(args.method, args.data);
				break;
			case 'deleteFile':
				ret = await deleteFile(args.file);
				break;
			case 'fileStat':
				ret = await fileStat(args.file);
				break;
			case 'isFileWritable':
				ret = await isFileWritable(args.file);
				break;
			case 'windowAction':
				ret = await windowAction(args.method, getRequestWindow(event)); // CHANGE
				break;
			case 'openExternal':
				ret = await openExternal(args.url);
				break;
			case 'getTrellisAppInfo':
				ret = getTrellisAppInfo();
				break;
			case 'getTrellisDatabaseInfo':
				ret = getTrellisDatabaseInfo(args); // CHANGE: restore UI can compare live and built-in DB state.
				break;
			case 'getTrellisReleases':
				ret = await getTrellisReleases();
				break;
			case 'getTrellisSyncthingShareInfo':
				ret = await getTrellisSyncthingShareInfo(args, event.sender.id); // CHANGE
				break;
			case 'trellisShare': { // NEW: narrow sharing methods; never proxy arbitrary REST requests.
				if (args.method === 'editingDiagnostic') { // CHANGE: logging stays available even when the sharing service is stalled.
					const payload = args.payload || {}, phases = ['activity-heartbeat-delayed', 'activity-publication-stalled', 'activity-publication-failed', 'editing-loss-cleanup']; // CHANGE
					if (!phases.includes(payload.phase)) throw new Error('Unsupported editing diagnostic.'); // CHANGE
					const durationMs = Number.isFinite(payload.durationMs) && payload.durationMs >= 0 ? Math.min(payload.durationMs, 86400000) : undefined; // CHANGE
					const code = ['ACTIVITY_FAILED', 'HOLD_LOST', 'SESSION_OFFLINE', 'HANDOFF_EXPIRED', 'ACCESS_CHANGED', 'CONCURRENT_EDITOR'].includes(payload.code) ? payload.code : undefined; // CHANGE
					logCollaborationTiming({ phase: payload.phase, durationMs, code }); ret = { ok: true }; break; // CHANGE: never log arbitrary renderer text or object identities.
				} // CHANGE
				const service = await getScopedSharingService(event.sender.id); // CHANGE: managed identity gardens use their own service.
				const callerId = event.sender.id;
				const payload = args.payload || {};
				if (args.method === 'setContext') {
					const watched = sharingWindowPaths.get(callerId);
					if (payload.diagramPath && (!watched || path.resolve(payload.diagramPath) !== path.resolve(watched))) throw new Error('Sharing document context does not match this window.');
					const contextKey = JSON.stringify([payload.diagramPath, payload.diagramId, payload.userId, payload.documentGeneration]); if (assetContexts.get(callerId) !== contextKey) { assetBroker.revoke(callerId); assetContexts.set(callerId, contextKey); } // NEW
					traceMembership('context',{window:callerId,document:payload.documentGeneration,member:!!payload.userId}); // NEW
                    service.setContext(callerId, payload);
					ret = { ok: true };
				} else if (args.method === 'getStatus') { await service.initialize(); ret = { ok: true, canvases: service.listStatus(callerId), registrationIssues: service.getRegistrationIssues() }; } // CHANGE
				else if (args.method === 'listCanvases') ret = { ok: true, canvases: await service.listCanvases() }; // NEW: no diagram or daemon startup is required.
				else if (args.method === 'joinCanvas') ret = await service.joinCanvas(payload);
				else if (args.method === 'storeCropArtwork') ret = await service.storeCropArtwork(callerId, payload);
				else if (args.method === 'saveAsset') ret = await saveReceivedAsset({ input: payload, read: value => service.readAsset(callerId, value), choose: options => dialog.showSaveDialog(getRequestWindow(event), options), write: (filename, bytes) => fsProm.writeFile(filename, bytes) }); // CHANGE: attachment saving cannot launch an OS handler. // NEW: open only registered, explicitly copied assets.
				else if (args.method === 'setPaused') ret = await service.setPausedForContext(callerId, payload); // CHANGE: bind renderer pause controls to its open canvas.
				else if (args.method === 'setupCanvas') throw new Error('Create managed projects through Garden Projects. Standalone files retain local planning.'); // CHANGE: direct renderer IPC cannot bypass the standalone sharing gate.
				else if (['activityAction', 'collaborationAction', 'reshareCanvas', 'createInviteBlock', 'createDeviceInvite', 'requestMembership', 'listRequests', 'exportHistory', 'importHistory', 'historyStorage', 'recovery'].includes(args.method)) ret = await service[args.method](callerId, payload); // CHANGE: all coordination remains bound to the watched document.
				else throw new Error('Unsupported sharing operation.');
				if (['setupCanvas', 'reshareCanvas', 'joinCanvas', 'recovery'].includes(args.method)) await ensureSharingTray(service);
				break;
			}
			case 'trellisCityData': { // NEW: fixed provider operations, never arbitrary URL or credential access.
                const service = await getCityDataService(); // NEW
                ret = await service.request(event.sender.id, args.method, args.payload || {}, status => { if (!event.sender.isDestroyed() && validateSender(event.senderFrame)) event.sender.send('trellisCityDataProgress', status); }); // NEW
                break; // NEW
            } // NEW
			case 'trellisCropData': { // NEW: crop operations have no filesystem or arbitrary URL access.
                const service = await getCropDataService(); // NEW
                ret = await service.request(event.sender.id, args.method, args.payload || {}, status => { if (!event.sender.isDestroyed() && validateSender(event.senderFrame)) event.sender.send('trellisCropDataProgress', status); }); // NEW
                break; // NEW
            } // NEW
			case 'trellisApiKeys': { // NEW: fixed operations, validated sender, and authenticated identity queue.
				if (!['status', 'save', 'remove'].includes(args.method)) throw new Error('Unsupported API key operation.');
				ret = await (await getIdentityService()).apiKeys(args.method, args.payload || {});
				break;
			}
			case 'trellisInvitations': { // NEW
                if (!['describe', 'classify', 'preview', 'reviewCommunity', 'joinCommunity', 'createProject', 'createCommunity', 'accept', 'poll', 'approve', 'list', 'revoke'].includes(args.method)) throw Error('Unsupported invitation exchange operation.'); // NEW
                ret = await (await getInvitationExchanges())[args.method](args.payload || {}, event.sender.id); // NEW
                if (ret.link) { const { default: qr } = await import('qrcode-generator'); const image = qr(0, 'M'); image.addData(ret.link); image.make(); ret.qr = image.createDataURL(4, 8); } // NEW
                if (['approve', 'accept', 'createCommunity', 'revoke'].includes(args.method)) memberHubService?.invalidate(identityService.session()?.identityId); break; // CHANGE: reads cannot invalidate the discovery cache.
            } // NEW
			case 'trellisConnections': { // NEW: private enrollment keys and owner capabilities remain native.
                if (args.method === 'takeLink') {
                    const index = args.payload?.communityOnly ? pendingConnectionLinks.findIndex(link => link.startsWith('trellis://community/')) : 0;
                    // False defers unrelated links until the library or splash closes.
                    ret = index < 0 ? (pendingConnectionLinks.length ? false : null) : pendingConnectionLinks.splice(index, 1)[0] || null;
                    break;
                }
                if (!['status', 'resume', 'begin', 'connect', 'poll', 'approve', 'cancel'].includes(args.method)) throw Error('Unsupported connection operation.'); // NEW
                ret = await (await getDeviceConnections())[args.method](args.payload || {}); // NEW
                if (ret.link) { const { default: qr } = await import('qrcode-generator'); const image = qr(0, 'M'); image.addData(ret.link); image.make(); ret.qr = image.createDataURL(4, 8); } // NEW
                break; // NEW
            } // NEW
			case 'trellisIdentity': { // NEW: explicit dispatch never exposes credential or transport objects.
				const identities = await getIdentityService(), payload = args.payload || {};
				if (args.method === 'getProfileSyncStatus') ret = await profileSyncService.getStatus(); // CHANGE
                else if (args.method === 'retryProfileSync') ret = await profileSyncService.refresh({ force: true }); // NEW
                else if (args.method === 'getSession') ret = identities.session(); // CHANGE: authentication reads never wait for optional device preferences; session notifications and the explicit preferences operation apply them live.
                else if (args.method === 'devicePreferences') { ret=await identities.devicePreferences(payload); applyDevicePreferences(payload,ret); } // NEW
				else if (args.method === 'lock') ret = await lockIdentitySafely();
				else if (args.method === 'getDevices') ret = (await identities.requireSession(true)).devices.map(device => ({ id: device.id, name: device.name, kind: device.kind }));
				else if (['taskReadState', 'devicePreferences', 'getProfile', 'saveProfile', 'getStartupState', 'acceptLicense', 'list', 'create', 'unlock', 'changePassword', 'removeDevice'].includes(args.method)) ret = await identities[args.method](payload); // CHANGE: enrollment credentials and requests stay behind the native connection owner.
				else throw new Error('Unsupported identity operation.');
				break;
			}
			case 'trellisGardenJoin': { // NEW
				await getIdentityService(); // NEW
				if (args.method === 'openFile') { // NEW
					dialogOpen = true; // NEW
					try { // NEW
						const picked = await dialog.showOpenDialog(getRequestWindow(event), { properties: ['openFile'], filters: [{ name: 'Trellis invitation', extensions: [invitationFileExtension] }] }); // NEW
						ret = picked.canceled ? null : { text: await readUserInvitationFile(picked.filePaths[0]) }; // NEW
					} finally { dialogOpen = false; for (const win of windowsRegistry) void deliverInvitationFiles(win); } // NEW
					break; // NEW
				} // NEW
				if (!['preview', 'start', 'list', 'resume', 'prepareOpen', 'prepare', 'complete'].includes(args.method)) throw new Error('Unsupported garden joining operation.'); // CHANGE
				ret = await gardenJoinService[args.method](args.payload || {}, event.sender.id); memberHubService?.invalidate(identityService.session()?.identityId); if (args.method === 'complete') void profileSyncService.refresh({ force: true }).catch(error => log.warn('Profile publication:', error.message)); /* NEW: newly admitted local projects need their latest profile immediately. */ // CHANGE
				if (['start', 'resume'].includes(args.method)) await ensureSharingTray(await identityService.transport(identityService.session().identityId)); // NEW
				break; // NEW
			} // NEW
			case 'trellisInviteMail': { // NEW
				if (event.senderFrame !== event.sender.mainFrame) throw new Error('Open invitation delivery in the main editor.'); // NEW
				if (!['status', 'begin', 'confirm', 'prepare', 'send', 'clear'].includes(args.method)) throw new Error('Unsupported invitation mail operation.'); // NEW
				const service = await getInviteMailService(); // NEW
				const win = getRequestWindow(event); // NEW
				if (!win || !canNotifyWindow(win)) throw new Error('The invitation window closed.'); // CHANGE
				ret = await service[args.method](event.sender.id, args.payload || {}); // NEW
                if (['confirm', 'send'].includes(args.method)) memberHubService?.invalidate(identityService.session()?.identityId); // CHANGE
				break; // NEW
			} // NEW
            case 'trellisInventories': { // NEW
                await getIdentityService(); // NEW
                if (!['list', 'read', 'saveSeeds', 'approveEquipment', 'saveEquipment', 'savePlan', 'csaPreview', 'procurementRead', 'procurementMatches', 'procurementCommand', 'procurementCatalogues', 'procurementPublish'].includes(args.method)) throw new Error('Unsupported inventory operation.');
                ret = await marketplaceRequest(args, () => inventoryService[args.method](args.payload || {})); break; // NEW
            } // NEW
            case 'trellisJournal': { // NEW
                if (event.senderFrame !== event.sender.mainFrame) throw new Error('Open journals in the main editor.'); // NEW
                await getIdentityService(); await identityService.requireReadySession(); // NEW
                if (!['summary', 'markRead', 'markAllRead', 'read', 'list', 'entry', 'upload', 'media', 'saveDraft', 'publish', 'unpublish', 'remove', 'operationStatus', 'recovery'].includes(args.method)) throw new Error('Unsupported journal operation.'); // CHANGE
                ret = await journalService[args.method](args.payload || {}); break; // NEW
            } // NEW
            case 'trellisEvents': { // NEW
                if (event.senderFrame !== event.sender.mainFrame) throw new Error('Open Events & courses in the main editor.'); // NEW
                await getIdentityService(); await identityService.requireReadySession(); // NEW
                if (!['status', 'list', 'read', 'roster', 'command', 'upload', 'media', 'recovery', 'resolveLink', 'resources', 'announcementTargets', 'announce', 'contact', 'operationStatus'].includes(args.method)) throw new Error('Unsupported event operation.'); // NEW
                ret = await marketplaceRequest(args, () => eventsService[args.method](args.payload || {})); break; // NEW
            } // NEW
            case 'trellisMemberHub': { // NEW
                await getIdentityService();
                if (!['summary', 'inbox', 'members', 'directory', 'memberDetails', 'answerInquiry', 'renameConversation', 'conversation', 'startConversation', 'messageDraft', 'send', 'edit', 'beginEdit', 'renewEdit', 'endEdit', 'remove', 'markRead', 'setMuted', 'cancelQueued', 'operationStatus', 'notificationPreferences', 'refresh'].includes(args.method)) throw new Error('Unsupported Member hub operation.'); // CHANGE: allowlisted directory reads and private conversation naming.
                ret = await marketplaceRequest(args, () => memberHubService[args.method](args.payload || {}, String(event.sender.id))); break; // CHANGE: edit leases are bound to the native originating window.
            } // NEW
            case 'trellisContributions': {
                await getIdentityService();
                if (!['overview', 'command'].includes(args.method)) throw Error('Unsupported contribution operation.');
                ret = await marketplaceRequest(args, () => contributionService[args.method](args.payload || {}));
                break;
            }
            case 'trellisExchange': { // NEW
                await getIdentityService(); // NEW
                if (!['status', 'list', 'command', 'estimate', 'operationStatus', 'inbox', 'thread', 'activityHistory', 'markRead', 'ackActivity', 'notifications', 'csaList', 'shippingQuote', 'setup', 'settings', 'seedMatches', 'csaMatches', 'csaRead', 'csaPending', 'csaRetry'].includes(args.method)) throw new Error('Unsupported Exchange operation.'); // NEW
                if (args.method === 'csaMatches') {
                    const directoryReady = directory => replyToLiveFrame(event, 'trellisCsaDirectory', { reqId: args.reqId, data: directory });
                    ret = await marketplaceRequest(args, () => exchangeService.csaMatches(args.payload || {}, directoryReady), directoryReady);
                } else ret = await marketplaceRequest(args, () => exchangeService[args.method](args.payload || {}));
                break;
            } // NEW
			case 'trellisGardenCommunities': { // NEW
				await getIdentityService(); // NEW
				if (!['membership', 'coordination', 'list', 'create', 'update', 'addGarden', 'decideAdmission', 'detachGarden', 'describeGarden', 'setAdministrators', 'requestAccess', 'decideAccess', 'listRequests', 'requestBackup', 'decideBackup', 'listBackups', 'listDirectoryReviews', 'resolveDirectoryReview', 'image', 'browse'].includes(args.method)) throw new Error('Unsupported garden community operation.'); // NEW
				ret = await marketplaceRequest(args, () => gardenCommunityService[args.method](args.payload || {}));
				const prefetch = args.method === 'browse' && args.payload?.prefetch === true;
				if (!prefetch && args.method !== 'list' && !(args.method === 'membership' && (!args.payload?.operation || args.payload.operation === 'status'))) memberHubService?.invalidate(identityService.session()?.identityId);
				break;
			} // NEW
			case 'trellisGardenLibrary': { // NEW
				await getIdentityService();
				if (args.method !== 'cities') await identityService.requireReadySession(); // NEW: catalog cities remain available during identity onboarding.
				const payload = args.payload || {};
				if (args.method === 'selectLocalFolder') { const expected=identityService.session(); if (!expected) throw new Error('Log in to choose your local folder.'); // NEW: authorize scanning only a folder explicitly selected in the native dialog.
					const paths = await showOpenDialog(undefined, undefined, ['openDirectory']); // NEW
					ret = paths?.length ? await gardenLibraryService.configureLocalFolder(paths[0], expected) : { ok: false, canceled: true }; // NEW
					break; // NEW
				} // NEW
				if (['importCurrent', 'completeStarter'].includes(args.method)) { // CHANGE: starter completion is bound to the same watched-document authority as import.
					if (!payload.path || path.resolve(payload.path) !== path.resolve(sharingWindowPaths.get(event.sender.id) || '')) throw new Error('Import the currently opened, saved diagram.');
					await assertSharingFileAccess(payload.path, path.join(app.getPath('userData'), 'trellis-identities'));
				}
				if (args.method === 'saveLocalProject' && developmentMarket) {
                    ret = await marketplaceRequest(args, () => { throw Error('Reopen this local project.'); });
                    break;
                }
                if (!['projectImages', 'setProjectImage', 'prepareOpen', 'preview', 'recipeSources', 'recipeSource', 'referenceTemplates', 'sendReferenceProposal', 'list', 'create', 'completeStarter', 'importCurrent', 'rename', 'setSuffix', 'duplicate', 'download', 'setOffline', 'removeLocal', 'listLocal', 'cities', 'getReferenceCity', 'setReferenceCity', 'getCurrencyPreference', 'setCurrencyPreference', 'actions', 'trash', 'restore', 'purge', 'leave', 'listTrash', 'dismissAccessNotice'].includes(args.method)) throw new Error('Unsupported Garden library operation.'); // CHANGE
                const observation = progressController ? { signal: progressController.signal, onProgress: sample => { // NEW
                    if (!progressController.signal.aborted && !event.sender.isDestroyed()) event.sender.send('trellisGardenOpenProgress', { requestId, stage: 'check', completed: sample.completed, total: sample.total, batch: sample.batch, message: sample.message }); // NEW
                } } : {}; // NEW
				const mapSession=args.method==='list' && payload.scope==='map' && !payload.diagramId && !payload.diagramIds && identityService.session();
                ret = await marketplaceRequest(args, () => gardenLibraryService[args.method](payload, event.sender.id, observation));
                if(mapSession) libraryMaps.observe(ret.gardens,mapSession);
                if (['create', 'importCurrent', 'duplicate', 'download'].includes(args.method)) void profileSyncService.refresh({ force: true }).catch(error => log.warn('Profile publication:', error.message)); /* NEW */ if (!['list', 'listLocal', 'listTrash', 'getReferenceCity', 'getCurrencyPreference', 'cities', 'prepareOpen', 'preview', 'projectImages', 'accessNotices'].includes(args.method)) memberHubService?.invalidate(identityService.session()?.identityId); // CHANGE: read-only previews never invalidate other library consumers.
				for (const project of [...(ret?.gardens || []), ret?.entry].filter(Boolean)) if (project.summary?.members) { const { members, ...summary } = project.summary; project.summary = summary; } // NEW: private portable rosters never cross the renderer bridge, including creation and Trash responses.
				break;
			}
			case 'trellisField': { // NEW: only the watched garden may export or acknowledge field changes.
				await getIdentityService(); const payload = args.payload || {};
				if (!['status'].includes(args.method)) throw new Error('Unsupported field operation.');
				if (args.method === 'acknowledge' && path.resolve(payload.path || '') !== path.resolve(sharingWindowPaths.get(event.sender.id) || '')) throw new Error('Field acknowledgment must come from this window’s saved diagram.');
				ret = await fieldService[args.method](payload); break;
			}
			case 'openTrellisEmailDraft':
				ret = await openTrellisEmailDraft(args); // CHANGE: report rejected launches through the existing IPC result.
				break;
			case 'getTrellisSplashBackground':
				ret = await getTrellisSplashBackground();
				break;
			case 'restoreBuiltInTrellisDatabase':
				ret = restoreBuiltInTrellisDatabase();
				break;
			case 'watchFile':
				ret = await watchFile(args.path, getRequestWindow(event));
				assetBroker.revoke(event.sender.id); assetContexts.delete(event.sender.id); sharingWindowPaths.set(event.sender.id, args.path); // CHANGE: even reopening the same path starts a new asset generation.
				regionalMaps.cancelExpired();
				break;
			case 'unwatchFile':
				ret = await unwatchFile(args.path, getRequestWindow(event));
				if (sharingWindowPaths.get(event.sender.id) === args.path) { assetBroker.revoke(event.sender.id); assetContexts.delete(event.sender.id); sharingWindowPaths.delete(event.sender.id); sharingService?.forgetContext(event.sender.id); for (const service of identityTransports.values()) service.forgetContext(event.sender.id); } // CHANGE: old identity context cannot authorize a replacement document.
				regionalMaps.cancelExpired();
				break;
			case 'exit':
				app.quit();
				break;
			case 'isFullscreen':
				ret = getRequestWindow(event)?.isFullScreen() ?? false; // CHANGE: startup and shutdown do not require a focused window.
				break;
			// (ADD)
			case 'trellisReferences': { // NEW
				if (!event.sender.__trellisReferenceCleanup) { event.sender.__trellisReferenceCleanup = true; const owner = event.sender.id; event.sender.once('destroyed', () => referenceDatabases.closeOwner(owner)); } // NEW
				ret = await referenceDatabases.request(event.sender.id, args.method, args.payload); break; // NEW
			} // NEW
			case 'trellisHistory': { // NEW
				if (args.payload?.filePath) { await assertSharingFileAccess(args.payload.filePath, profile); await assertSharingFileAccess(args.payload.filePath, path.join(app.getPath('userData'), 'trellis-identities')); } // NEW
				if (!event.sender.__trellisHistoryCleanup) { event.sender.__trellisHistoryCleanup = true; const owner = event.sender.id; event.sender.once('destroyed', () => historyService?.forget(owner)); } // NEW
				ret = await getHistoryService().request(event.sender.id, args.method, args.payload); break; // NEW
			} // NEW
			case 'dbResolvePath': {
				const dbName = String(args.dbName || 'Trellis_database.sqlite');
				const livePath = getLiveDbPath(dbName);
			  
				const seedRel = args.seedRelPath == null ? null : String(args.seedRelPath);
				const effectiveSeedRel = seedRel || '../../trellis_database/Trellis_database.sqlite';
				const seedAbs = path.resolve(__dirname, effectiveSeedRel);
			  
				const ensured = args.reset === true
				  ? restoreBuiltInTrellisDatabase({ dbName, seedRelPath: effectiveSeedRel }).dbPath
				  : (args.createIfMissing === true && seedRel == null ? ensureCreatedDb(livePath) : ensureSeededDb(seedAbs, livePath));
			  
				replyToLiveFrame(event, 'mainResp', {
				  reqId: args.reqId,
				  data: { dbPath: ensured }
				});
				break;
			  }			  
			// (ADD)
			case 'dbOpen': {
				// args: { dbPath, readOnly?: boolean, pragma?: object }
				const abs = validateDbPath(args.dbPath);
				if (compareDbPath(abs) === compareDbPath(getLiveDbPath('Trellis_history.sqlite'))) throw new Error('Revision history is managed by the history service.'); // NEW
				const options = { readonly: !!args.readOnly, fileMustExist: args.fileMustExist !== false };
				const db = new Database(abs, options);

				// Optional pragmas (e.g., { journal_mode: 'OFF', synchronous: 0 })
				if (args.pragma && typeof args.pragma === 'object') {
					for (const [key, val] of Object.entries(args.pragma)) {
						if (val === undefined || val === null) continue;
						db.pragma(`${key}=${val}`);
					}
				}
				const dbId = makeDbId();
				dbRegistry.set(dbId, db);
				dbRegistryPaths.set(dbId, abs);
				// reply with handle
				replyToLiveFrame(event, 'mainResp', { reqId: args.reqId, data: { dbId } });
				break;
			}
			// (ADD)	
			case 'dbClose': {
				// args: { dbId }
				const db = dbRegistry.get(args.dbId);
				if (db) { db.close(); dbRegistry.delete(args.dbId); }
				dbRegistryPaths.delete(args.dbId);
				replyToLiveFrame(event, 'mainResp', { reqId: args.reqId, data: true });
				break;
			}
			// (ADD)
			case 'dbQuery': {
				// args: { dbId, sql, params?: any[] | object }
				const db = dbRegistry.get(args.dbId);
				if (!db) throw new Error('db not open');
				const stmt = db.prepare(args.sql);
				const rows = Array.isArray(args.params) || typeof args.params === 'object'
					? stmt.all(args.params)
					: stmt.all();
				replyToLiveFrame(event, 'mainResp', { reqId: args.reqId, data: rows });
				break;
			}
			// (ADD)
			case 'dbExec': {
				// args: { dbId, sql, params?: any[] | object }
				const db = dbRegistry.get(args.dbId);
				if (!db) throw new Error('db not open');
				const stmt = db.prepare(args.sql);
				const info = Array.isArray(args.params) || typeof args.params === 'object'
					? stmt.run(args.params)
					: stmt.run();
				// better-sqlite3 returns info with changes, lastInsertRowid
				replyToLiveFrame(event, 'mainResp', { reqId: args.reqId, data: { changes: info.changes, lastInsertRowid: String(info.lastInsertRowid) } });
				break;
			}
			// (ADD)
			case 'dbPragma': {
				// args: { dbId, name }   // read-only pragma fetch
				const db = dbRegistry.get(args.dbId);
				if (!db) throw new Error('db not open');
				const out = db.pragma(args.name, { simple: true });
				replyToLiveFrame(event, 'mainResp', { reqId: args.reqId, data: out });
				break;
			}

		};

		replyToLiveFrame(event, 'mainResp', { success: true, data: ret, reqId: args.reqId }); // CHANGE
	}
	catch (e) {
		// Electron drops custom Error properties during structured cloning.
		if (args.action === 'readPhoto') {
			const details = diagnostic(e);
			replyToLiveFrame(event, 'mainResp', { error: true, msg: details.reason, e: details, reqId: args.reqId });
			return;
		}
		const changedPage = args.action === 'trellisGardenCommunities' && args.method === 'browse' && e.code === 'PROOF_ROOT_CHANGED';
		replyToLiveFrame(event, 'mainResp', { error: true, msg: e.message, e: changedPage ? { code: e.code } : ['trellisExchange', 'trellisMemberHub', 'trellisJournal', 'trellisEvents'].includes(args.action) ? { code: /^[A-Z][A-Z0-9_]{0,80}$/.test(e.code || '') ? e.code : args.action === 'trellisMemberHub' ? 'MEMBER_OUTCOME_UNCERTAIN' : args.action === 'trellisJournal' ? 'JOURNAL_OUTCOME_UNCERTAIN' : args.action === 'trellisEvents' ? 'EVENTS_OUTCOME_UNCERTAIN' : 'EXCHANGE_OUTCOME_UNCERTAIN' } : e, reqId: args.reqId });
	} finally { // CHANGE
        if (progressKey) { stopProgress(); event.sender.removeListener('destroyed', stopProgress); if (gardenOpenProgress.get(progressKey) === progressController) gardenOpenProgress.delete(progressKey); } // NEW
    } // NEW
});
