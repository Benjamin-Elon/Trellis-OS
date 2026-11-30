const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { spawnSync } = require('node:child_process'); // NEW
const { pathToFileURL } = require('node:url'); // NEW
const { JSDOM } = require("jsdom");

const projectRoot = path.resolve(__dirname, "..");
const dialogsPath = path.join(projectRoot, "drawio/src/main/webapp/js/diagramly/Dialogs.js");
const appPath = path.join(projectRoot, "drawio/src/main/webapp/js/diagramly/App.js");
const bundledPath = path.join(projectRoot, "drawio/src/main/webapp/js/app.min.js");
const enhancementPath = path.join(projectRoot, "drawio/src/main/webapp/js/trellis-splash.js");
const splashCssPath = path.join(projectRoot, "drawio/src/main/webapp/styles/trellis-splash.css");

for (const bundled of [false, true]) test('onboarding footer retains oath handlers and nonsecret drafts in ' + (bundled ? 'bundle' : 'source'), () => { // NEW
    let stage, footer; const controls = []; const f = loadSplashDialog({ bundled, identityOptions: { personalAcceptance: true, onboarding: true, license: null, onStage: (next, buttons) => { stage = next; controls.splice(0, controls.length, ...buttons); if (footer) footer.replaceChildren(...buttons); }, onComplete: async () => {} } }); // NEW
    try { // NEW
        footer = f.dom.window.document.createElement('footer'); footer.append(...controls); f.dom.window.document.body.append(f.dialog.container, footer); assert.equal(stage, 'introduction'); for (const title of ['Why Trellis', 'Your identity', 'Before you begin']) assert.match(f.dialog.container.textContent, new RegExp(title)); assert.equal(f.dialog.container.querySelector('input'), null); findButton(footer, 'Continue to terms').click(); assert.equal(stage, 'oath'); assert.ok(findButton(footer, 'I Affirm the Oath')); assert.equal(f.dialog.container.querySelector('.trellis-onboarding-decoy-area').contains(findButton(f.dialog.container, 'Skip the Oath')), true); // NEW
        setInputValue(f.dom, f.dialog.container.querySelector('[aria-label=Name]'), 'Draft signer'); findButton(footer, 'Back').click(); assert.equal(stage, 'introduction'); findButton(footer, 'Continue to terms').click(); assert.equal(f.dialog.container.querySelector('[aria-label=Name]').value, 'Draft signer'); findButton(footer, 'I Affirm the Oath').click(); assert.match(f.dialog.container.textContent, /has to be heard/); // NEW
        const skip = findButton(f.dialog.container, 'Skip the Oath'), arena = skip.parentElement; Object.defineProperty(arena, 'clientWidth', { value: 220 }); Object.defineProperty(skip, 'offsetWidth', { value: 180 }); skip.dispatchEvent(new f.dom.window.Event('focus')); assert.equal(skip.style.transform, 'translate(12px,18px)'); // NEW
    } finally { f.dom.window.close(); } // NEW
}); // NEW
const bootstrapPath = path.join(projectRoot, "drawio/src/main/webapp/js/bootstrap.js");
const indexPath = path.join(projectRoot, "drawio/src/main/webapp/index.html");
const electronPath = path.join(projectRoot, "src/main/electron.js");
const wizardStorageKey = "trellis.licenseWizard.v2";
const avatarStorageKey = "trellis.splash.avatar.v1";

/** Both source and shipped code gate on the current completed reading, including speech fallback. */ // NEW
for (const bundled of [false, true]) test('oath completion rejects stale clip callbacks and accepts completed fallback in ' + (bundled ? 'bundle' : 'source'), () => { // NEW
    const media = [], spoken = []; // NEW
    const f = loadSplashDialog({ bundled, narrationSetup(w) { // NEW
        w.TrellisNarrationRecordings = { clips: [{ text: w.TrellisNarrationCatalog.text('oath'), file: 'clip-0001.mp3' }] }; // NEW
        w.Audio = class { constructor() { media.push(this); } play() {} pause() {} removeAttribute() {} load() {} }; // NEW
        w.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } }; // NEW
        w.speechSynthesis = { speak: speech => spoken.push(speech), cancel() {} }; // NEW
    } }); // NEW
    f.dom.window.document.body.appendChild(f.dialog.container); // NEW
    const affirm = openOath(f.dialog), play = findButton(f.dialog.container, 'Play Oath Aloud'); // NEW
    play.click(); const staleEnd = media[0].onended; play.click(); staleEnd(); // NEW
    affirm.click(); assert.match(f.dialog.container.textContent, /The oath has to be heard/); // NEW
    media[1].onerror(); assert.equal(spoken.length, 1); assert.equal(spoken[0].text, f.dom.window.TrellisNarrationCatalog.text('oath')); // NEW
    affirm.click(); assert.match(f.dialog.container.textContent, /The oath has to be heard/); // NEW
    spoken[0].onend(); // NEW
    const inputs = f.dialog.container.querySelectorAll('input'); // NEW
    for (const [index, value] of [[0, 'Narration User'], [1, 'narration@example.test'], [3, 'Narration User']]) setInputValue(f.dom, inputs[index], value); // NEW
    inputs[4].checked = true; inputs[4].dispatchEvent(new f.dom.window.Event('change')); affirm.click(); // NEW
    assert.equal(f.dialog.isTrellisLicenseWizardComplete(), true); // NEW
    f.dom.window.close(); // NEW
}); // NEW

function loadSplashDialog(options = {}) {
    const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://app.test/" });
    const timers = [];
    const alerts = [];

    dom.window.setTimeout = function (callback, delay) {
        const id = timers.length + 1;
        timers.push({ id, callback, delay, cleared: false });
        return id;
    };
    dom.window.clearTimeout = function (id) {
        const timer = timers.find((entry) => entry.id === id);

        if (timer != null) {
            timer.cleared = true;
        }
    };

    if (options.savedRecord) {
        dom.window.localStorage.setItem(wizardStorageKey, JSON.stringify(options.savedRecord));
    }

    if (options.avatarRecord) {
        dom.window.localStorage.setItem(avatarStorageKey, JSON.stringify(options.avatarRecord));
    }

    if (options.oldChoice) {
        dom.window.localStorage.setItem("trellis.licenseNotice.v1", JSON.stringify({ choice: options.oldChoice, version: "1" }));
    }

    dom.window.alert = function (message) {
        alerts.push(String(message));
    };

    let helpCalls = 0;
    const actions = {
        new: { funct() {} },
        open: { funct() {} }
    };

    if (options.helpAction) {
        actions.trellisUpdatesLinks = { funct() { helpCalls++; } };
    }
    const context = {
        window: dom.window,
        document: dom.window.document,
        localStorage: dom.window.localStorage,
        JSON,
        Date,
        console,
        IMAGE_PATH: "images",
        urlParams: {},
        mxClient: { IS_CHROMEAPP: false },
        mxImage: function (src, width, height) {
            return { src, width, height };
        },
        EditorUi: { isElectronApp: true },
        App: {
            MODE_GOOGLE: "google",
            MODE_DROPBOX: "dropbox",
            MODE_ONEDRIVE: "onedrive",
            MODE_GITHUB: "github",
            MODE_GITLAB: "gitlab",
            MODE_BROWSER: "browser",
            MODE_TRELLO: "trello",
            MODE_DEVICE: "device"
        },
        mxResources: {
            get(key) {
                return {
                    createNewDiagram: "Create New Diagram",
                    openExistingDiagram: "Open Existing Diagram",
                    device: "Device"
                }[key] || key;
            }
        },
        mxUtils: {
            write(node, value) {
                node.appendChild(dom.window.document.createTextNode(String(value)));
            },
            br(node) {
                node.appendChild(dom.window.document.createElement("br"));
            },
            button(label, callback) {
                const button = dom.window.document.createElement("button");
                button.textContent = label;
                button.addEventListener("click", callback);
                return button;
            },
            trim(value) {
                return String(value).trim();
            }
        },
        mxEvent: {
            addListener(node, eventName, callback) {
                node.addEventListener(eventName, callback);
            },
            consume(evt) {
                if (evt != null && evt.preventDefault != null) {
                    evt.preventDefault();
                }
            }
        }
    };

    vm.runInNewContext(fs.readFileSync(path.join(projectRoot,'drawio/src/main/webapp/js/trellis-personal-preferences.js'),'utf8'),context); // NEW: Home naming and appearance share the production owner boundary.
    if (options.nightMode) { // NEW: reproduce a saved Midnight preference before constructing either splash implementation.
        dom.window.TrellisPreferences.global().bucket('appearance',[],{global:true}).patch({night:true}); // CHANGE: initialize the current personal choice rather than a retired installation key. // NEW
        const shared = path.join(projectRoot, 'drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'); // NEW
        vm.runInNewContext(fs.readFileSync(shared, 'utf8'), { ...context, Draw: { loadPlugin() {} } }); // NEW
    } // NEW

    for (const name of ['trellis-narration-catalog.js', 'trellis-narration.js']) { // NEW
        if (name === 'trellis-narration.js') options.narrationSetup?.(dom.window); // NEW
        vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'drawio/src/main/webapp/js', name), 'utf8'), context); // NEW
    } // NEW
    const sourcePath = options.bundled ? bundledPath : dialogsPath, source = fs.readFileSync(sourcePath, 'utf8'); // CHANGE
    const dialogCode = options.bundled ? 'var SplashDialog = ' + source.match(/SplashDialog\s*=\s*(function\(editorUi(?:, trellisOptions)?\)[\s\S]*?this\.container = div;\s*\})/)[1] + ';' : source; // CHANGE: execute the shipped identity-aware splash constructor without unrelated bundle startup.
    vm.runInNewContext(dialogCode, context, { filename: sourcePath }); // CHANGE
    const editorUi = {
        mode: context.App.MODE_DEVICE,
        addLanguageMenu(root) {
            if (!options.languageControl) return null;
            const language = dom.window.document.createElement("div");
            language.className = "geAdaptiveAsset";
            root.appendChild(language);
            return language;
        },
        actions: {
            get(id) {
                return actions[id];
            }
        },
        hideDialog() {},
        openLink() {}
    };
    vm.runInNewContext(fs.readFileSync(enhancementPath, "utf8"), context, { filename: enhancementPath });
    context.window.TrellisSplashEnhancements.install();
    const dialog = new context.SplashDialog(editorUi, options.identityOptions); // CHANGE: test the same wizard in identity onboarding.
    return { dom, dialog, timers, context, editorUi, getHelpCalls: () => helpCalls, getAlerts: () => alerts };
}

function findButton(root, label) {
    return Array.from(root.querySelectorAll("button")).find((button) => button.textContent.includes(label));
}

for (const bundled of [false, true]) test('splash keeps a fixed Parchment scope over a saved Midnight preference in ' + (bundled ? 'bundle' : 'source'), () => { // NEW
    const f = loadSplashDialog({ bundled, nightMode: true }); // NEW
    try { // NEW
        const center = f.dialog.container.querySelector('.trellis-splash-center'); // NEW
        assert.equal(f.dialog.container.dataset.trellisSurfaceTheme, 'parchment'); // NEW
        assert.equal(center.style.getPropertyValue('--trellis-surface-base'), ''); assert.equal(center.style.getPropertyValue('--trellis-surface-ink'), ''); // NEW
        const outer = f.dom.window.document.createElement('div'), backdrop = f.dom.window.document.createElement('div'); outer.append(f.dialog.container); // NEW
        f.context.window.TrellisSplashEnhancements.decorateOuterDialog(f.editorUi, f.dialog, { container: outer, bg: backdrop }); // NEW
        assert.equal(outer.dataset.trellisSurfaceTheme, 'parchment'); // NEW
        outer.classList.add('geDialog'); outer.style.cssText = 'transform:translate(-50%,-50%);margin:0'; backdrop.classList.add('geBackground'); f.dom.window.document.body.className = 'geEditor geDarkMode'; // NEW
        f.dom.window.document.body.append(backdrop, outer); // NEW
        const base = f.dom.window.document.createElement('base'); base.href = pathToFileURL(path.join(projectRoot, 'drawio/src/main/webapp/')).href; f.dom.window.document.head.prepend(base); // NEW
        for (const cssPath of [splashCssPath, path.join(projectRoot, 'drawio/src/main/webapp/styles/grapheditor.css')]) { const link = f.dom.window.document.createElement('link'); link.rel = 'stylesheet'; link.href = pathToFileURL(cssPath).href; f.dom.window.document.head.append(link); } // CHANGE: external stylesheets preserve the production asset URL base in Chromium captures.
        const artifacts = path.join(projectRoot, '.test-artifacts/parchment-startup'); fs.mkdirSync(artifacts, { recursive: true }); // NEW
        f.dom.window.document.getElementById('trellis-shared-surface-styles')?.remove(); // NEW: capture the first-paint path before shared plugin styles are available.
        fs.writeFileSync(path.join(artifacts, 'splash-' + (bundled ? 'bundle' : 'source') + '.html'), f.dom.serialize()); // NEW
        findButton(f.dialog.container, 'Continue to License')?.click(); // NEW
        assert.equal(f.dialog.container.dataset.trellisSurfaceTheme, 'parchment'); // NEW
        assert.equal(center.style.getPropertyValue('--trellis-surface-base'), ''); // NEW
        assert.equal(f.dom.window.Trellis.ui.dialogTheme.getNightMode(), true); assert.equal(f.dom.window.localStorage.getItem('trellis.dialogNightMode.v1:shared'), null); // CHANGE: a personal choice never writes the retired installation key. // NEW
        findButton(f.dialog.container, 'Personal / Noncommercial').click(); // NEW: licensing forms are also rendered before shared styles install.
        fs.writeFileSync(path.join(artifacts, 'splash-' + (bundled ? 'bundle' : 'source') + '-license.html'), f.dom.serialize()); // NEW
    } finally { f.dom.window.close(); } // NEW
}); // NEW

test('source and bundled startup render Parchment before and after plugin initialization in Chromium', { timeout: 90000 }, () => { // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/parchment-startup-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 85000 }); // NEW
    assert.equal(result.error, undefined, result.stderr || result.stdout); assert.equal(result.status, 0, result.stderr || result.stdout); // NEW
    assert.match(result.stdout, /PARCHMENT_STARTUP_OK/); // NEW
}); // NEW

function setInputValue(dom, input, value) {
    input.value = value;
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
}

/** Set content viewport dimensions without tying them to the diagram's grid area. */ // NEW
function setViewport(dom, width, height) { // NEW
    Object.defineProperties(dom.window.document.documentElement, { // NEW
        clientWidth: { configurable: true, value: width }, // NEW
        clientHeight: { configurable: true, value: height } // NEW
    }); // NEW
} // NEW

function openOath(dialog, pathLabel = "Personal / Noncommercial") {
    const continueButton = findButton(dialog.container, "Continue to License");
    if (continueButton) continueButton.click();
    findButton(dialog.container, pathLabel).click();
    return findButton(dialog.container, "I Affirm the Oath");
}

function setAffirmButtonRect(button) {
    button.getBoundingClientRect = () => ({
        left: 100,
        top: 100,
        right: 220,
        bottom: 140,
        width: 120,
        height: 40
    });
}

function dispatchMouseMove(dom, target, clientX, clientY) {
    target.dispatchEvent(new dom.window.MouseEvent("mousemove", {
        bubbles: true,
        clientX,
        clientY
    }));
}

function makeSavedRecord(overrides = {}) {
    return {
        path: "personal",
        contactGuidance: false,
        name: "Saved User",
        email: "saved@example.com",
        signature: "Saved User",
        oathCompletedAt: "2026-07-03T00:00:00.000Z",
        version: "2",
        ...overrides
    };
}

function makeAvatarRecord(overrides = {}) {
    return {
        version: "1",
        dataUrl: "data:image/png;base64,avatar",
        mimeType: "image/png",
        updatedAt: "2026-08-10T00:00:00.000Z",
        ...overrides
    };
}

function loadShowSplashHarness(options = {}) {
    const appSource = fs.readFileSync(options.bundled ? bundledPath : appPath, "utf8"); // CHANGE: execute the packaged implementation as well as source.
    const start = appSource.indexOf(options.bundled ? "App.prototype.showSplash=function(" : "App.prototype.showSplash = function(force)"); // CHANGE
    const end = appSource.indexOf("App.prototype.addLanguageMenu", start); // CHANGE
    const calls = {
        createFile: [],
        exitRequests: [],
        exitMessages: 0,
        windowClosed: 0,
        showDialog: null
    };

    assert.notEqual(start, -1);
    assert.notEqual(end, -1);

    function App() {}

    const splashDialog = {
        container: { id: "splash" },
        isTrellisLicenseWizardComplete() {
            return !!options.complete;
        },
        showTrellisExitMessage() {
            calls.exitMessages++;
        }
    };
    const context = {
        App,
        SplashDialog: function () {
            return splashDialog;
        },
        StorageDialog: function () {
            throw new Error("StorageDialog should not be created for Electron splash tests");
        },
        EditorUi: { isElectronApp: options.electronApp !== false },
        Editor: { useLocalStorage: true },
        mxClient: { IS_CHROMEAPP: false },
        mxResources: {
            get(key) {
                return key;
            }
        },
        mxUtils: {
            bind(scope, fn) {
                return fn.bind(scope);
            }
        },
        urlParams: {},
        electron: {
            request(payload) {
                calls.exitRequests.push(payload);
            }
        },
        window: {
            close() {
                calls.windowClosed++;
            }
        }
    };

    vm.runInNewContext(appSource.slice(start, end), context, { filename: appPath });

    const app = Object.create(context.App.prototype);
    app.defaultFilename = "Untitled Diagram";
    app.editor = {
        isChromelessView() {
            return false;
        }
    };
    app.getServiceCount = () => 1;
    app.showDialog = function (container, width, height, modal, closable, closeCallback, noScroll, transparent, minSize, ignoreBgClick) {
        calls.showDialog = { container, width, height, modal, closable, closeCallback, noScroll, transparent, minSize, ignoreBgClick };
    };
    app.createFile = function (...args) {
        calls.createFile.push(args);
    };
    app.handleError = function () {
        throw new Error("handleError should not be called");
    };

    app.showSplash();
    assert.ok(calls.showDialog);

    return { calls, context };
}

function completeVisibleOath(dom, dialog) {
    const playButton = findButton(dialog.container, "Play Oath Aloud");

    playButton.click();
    playButton.click();
    playButton.click();

    const overrideButton = findButton(dialog.container, "Manual audio override");
    assert.equal(overrideButton.style.display, "");
    overrideButton.click();

    const inputs = dialog.container.querySelectorAll("input");
    setInputValue(dom, inputs[0], "Test User");
    setInputValue(dom, inputs[1], "test@example.com");
    setInputValue(dom, inputs[2], "Test Project");
    setInputValue(dom, inputs[3], "Test User");
    inputs[4].checked = true;

    findButton(dialog.container, "I Affirm the Oath").click();
}

for (const bundled of [false, true]) test('identity oath stages acceptance without changing the device license in ' + (bundled ? 'bundle' : 'source'), async () => { // NEW
    let accepted, attempts = 0; const saved = makeSavedRecord(), f = loadSplashDialog({ bundled, savedRecord: saved, identityOptions: { license: null, prefill: saved, onComplete: async record => { attempts++; if (attempts === 1) throw new Error('License storage unavailable'); accepted = record; } } }); // NEW
    f.dom.window.document.body.append(f.dialog.container); assert.equal(f.dialog.isTrellisLicenseWizardComplete(), false); openOath(f.dialog); completeVisibleOath(f.dom, f.dialog); await new Promise(resolve => setImmediate(resolve)); // NEW
    assert.match(f.dialog.container.textContent, /License storage unavailable/); assert.equal(f.dialog.isTrellisLicenseWizardComplete(), false); assert.equal(f.dialog.container.querySelector('.trellis-splash-actions').style.display, 'none'); // NEW
    findButton(f.dialog.container, 'I Affirm the Oath').click(); await new Promise(resolve => setImmediate(resolve)); assert.equal(attempts, 2); assert.equal(accepted.name, 'Test User'); assert.deepEqual(JSON.parse(f.dom.window.localStorage.getItem(wizardStorageKey)), saved); f.dom.window.close(); // NEW
}); // NEW

for (const bundled of [false, true]) test('personal identity acceptance omits project declarations in ' + (bundled ? 'bundle' : 'source'), async () => { // NEW
    let accepted; const f = loadSplashDialog({ bundled, identityOptions: { personalAcceptance: true, license: null, onComplete: async value => { accepted = value; } } }); f.dom.window.document.body.append(f.dialog.container); // NEW
    findButton(f.dialog.container, 'Continue to License').click(); assert.match(f.dialog.container.textContent, /Personal acceptance/); assert.equal(f.dialog.container.querySelector('.trellis-license-choice'), null); // NEW
    const play = findButton(f.dialog.container, 'Play Oath Aloud'); play.click(); play.click(); play.click(); findButton(f.dialog.container, 'Manual audio override').click(); // NEW
    const inputs = f.dialog.container.querySelectorAll('input'); assert.equal(inputs.length, 4); for (const [index, value] of [[0, 'Alice'], [1, 'alice@example.test'], [2, 'Alice']]) setInputValue(f.dom, inputs[index], value); inputs[3].checked = true; inputs[3].dispatchEvent(new f.dom.window.Event('change')); // NEW
    findButton(f.dialog.container, 'I Affirm the Oath').click(); await new Promise(resolve => setImmediate(resolve)); assert.equal(accepted.version, '3'); assert.equal(accepted.termsVersion, '2'); assert.equal(accepted.path, undefined); assert.equal(accepted.organization, undefined); f.dom.window.close(); // NEW
}); // NEW
for (const bundled of [false, true]) test('identity summary hides legacy project declarations and installation avatars in ' + (bundled ? 'bundle' : 'source'), () => { // NEW
    const saved = makeSavedRecord({ path: 'commercial', contactGuidance: true, organization: 'Old company' }), f = loadSplashDialog({ bundled, avatarRecord: { version: '1', dataUrl: 'data:image/png;base64,AAAA' }, identityOptions: { personalAcceptance: true, license: saved } }); // NEW
    assert.match(f.dialog.container.textContent, /Terms accepted by/); assert.equal(f.dialog.container.textContent.includes('Old company'), false); assert.equal(f.dialog.container.textContent.includes('Path:'), false); assert.equal(f.dialog.container.querySelector('.trellis-avatar-image'), null); // NEW
    f.dom.window.localStorage.setItem(avatarStorageKey + ':identity:pending', JSON.stringify({ version: '1', dataUrl: 'data:image/png;base64,BBBB' })); f.dialog.container.querySelector('.trellis-avatar-remove').click(); assert.ok(f.dom.window.localStorage.getItem(avatarStorageKey)); f.dom.window.close(); // NEW
}); // NEW
test("SplashDialog renders the personal project intro before license selection", () => {
    const { dialog, timers } = loadSplashDialog();
    const text = dialog.container.textContent;

    assert.match(text, /Hello, I am Benjamin/);
    assert.match(text, /Trellis is a name pun/);
    assert.match(text, /Mystery Lawn/);
    assert.match(text, /LifeCycler/);
    assert.match(text, /Trellis OS/); // CHANGE: Trellis OS branding.
    assert.match(text, /Commercial collaboration, issue reports, testing notes, gardening data, and feedback/);
    assert.ok(findButton(dialog.container, "Continue to License"));
    assert.equal(dialog.container.querySelector(".trellis-splash-actions").style.display, "none");
    assert.equal(dialog.isTrellisLicenseWizardComplete(), false);
    assert.equal(timers.length, 0);
});
test('splash avatars belong to each identity when people share an app profile', () => { // NEW
    const license = { version: '3', termsVersion: '2', name: 'Alice', email: 'alice@example.test', signature: 'Alice', oathCompletedAt: '2026-11-25T00:00:00Z' }, f = loadSplashDialog(); // NEW
    for (const [id, bytes] of [['alice', 'AAAA'], ['bob', 'BBBB']]) f.dom.window.localStorage.setItem(avatarStorageKey + ':identity:' + id, JSON.stringify({ version: '1', dataUrl: 'data:image/png;base64,' + bytes })); // NEW
    const render = identityId => { f.editorUi.__trellisIdentityGate = { session: { identityId } }; return new f.context.SplashDialog(f.editorUi, { personalAcceptance: true, license }).container; }; // NEW
    const aliceCard = render('alice'), bobCard = render('bob'); assert.match(aliceCard.querySelector('.trellis-avatar-image').src, /AAAA$/); assert.match(bobCard.querySelector('.trellis-avatar-image').src, /BBBB$/); // NEW
    aliceCard.querySelector('.trellis-avatar-remove').click(); assert.equal(f.dom.window.localStorage.getItem(avatarStorageKey + ':identity:alice'), null); assert.ok(f.dom.window.localStorage.getItem(avatarStorageKey + ':identity:bob')); f.dom.window.close(); // NEW
}); // NEW

test("SplashDialog routes from project intro to usage wizard", () => {
    const { dialog } = loadSplashDialog();

    findButton(dialog.container, "Continue to License").click();

    assert.match(dialog.container.textContent, /Choose your path/);
    assert.match(dialog.container.textContent, /Personal \/ Noncommercial/);
    assert.match(dialog.container.textContent, /Education \/ Nonprofit \/ Public-interest/);
    assert.match(dialog.container.textContent, /Commercial \/ Client \/ Company/);
    assert.match(dialog.container.textContent, /Not sure/);
});

test("Commercial path shows contact guidance and the Grand Oath gate", () => {
    const { dialog } = loadSplashDialog();

    findButton(dialog.container, "Continue to License").click();
    findButton(dialog.container, "Commercial / Client / Company").click();

    assert.ok(dialog.container.querySelector(".trellis-license-contact-panel"));
    assert.ok(dialog.container.querySelector(".trellis-license-card"));
    assert.ok(dialog.container.querySelector(".trellis-support-card"));
    assert.match(dialog.container.textContent, /Selected path/);
    assert.match(dialog.container.textContent, /Support & contact/);
    assert.equal(dialog.container.querySelector(".trellis-support-card .trellis-card-heading").textContent, "Support & contact");
    assert.equal(dialog.container.querySelectorAll(".trellis-contact-row").length, 3);
    assert.ok(dialog.container.querySelector(".trellis-contact-row-email .trellis-contact-icon-email"));
    assert.ok(dialog.container.querySelector(".trellis-contact-row-phone .trellis-contact-icon-phone"));
    assert.ok(dialog.container.querySelector(".trellis-contact-row-github .trellis-contact-icon-github"));
    assert.match(dialog.container.textContent, /People should have access to tools that increase shared regenerative capacity/);
    assert.match(dialog.container.querySelector(".trellis-license-agreement-preview").textContent, /We, \[Organization\], agree that people should have access to tools that increase shared regenerative capacity/);
    assert.doesNotMatch(dialog.container.textContent, /I agree that people should have access to tools that increase shared regenerative capacity/);
    assert.match(dialog.container.textContent, /Written approval is still required before commercial use of Trellis plugin files\./);
    assert.doesNotMatch(dialog.container.querySelector(".trellis-contact-column").textContent, /Patreon/i);
    assert.match(dialog.container.querySelector(".trellis-contact-column").textContent, /GitHub: Issues and feedback/);
    assert.match(dialog.container.textContent, /The Grand Oath of Paying Attention/);
    assert.ok(findButton(dialog.container, "Play Oath Aloud"));
    assert.ok(findButton(dialog.container, "Skip the Oath"));
    assert.ok(findButton(dialog.container, "I Affirm the Oath"));
    assert.ok(findButton(dialog.container, "Change license"));
    assert.equal(findButton(dialog.container, "Change answer"), undefined);
});

test("Nonprofit path shows the short obligation copy before oath completion", () => {
    const { dialog } = loadSplashDialog();

    findButton(dialog.container, "Continue to License").click();
    findButton(dialog.container, "Education / Nonprofit / Public-interest").click();

    assert.ok(dialog.container.querySelector(".trellis-license-contact-panel"));
    assert.ok(dialog.container.querySelector(".trellis-license-card"));
    assert.ok(dialog.container.querySelector(".trellis-support-card"));
    assert.equal(dialog.container.querySelector(".trellis-license-card .trellis-card-heading").textContent, "Selected path");
    assert.equal(dialog.container.querySelector(".trellis-license-obligation-italic").textContent, "People should have access to tools that increase shared regenerative capacity.");
    assert.match(dialog.container.querySelector(".trellis-license-obligation").textContent, /Written approval is required before commercial use of Trellis plugin files\./);
    assert.doesNotMatch(dialog.container.querySelector(".trellis-license-obligation").textContent, /still required/);
    assert.doesNotMatch(dialog.container.querySelector(".trellis-contact-column").textContent, /Patreon/i);
});

test("Skip oath decoy evades pointer proximity only before gate completion", () => {
    const { dom, dialog } = loadSplashDialog();
    openOath(dialog);
    const skipButton = findButton(dialog.container, "Skip the Oath");
    const gateSection = skipButton.parentNode.parentNode;

    setAffirmButtonRect(skipButton);
    dispatchMouseMove(dom, gateSection, 400, 400);
    assert.equal(skipButton.style.transform, "");

    dispatchMouseMove(dom, gateSection, 90, 120);
    assert.equal(skipButton.style.transform, "translate(90px,18px)");

    findButton(dialog.container, "Play Oath Aloud").click();
    assert.equal(skipButton.style.display, "none");
    findButton(dialog.container, "Play Oath Aloud").click();
    findButton(dialog.container, "Play Oath Aloud").click();
    findButton(dialog.container, "Manual audio override").click();
    const inputs = dialog.container.querySelectorAll("input");
    inputs[0].value = "Test User";
    inputs[1].value = "test@example.com";
    inputs[3].value = "Test User";
    inputs[4].checked = true;

    assert.equal(skipButton.style.transform, "translate(0,0)");
    dispatchMouseMove(dom, gateSection, 90, 120);
    assert.equal(skipButton.style.transform, "translate(0,0)");
});

test("Skip oath decoy caps non-pointer evasions before the oath is ready", () => {
    const { dom, dialog } = loadSplashDialog();
    openOath(dialog);
    const skipButton = findButton(dialog.container, "Skip the Oath");

    skipButton.dispatchEvent(new dom.window.Event("focus", { bubbles: false, cancelable: true }));
    assert.equal(skipButton.style.transform, "translate(90px,18px)");

    skipButton.dispatchEvent(new dom.window.Event("touchstart", { bubbles: true, cancelable: true }));
    assert.equal(skipButton.style.transform, "translate(-90px,-18px)");

    skipButton.dispatchEvent(new dom.window.KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "Enter",
        keyCode: 13
    }));
    const cappedTransform = skipButton.style.transform;
    assert.equal(cappedTransform, "translate(90px,18px)");

    skipButton.click();
    skipButton.click();

    assert.equal(skipButton.style.transform, cappedTransform);
    assert.match(dialog.container.textContent, /out of hiding places/);
    assert.equal(dialog.isTrellisLicenseWizardComplete(), false);
});

test("Real affirm button stays put and reports missing oath requirements", () => {
    const { dialog } = loadSplashDialog();
    const affirmButton = openOath(dialog);

    affirmButton.click();

    assert.equal(affirmButton.style.transform, "");
    assert.match(dialog.container.textContent, /The oath has to be heard before affirming/);
    assert.equal(dialog.isTrellisLicenseWizardComplete(), false);
});

test("Oath agreement preview personalizes individual and commercial paths", () => {
    const personal = loadSplashDialog();
    openOath(personal.dialog);
    let inputs = personal.dialog.container.querySelectorAll("input");

    setInputValue(personal.dom, inputs[0], "Test User");
    assert.match(personal.dialog.container.querySelector(".trellis-license-agreement-preview").textContent, /I, Test User, agree that people should have access to tools that increase shared regenerative capacity/);

    const commercial = loadSplashDialog();
    openOath(commercial.dialog, "Commercial / Client / Company");
    inputs = commercial.dialog.container.querySelectorAll("input");

    setInputValue(commercial.dom, inputs[2], "Test Project");
    assert.match(commercial.dialog.container.querySelector(".trellis-license-agreement-preview").textContent, /We, Test Project, agree that people should have access to tools that increase shared regenerative capacity/);
});

test("Commercial oath requires organization before affirmation", () => {
    const { dom, dialog } = loadSplashDialog();

    openOath(dialog, "Commercial / Client / Company");
    const playButton = findButton(dialog.container, "Play Oath Aloud");
    playButton.click();
    playButton.click();
    playButton.click();
    findButton(dialog.container, "Manual audio override").click();

    const inputs = dialog.container.querySelectorAll("input");
    setInputValue(dom, inputs[0], "Test User");
    setInputValue(dom, inputs[1], "test@example.com");
    setInputValue(dom, inputs[3], "Test User");
    inputs[4].checked = true;

    findButton(dialog.container, "I Affirm the Oath").click();
    assert.equal(dom.window.localStorage.getItem(wizardStorageKey), null);
    assert.match(dialog.container.textContent, /Enter an organization name for commercial use before affirming/);
    assert.equal(dialog.isTrellisLicenseWizardComplete(), false);

    setInputValue(dom, inputs[2], "Test Project");
    assert.match(dialog.container.querySelector(".trellis-license-agreement-preview").textContent, /We, Test Project, agree/);
    findButton(dialog.container, "I Affirm the Oath").click();
    assert.equal(JSON.parse(dom.window.localStorage.getItem(wizardStorageKey)).organization, "Test Project");
    assert.equal(dialog.isTrellisLicenseWizardComplete(), true);
});

test("Oath completion stores the wizard record and reveals actions after two seconds", () => {
    const { dom, dialog, timers } = loadSplashDialog();
    const actions = dialog.container.querySelector(".trellis-splash-actions");

    findButton(dialog.container, "Continue to License").click();
    findButton(dialog.container, "Commercial / Client / Company").click();
    completeVisibleOath(dom, dialog);

    const record = JSON.parse(dom.window.localStorage.getItem(wizardStorageKey));
    assert.equal(record.path, "commercial");
    assert.equal(record.contactGuidance, true);
    assert.equal(record.name, "Test User");
    assert.equal(record.email, "test@example.com");
    assert.equal(record.organization, "Test Project");
    assert.equal(record.signature, "Test User");
    assert.equal(record.version, "2");
    assert.equal(dialog.isTrellisLicenseWizardComplete(), true);
    assert.match(dialog.container.textContent, /License/);
    assert.doesNotMatch(dialog.container.textContent, /The Grand Oath of Paying Attention/);
    assert.equal(actions.style.display, "none");
	const status = dialog.container.querySelector(".trellis-license-status");
	assert.equal(status.textContent, "Diagram options will be ready shortly.");
    assert.equal(timers.at(-1).delay, 2000);

    timers.at(-1).callback();
    assert.equal(actions.style.display, "");
	assert.equal(status.style.display, "none");
	assert.equal(status.textContent, "");
    assert.doesNotMatch(dialog.container.textContent, /Diagram options are ready/);
});

test("New oath records require a complete email without invalidating legacy records", () => {
    const legacy = loadSplashDialog({
        savedRecord: makeSavedRecord({ email: "Barneywilson@gmail." })
    });
    assert.equal(legacy.dialog.isTrellisLicenseWizardComplete(), true);
    assert.match(legacy.dialog.container.textContent, /Barneywilson@gmail\./);

    const { dom, dialog } = loadSplashDialog();
    openOath(dialog);
    const playButton = findButton(dialog.container, "Play Oath Aloud");
    playButton.click();
    playButton.click();
    playButton.click();
    findButton(dialog.container, "Manual audio override").click();
    const inputs = dialog.container.querySelectorAll("input");
    inputs[0].value = "New User";
    inputs[1].value = "new@example.";
    inputs[3].value = "New User";
    inputs[4].checked = true;
    findButton(dialog.container, "I Affirm the Oath").click();

    assert.equal(dom.window.localStorage.getItem(wizardStorageKey), null);
    assert.match(dialog.container.textContent, /Enter a complete email address/);
    assert.equal(dialog.isTrellisLicenseWizardComplete(), false);

    inputs[1].value = "new@example.com";
    findButton(dialog.container, "I Affirm the Oath").click();
    assert.equal(JSON.parse(dom.window.localStorage.getItem(wizardStorageKey)).email, "new@example.com");
    assert.equal(dialog.isTrellisLicenseWizardComplete(), true);
});

test("Saved wizard records show summary, contact guidance, Change license, and immediately usable actions", () => { // CHANGE
    const savedRecord = {
        path: "unsure",
        contactGuidance: true,
        name: "Saved User",
        email: "saved@example.com",
        signature: "Saved User",
        oathCompletedAt: "2026-07-03T00:00:00.000Z",
        version: "2"
    };
    const { dom, dialog, timers } = loadSplashDialog({ savedRecord });
    const actions = dialog.container.querySelector(".trellis-splash-actions");

    assert.match(dialog.container.textContent, /License/);
    assert.ok(dialog.container.querySelector(".trellis-license-contact-panel"));
    assert.ok(dialog.container.querySelector(".trellis-license-card"));
    assert.ok(dialog.container.querySelector(".trellis-support-card"));
    assert.equal(dialog.container.querySelector(".trellis-license-card .trellis-card-heading").textContent, "License");
    assert.equal(dialog.container.querySelector(".trellis-support-card .trellis-card-heading").textContent, "Support & contact");
    assert.equal(dialog.container.querySelectorAll(".trellis-contact-row").length, 3);
    assert.equal(dialog.container.querySelector(".trellis-license-completed-agreement"), null);
    assert.match(dialog.container.querySelector(".trellis-license-obligation").textContent, /We, \[Organization\], agree that people should have access to tools that increase shared regenerative capacity/);
    assert.match(dialog.container.textContent, /Written approval is still required before commercial use of Trellis plugin files\./);
    assert.doesNotMatch(dialog.container.querySelector(".trellis-contact-column").textContent, /Patreon/i);
    assert.doesNotMatch(dialog.container.textContent, /License oath completed/);
    assert.doesNotMatch(dialog.container.textContent, /Diagram options are ready/);
    const status = dialog.container.querySelector(".trellis-license-status");
    assert.equal(status.textContent, ""); // CHANGE
    assert.equal(status.style.display, "none"); // CHANGE
    assert.equal(dialog.isTrellisLicenseWizardComplete(), true);
    assert.equal(timers.length, 0); // CHANGE: restoring completed onboarding schedules no artificial delay.
    assert.equal(actions.style.display, "");
    assert.equal(status.style.display, "none");
    assert.equal(status.textContent, "");
    assert.doesNotMatch(dialog.container.textContent, /Diagram options are ready/);

    findButton(dialog.container, "Change license").click();
    assert.equal(dom.window.localStorage.getItem(wizardStorageKey), null);
    assert.match(dialog.container.textContent, /Hello, I am Benjamin/);
    assert.equal(actions.style.display, "none");
    assert.equal(dialog.isTrellisLicenseWizardComplete(), false);
});

test("Incomplete or corrupt saved wizard records are ignored", () => {
    const missingSignature = loadSplashDialog({
        savedRecord: makeSavedRecord({ signature: "" })
    });
    assert.match(missingSignature.dialog.container.textContent, /Hello, I am Benjamin/);
    assert.equal(missingSignature.dialog.isTrellisLicenseWizardComplete(), false);
    assert.equal(missingSignature.timers.length, 0);

    const mismatchedGuidance = loadSplashDialog({
        savedRecord: makeSavedRecord({ path: "commercial", contactGuidance: false })
    });
    assert.match(mismatchedGuidance.dialog.container.textContent, /Hello, I am Benjamin/);
    assert.equal(mismatchedGuidance.dialog.isTrellisLicenseWizardComplete(), false);
    assert.equal(mismatchedGuidance.timers.length, 0);
});

test("Saved commercial wizard records show the completed organization agreement", () => {
    const { dialog } = loadSplashDialog({
        savedRecord: makeSavedRecord({
            path: "commercial",
            contactGuidance: true,
            organization: "Saved Org"
        })
    });

    assert.equal(dialog.isTrellisLicenseWizardComplete(), true);
    assert.equal(dialog.container.querySelector(".trellis-license-completed-agreement"), null);
    assert.match(dialog.container.querySelector(".trellis-license-obligation").textContent, /We, Saved Org, agree that people should have access to tools that increase shared regenerative capacity/);
    assert.match(dialog.container.textContent, /Signed by Saved User using saved@example\.com\. Project: Saved Org\./);
});

test("SplashDialog ignores old v1 license acknowledgements", () => {
    const { dialog, timers } = loadSplashDialog({ oldChoice: "community" });

    assert.match(dialog.container.textContent, /Hello, I am Benjamin/);
    assert.equal(dialog.container.querySelector(".trellis-splash-actions").style.display, "none");
    assert.equal(dialog.isTrellisLicenseWizardComplete(), false);
    assert.equal(timers.length, 0);
});

test("Incomplete splash dismissal requests exit and does not create a blank diagram", () => {
    const { calls } = loadShowSplashHarness({ complete: false });
    const result = calls.showDialog.closeCallback(true, false);

    assert.equal(calls.showDialog.ignoreBgClick, true);
    assert.equal(result, false);
    assert.equal(calls.exitRequests.length, 1);
    assert.equal(calls.exitRequests[0].action, "exit");
    assert.equal(calls.windowClosed, 0);
    assert.equal(calls.exitMessages, 1);
    assert.equal(calls.createFile.length, 0);
});

test("Completed splash rejects dismissal and only explicit launch actions can leave Home", () => { // CHANGE
    for (const bundled of [false, true]) { // NEW
        const { calls } = loadShowSplashHarness({ complete: true, bundled }); // CHANGE
        assert.equal(calls.showDialog.closable, true); // CHANGE: enhancement removes the visible control and restores it only for incomplete licensing.
        assert.equal(calls.showDialog.ignoreBgClick, true); // CHANGE
        assert.equal(calls.showDialog.closeCallback(true, false), false); // CHANGE
        assert.equal(calls.showDialog.closeCallback(false, true), false); // NEW
        assert.equal(calls.showDialog.closeCallback(false, false), undefined); // NEW: Create and Open dismiss programmatically.
        assert.equal(calls.exitRequests.length, 0); // CHANGE
        assert.equal(calls.exitMessages, 0); // CHANGE
        assert.equal(calls.createFile.length, 0); // CHANGE
    } // NEW
}); // CHANGE

test("SplashDialog source and bundle use oath wizard storage, close hook, validation, and card dimensions", () => {
	const appSource = fs.readFileSync(appPath, "utf8");
	const bundledSource = fs.readFileSync(bundledPath, "utf8");
	const dialogSource = fs.readFileSync(dialogsPath, "utf8");
    const dialogBindingIndex = dialogSource.indexOf("var trellisSplashDialog = this;");
    const dialogHookIndex = dialogSource.indexOf("trellisSplashDialog.isTrellisLicenseWizardComplete");
    const bundledBindingIndex = bundledSource.indexOf("var trellisSplashDialog = this;");
    const bundledHookIndex = bundledSource.indexOf("trellisSplashDialog.isTrellisLicenseWizardComplete");

    assert.match(dialogSource, /trellis\.licenseWizard\.v/);
    assert.ok(dialogBindingIndex >= 0);
    assert.ok(dialogHookIndex > dialogBindingIndex);
    assert.match(dialogSource, /isTrellisLicenseWizardComplete/);
    assert.match(dialogSource, /isTrellisWizardRecordValid/);
    assert.match(dialogSource, /isTrellisNewEmailValid/);
    assert.match(dialogSource, /pointerRunawayDistance = 120/);
    assert.match(dialogSource, /Hello, I am Benjamin/);
    assert.match(dialogSource, /Mystery Lawn/);
    assert.match(dialogSource, /LifeCycler/);
    assert.match(dialogSource, /Skip the Oath/);
    assert.match(dialogSource, /Organization \/ Project \(optional\)/);
    assert.match(dialogSource, /I Affirm the Oath/);
    assert.doesNotMatch(dialogSource, /License oath completed/);
    assert.doesNotMatch(dialogSource, /Diagram options are ready/);
    assert.match(dialogSource, /Diagram options will be ready shortly/);
    assert.match(dialogSource, /createTrellisLicenseSupportLayout/);
    assert.match(dialogSource, /trellisCommunityObligationItalicText/);
    assert.match(dialogSource, /Explore and Support Trellis/); // CHANGE
    assert.match(dialogSource, /https:\/\/patreon\.com\/Benjamin980/);
    assert.doesNotMatch(dialogSource, /Placeholder Contact Name|patreon: 'https:\/\/www\.patreon\.com\/placeholder'|appendTrellisContactGuidance|Support on Patreon|Support: Patreon/);
    assert.match(appSource, /showDialog\(dlg\.container, 700, 630[\s\S]*true, null, null, true/);
    assert.match(appSource, /showTrellisExitMessage/);
    assert.match(bundledSource, /trellis\.licenseWizard\.v/);
    assert.ok(bundledBindingIndex >= 0);
    assert.ok(bundledHookIndex > bundledBindingIndex);
    assert.match(bundledSource, /isTrellisLicenseWizardComplete/);
    assert.match(bundledSource, /isTrellisWizardRecordValid/);
    assert.match(bundledSource, /isTrellisNewEmailValid/);
    assert.match(bundledSource, /pointerRunawayDistance = 120/);
    assert.match(bundledSource, /Hello, I am Benjamin/);
    assert.match(bundledSource, /Mystery Lawn/);
    assert.match(bundledSource, /LifeCycler/);
    assert.match(bundledSource, /Skip the Oath/);
    assert.match(bundledSource, /Organization \/ Project \(optional\)/);
    assert.doesNotMatch(bundledSource, /License oath completed/);
    assert.doesNotMatch(bundledSource, /Diagram options are ready/);
    assert.match(bundledSource, /Diagram options will be ready shortly/);
    assert.match(bundledSource, /createTrellisLicenseSupportLayout/);
    assert.match(bundledSource, /trellisCommunityObligationItalicText/);
    assert.match(bundledSource, /Explore and Support Trellis/); // CHANGE
    assert.match(bundledSource, /https:\/\/patreon\.com\/Benjamin980/);
    assert.doesNotMatch(bundledSource, /Placeholder Contact Name|patreon: 'https:\/\/www\.patreon\.com\/placeholder'|appendTrellisContactGuidance|Support on Patreon|Support: Patreon/);
    assert.match(bundledSource, /showDialog\(dlg\.container,700,630[\s\S]*true,null,null,true/); // CHANGE: regenerated splash preserves backdrop protection.
});

for (const bundled of [false, true]) test('three-button Home preserves icons and support routing across repeated decoration in ' + (bundled ? 'the shipped bundle' : 'source'), async () => { // NEW
    const { dom, dialog, context, editorUi } = loadSplashDialog({ bundled, savedRecord: makeSavedRecord() }); // NEW
    const window = context.window; window.trellisIdentity = { getSession: async () => null, onStatus() {}, onLocked() {} }; window.trellisGardenLibrary = {}; window.trellisGardenJoin = {}; // NEW
    editorUi.showSplash = () => {}; editorUi.getCurrentFile = () => null; editorUi.actions.addAction = (_id, funct) => ({ funct }); // NEW
    vm.runInNewContext(fs.readFileSync(path.join(projectRoot, 'drawio/src/main/webapp/js/trellis-garden-home.js'), 'utf8'), context); // NEW
    dom.window.document.body.append(dialog.container); const support = findButton(dialog.container, 'Explore and Support Trellis'), opened = []; window.open = (...args) => opened.push(args); // NEW
    for (let index = 0; index < 3; index++) { window.TrellisGardenHome.attachSplash(dialog, editorUi); support.click(); } // NEW
    const actions = [...dialog.container.querySelectorAll('.trellis-splash-actions button')]; // NEW
    assert.deepEqual(actions.map(node => node.textContent), ['Create or Open a Garden Project', 'Join a Garden Project', 'Explore and Support Trellis']); // NEW
    assert.ok(actions[0].classList.contains('trellis-primary-action')); assert.equal(actions[0].querySelectorAll('.trellis-splash-icon').length, 1); assert.equal(support.querySelectorAll('.trellis-splash-icon').length, 1); // NEW
    assert.deepEqual(opened, Array.from({ length: 3 }, () => [support.getAttribute('data-trellis-url'), '_blank'])); assert.match(opened[0][0], /^https:\/\/patreon\.com\/Benjamin980\?/); // NEW
    await new Promise(resolve => setImmediate(resolve)); dom.window.close(); // NEW
}); // NEW

test("Trellis splash enhancement adds the branded shell, saved-state structure, and actions without the Help row", () => {
    const { dom, dialog, getHelpCalls } = loadSplashDialog({
		savedRecord: makeSavedRecord({ email: "Barneywilson@gmail." }),
        helpAction: true,
        languageControl: true
    });
    const createButton = findButton(dialog.container, "Create New Garden");
    const supportButton = findButton(dialog.container, "Explore and Support Trellis"); // CHANGE
    const openButton = findButton(dialog.container, "Open Existing Garden");
    const helpButton = findButton(dialog.container, "Help");

    assert.ok(dialog.container.classList.contains("trellis-splash-root"));
    assert.equal(dialog.container.querySelector(".geAdaptiveAsset"), null);
    assert.ok(dialog.container.querySelector(".trellis-splash-identity"));
    assert.ok(dialog.container.querySelector(".trellis-splash-brand-mark"));
    assert.equal(dialog.container.querySelector(".trellis-splash-title").textContent, "Trellis OS"); // CHANGE: Trellis OS branding.
    assert.equal(dialog.container.querySelector(".trellis-splash-tagline").textContent, "Plan Gardens. Grow Communities."); // CHANGE: shared loading and splash tagline.
	assert.ok(dialog.container.querySelector(".trellis-splash-tagline").compareDocumentPosition(dialog.container.querySelector(".trellis-saved-license-card")) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
	assert.match(dialog.container.textContent, /License/);
	assert.match(dialog.container.textContent, /Saved User/);
	assert.match(dialog.container.textContent, /Barneywilson@gmail\./);
	assert.ok(dialog.container.classList.contains("trellis-saved-state"));
	assert.equal(dialog.container.querySelector(".trellis-splash-state-intro"), null);
	assert.equal(dialog.container.querySelector(".trellis-saved-license-path").textContent, "Path: Personal / Noncommercial.");
	assert.equal(dialog.container.querySelector(".trellis-saved-license-signer").textContent, "Signed by Saved User using Barneywilson@gmail.");
    assert.equal(dialog.container.querySelector(".trellis-license-completed-agreement"), null);
    assert.equal(dialog.container.querySelector(".trellis-license-obligation-italic"), null);
    assert.match(dialog.container.querySelector(".trellis-license-obligation").textContent, /I, Saved User, agree that people should have access to tools that increase shared regenerative capacity/);
    assert.match(dialog.container.querySelector(".trellis-license-obligation").textContent, /Written approval is still required before commercial use of Trellis plugin files\./);
    const avatarControl = dialog.container.querySelector(".trellis-saved-license-card .trellis-avatar-control");
    assert.ok(avatarControl);
    assert.ok(avatarControl.classList.contains("trellis-license-icon"));
    assert.equal(avatarControl.getAttribute("aria-label"), "Add profile photo"); // CHANGE: the empty tile names its add-photo action.
    assert.equal(dialog.container.querySelector(".trellis-avatar-image"), null);
    assert.equal(dialog.container.querySelector(".trellis-avatar-remove").hidden, true);
    assert.equal(dialog.container.querySelector(".trellis-license-card .trellis-card-heading").textContent, "License");
    assert.equal(dialog.container.querySelector(".trellis-support-card .trellis-card-heading").textContent, "Support & contact");
    assert.equal(dialog.container.querySelectorAll(".trellis-contact-row").length, 3);
    assert.equal(dialog.container.querySelector(".trellis-contact-row-email .trellis-contact-row-text").textContent, "Benjaminyelon@gmail.com");
    assert.equal(dialog.container.querySelector(".trellis-contact-row-phone .trellis-contact-row-text").textContent, "+1 (236) 878 7411");
    assert.equal(dialog.container.querySelector(".trellis-contact-row-github .trellis-contact-row-text").textContent, "GitHub: Issues and feedback");
    assert.ok(dialog.container.querySelector(".trellis-contact-row-email .trellis-contact-icon-email"));
    assert.ok(dialog.container.querySelector(".trellis-contact-row-phone .trellis-contact-icon-phone"));
    assert.ok(dialog.container.querySelector(".trellis-contact-row-github .trellis-contact-icon-github"));
    const changeButton = dialog.container.querySelector(".trellis-saved-license-card > .geBtn");
    assert.ok(changeButton);
    assert.ok(dialog.container.querySelector(".trellis-saved-license-copy").compareDocumentPosition(changeButton) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.ok(supportButton.classList.contains("trellis-support-action"));
    assert.equal(supportButton.classList.contains("trellis-button-open"), false);
    assert.equal(supportButton.getAttribute("data-trellis-url"), "https://patreon.com/Benjamin980?utm_medium=unknown&utm_source=join_link&utm_campaign=creatorshare_creator&utm_content=copyLink");
    assert.ok(createButton.classList.contains("trellis-primary-action"));
    assert.ok(createButton.classList.contains("trellis-button-add"));
    assert.ok(openButton.classList.contains("trellis-secondary-action"));
    assert.ok(openButton.classList.contains("trellis-button-open"));
    assert.ok(createButton.compareDocumentPosition(openButton) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.ok(openButton.compareDocumentPosition(supportButton) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.ok(supportButton.querySelector("svg"));
    assert.ok(createButton.querySelector("svg"));
    assert.ok(openButton.querySelector("svg"));
    assert.equal(helpButton, undefined);
    assert.equal(dialog.container.querySelector(".trellis-splash-footer"), null);
    assert.equal(getHelpCalls(), 0);
    assert.doesNotMatch(dialog.container.textContent, /Settings|Language/);
});

test("Trellis splash renders a saved local avatar without changing license state", () => {
    const { dom, dialog } = loadSplashDialog({
        savedRecord: makeSavedRecord(),
        avatarRecord: makeAvatarRecord()
    });
    const avatarControl = dialog.container.querySelector(".trellis-avatar-control");
    const avatarImage = dialog.container.querySelector(".trellis-avatar-image");
    const removeButton = dialog.container.querySelector(".trellis-avatar-remove");

    assert.equal(dialog.isTrellisLicenseWizardComplete(), true);
    assert.equal(avatarControl.getAttribute("aria-label"), "Change avatar");
    assert.equal(avatarImage.getAttribute("src"), "data:image/png;base64,avatar");
    assert.equal(removeButton.hidden, false);

    findButton(dialog.container, "Change license").click();
    assert.equal(dom.window.localStorage.getItem(wizardStorageKey), null);
    assert.equal(JSON.parse(dom.window.localStorage.getItem(avatarStorageKey)).dataUrl, "data:image/png;base64,avatar");
});

test("Trellis splash ignores corrupt local avatar data", () => {
    const { dom, dialog } = loadSplashDialog({
        savedRecord: makeSavedRecord(),
        avatarRecord: { version: "1", dataUrl: "javascript:alert(1)", mimeType: "image/png" }
    });
    const avatarControl = dialog.container.querySelector(".trellis-avatar-control");
    const removeButton = dialog.container.querySelector(".trellis-avatar-remove");

    assert.equal(dom.window.localStorage.getItem(avatarStorageKey), JSON.stringify({ version: "1", dataUrl: "javascript:alert(1)", mimeType: "image/png" }));
    assert.equal(avatarControl.getAttribute("aria-label"), "Add profile photo"); // CHANGE: corrupt records retain the empty tile's add-photo action.
    assert.equal(dialog.container.querySelector(".trellis-avatar-image"), null);
    assert.equal(removeButton.hidden, true);
});

test("Trellis splash remove avatar control clears local avatar storage", () => {
    const { dom, dialog } = loadSplashDialog({
        savedRecord: makeSavedRecord(),
        avatarRecord: makeAvatarRecord()
    });
    const removeButton = dialog.container.querySelector(".trellis-avatar-remove");

    removeButton.click();

    assert.equal(dom.window.localStorage.getItem(avatarStorageKey), null);
    assert.equal(dialog.container.querySelector(".trellis-avatar-control").getAttribute("aria-label"), "Add profile photo"); // CHANGE: removal restores the add-photo action.
    assert.equal(dialog.container.querySelector(".trellis-avatar-image"), null);
    assert.equal(removeButton.hidden, true);
});

test("Trellis splash avatar click opens an image file picker", () => {
    const { dialog } = loadSplashDialog({ savedRecord: makeSavedRecord() });
    const avatarControl = dialog.container.querySelector(".trellis-avatar-control");
    let pickerClicks = 0;

    avatarControl.click();
    avatarControl.trellisAvatarInput.click = function () {
        pickerClicks++;
    };
    avatarControl.click();

    assert.equal(pickerClicks, 1);
    assert.equal(avatarControl.trellisAvatarInput.type, "file");
    assert.equal(avatarControl.trellisAvatarInput.accept, "image/png,image/jpeg,image/webp");
});

test("Trellis splash avatar upload previews without saving, then saves the compact crop", () => { // CHANGE
    const { dom, dialog, getAlerts } = loadSplashDialog({ savedRecord: makeSavedRecord() });
    dom.window.document.body.appendChild(dialog.container); // NEW: asynchronous work is bound to a live splash.
    const avatarControl = dialog.container.querySelector(".trellis-avatar-control");
    const originalCreateElement = dom.window.document.createElement.bind(dom.window.document);
    const drawCalls = [];

    dom.window.FileReader = class {
        readAsDataURL(file) {
            assert.equal(file.name, "photo.jpg");
            this.onload({ target: { result: "data:image/jpeg;base64,source" } });
        }
    };
    dom.window.Image = class {
        set src(value) {
            assert.equal(value, "data:image/jpeg;base64,source");
            this.naturalWidth = 400;
            this.naturalHeight = 200;
            this.onload();
        }
    };
    dom.window.document.createElement = function (tagName) {
        if (tagName === "canvas") {
            return {
                width: 0,
                height: 0,
                getContext(type) {
                    assert.equal(type, "2d");
                    return {
                        clearRect() {},
                        drawImage(...args) {
                            drawCalls.push(args);
                        }
                    };
                },
                toDataURL(type) {
                    assert.equal(type, "image/png");
                    assert.equal(this.width, 96);
                    assert.equal(this.height, 96);
                    return "data:image/png;base64,cropped";
                }
            };
        }
        return originalCreateElement(tagName);
    };

    avatarControl.click();
    Object.defineProperty(avatarControl.trellisAvatarInput, "files", {
        configurable: true,
        value: [{ name: "photo.jpg", type: "image/jpeg", size: 1234 }]
    });
    avatarControl.trellisAvatarInput.dispatchEvent(new dom.window.Event("change"));

    assert.equal(dom.window.localStorage.getItem(avatarStorageKey), null); // NEW: selecting a file only creates a draft.
    assert.ok(dialog.container.querySelector('.trellis-avatar-editor')); // NEW
    dialog.container.querySelector('[data-avatar-action=save]').click(); // NEW

    const saved = JSON.parse(dom.window.localStorage.getItem(avatarStorageKey));
    assert.equal(saved.version, "1");
    assert.equal(saved.mimeType, "image/png");
    assert.equal(saved.dataUrl, "data:image/png;base64,cropped");
    assert.deepEqual(drawCalls[0].slice(1), [100, 0, 200, 200, 0, 0, 96, 96]);
    assert.equal(dialog.container.querySelector(".trellis-avatar-image").getAttribute("src"), "data:image/png;base64,cropped");
    assert.equal(dialog.container.querySelector(".trellis-avatar-remove").hidden, false);
    assert.deepEqual(getAlerts(), []);
});

/** Exercise the real splash editor with deterministic decoded images and a recorded canvas export. */ // NEW
function avatarEditorHarness(options = {}) { // NEW
    const f = loadSplashDialog({ savedRecord: makeSavedRecord(), avatarRecord: makeAvatarRecord(), ...options }); // NEW
    const w = f.dom.window, document = w.document, canvases = [], images = []; // NEW
    document.body.appendChild(f.dialog.container); // NEW
    w.Image = class { // NEW
        set src(url) { // NEW
            this.url = url; // NEW
            this.naturalWidth = url.endsWith('bounded') ? 1024 : options.width || 400; // NEW
            this.naturalHeight = url.endsWith('bounded') ? 512 : options.height || 200; // NEW
            images.push(this); // NEW
            if (!options.delayed) this.onload(); // NEW
        } // NEW
    }; // NEW
    const create = document.createElement.bind(document); // NEW
    document.createElement = function(tag) { // NEW
        if (tag !== 'canvas') return create(tag); // NEW
        const calls = []; // NEW
        const canvas = { width: 0, height: 0, calls, // NEW
            getContext: () => ({ drawImage: (...args) => calls.push(args) }), // NEW
            toDataURL: () => 'data:image/png;base64,' + (canvas.width === 96 ? 'exported' : 'bounded') }; // NEW
        canvases.push(canvas); // NEW
        return canvas; // NEW
    }; // NEW
    const control = document.querySelector('.trellis-avatar-control'); // NEW
    control.getBoundingClientRect = () => ({ left: 0, top: 0, width: 58, height: 58 }); // NEW
    Object.defineProperty(control, 'clientWidth', { value: 58 }); // NEW
    Object.defineProperty(control, 'clientHeight', { value: 58 }); // NEW
    const click = selector => document.querySelector(selector).click(); // NEW
    /** Resize through a corner gesture so crop tests exercise the retained UI. */ // CHANGE
    const resizeTo = value => { // CHANGE
        const handle = document.querySelector('[data-avatar-corner=se]'); // CHANGE
        const distance = (value / control.trellisAvatarEdit.zoom - 1) * 58; // CHANGE
        for (const [type, x] of [['pointerdown', 0], ['pointermove', distance], ['pointerup', distance]]) { // CHANGE
            handle.dispatchEvent(new w.MouseEvent(type, { button: 0, clientX: x, clientY: 0, bubbles: true })); // CHANGE
        } // CHANGE
    }; // CHANGE
    return { ...f, w, document, control, click, resizeTo, canvases, images }; // CHANGE
} // NEW

for (const bundled of [false, true]) test('photo editors retain composition controls without change, zoom or reset in ' + (bundled ? 'bundle' : 'source'), () => { // CHANGE
    const f = avatarEditorHarness({ bundled }); // CHANGE
    try { // CHANGE
        const variants = [ // CHANGE
            { label: 'profile photo' }, // CHANGE
            { label: 'project image', aspectRatio: 16 / 9, shapes: [], defaultShape: 'square' }, // CHANGE
            { label: 'project thumbnail', shapes: ['circle', 'rounded', 'square', 'hexagon'] }, // CHANGE
            { label: 'project image', aspectRatio: 16 / 9, shapes: [], defaultShape: 'square', creation: true } // CHANGE
        ]; // CHANGE
        for (const options of variants) { // CHANGE
            const host = f.document.createElement('section'); // CHANGE
            const wrap = f.w.TrellisSplashEnhancements.createAvatarControl(f.document, { read: () => options.creation ? null : makeAvatarRecord() }, options); // CHANGE
            host.appendChild(wrap); f.document.body.appendChild(host); // CHANGE
            if (options.creation) { // CHANGE
                f.context.electron = { request(payload, done) { // CHANGE
                    if (payload.action === 'getPicturesFolder') done('Pictures'); // CHANGE
                    if (payload.action === 'showOpenDialog') done(['Pictures/photo.png']); // CHANGE
                    if (payload.action === 'readFile') done('source'); // CHANGE
                } }; // CHANGE
                wrap.querySelector('.trellis-avatar-control').click(); // CHANGE
            } else wrap.querySelector('.trellis-avatar-edit').click(); // CHANGE
            const panel = host.querySelector('.trellis-avatar-editor'); // CHANGE
            assert.ok(panel, options.label); // CHANGE
            assert.equal(panel.querySelector('.trellis-avatar-zoom,input[type=range],output,[data-avatar-action=change],[data-avatar-action=reset]'), null); // CHANGE
            assert.deepEqual(Array.from(panel.querySelectorAll('[data-avatar-action]'), button => button.textContent), ['Cancel', 'Save']); // CHANGE
            assert.equal(panel.querySelectorAll('[data-avatar-shape]').length, options.shapes?.length ?? 4); // CHANGE
            assert.ok(Array.from(wrap.querySelectorAll('[data-avatar-corner]')).every(handle => handle.getAttribute('aria-label') === 'Drag corner to resize photo')); // CHANGE
            panel.querySelector('[data-avatar-action=cancel]').click(); // CHANGE
            assert.equal(host.querySelector('.trellis-avatar-editor'), null); // CHANGE
            host.remove(); // CHANGE
        } // CHANGE
    } finally { f.w.close(); } // CHANGE
}); // CHANGE

for (const bundled of [false, true]) test('avatar edits preserve source, shape and crop through Save and reopen in ' + (bundled ? 'bundle' : 'source'), () => { // NEW
    const f = avatarEditorHarness({ bundled }); // NEW
    try { // NEW
        f.click('.trellis-avatar-edit'); // NEW
        assert.equal(f.control.querySelector('img').style.left, '-50%'); // NEW
        f.resizeTo(2); // CHANGE
        f.click('[data-avatar-shape=hexagon]'); // NEW
        f.control.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); // NEW
        const draft = f.control.trellisAvatarEdit, centerX = draft.centerX; // NEW
        assert.ok(centerX > 0.5); // NEW
        const before = f.w.localStorage.getItem(avatarStorageKey); // NEW
        f.dialog.container.click(); // NEW
        assert.equal(f.control.trellisAvatarEdit, draft, 'redecoration preserves an active draft'); // NEW
        assert.equal(f.w.localStorage.getItem(avatarStorageKey), before); // NEW
        f.click('[data-avatar-action=save]'); // NEW
        const saved = JSON.parse(f.w.localStorage.getItem(avatarStorageKey)); // NEW
        assert.equal(saved.editing.sourceDataUrl, 'data:image/png;base64,avatar'); // NEW
        assert.equal(saved.editing.zoom, 2); // NEW
        assert.equal(saved.editing.shape, 'hexagon'); // NEW
        assert.equal(saved.editing.centerX, centerX); // NEW
        assert.equal(saved.dataUrl, 'data:image/png;base64,exported'); // NEW
        assert.equal(f.control.dataset.shape, 'hexagon'); // NEW
        assert.equal(f.control.querySelector('img').style.left, ''); // NEW
        assert.equal(f.document.querySelector('.trellis-avatar-editor'), null); // NEW
        assert.equal(f.document.activeElement, f.document.querySelector('.trellis-avatar-edit')); // NEW
        const draw = f.canvases[0].calls[0]; // NEW
        assert.equal(draw[1], centerX * 400 - 50); // NEW
        assert.deepEqual(draw.slice(2), [50, 100, 100, 0, 0, 96, 96]); // NEW
        f.click('.trellis-avatar-edit'); // NEW
        assert.equal(f.control.trellisAvatarEdit.zoom, 2); // NEW
        assert.equal(f.control.trellisAvatarEdit.centerX, centerX); // NEW
        assert.equal(f.control.dataset.shape, 'hexagon'); // NEW
        for (const shape of ['circle', 'rounded', 'square', 'hexagon']) { // NEW
            f.click('[data-avatar-shape=' + shape + ']'); // NEW
            assert.equal(f.control.dataset.shape, shape); // NEW
            assert.equal(f.document.querySelector('[data-avatar-shape=' + shape + ']').getAttribute('aria-pressed'), 'true'); // NEW
        } // NEW
        f.resizeTo(1); // CHANGE: zooming back out uses the same corner interaction.
        assert.equal(f.control.trellisAvatarEdit.zoom, 1); // NEW
        assert.equal(f.control.dataset.shape, 'hexagon'); // NEW
        f.click('[data-avatar-action=cancel]'); // NEW
        assert.equal(f.w.localStorage.getItem(avatarStorageKey), JSON.stringify(saved)); // NEW
    } finally { f.w.close(); } // NEW
}); // NEW

test('avatar overflow follows every crop and source replacement without entering the saved thumbnail', () => { // NEW
    const f = avatarEditorHarness(); // NEW
    try { // NEW
        assert.equal(f.document.querySelector('.trellis-avatar-guide'), null); // NEW
        f.click('.trellis-avatar-edit'); // NEW
        const guide = f.document.querySelector('.trellis-avatar-guide'), image = guide.querySelector('img'); // NEW
        assert.equal(guide.getAttribute('aria-hidden'), 'true'); // NEW
        assert.ok(guide.hasAttribute('inert')); // NEW
        assert.equal(guide.querySelectorAll('button,input,a,[tabindex]').length, 0); // NEW
        for (const shape of ['circle', 'rounded', 'square', 'hexagon']) { // NEW
            f.click('[data-avatar-shape=' + shape + ']'); // NEW
            f.resizeTo(2.5); // CHANGE
            f.control.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); // NEW
            assert.equal(image.src, f.control.querySelector('img').src); // NEW
            assert.equal(image.style.cssText, f.control.querySelector('img').style.cssText); // NEW
            assert.equal(guide.hidden, false); // NEW
        } // NEW
        f.context.electron = { request(payload, done) { // NEW
            if (payload.action === 'getPicturesFolder') done('C:\\Pictures'); // NEW
            if (payload.action === 'showOpenDialog') done(['C:\\Pictures\\replacement.png']); // NEW
            if (payload.action === 'readFile') done('replacement'); // NEW
        } }; // NEW
        f.click('[data-avatar-action=cancel]'); // CHANGE: replacement starts after leaving the existing draft.
        assert.equal(guide.isConnected, false); // CHANGE
        f.control.click(); // CHANGE
        const replacementGuide = f.document.querySelector('.trellis-avatar-guide'), replacementImage = replacementGuide.querySelector('img'); // CHANGE
        assert.equal(f.document.querySelectorAll('.trellis-avatar-guide').length, 1); // NEW
        assert.equal(replacementImage.getAttribute('src'), 'data:image/png;base64,replacement'); // CHANGE
        assert.equal(replacementImage.style.cssText, f.control.querySelector('img').style.cssText); // CHANGE
        f.click('[data-avatar-action=save]'); // NEW
        assert.equal(replacementGuide.isConnected, false); // CHANGE
        assert.equal(f.document.querySelector('.trellis-avatar-guide'), null); // NEW
        const saved = JSON.parse(f.w.localStorage.getItem(avatarStorageKey)); // NEW
        assert.equal(saved.dataUrl, 'data:image/png;base64,exported'); // NEW
        assert.equal(saved.editing.sourceDataUrl, 'data:image/png;base64,replacement'); // NEW
        assert.equal(f.canvases.length, 1, 'the decorative guide creates no extra exported image'); // NEW
        assert.equal(f.canvases[0].width, 96); // NEW
        assert.deepEqual(Object.keys(saved.editing).sort(), ['centerX', 'centerY', 'shape', 'sourceDataUrl', 'zoom']); // NEW
    } finally { f.w.close(); } // NEW
}); // NEW

test('avatar overflow remains hidden before decoding and is removed on every editing exit', async () => { // NEW
    for (const exit of ['cancel', 'escape', 'navigate', 'identity']) { // NEW
        const f = avatarEditorHarness({ delayed: true }); // NEW
        try { // NEW
            f.click('.trellis-avatar-edit'); // NEW
            const guide = f.document.querySelector('.trellis-avatar-guide'); // NEW
            assert.equal(guide.hidden, true); // NEW
            assert.equal(f.control.classList.contains('trellis-avatar-ready'), false, 'loading does not advertise repositioning'); // NEW
            f.images[0].onload(); // NEW
            assert.equal(guide.hidden, false); // NEW
            if (exit === 'cancel') f.click('[data-avatar-action=cancel]'); // NEW
            if (exit === 'escape') f.control.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // NEW
            if (exit === 'navigate') { // NEW
                f.dialog.container.remove(); // NEW
                await Promise.resolve(); // NEW
            } // NEW
            if (exit === 'identity') { // NEW
                f.control.closest('.trellis-saved-license-card').dataset.avatarScope = 'other'; // NEW
                f.dialog.container.click(); // NEW
            } // NEW
            assert.equal(guide.parentNode, null, exit + ' removes the guide'); // NEW
            assert.equal(f.control.trellisAvatarEdit, null); // NEW
            f.images[0].onload(); // NEW
            assert.equal(guide.parentNode, null, 'a stale decode cannot resurrect the guide'); // NEW
        } finally { f.w.close(); } // NEW
    } // NEW
}); // NEW

test('avatar corner resizing and dragging fill portrait and landscape frames at every edge', () => { // NEW
    for (const dimensions of [{ width: 400, height: 200 }, { width: 200, height: 400 }]) { // NEW
        const f = avatarEditorHarness(dimensions); // NEW
        try { // NEW
            f.click('.trellis-avatar-edit'); // NEW
            const pointer = (target, name, x, y) => target.dispatchEvent(new f.w.MouseEvent(name, { button: 0, clientX: x, clientY: y, bubbles: true })); // NEW
            const handle = f.document.querySelector('[data-avatar-corner=se]'); // NEW
            pointer(handle, 'pointerdown', 58, 58); // NEW
            pointer(handle, 'pointermove', 116, 116); // NEW
            pointer(handle, 'pointerup', 116, 116); // NEW
            assert.equal(f.control.trellisAvatarEdit.zoom, 3); // NEW
            assert.equal(f.document.querySelector('.trellis-avatar-guide-image').style.cssText, f.control.querySelector('img').style.cssText); // NEW
            for (const direction of [-1, 1]) { // NEW
                pointer(f.control, 'pointerdown', 20, 20); // NEW
                pointer(f.control, 'pointermove', direction * 10000, direction * 10000); // NEW
                pointer(f.control, 'pointerup', direction * 10000, direction * 10000); // NEW
                const style = f.control.querySelector('img').style; // NEW
                assert.equal(f.document.querySelector('.trellis-avatar-guide-image').style.cssText, style.cssText); // NEW: the faint source follows pointer panning at either coverage limit.
                assert.ok(parseFloat(style.left) <= 0 && parseFloat(style.top) <= 0); // NEW
                assert.ok(parseFloat(style.left) + parseFloat(style.width) >= 99.999); // NEW
                assert.ok(parseFloat(style.top) + parseFloat(style.height) >= 99.999); // NEW
            } // NEW
            const oldZoom = f.control.trellisAvatarEdit.zoom; // NEW
            pointer(handle, 'pointermove', 200, 200); // NEW
            assert.equal(f.control.trellisAvatarEdit.zoom, oldZoom, 'pointer listeners are released on pointerup'); // NEW
            f.resizeTo(10); // CHANGE: corner resizing still clamps at the maximum zoom.
            assert.equal(f.control.trellisAvatarEdit.zoom, 4); // NEW
            f.resizeTo(0.1); // CHANGE: corner resizing still clamps at the minimum zoom.
            assert.equal(f.control.trellisAvatarEdit.zoom, 1); // NEW
        } finally { f.w.close(); } // NEW
    } // NEW
}); // NEW

test('avatar repositioning cues follow accepted gestures and every drag cleanup', async () => { // NEW
    for (const exit of ['pointerup', 'pointercancel', 'lostpointercapture', 'resize', 'save', 'cancel', 'escape', 'navigate', 'identity']) { // CHANGE
        const f = avatarEditorHarness(); // NEW
        try { // NEW
            f.click('.trellis-avatar-edit'); // NEW
            assert.equal(f.document.querySelector('.trellis-avatar-editor p').textContent, 'Drag photo to reposition · Drag corners to resize'); // NEW
            assert.equal(f.control.classList.contains('trellis-avatar-ready'), true); // NEW
            const pointer = (target, type, extra = {}) => target.dispatchEvent(Object.assign(new f.w.MouseEvent(type, { button: 0, bubbles: true }), { pointerId: 1, isPrimary: true, ...extra })); // NEW
            pointer(f.control, 'pointerdown', { isPrimary: false }); // NEW
            assert.equal(f.control.classList.contains('trellis-avatar-dragging'), false, 'secondary touches do not advertise an accepted drag'); // NEW
            const corner = f.document.querySelector('[data-avatar-corner=se]'); // NEW
            pointer(corner, 'pointerdown'); // NEW
            assert.equal(f.control.classList.contains('trellis-avatar-dragging'), false, 'resizing retains its directional cursor'); // NEW
            pointer(corner, 'pointerup'); // NEW
            pointer(f.control.querySelector('img'), 'pointerdown'); // NEW
            assert.equal(f.control.classList.contains('trellis-avatar-dragging'), true); // NEW
            pointer(f.control, 'pointerup', { pointerId: 2 }); // NEW
            assert.equal(f.control.classList.contains('trellis-avatar-dragging'), true, 'another pointer cannot clear the current gesture'); // NEW
            if (exit.startsWith('pointer') || exit === 'lostpointercapture') pointer(f.control, exit); // NEW
            if (exit === 'resize') f.resizeTo(2); // CHANGE
            if (exit === 'save' || exit === 'cancel') f.click('[data-avatar-action=' + exit + ']'); // NEW
            if (exit === 'escape') f.control.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // NEW
            if (exit === 'navigate') { f.dialog.container.remove(); await Promise.resolve(); } // NEW
            if (exit === 'identity') { f.control.closest('.trellis-saved-license-card').dataset.avatarScope = 'other'; f.dialog.container.click(); } // NEW
            assert.equal(f.control.classList.contains('trellis-avatar-dragging'), false, exit + ' clears repositioning feedback'); // NEW
            assert.equal(f.control.classList.contains('trellis-avatar-ready'), f.control.trellisAvatarEdit != null, exit + ' advertises only an editable draft'); // NEW
        } finally { f.w.close(); } // NEW
    } // NEW
}); // NEW

test('avatar Escape cancels before dialog shortcuts and ignores delayed image decoding', async () => { // NEW
    const f = avatarEditorHarness({ delayed: true }); // NEW
    try { // NEW
        const before = f.w.localStorage.getItem(avatarStorageKey); // NEW
        f.click('.trellis-avatar-edit'); // NEW
        const image = f.images[0]; // NEW
        let escaped = false; // NEW
        f.document.addEventListener('keydown', () => { escaped = true; }); // NEW
        f.control.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); // NEW
        image.onload(); // NEW
        assert.equal(escaped, false); // NEW
        assert.equal(f.control.trellisAvatarEdit, null); // NEW
        assert.equal(f.w.localStorage.getItem(avatarStorageKey), before); // NEW
        f.click('.trellis-avatar-edit'); // NEW
        const pending = f.images[1]; // NEW
        f.dialog.container.remove(); // NEW
        await Promise.resolve(); // NEW
        pending.onload(); // NEW
        assert.equal(f.control.trellisAvatarEdit, null); // NEW
        assert.equal(f.w.localStorage.getItem(avatarStorageKey), before); // NEW
    } finally { f.w.close(); } // NEW
}); // NEW

test('avatar native picker starts in Pictures, filters formats, and creates a bounded unsaved source', () => { // NEW
    const f = avatarEditorHarness({ width: 2000, height: 1000 }); // NEW
    try { // NEW
        const calls = [], before = f.w.localStorage.getItem(avatarStorageKey); // NEW
        f.context.electron = { request(payload, done) { // NEW
            calls.push(payload); // NEW
            if (payload.action === 'getPicturesFolder') done('C:\\Pictures'); // NEW
            else if (payload.action === 'showOpenDialog') done(['C:\\Pictures\\photo.webp']); // NEW
            else if (payload.action === 'readFile') done('original'); // NEW
        } }; // NEW
        f.control.click(); // NEW
        assert.deepEqual(calls.map(call => call.action), ['getPicturesFolder', 'showOpenDialog', 'readFile']); // NEW
        assert.equal(calls[1].defaultPath, 'C:\\Pictures'); // NEW
        assert.deepEqual(Array.from(calls[1].filters[0].extensions), ['png', 'jpg', 'jpeg', 'webp']); // NEW
        assert.equal(calls[2].encoding, 'base64'); // NEW
        assert.equal(f.w.localStorage.getItem(avatarStorageKey), before); // NEW
        assert.equal(f.control.trellisAvatarEdit.width, 1024); // NEW
        assert.equal(f.control.trellisAvatarEdit.height, 512); // NEW
        assert.equal(f.canvases[0].width, 1024); // NEW
        assert.equal(f.control.trellisAvatarEdit.sourceDataUrl, 'data:image/png;base64,bounded'); // NEW
        const count = calls.length; // NEW
        f.control.click(); // NEW
        assert.equal(calls.length, count, 'clicking during editing does not open a picker'); // NEW
        f.click('[data-avatar-action=save]'); // NEW
        assert.equal(JSON.parse(f.w.localStorage.getItem(avatarStorageKey)).editing.sourceDataUrl, 'data:image/png;base64,bounded'); // NEW
    } finally { f.w.close(); } // NEW
}); // NEW

test('avatar picker cancellation, failures and stale file reads preserve the saved image', () => { // NEW
    for (const extension of ['png', 'jpg', 'jpeg', 'webp']) { // NEW
        const f = avatarEditorHarness(); // NEW
        try { // NEW
            const before = f.w.localStorage.getItem(avatarStorageKey); // NEW
            let selected = [], readDone, failed; // NEW
            f.context.electron = { request(payload, done, error) { // NEW
                if (payload.action === 'getPicturesFolder') done('C:\\Pictures'); // NEW
                if (payload.action === 'showOpenDialog') done(selected); // NEW
                if (payload.action === 'readFile') { readDone = done; failed = error; } // NEW
            } }; // NEW
            f.control.click(); // NEW
            assert.equal(f.control.trellisAvatarEdit, undefined); // NEW
            selected = ['C:\\Pictures\\photo.' + extension]; // NEW
            f.control.click(); // NEW
            failed(); // NEW
            assert.match(f.document.querySelector('.trellis-avatar-error').textContent, /Could not open/); // NEW
            f.control.click(); // NEW
            f.click('.trellis-avatar-remove'); // NEW
            readDone('late'); // NEW
            assert.equal(f.control.trellisAvatarEdit, undefined); // NEW
            assert.equal(f.w.localStorage.getItem(avatarStorageKey), null); // NEW
            f.w.localStorage.setItem(avatarStorageKey, before); // NEW
        } finally { f.w.close(); } // NEW
    } // NEW
}); // NEW

test('avatar decode and storage errors leave a recoverable draft and the previous record', () => { // NEW
    const f = avatarEditorHarness({ delayed: true }); // NEW
    try { // NEW
        const before = f.w.localStorage.getItem(avatarStorageKey); // NEW
        f.click('.trellis-avatar-edit'); // NEW
        f.images[0].onerror(); // NEW
        assert.equal(f.control.classList.contains('trellis-avatar-ready'), false, 'failed decoding does not advertise repositioning'); // NEW
        assert.equal(f.document.querySelector('[data-avatar-action=save]').disabled, true); // NEW
        assert.equal(f.document.querySelector('[data-avatar-action=cancel]').disabled, false); // CHANGE: a failed decode can always be cancelled before choosing another file.
        assert.match(f.document.querySelector('.trellis-avatar-error').textContent, /Could not read/); // NEW
        f.click('[data-avatar-action=cancel]'); // CHANGE
        assert.equal(f.w.localStorage.getItem(avatarStorageKey), before); // CHANGE
        f.context.electron = { request(payload, done) { // CHANGE
            if (payload.action === 'getPicturesFolder') done('Pictures'); // CHANGE
            if (payload.action === 'showOpenDialog') done(['Pictures/retry.png']); // CHANGE
            if (payload.action === 'readFile') done('retry'); // CHANGE
        } }; // CHANGE
        f.control.click(); // CHANGE
        f.images[0].onload(); // CHANGE: the retired decode must not populate the replacement draft.
        assert.equal(f.control.trellisAvatarEdit.image, null); // CHANGE
        f.images[1].onload(); // CHANGE
        assert.equal(f.control.classList.contains('trellis-avatar-ready'), true); // NEW
        const storagePrototype = Object.getPrototypeOf(f.w.localStorage); // NEW
        const set = storagePrototype.setItem; // NEW
        storagePrototype.setItem = () => { throw new Error('Quota exceeded'); }; // NEW
        f.click('[data-avatar-action=save]'); // NEW
        assert.ok(f.control.trellisAvatarEdit); // NEW
        assert.match(f.document.querySelector('.trellis-avatar-error').textContent, /Could not save/); // NEW
        assert.equal(f.w.localStorage.getItem(avatarStorageKey), before); // NEW
        storagePrototype.setItem = set; // NEW
        f.click('[data-avatar-action=save]'); // NEW
        assert.equal(f.control.trellisAvatarEdit, null); // NEW
    } finally { f.w.close(); } // NEW
}); // NEW

test('avatar corrupt editing metadata falls back to its thumbnail and never changes another identity', () => { // NEW
    const f = avatarEditorHarness({ avatarRecord: makeAvatarRecord({ editing: { sourceDataUrl: 'javascript:bad', shape: 'triangle', zoom: 'bad' } }) }); // NEW
    try { // NEW
        const otherKey = avatarStorageKey + ':identity:other'; // NEW
        f.w.localStorage.setItem(otherKey, 'other-person'); // NEW
        f.click('.trellis-avatar-edit'); // NEW
        assert.equal(f.control.trellisAvatarEdit.sourceDataUrl, 'data:image/png;base64,avatar'); // NEW
        assert.equal(f.control.dataset.shape, 'rounded'); // NEW
        f.click('[data-avatar-action=save]'); // NEW
        assert.equal(f.w.localStorage.getItem(otherKey), 'other-person'); // NEW
        f.click('.trellis-avatar-edit'); // NEW
        const card = f.control.closest('.trellis-saved-license-card'); // NEW
        card.dataset.avatarScope = 'other'; // NEW
        f.dialog.container.click(); // NEW
        assert.equal(f.control.trellisAvatarEdit, null); // NEW
        assert.equal(card.querySelector('.trellis-avatar-control').trellisAvatarStorageKey, otherKey); // NEW
        assert.equal(f.w.localStorage.getItem(otherKey), 'other-person'); // NEW
    } finally { f.w.close(); } // NEW
}); // NEW

test('avatar editor renders and handles native pointer input in Chromium with source and bundled splash markup', { timeout: 90000 }, () => { // NEW
    const output = path.join(projectRoot, '.test-artifacts/avatar-editor'); // NEW
    fs.mkdirSync(output, { recursive: true }); // NEW
    for (const bundled of [false, true]) { // NEW
        const f = loadSplashDialog({ bundled, savedRecord: makeSavedRecord() }); // NEW
        try { // NEW
            const document = f.dom.window.document, outer = document.createElement('div'), backdrop = document.createElement('div'); // NEW
            outer.className = 'geDialog'; outer.style.cssText = 'transform:translate(-50%,-50%);margin:0'; // NEW
            backdrop.className = 'geBackground'; document.body.className = 'geEditor'; // NEW
            outer.append(f.dialog.container); document.body.append(backdrop, outer); // NEW
            f.context.window.TrellisSplashEnhancements.decorateOuterDialog(f.editorUi, f.dialog, { container: outer, bg: backdrop }); // NEW
            const base = document.createElement('base'); base.href = pathToFileURL(path.join(projectRoot, 'drawio/src/main/webapp/')).href; document.head.prepend(base); // NEW
            for (const css of [splashCssPath, path.join(projectRoot, 'drawio/src/main/webapp/styles/grapheditor.css')]) { // NEW
                const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = pathToFileURL(css).href; document.head.append(link); // NEW
            } // NEW
            fs.writeFileSync(path.join(output, (bundled ? 'bundle' : 'source') + '.html'), f.dom.serialize()); // NEW
        } finally { f.dom.window.close(); } // NEW
    } // NEW
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; // NEW
    const result = spawnSync(require('electron'), [path.join(__dirname, 'helpers/splash-avatar-electron.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 85000 }); // NEW
    assert.equal(result.error, undefined, result.stderr || result.stdout); // NEW
    assert.equal(result.status, 0, result.stderr || result.stdout); // NEW
    assert.match(result.stdout, /SPLASH_AVATAR_OK/); // NEW
}); // NEW

test("Trellis splash centers in the full viewport and applies a validated background", () => { // CHANGE
    const { dom, dialog, context, editorUi } = loadSplashDialog({ savedRecord: makeSavedRecord() });
    const outerContainer = dom.window.document.createElement("div");
    const backdrop = dom.window.document.createElement("div");
    const closeButton = dom.window.document.createElement("div");
    const requests = [];

    closeButton.className = "geButton";
    outerContainer.appendChild(closeButton);
	editorUi.diagramContainer = {
		getBoundingClientRect() { return { left: 0, top: 98, width: 1536, height: 718 }; }
	};
    setViewport(dom, 1536, 900); // NEW: the card includes the space outside the diagram.
    context.electron = {
        request(payload, callback) {
            requests.push(payload);
            callback("garden view.webp");
        }
    };
    dom.window.Image = class {
        set src(value) {
            this.loadedSource = value;
            this.onload();
        }
    };

    context.window.TrellisSplashEnhancements.decorateOuterDialog(
        editorUi, dialog, { container: outerContainer, bg: backdrop });
	const backgroundLayer = backdrop.querySelector(".trellis-splash-bg-image");
	backgroundLayer.onload();

    assert.ok(outerContainer.classList.contains("trellis-splash-dialog"));
    assert.ok(backdrop.classList.contains("trellis-splash-backdrop"));
    assert.ok(backdrop.classList.contains("trellis-splash-has-image"));
	assert.equal(outerContainer.style.getPropertyValue("--trellis-workspace-top"), "0px"); // CHANGE
	assert.equal(outerContainer.style.getPropertyValue("--trellis-workspace-center-x"), "768px");
	assert.equal(outerContainer.style.getPropertyValue("--trellis-workspace-center-y"), "450px"); // CHANGE
	assert.equal(outerContainer.style.getPropertyValue("--trellis-splash-dialog-width"), "760px");
	assert.equal(outerContainer.style.getPropertyValue("--trellis-splash-dialog-height"), "756px"); // CHANGE
    assert.equal(outerContainer.classList.contains("trellis-splash-compact"), false);
    assert.equal(requests[0].action, "getTrellisSplashBackground");
    assert.match(backdrop.style.getPropertyValue("--trellis-splash-image"), /garden%20view\.webp/);
    assert.match(backgroundLayer.getAttribute("src"), /garden%20view\.webp/);
    assert.equal(outerContainer.contains(closeButton), false); // CHANGE: completed licensing removes the splash exit control.
});

test('Trellis splash falls back to window dimensions when document dimensions are unavailable', () => { // NEW
    const { dom, dialog, context, editorUi } = loadSplashDialog({ savedRecord: makeSavedRecord() }); // NEW
    try { // NEW
        setViewport(dom, 0, 0); dom.window.innerWidth = 1200; dom.window.innerHeight = 800; // NEW
        editorUi.diagramContainer = { getBoundingClientRect() { throw new Error('Diagram bounds are not a viewport fallback'); } }; // NEW
        const container = dom.window.document.createElement('div'), bg = dom.window.document.createElement('div'); // NEW
        context.window.TrellisSplashEnhancements.decorateOuterDialog(editorUi, dialog, { container, bg }); // NEW
        assert.equal(container.style.getPropertyValue('--trellis-workspace-width'), '1200px'); // NEW
        assert.equal(container.style.getPropertyValue('--trellis-workspace-height'), '800px'); // NEW
        assert.equal(container.style.getPropertyValue('--trellis-workspace-center-x'), '600px'); // NEW
        assert.equal(container.style.getPropertyValue('--trellis-workspace-center-y'), '400px'); // NEW
        assert.equal(container.style.getPropertyValue('--trellis-splash-dialog-height'), '672px'); // NEW
    } finally { dom.window.close(); } // NEW
}); // NEW

test("Trellis splash eats percentage margins before compact mode and removes its resize listener", () => {
	const { dom, dialog, context, editorUi } = loadSplashDialog({ savedRecord: makeSavedRecord() });
	const outerContainer = dom.window.document.createElement("div");
	const backdrop = dom.window.document.createElement("div");
	let bounds = { left: 0, top: 98, width: 1536, height: 718 };
	let boundsReads = 0;
	let closeCalls = 0;
	editorUi.diagramContainer = {
		getBoundingClientRect() { throw new Error('Splash layout must not read diagram bounds'); } // CHANGE
	};
    Object.defineProperties(dom.window.document.documentElement, { // NEW
        clientWidth: { get() { boundsReads++; return bounds.width; } }, // NEW
        clientHeight: { get() { return bounds.height; } } // NEW
    }); // NEW
	const outerDialog = {
		container: outerContainer,
		bg: backdrop,
		close() { closeCalls++; }
	};

	context.window.TrellisSplashEnhancements.decorateOuterDialog(editorUi, dialog, outerDialog);
	assert.equal(outerContainer.classList.contains("trellis-splash-compact"), false);
	assert.equal(outerContainer.style.getPropertyValue("--trellis-splash-dialog-width"), "760px");
	assert.equal(outerContainer.style.getPropertyValue("--trellis-splash-dialog-height"), "603.12px");

	bounds = { left: 0, top: 98, width: 1536, height: 1000 };
	dom.window.dispatchEvent(new dom.window.Event("resize"));
	assert.equal(outerContainer.classList.contains("trellis-splash-compact"), false);
	assert.equal(outerContainer.style.getPropertyValue("--trellis-splash-dialog-width"), "760px");
	assert.equal(outerContainer.style.getPropertyValue("--trellis-splash-dialog-height"), "760px");

	bounds = { left: 0, top: 98, width: 1536, height: 688 };
	dom.window.dispatchEvent(new dom.window.Event("resize"));
	assert.equal(outerContainer.classList.contains("trellis-splash-compact"), false);
	assert.equal(outerContainer.style.getPropertyValue("--trellis-splash-dialog-width"), "760px");
	assert.equal(outerContainer.style.getPropertyValue("--trellis-splash-dialog-height"), "600px");

	bounds = { left: 10, top: 110, width: 900, height: 700 };
	dom.window.dispatchEvent(new dom.window.Event("resize"));
	assert.equal(outerContainer.classList.contains("trellis-splash-compact"), false);
	assert.equal(outerContainer.style.getPropertyValue("--trellis-workspace-left"), "0px"); // CHANGE
	assert.equal(outerContainer.style.getPropertyValue("--trellis-workspace-top"), "0px"); // NEW
	assert.equal(outerContainer.style.getPropertyValue("--trellis-workspace-height"), "700px");
	assert.equal(outerContainer.style.getPropertyValue("--trellis-splash-dialog-width"), "760px");
	assert.equal(outerContainer.style.getPropertyValue("--trellis-splash-dialog-height"), "600px");

	bounds = { left: 10, top: 110, width: 820, height: 700 };
	dom.window.dispatchEvent(new dom.window.Event("resize"));
	assert.equal(outerContainer.classList.contains("trellis-splash-compact"), true);
	assert.equal(outerContainer.style.getPropertyValue("--trellis-splash-dialog-width"), "820px");
	assert.equal(outerContainer.style.getPropertyValue("--trellis-splash-dialog-height"), "700px");

	outerDialog.close();
	const readsAfterClose = boundsReads;
	bounds = { left: 0, top: 98, width: 600, height: 500 };
	dom.window.dispatchEvent(new dom.window.Event("resize"));
	assert.equal(boundsReads, readsAfterClose);
	assert.equal(closeCalls, 1);
});

test("Trellis splash hides top chrome only while the splash dialog remains active", () => {
	const { dom, dialog, context, editorUi } = loadSplashDialog({ savedRecord: makeSavedRecord() });
	const splashCss = fs.readFileSync(splashCssPath, "utf8");
	const editorRoot = dom.window.document.createElement("div");
	const menubarContainer = dom.window.document.createElement("div");
	const toolbarContainer = dom.window.document.createElement("div");
	const sidebarContainer = dom.window.document.createElement("div");
	const outerContainer = dom.window.document.createElement("div");
	const backdrop = dom.window.document.createElement("div");
	let bounds = { left: 0, top: 98, width: 1536, height: 718 };
	let boundsReads = 0;
	let closeShouldFail = true;
	let closeCalls = 0;

	editorRoot.className = "geEditor";
	menubarContainer.className = "geMenubarContainer";
	toolbarContainer.className = "geToolbarContainer";
	sidebarContainer.className = "geSidebarContainer";
	editorRoot.appendChild(menubarContainer);
	editorRoot.appendChild(toolbarContainer);
	editorRoot.appendChild(sidebarContainer);
	editorUi.container = editorRoot;
	editorUi.diagramContainer = {
		getBoundingClientRect() { throw new Error('Splash layout must not read diagram bounds'); } // CHANGE
	};
    Object.defineProperties(dom.window.document.documentElement, { // NEW
        clientWidth: { get() { boundsReads++; return bounds.width; } }, // NEW
        clientHeight: { get() { return bounds.height; } } // NEW
    }); // NEW
	const outerDialog = {
		container: outerContainer,
		bg: backdrop,
		close() {
			closeCalls++;
			return closeShouldFail ? false : undefined;
		}
	};

	assert.match(splashCss, /\.geEditor\.trellis-splash-active > \.geMenubarContainer,\s*\.geEditor\.trellis-splash-active > \.geToolbarContainer[\s\S]*display: none !important/);
	assert.doesNotMatch(splashCss, /\.geEditor\.trellis-splash-active > \.geSidebarContainer/);

	context.window.TrellisSplashEnhancements.decorateOuterDialog(editorUi, dialog, outerDialog);
	assert.equal(editorRoot.classList.contains("trellis-splash-active"), true);
	assert.equal(outerDialog.close(), false);
	assert.equal(editorRoot.classList.contains("trellis-splash-active"), true);
	bounds = { left: 0, top: 98, width: 600, height: 500 };
	dom.window.dispatchEvent(new dom.window.Event("resize"));
	assert.ok(boundsReads > 1);

	closeShouldFail = false;
	outerDialog.close();
	const readsAfterClose = boundsReads;
	bounds = { left: 0, top: 98, width: 500, height: 400 };
	dom.window.dispatchEvent(new dom.window.Event("resize"));
	assert.equal(editorRoot.classList.contains("trellis-splash-active"), false);
	assert.equal(boundsReads, readsAfterClose);
	assert.equal(closeCalls, 2);
});

test("Trellis splash rejects unsafe background filenames and keeps the gradient fallback", () => {
    const { dom, dialog, context, editorUi } = loadSplashDialog();
    const outerContainer = dom.window.document.createElement("div");
    const backdrop = dom.window.document.createElement("div");
    const closeButton = dom.window.document.createElement("div");
    closeButton.className = "geButton";
    outerContainer.appendChild(closeButton);
    context.electron = { request(payload, callback) { callback("../outside.png"); } };

    context.window.TrellisSplashEnhancements.decorateOuterDialog(
        editorUi, dialog, { container: outerContainer, bg: backdrop });

    assert.equal(backdrop.style.getPropertyValue("--trellis-splash-image"), "");
    assert.equal(backdrop.classList.contains("trellis-splash-has-image"), false);
    assert.equal(closeButton.getAttribute("aria-label"), "Exit Trellis OS"); // CHANGE: Trellis OS branding.
});

test("Change license restores the original exit control until licensing completes again", () => { // NEW
    const { dom, dialog, context, editorUi } = loadSplashDialog({ savedRecord: makeSavedRecord() }); // NEW
    const container = dom.window.document.createElement('div'), bg = dom.window.document.createElement('div'), close = dom.window.document.createElement('div'); // NEW
    close.className = 'geButton'; container.append(close); const outer = { container, bg }; let complete = true; // NEW
    dialog.isTrellisLicenseWizardComplete = () => complete; // NEW
    context.window.TrellisSplashEnhancements.decorateOuterDialog(editorUi, dialog, outer); assert.equal(container.contains(close), false); // NEW
    complete = false; dialog.container.dispatchEvent(new dom.window.Event('click')); // NEW
    assert.equal(container.contains(close), true); assert.equal(close.getAttribute('aria-label'), 'Exit Trellis OS'); // NEW
    complete = true; dialog.container.dispatchEvent(new dom.window.Event('click')); assert.equal(container.contains(close), false); dom.window.close(); // NEW
}); // NEW
test("Trellis splash tries the packaged default before Electron selection", () => {
	const { dom, dialog, context, editorUi } = loadSplashDialog();
	const outerContainer = dom.window.document.createElement("div");
	const backdrop = dom.window.document.createElement("div");
	const requestedSources = [];
	context.electron = { request(payload, callback) { callback(null); } };
	dom.window.Image = class {
		set src(value) {
			requestedSources.push(value);
			this.onload();
		}
	};

	context.window.TrellisSplashEnhancements.decorateOuterDialog(
		editorUi, dialog, { container: outerContainer, bg: backdrop });
	const backgroundLayer = backdrop.querySelector(".trellis-splash-bg-image");
	backgroundLayer.onload();

	assert.deepEqual(requestedSources, ["images/trellis-splash/trellis-garden-sunrise.png"]);
	assert.ok(backdrop.classList.contains("trellis-splash-has-image"));
	assert.match(backdrop.style.getPropertyValue("--trellis-splash-image"), /trellis-garden-sunrise\.png/);
	assert.match(backgroundLayer.getAttribute("src"), /trellis-garden-sunrise\.png/);
});

test("Trellis splash reveals a loaded background on the next animation frame", () => {
	const { dom, dialog, context, editorUi } = loadSplashDialog();
	const outerContainer = dom.window.document.createElement("div");
	const backdrop = dom.window.document.createElement("div");
	const animationFrames = [];
	context.electron = { request(payload, callback) { callback(null); } };
	dom.window.requestAnimationFrame = function(callback) {
		animationFrames.push(callback);
		return animationFrames.length;
	};
	dom.window.Image = class {
		set src(_value) {
			this.onload();
		}
	};

	context.window.TrellisSplashEnhancements.decorateOuterDialog(
		editorUi, dialog, { container: outerContainer, bg: backdrop });
	const backgroundLayer = backdrop.querySelector(".trellis-splash-bg-image");

	assert.match(backdrop.style.getPropertyValue("--trellis-splash-image"), /trellis-garden-sunrise\.png/);
	assert.equal(backdrop.classList.contains("trellis-splash-has-image"), false);
	assert.match(backgroundLayer.getAttribute("src"), /trellis-garden-sunrise\.png/);
	backgroundLayer.onload();
	assert.equal(backdrop.classList.contains("trellis-splash-has-image"), false);
	animationFrames[0]();
	assert.equal(backdrop.classList.contains("trellis-splash-has-image"), true);
});

test("Trellis splash skips duplicate pending Electron background selection", () => {
	const { dom, dialog, context, editorUi } = loadSplashDialog();
	const outerContainer = dom.window.document.createElement("div");
	const backdrop = dom.window.document.createElement("div");
	const images = [];
	const requestedSources = [];
	context.electron = { request(payload, callback) { callback("trellis-garden-sunrise.png"); } };
	dom.window.Image = class {
		set src(value) {
			requestedSources.push(value);
			images.push(this);
		}
	};

	context.window.TrellisSplashEnhancements.decorateOuterDialog(
		editorUi, dialog, { container: outerContainer, bg: backdrop });

	assert.deepEqual(requestedSources, ["images/trellis-splash/trellis-garden-sunrise.png"]);
	assert.equal(backdrop.style.getPropertyValue("--trellis-splash-image"), "");
	images[0].onload();
	const backgroundLayer = backdrop.querySelector(".trellis-splash-bg-image");
	backgroundLayer.onload();
	assert.ok(backdrop.classList.contains("trellis-splash-has-image"));
	assert.match(backdrop.style.getPropertyValue("--trellis-splash-image"), /trellis-garden-sunrise\.png/);
	assert.match(backgroundLayer.getAttribute("src"), /trellis-garden-sunrise\.png/);
});

test("Trellis splash handles image load failures without setting the background", () => {
	const { dom, dialog, context, editorUi } = loadSplashDialog();
	const outerContainer = dom.window.document.createElement("div");
	const backdrop = dom.window.document.createElement("div");
	dom.window.Image = class {
		set src(_value) {
			this.onerror({ type: "error" });
		}
	};

	context.window.TrellisSplashEnhancements.decorateOuterDialog(
		editorUi, dialog, { container: outerContainer, bg: backdrop });

	assert.equal(backdrop.style.getPropertyValue("--trellis-splash-image"), "");
	assert.equal(backdrop.classList.contains("trellis-splash-has-image"), false);
	assert.equal(backdrop.querySelector(".trellis-splash-bg-image").hasAttribute("src"), false);
});

/** Use the production image lifecycle with controlled selection, decoding and deadline callbacks. */ // NEW
function startupVisualFixture(t) { // NEW
    const f = loadSplashDialog(); t.after(() => f.dom.window.close()); const images = []; let choose, selectionFailure; // NEW
    f.dom.window.Image = class { set src(url) { this.url = url; images.push(this); } }; // NEW
    f.context.electron = { request(_payload, done, failed) { choose = done; selectionFailure = failed; } }; // NEW
    const outer = { container: f.dom.window.document.createElement('section'), bg: f.dom.window.document.createElement('div') }; // NEW
    f.context.window.TrellisSplashEnhancements.decorateOuterDialog(f.editorUi, f.dialog, outer, { waitForVisuals: true }); // NEW
    return { ...f, outer, images, choose, selectionFailure, deadline: f.timers.find(timer => timer.delay === 3000) }; // NEW
} // NEW
test('startup visual readiness waits for the selected background decode and freezes that selection', async t => { // NEW
    const f = startupVisualFixture(t); let decoded, ready = false; f.outer.trellisSplashVisualReady.then(() => { ready = true; }); // NEW
    f.choose('garden view.webp'); const layer = f.outer.bg.querySelector('.trellis-splash-bg-image'); layer.decode = () => new Promise(resolve => { decoded = resolve; }); // NEW
    f.images[0].onload(); layer.onload(); await Promise.resolve(); assert.equal(ready, false); assert.equal(f.outer.bg.classList.contains('trellis-splash-has-image'), false); // NEW
    decoded(); await f.outer.trellisSplashVisualReady; assert.equal(ready, true); assert.equal(f.deadline.cleared, true); assert.match(layer.src, /garden%20view\.webp/); // NEW
    assert.equal(f.outer.bg.classList.contains('trellis-splash-has-image'), true); assert.equal(f.outer.container.classList.contains('trellis-splash-no-brand-image'), false); // NEW
    f.choose('other.png'); f.outer.trellisSplashCleanup(); assert.match(layer.src, /garden%20view\.webp/); assert.equal(layer.onload, null); assert.equal(f.images[0].onload, null); // NEW
}); // NEW
test('failed startup images resolve with text branding and the fallback background', async t => { // NEW
    const f = startupVisualFixture(t); f.choose('missing.png'); f.images[0].onerror(); f.outer.bg.querySelector('img').onerror(); await f.outer.trellisSplashVisualReady; // NEW
    assert.equal(f.deadline.cleared, true); assert.equal(f.outer.container.classList.contains('trellis-splash-no-brand-image'), true); assert.equal(f.outer.bg.classList.contains('trellis-splash-has-image'), false); // NEW
    assert.equal(f.outer.bg.querySelector('img').hasAttribute('src'), false); assert.equal(f.outer.bg.style.getPropertyValue('--trellis-splash-image'), ''); // NEW
}); // NEW
test('startup selection timeout ignores late IPC and logo callbacks', async t => { // NEW
    const f = startupVisualFixture(t), lateLogo = f.images[0].onload; f.deadline.callback(); await f.outer.trellisSplashVisualReady; // NEW
    assert.equal(f.outer.container.classList.contains('trellis-splash-no-brand-image'), true); f.choose('late.png'); lateLogo(); // NEW
    assert.equal(f.outer.bg.querySelector('img'), null); assert.equal(f.images[0].onload, null); assert.equal(f.deadline.cleared, true); // NEW
}); // NEW
for (const exit of ['deadline', 'cleanup']) test('startup ' + exit + ' cancels pending decoding without a later background swap', async t => { // NEW
    const f = startupVisualFixture(t); let decoded; f.choose('delayed.png'); f.images[0].onload(); const layer = f.outer.bg.querySelector('img'); // NEW
    layer.decode = () => new Promise(resolve => { decoded = resolve; }); layer.onload(); // NEW
    if (exit === 'deadline') f.deadline.callback(); else f.outer.trellisSplashCleanup(); await f.outer.trellisSplashVisualReady; // NEW
    decoded(); await Promise.resolve(); assert.equal(layer.hasAttribute('src'), false); assert.equal(layer.onload, null); assert.equal(f.deadline.cleared, true); // NEW
    assert.equal(f.outer.bg.classList.contains('trellis-splash-has-image'), false); assert.equal(f.outer.container.classList.contains('trellis-splash-no-brand-image'), false); // NEW
}); // NEW
test('startup selection failure and unsafe filenames use the bundled default', async t => { // NEW
    for (const failure of [false, true]) { // NEW
        const f = startupVisualFixture(t); if (failure) f.selectionFailure(new Error('Unavailable')); else f.choose('../unsafe.png'); // NEW
        const layer = f.outer.bg.querySelector('img'); assert.match(layer.src, /trellis-garden-sunrise\.png/); f.images[0].onload(); layer.onload(); await f.outer.trellisSplashVisualReady; // NEW
        assert.equal(f.outer.bg.classList.contains('trellis-splash-has-image'), true); // NEW
    } // NEW
}); // NEW
test("Trellis splash assets and bootstrap wire the same enhancement into packaged runtime", () => {
    const enhancementSource = fs.readFileSync(enhancementPath, "utf8");
    const splashCss = fs.readFileSync(splashCssPath, "utf8");
    const bootstrapSource = fs.readFileSync(bootstrapPath, "utf8");
    const indexSource = fs.readFileSync(indexPath, "utf8");
    const electronSource = fs.readFileSync(electronPath, "utf8");
    const enhancementIndex = indexSource.indexOf('src="js/trellis-splash.js"');
    const bootstrapIndex = indexSource.indexOf('src="js/bootstrap.js"');

	assert.match(enhancementSource, /Plan Gardens\. Grow Communities\./); // CHANGE: shared loading and splash tagline.
	assert.match(enhancementSource, /getTrellisSplashBackground/);
	assert.match(enhancementSource, /trellis-splash-active/);
	assert.match(enhancementSource, /trellis\.splash\.avatar\.v1/);
	assert.match(enhancementSource, /image\/png,image\/jpeg,image\/webp/);
	assert.match(enhancementSource, /drawImage\(draft.image, crop.x, crop.y, crop.size, crop.height/); // CHANGE: preview and export share the same source-space crop.
	assert.match(splashCss, /trellis-splash-dialog\.trellis-splash-compact/);
	assert.match(splashCss, /\.trellis-avatar-control/);
	assert.match(splashCss, /\.trellis-avatar-remove/);
	assert.match(splashCss, /\.trellis-avatar-image[\s\S]*object-fit: cover/);
	assert.match(splashCss, /grid-template-columns: 76px minmax\(0, 1fr\)/);
	assert.match(splashCss, /grid-template-columns: 68px minmax\(0, 1fr\)/);
	assert.match(splashCss, /\.trellis-card-heading[\s\S]*color: #0d3f2d/);
	assert.match(splashCss, /\.trellis-contact-row[\s\S]*grid-template-columns: 24px minmax\(0, 1fr\)/);
	assert.match(splashCss, /\.trellis-contact-icon-github[\s\S]*fill: #106139/);
	assert.match(splashCss, /\.trellis-splash-actions button:last-child[\s\S]*margin-bottom: 0 !important/);
	assert.match(splashCss, /trellis-splash-backdrop::before/);
	assert.doesNotMatch(splashCss, /trellis-splash-backdrop::after/);
	assert.doesNotMatch(splashCss, /background-image: var\(--trellis-splash-image\)/);
	assert.match(splashCss, /trellis-splash-has-image \.trellis-splash-bg-image[\s\S]*opacity: 1/);
	assert.doesNotMatch(splashCss, /trellis-splash-has-image::before[\s\S]*opacity: 0/);
	assert.match(splashCss, /\.geEditor\.trellis-splash-active > \.geMenubarContainer/);
	assert.match(splashCss, /\.geEditor\.trellis-splash-active > \.geToolbarContainer/);
	assert.match(splashCss, /\.trellis-splash-bg-image/);
	assert.match(splashCss, /object-fit: cover/);
	assert.match(splashCss, /\.trellis-splash-identity[\s\S]*display: flex/);
	assert.match(splashCss, /\.trellis-splash-brand-mark[\s\S]*trellis-splash-icon\.png/);
	assert.match(splashCss, /\.trellis-license-obligation-italic[\s\S]*font-style: italic/);
	assert.match(enhancementSource, /email: \['M4 6h16v12H4z'/);
	assert.match(enhancementSource, /github: \['M12 2a10 10/);
	assert.match(splashCss, /width: var\(--trellis-workspace-width, 100%\)/);
	assert.match(enhancementSource, /trellis-splash-bg-image/);
	assert.doesNotMatch(splashCss, /max-height: 820px/);
	assert.match(splashCss, /top: var\(--trellis-workspace-top/);
	assert.match(splashCss, /height: var\(--trellis-splash-dialog-height, 690px\) !important/);
	assert.match(splashCss, /trellis-license-status::after/);
    assert.match(splashCss, /#fbf8ed/);
    assert.match(indexSource, /styles\/trellis-splash\.css/);
    assert.ok(enhancementIndex >= 0 && enhancementIndex < bootstrapIndex);
    assert.match(bootstrapSource, /TrellisSplashEnhancements\.install\(\)/);
    assert.match(electronSource, /case 'getTrellisSplashBackground':/);
});
