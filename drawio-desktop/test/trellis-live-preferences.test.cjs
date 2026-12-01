/** Exercise the real preference coordinator and inherited persistence boundary. */ // NEW
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { JSDOM } = require('jsdom'); // NEW
const directory = path.join(__dirname, '../drawio/src/main/webapp/js'); // NEW
const source = fs.readFileSync(path.join(directory, 'trellis-personal-preferences.js'), 'utf8'); // NEW
const settings = fs.readFileSync(path.join(directory, 'diagramly/Settings.js'), 'utf8'); // NEW
const tick = () => new Promise(resolve => setTimeout(resolve, 20)); // NEW
async function fixture(t) { // NEW
  const dom = new JSDOM('<!doctype html><head></head><body><footer></footer><input id="unfinished" value="Draft"></body>', { url: 'https://trellis.test', runScripts: 'outside-only' }), w = dom.window; t.after(() => w.close()); // NEW
  let session = { identityId: 'alice', generation: 1 }, status; const calls = [], jobs = [], listeners = {}; // NEW
  w.urlParams = {}; w.trellisIdentity = { getSession: async () => session, onStatus: receive => { status = receive; } }; // NEW
  w.mxLoadSettings = false; w.isLocalStorage = true; w.Editor = { settingsKey: '.drawio-config', configVersion: 1, defaultCustomLibraries: [] }; w.Sidebar = function() {}; w.Sidebar.prototype.defaultEntries = 'general'; w.mxGraph = function() {}; w.mxGraph.prototype.pageFormat = {width: 827,height:1169}; w.mxGraphView = function() {}; w.mxGraphView.prototype.defaultGridColor = '#ddd'; w.mxGraphView.prototype.defaultDarkGridColor = '#555'; w.mxConstants = {POINTS:0}; // CHANGE: match the real inherited empty-library default.
  w.eval(source); w.eval(settings); await w.TrellisPreferences.bootstrap(); w.mxSettings.init(); // NEW
  const graph = { view: {}, container: {scrollLeft:13,scrollTop:27}, isEditing: () => graph.editing, addListener: (name, listener) => { listeners[name] = listener; }, connectionHandler: {setCreateTarget: value => calls.push(['target',value])} }; // NEW
  const file = {autosaveDelay:1500, autosaveThread:{inFlight:true}}, ui = {editor:{graph,addListener:(name, fn)=>{listeners[name]=fn;},setStatus:()=>{}},sidebar:{palettes:{},showPalette:()=>{},showEntries:()=>{}}, footerContainer:w.document.querySelector('footer'), menus:{},getCurrentFile:()=>file,refresh:()=>calls.push(['refresh']),setDarkMode:value=>calls.push(['dark',value]),setCompactMode:value=>{ui.compactMode=value;calls.push(['compact',value]);w.mxSettings.save();ui.refresh();},setPagesVisible:value=>{calls.push(['pages',value]);w.mxSettings.save();},setSidebarTitles:()=>{},setTabContainerVisible:()=>{},setHighContrast:()=>{},doSetSketchMode:value=>calls.push(['sketch',value]),loadLibraries:(ids,done,options)=>jobs.push({ids,done,options}),removeLibrarySidebar:id=>{delete ui.sidebar.palettes[id];}}; // NEW
  const prefs = w.TrellisPreferences; // NEW
  return {w,ui,graph,file,prefs,calls,jobs,listeners, async apply(values={}){prefs.editorSave(values);const result=prefs.applyEditorPreferences(ui);await tick();return result;}, async owner(id,generation=1){session={identityId:id,generation};status({session});await tick();}, raw:()=>prefs.global().bucket('editor',[],{global:true})}; // NEW
} // NEW
function complete(job, failure = false) { // NEW
  if (!failure && job.options.isCurrent()) { job.options.apply(() => {}); for (const id of job.ids) job.options.loaded(id); } job.done(failure ? job.ids : []); // NEW
} // NEW
test('policy covers inherited defaults, preserves inactive and unknown choices, and normalizes widths', async t => { // NEW
  const h=await fixture(t); h.raw().patch({ui:'sketch',language:'fr',futureUnknown:'preserved',formatWidth:'333'}); // NEW
  for(const field of Object.keys(h.w.mxSettings.getDefaults())) assert.ok(field in h.prefs.editorPolicy,field); // NEW
  await h.apply(); assert.equal(h.ui.formatWidth,333); assert.equal(h.prefs.editorRead().language,'');assert.equal(h.prefs.editorRead().ui,'');assert.equal(h.prefs.editorRead().futureUnknown,undefined); // NEW
  h.w.mxSettings.settings.formatWidth=335;h.w.mxSettings.save();assert.equal(h.raw().read('ui'),'sketch');assert.equal(h.raw().read('language'),'fr');assert.equal(h.raw().read('futureUnknown'),'preserved'); // NEW
  h.w.urlParams.ui='minimal';assert.equal(h.prefs.editorRead().ui,'minimal'); // NEW
}); // NEW
test('legacy editor and operating-system appearance cannot override the personal workspace choice', async t => { // NEW
  const h = await fixture(t); h.w.matchMedia = () => ({ matches: true }); // NEW
  await h.apply({ darkMode: true }); assert.deepEqual(h.calls.filter(call => call[0] === 'dark').at(-1), ['dark', false]); // NEW
  h.prefs.global().bucket('appearance', [], { global: true }).patch({ night: true }); // NEW
  await h.apply({ darkMode: 'auto' }); assert.deepEqual(h.calls.filter(call => call[0] === 'dark').at(-1), ['dark', true]); // NEW
  h.w.Trellis = { ui: { dialogTheme: { getNightMode: () => false } } }; // NEW
  await h.apply({ darkMode: false }); assert.deepEqual(h.calls.filter(call => call[0] === 'dark').at(-1), ['dark', false]); // NEW
}); // NEW

test('restoration coalesces layout without preference writes and leaves forms and viewport intact', async t => { // NEW
  const h=await fixture(t); await h.apply();for(const job of h.jobs)complete(job);await tick();h.calls.length=0; // NEW
  h.w.document.querySelector('input').focus(); h.prefs.editorSave({compactMode:true,formatWidth:444,pagesVisible:false});const before=[...Object.entries(h.w.localStorage)];h.prefs.applyEditorPreferences(h.ui);h.prefs.applyEditorPreferences(h.ui);await tick(); // NEW
  assert.equal(h.ui.formatWidth,444);assert.equal(h.calls.filter(([name])=>name==='refresh').length,1);assert.deepEqual([...Object.entries(h.w.localStorage)],before);assert.equal(h.w.document.activeElement.id,'unfinished');assert.equal(h.w.document.activeElement.value,'Draft');assert.equal(h.graph.container.scrollLeft,13);assert.equal(h.graph.container.scrollTop,27); // NEW
}); // NEW
test('active editing defers only disruptive adapters; future defaults never enter the graph model', async t => { // NEW
  const h=await fixture(t); await h.apply();const previous=h.ui.formatWidth;h.graph.editing=true;const flight=h.file.autosaveThread; // NEW
  await h.apply({formatWidth:480,pageFormat:{width:999,height:888},autosaveDelay:2500}); assert.equal(h.ui.formatWidth,previous);assert.equal(h.file.autosaveDelay,2500);assert.equal(h.file.autosaveThread,flight);assert.ok(h.prefs.editorPreferenceStatus(h.ui).pending.includes('formatWidth'));assert.equal(h.graph.pageFormat,undefined); // NEW
  h.graph.editing=false;h.w.dispatchEvent(new h.w.Event('keyup'));await tick();assert.equal(h.ui.formatWidth,480); // NEW
}); // NEW
test('same-owner profile notifications do not reset presentation; actual identity changes use defaults', async t => { // NEW
  const h=await fixture(t); await h.apply({formatWidth:490});h.calls.length=0;h.w.dispatchEvent(new h.w.Event('trellisUsersSessionChanged'));await tick();assert.equal(h.ui.formatWidth,490);assert.equal(h.calls.length,0); // NEW
  await h.owner('bob');assert.equal(h.ui.formatWidth,Number(h.w.mxSettings.defaultFormatWidth));await h.owner('alice');assert.equal(h.ui.formatWidth,490); // NEW
}); // NEW
test('optional resources are independent, stale callbacks cannot apply, and Retry skips successful fields', async t => { // NEW
  const h=await fixture(t);await h.apply({customLibraries:['Lsample'],formatWidth:440});const first=h.jobs.at(-1);complete(first,true);await tick();assert.ok(h.prefs.editorPreferenceStatus(h.ui).failed.includes('customLibraries'));assert.equal(h.prefs.editorRead().customLibraries[0],'Lsample'); // NEW
  h.calls.length=0;h.prefs.applyEditorPreferences(h.ui,null,{retry:true});const retry=h.jobs.at(-1);assert.notEqual(first,retry);assert.equal(h.calls.length,0);complete(retry);await tick();assert.ok(!h.prefs.editorPreferenceStatus(h.ui).failed.includes('customLibraries')); // NEW
  await h.apply({customLibraries:['Lobsolete']});const obsolete=h.jobs.at(-1);await h.owner('bob');assert.equal(obsolete.options.isCurrent(),false);let applied=false;await assert.rejects(Promise.resolve(obsolete.options.apply(()=>{applied=true;})),/Obsolete/);obsolete.done([]);assert.equal(applied,false);assert.ok(!h.prefs.editorPreferenceStatus(h.ui).applied.includes('customLibraries')); // NEW
}); // NEW
test('failed synchronous setters retain working values and target Retry; reset uses current defaults', async t => { // NEW
  const h=await fixture(t);await h.apply({compactMode:true,formatWidth:430});const inherited=h.ui.setCompactMode;h.ui.setCompactMode=value=>{h.ui.compactMode=value;if(!value)throw Error('layout unavailable');inherited(value);}; // NEW
  await h.apply({compactMode:false,formatWidth:450});assert.equal(h.ui.compactMode,true);assert.equal(h.ui.formatWidth,450);assert.ok(h.prefs.editorPreferenceStatus(h.ui).failed.includes('compactMode'));h.ui.setCompactMode=inherited;h.prefs.applyEditorPreferences(h.ui,null,{retry:true});assert.equal(h.ui.compactMode,false); // NEW
  h.prefs.resetCurrent();h.prefs.applyEditorPreferences(h.ui);assert.equal(h.ui.formatWidth,Number(h.w.mxSettings.defaultFormatWidth)); // NEW
}); // NEW
test('optional default-read failures cannot hold authenticated startup', async t => { // NEW
  const h=await fixture(t);h.w.mxSettings.getDefaults=()=>{throw Error('optional failure');};const result=await h.prefs.prepareSession(h.ui,{identityId:'alice',generation:1});assert.equal(result.state,'ready');assert.ok(result.preferences.failed.includes('preferences')); // NEW
}); // NEW
test('a late font callback cannot install another identity\'s font or suppress ordinary saves', async t => { // NEW
  const h=await fixture(t);h.w.Graph={createFontElement:()=>h.w.document.createElement('link')};await h.apply({customFonts:[{name:'Sample',url:'https://fonts.example.test/sample.css'}]});const node=h.w.document.head.querySelector('link'),late=node.onload;assert.ok(node);assert.equal(h.prefs.isApplyingEditorPreferences(),false); // NEW
  h.w.mxSettings.settings.formatWidth=370;h.w.mxSettings.save();assert.equal(h.raw().read('formatWidth'),370);await h.owner('bob');late();await tick();assert.equal(node.isConnected,false);assert.equal(h.ui.menus.customFonts?.some(font=>font.name==='Sample'),false); // NEW
}); // NEW

test('external personal storage changes reconcile without rewriting saved values', async t => { // NEW
  const h=await fixture(t);await h.apply({formatWidth:345});const key=h.raw().key('formatWidth');h.w.localStorage.setItem(key,'456');h.w.dispatchEvent(new h.w.StorageEvent('storage',{key}));await tick();assert.equal(h.ui.formatWidth,456);assert.equal(h.w.localStorage.getItem(key),'456'); // NEW
}); // NEW
test('new-owner failures clear the previous presentation and apply safe defaults', async t => { // NEW
  const h=await fixture(t);await h.apply({compactMode:true});const inherited=h.ui.setCompactMode;h.ui.setCompactMode=value=>{if(value)throw Error('unavailable');inherited(value);};await h.owner('bob');await h.apply({compactMode:true});assert.equal(h.ui.compactMode,false);assert.ok(h.prefs.editorPreferenceStatus(h.ui).failed.includes('compactMode')); // NEW
}); // NEW
test('managed-project autosave rules and in-flight writes remain owned by their file', async t => { // NEW
  const h=await fixture(t);h.file.__trellisDisableDrafts=true;h.ui.editor.autosave=true;const flight=h.file.autosaveThread;await h.apply({autosave:false,autosaveDelay:7000});assert.equal(h.ui.editor.autosave,true);assert.equal(h.file.autosaveDelay,1500);assert.equal(h.file.autosaveThread,flight); // NEW
}); // NEW
test('incremental library completion preserves configured order and does not persist operator choices', async t => { // NEW
  const h=await fixture(t), container=h.w.document.createElement('div');h.w.urlParams.clibs='Loperator';h.ui.loadLibraries=(ids,done,options)=>{for(const id of [...ids].reverse()){const node=h.w.document.createElement('div');node.dataset.id=id;container.append(node);h.ui.sidebar.palettes[id]=[node];options.loaded(id);}done([]);};await h.apply({customLibraries:['Lfirst','Lsecond']});assert.deepEqual([...container.children].map(node=>node.dataset.id),['Lfirst','Lsecond','Loperator']);assert.equal(h.raw().read('customLibraries').includes('Loperator'),false); // NEW
}); // NEW
test('failed fonts retry independently without replacing successfully loaded personal fonts', async t => { // NEW
  const h=await fixture(t);let created=0;h.w.Graph={createFontElement:()=>{created++;return h.w.document.createElement('link');}};await h.apply({customFonts:[{name:'Working',url:'https://fonts.example.test/one.css'},{name:'Missing',url:'https://fonts.example.test/two.css'}]});const [working,missing]=h.w.document.head.querySelectorAll('link');working.onload();missing.onerror();await tick();assert.equal(working.isConnected,true);assert.equal(h.ui.menus.customFonts.length,1);h.prefs.applyEditorPreferences(h.ui,null,{retry:true});const replacement=[...h.w.document.head.querySelectorAll('link')].find(node=>node!==working);assert.equal(created,3);replacement.onload();await tick();assert.equal(h.ui.menus.customFonts.length,2);assert.equal(working.isConnected,true); // NEW
}); // NEW

test('resource completion waits for active editing, and cancellation fences its delayed commit', async t => { // NEW
  const h=await fixture(t);await h.apply({customLibraries:['Lsample']});let committed=false;h.graph.editing=true;const job=h.jobs.at(-1), waiting=job.options.apply(()=>{committed=true;});await tick();assert.equal(committed,false);h.graph.editing=false;await waiting;assert.equal(committed,true);job.done([]); // NEW
  await h.apply({customLibraries:['Lnext']});h.graph.editing=true;const stale=h.jobs.at(-1).options.apply(()=>{throw Error('stale commit ran');});const rejected=assert.rejects(stale,/Obsolete/);await h.owner('bob');await rejected; // NEW
}); // NEW
test('late layout frames cannot move a replacement identity or interrupt new canvas input', async t => { // NEW
  const h=await fixture(t), frames=new Map();let frame=0;h.w.requestAnimationFrame=fn=>{frames.set(++frame,fn);return frame;};h.w.cancelAnimationFrame=id=>frames.delete(id);h.ui.diagramContainer=h.w.document.createElement('div');h.graph.view={scale:1,translate:{x:0,y:0},scaleAndTranslate(scale,x,y){this.scale=scale;this.translate={x,y};}};h.ui.refresh=()=>{h.graph.view.translate={x:80,y:90};};await h.apply({formatWidth:450});const old=[...frames.values()];await h.owner('bob');h.graph.view.translate={x:111,y:222};for(const callback of old)callback();assert.deepEqual(h.graph.view.translate,{x:111,y:222}); // NEW
  frames.clear();await h.apply({formatWidth:480});const pending=[...frames.values()];h.ui.diagramContainer.dispatchEvent(new h.w.Event('pointerdown'));h.graph.view.translate={x:123,y:234};for(const callback of pending)callback();assert.deepEqual(h.graph.view.translate,{x:123,y:234}); // NEW
}); // NEW
test('conflicting stored shell and language values remain inactive across actual owners', async t => { // NEW
  const h=await fixture(t);h.raw().patch({language:'fr',ui:'sketch'});await h.apply();await h.owner('bob');h.raw().patch({language:'de',ui:'simple'});await h.apply();assert.equal(h.prefs.editorRead().language,'');assert.equal(h.prefs.editorRead().ui,'');h.w.mxSettings.save();assert.equal(h.raw().read('ui'),'simple');await h.owner('alice');assert.equal(h.raw().read('language'),'fr');assert.equal(h.raw().read('ui'),'sketch');assert.equal(h.prefs.editorRead().ui,''); // NEW
}); // NEW

test('a new owner receives safe presentation defaults when the optional defaults provider fails', async t => { // NEW
  const h=await fixture(t);await h.apply({formatWidth:480,compactMode:true});h.w.mxSettings.getDefaults=()=>{throw Error('unavailable');};await h.owner('bob');assert.equal(h.ui.formatWidth,240);assert.equal(h.ui.compactMode,false);assert.ok(h.prefs.editorPreferenceStatus(h.ui).failed.includes('preferences')); // NEW
}); // NEW

test('reset publishes a preference change without impersonating an identity transition', async t => { // NEW
  const h=await fixture(t);await h.apply({formatWidth:480});const reasons=[];h.prefs.install(h.ui).subscribe(reason=>reasons.push(reason));h.graph.editing=true;h.prefs.resetCurrent();h.prefs.applyEditorPreferences(h.ui);assert.equal(reasons.at(-1).reset,true);assert.notEqual(reasons.at(-1).identity,true);assert.equal(h.graph.editing,true);assert.equal(h.ui.formatWidth,480);h.graph.editing=false;h.w.dispatchEvent(new h.w.Event('keyup'));await tick();assert.equal(h.ui.formatWidth,Number(h.w.mxSettings.defaultFormatWidth)); // NEW
}); // NEW

test('a stalled native preference read cannot hold startup and a late previous-owner reply is ignored', async t => { // NEW
  const h=await fixture(t);let resolve;h.w.urlParams.enableSpellCheck='0';h.w.trellisIdentity.devicePreferences=()=>new Promise(done=>{resolve=done;});const result=await h.prefs.prepareSession(h.ui,{identityId:'alice',generation:1});assert.equal(result.state,'ready');await tick();await h.owner('bob');resolve({spellcheck:true});await tick();assert.equal(h.w.urlParams.enableSpellCheck,'0'); // NEW
}); // NEW
test('failed native preferences expose Retry without holding startup', async t => { // NEW
  const h=await fixture(t);let fail=true;h.w.trellisIdentity.devicePreferences=async()=>{if(fail)throw Error('unavailable');return {spellcheck:true};};await h.prefs.prepareSession(h.ui,{identityId:'alice',generation:1});await tick();assert.ok(h.prefs.editorPreferenceStatus(h.ui).failed.includes('devicePreferences'));fail=false;h.prefs.applyEditorPreferences(h.ui,null,{retry:true});await tick();assert.equal(h.w.urlParams.enableSpellCheck,'1');assert.ok(!h.prefs.editorPreferenceStatus(h.ui).failed.includes('devicePreferences')); // NEW
}); // NEW

test('a batched layout failure restores the working width and preserves independent successful defaults', async t => { // NEW
  const h=await fixture(t);await h.apply({formatWidth:430});h.ui.refresh=()=>{throw Error('layout failed');};await h.apply({formatWidth:460,resizeImages:false});assert.equal(h.ui.formatWidth,430);assert.equal(h.w.mxSettings.settings.resizeImages,false);assert.ok(h.prefs.editorPreferenceStatus(h.ui).failed.includes('formatWidth'));h.ui.refresh=()=>{};h.prefs.applyEditorPreferences(h.ui,null,{retry:true});assert.equal(h.ui.formatWidth,460); // NEW
}); // NEW
test('an optional library I/O deadline does not expire a fetched resource waiting for active input', async t => { // NEW
  const h=await fixture(t);await h.apply();for(const job of h.jobs)complete(job);await tick();const timers=[],setTimeout=h.w.setTimeout;h.w.setTimeout=(fn,ms)=>{if(ms===10000){timers.push(fn);return 1;}return setTimeout(fn,ms);};await h.apply({customLibraries:['Lsample']});const job=h.jobs.at(-1);job.options.fetched('Lsample');h.graph.editing=true;let committed=false;const result=job.options.apply(()=>{committed=true;});for(const expire of timers)expire();assert.ok(!h.prefs.editorPreferenceStatus(h.ui).failed.includes('customLibraries'));h.graph.editing=false;await result;assert.equal(committed,true);job.done([]); // NEW
}); // NEW

test('healthy preferences and profile notifications never mount a warning under native status CSS', async t => { // CHANGE
  const h = await fixture(t), document = h.w.document, css = fs.readFileSync(path.join(directory, '../styles/grapheditor.css'), 'utf8'); // CHANGE
  h.ui.menubarContainer = document.createElement('div'); document.body.append(h.ui.menubarContainer); h.ui.statusContainer = document.createElement('a'); h.ui.statusContainer.className = 'geStatus'; h.ui.menubarContainer.append(h.ui.statusContainer); // CHANGE
  const rule = css.indexOf('.geStatus>* {'), style = document.createElement('style'); style.textContent = css.slice(rule, css.indexOf('}', rule) + 1); document.head.append(style); // CHANGE
  h.ui.loadLibraries = (_ids, done) => done([]); await h.apply(); h.w.dispatchEvent(new h.w.CustomEvent('trellisUsersSessionChanged')); await tick(); h.prefs.applyEditorPreferences(h.ui, null, { retry: true }); // CHANGE
  assert.equal(h.prefs.editorPreferenceStatus(h.ui).failed.length, 0); assert.equal(document.querySelector('[data-personal-preference-warning]'), null); // CHANGE
}); // CHANGE

test('genuine warnings survive native saved status, repair attachment, and clear after successful Retry', async t => { // CHANGE
  const h = await fixture(t), document = h.w.document; h.ui.loadLibraries = (_ids, done) => done([]); // CHANGE
  h.ui.menubarContainer = document.createElement('div'); h.ui.statusContainer = document.createElement('a'); h.ui.menubarContainer.append(h.ui.statusContainer); document.body.append(h.ui.menubarContainer); // CHANGE
  const inherited = h.ui.setCompactMode; h.ui.setCompactMode = () => { throw Error('Injected setter failure'); }; await h.apply({ compactMode: true }); // CHANGE
  const notice = document.querySelector('[data-personal-preference-warning]'); assert.equal(notice.parentNode, h.ui.menubarContainer); assert.ok(notice.textContent.includes('Compact layout')); // CHANGE
  const native = fs.readFileSync(path.join(directory, 'grapheditor/EditorUi.js'), 'utf8'), start = native.indexOf('EditorUi.prototype.setStatusText = function(value)'), end = native.indexOf('\n};', start) + 3; // CHANGE
  assert.ok(start >= 0 && end > start); h.w.EditorUi = function() {}; h.w.Graph = { sanitizeHtml: value => value }; h.w.eval(native.slice(start, end)); h.w.EditorUi.prototype.setStatusText.call(h.ui, '<div>All changes saved</div>'); // CHANGE
  assert.equal(notice.isConnected, true); assert.ok(h.prefs.editorPreferenceStatus(h.ui).failed.includes('compactMode')); assert.equal(h.ui.statusContainer.textContent, 'All changes saved'); // CHANGE
  notice.remove(); h.prefs.applyEditorPreferences(h.ui); assert.equal(notice.isConnected, true); assert.equal(document.querySelectorAll('[data-personal-preference-warning]').length, 1); // CHANGE
  h.ui.setCompactMode = inherited; [...notice.querySelectorAll('button')].find(button => button.textContent === 'Retry preferences').click(); await tick(); // CHANGE
  assert.equal(h.prefs.editorPreferenceStatus(h.ui).failed.length, 0); assert.equal(document.querySelector('[data-personal-preference-warning]'), null); assert.equal(h.ui.statusContainer.textContent, 'All changes saved'); // CHANGE
}); // CHANGE

test('a late-mounted header renders an unchanged existing failure', async t => { // CHANGE
  const h = await fixture(t); delete h.ui.footerContainer; h.ui.loadLibraries = (_ids, done) => done([]); await h.apply({ compactMode: 'invalid' }); // CHANGE
  assert.equal(h.w.document.querySelector('[data-personal-preference-warning]'), null); h.ui.menubarContainer = h.w.document.createElement('div'); h.w.document.body.append(h.ui.menubarContainer); h.prefs.applyEditorPreferences(h.ui); // CHANGE
  const notice = h.w.document.querySelector('[data-personal-preference-warning]'); assert.ok(notice.textContent.includes('Compact layout')); assert.ok([...notice.querySelectorAll('button')].some(button => button.textContent === 'Retry preferences')); // CHANGE
}); // CHANGE

test('Retry preserves invalid choices and valid corrections to applied fallbacks clear obsolete failures', async t => { // CHANGE
  const h = await fixture(t); h.ui.loadLibraries = (_ids, done) => done([]); await h.apply({ compactMode: 'invalid', customFonts: 'invalid' }); // CHANGE
  assert.ok(h.prefs.editorPreferenceStatus(h.ui).issues.every(issue => issue.kind === 'invalid' && issue.discardable)); assert.ok(h.prefs.editorPreferenceStatus(h.ui).failed.includes('customFonts')); // CHANGE
  h.prefs.applyEditorPreferences(h.ui, null, { retry: true }); await tick(); assert.equal(h.raw().read('compactMode'), 'invalid'); assert.equal(h.raw().read('customFonts'), 'invalid'); // CHANGE
  h.raw().patch({ compactMode: false, customFonts: [] }); await tick(); assert.equal(h.prefs.editorPreferenceStatus(h.ui).failed.length, 0); assert.equal(h.ui.compactMode, false); // CHANGE
}); // CHANGE

test('shared Discard controls remove every invalid override and retain valid preferences and missing resources', async t => { // CHANGE
  const h = await fixture(t), panel = h.w.document.createElement('div'); h.w.document.body.append(panel); const unsubscribe = h.prefs.mountEditorPreferenceStatus(h.ui, panel); t.after(unsubscribe); // CHANGE
  h.ui.loadLibraries = (ids, done) => done(ids.includes('LMissing') ? ['LMissing'] : []); await h.apply({ compactMode: 'invalid', customFonts: 'invalid', formatWidth: 410, customLibraries: ['LMissing'] }); // CHANGE
  const notice = h.w.document.querySelector('[data-personal-preference-warning]'); assert.equal(panel.querySelector('ul').textContent, notice.querySelector('ul').textContent); // CHANGE
  [...panel.querySelectorAll('button')].find(button => button.textContent === 'Discard invalid preferences').click(); await tick(); // CHANGE
  assert.equal(h.raw().has('compactMode'), false); assert.equal(h.raw().has('customFonts'), false); assert.equal(h.w.localStorage.getItem(h.raw().key('compactMode')), null); assert.equal(h.ui.compactMode, false); // CHANGE
  assert.equal(h.ui.formatWidth, 410); assert.equal(h.raw().read('customLibraries')[0], 'LMissing'); assert.deepEqual(Array.from(h.prefs.editorPreferenceStatus(h.ui).failed), ['customLibraries']); // CHANGE
  assert.equal(panel.querySelector('ul').textContent, notice.querySelector('ul').textContent); assert.ok([...panel.querySelectorAll('button')].find(button => button.textContent === 'Discard invalid preferences').hidden); // CHANGE
}); // CHANGE

test('partial discard retains failed deletions and retries only remaining invalid overrides', async t => { // CHANGE
  const h = await fixture(t); h.ui.loadLibraries = (_ids, done) => done([]); await h.apply({ compactMode: 'invalid', draftSaveDelay: 'invalid', formatWidth: 420 }); // CHANGE
  const owner = h.prefs.global().context(), remove = h.w.Storage.prototype.removeItem; h.w.Storage.prototype.removeItem = function(key) { if (key === h.raw().key('compactMode')) throw Error('Injected storage failure'); return remove.call(this, key); }; // CHANGE
  const partial = h.prefs.discardInvalidEditorPreferences(h.ui, owner); assert.deepEqual(Array.from(partial.failed), ['compactMode']); assert.deepEqual(Array.from(partial.discarded), ['draftSaveDelay']); // CHANGE
  assert.equal(h.raw().read('compactMode'), 'invalid'); assert.equal(h.raw().has('draftSaveDelay'), false); assert.equal(h.ui.formatWidth, 420); // CHANGE
  h.w.Storage.prototype.removeItem = remove; const retried = h.prefs.discardInvalidEditorPreferences(h.ui, owner); assert.deepEqual(Array.from(retried.discarded), ['compactMode']); assert.equal(retried.failed.length, 0); assert.equal(h.prefs.editorPreferenceStatus(h.ui).failed.length, 0); // CHANGE
}); // CHANGE

test('discard revalidates values and ownership and cannot run through an obsolete or destroyed editor', async t => { // CHANGE
  const h = await fixture(t); h.ui.loadLibraries = (_ids, done) => done([]); await h.apply({ compactMode: 'invalid' }); const owner = h.prefs.global().context(); // CHANGE
  h.raw().patch({ compactMode: true }); assert.equal(h.prefs.discardInvalidEditorPreferences(h.ui, owner).discarded.length, 0); assert.equal(h.raw().read('compactMode'), true); // CHANGE
  await h.owner('bob'); await h.apply({ compactMode: 'invalid' }); assert.throws(() => h.prefs.discardInvalidEditorPreferences(h.ui, owner), /active user changed/); assert.equal(h.raw().read('compactMode'), 'invalid'); // CHANGE
  const currentOwner = h.prefs.global().context(); h.listeners.destroy(); assert.throws(() => h.prefs.discardInvalidEditorPreferences(h.ui, currentOwner), /editor has closed/); assert.equal(h.raw().read('compactMode'), 'invalid'); // CHANGE
}); // CHANGE

test('invalid operator configuration and URL libraries cannot discard valid personal overrides', async t => { // CHANGE
  const h = await fixture(t); h.ui.loadLibraries = (_ids, done) => done([]); h.w.Editor.config = { enableAnimations: 'invalid' }; h.w.urlParams.clibs = '%ZZ'; await h.apply({ enableAnimations: true, customLibraries: ['LWorking'] }); // CHANGE
  const issues = h.prefs.editorPreferenceStatus(h.ui).issues; assert.ok(issues.length >= 2); assert.ok(issues.every(issue => !issue.discardable)); // CHANGE
  const result = h.prefs.discardInvalidEditorPreferences(h.ui, h.prefs.global().context()); assert.equal(result.discarded.length, 0); assert.equal(h.raw().read('enableAnimations'), true); assert.equal(h.raw().read('customLibraries')[0], 'LWorking'); // CHANGE
}); // CHANGE

test('discard defers disruptive defaults until unfinished editing ends', async t => { // CHANGE
  const h = await fixture(t); h.ui.loadLibraries = (_ids, done) => done([]); await h.apply({ compactMode: 'invalid' }); h.graph.editing = true; // CHANGE
  h.prefs.discardInvalidEditorPreferences(h.ui, h.prefs.global().context()); assert.equal(h.graph.editing, true); assert.equal(h.raw().has('compactMode'), false); assert.ok(h.prefs.editorPreferenceStatus(h.ui).pending.includes('compactMode')); // CHANGE
  h.graph.editing = false; h.w.dispatchEvent(new h.w.Event('keyup')); await tick(); assert.equal(h.ui.compactMode, false); assert.equal(h.prefs.editorPreferenceStatus(h.ui).failed.length, 0); // CHANGE
}); // CHANGE
