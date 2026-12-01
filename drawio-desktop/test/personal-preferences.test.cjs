/** Preference ownership and year browsing run against shipped controllers and mxGraph. */ // NEW
const test = require('node:test'), // NEW
  assert = require('node:assert/strict'), // NEW
  fs = require('node:fs'), // NEW
  path = require('node:path'), // NEW
  { // NEW
    JSDOM // NEW
  } = require('jsdom'); // NEW
const source = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/trellis-personal-preferences.js'), 'utf8'); // NEW
const tick = () => new Promise(resolve => setTimeout(resolve, 15)); // NEW
function fixture(t) { // NEW
  // NEW
  const dom = new JSDOM('<!doctype html>', { // NEW
      url: 'https://trellis.test', // NEW
      runScripts: 'outside-only' // NEW
    }), // NEW
    w = dom.window; // NEW
  t.after(() => w.close()); // NEW
  let session = { // NEW
      identityId: 'alice' // NEW
    }, // NEW
    receive; // NEW
  w.trellisIdentity = { // NEW
    getSession: async () => session, // NEW
    onStatus(fn) { // NEW
      receive = fn; // NEW
    } // NEW
  }; // NEW
  w.eval(source); // NEW
  const root = {}, // NEW
    ui = { // NEW
      editor: { // NEW
        graph: { // NEW
          getModel: () => ({ // NEW
            getRoot: () => root // NEW
          }), // NEW
          getDefaultParent: () => null // NEW
        } // NEW
      }, // NEW
      currentPage: { // NEW
        getId: () => 'page' // NEW
      } // NEW
    }; // NEW
  w.Trellis = { // NEW
    users: { // NEW
      getCurrentUser: () => ({ // NEW
        id: 'membership', // NEW
        portableIdentityId: session?.identityId // NEW
      }), // NEW
      getDiagramKey: () => 'document' // NEW
    } // NEW
  }; // NEW
  return { // NEW
    w, // NEW
    ui, // NEW
    prefs: w.TrellisPreferences.install(ui), // NEW
    signIn(identityId) { // NEW
      session = identityId ? { // NEW
        identityId // NEW
      } : null; // NEW
      receive({ // NEW
        session // NEW
      }); // NEW
    } // NEW
  }; // NEW
} // NEW
test('portable identity owns global and contextual preferences; stale forms cannot save', async t => { // NEW
  // NEW
  const h = fixture(t); // NEW
  await h.w.TrellisPreferences.bootstrap(); // NEW
  const alice = h.prefs.bucket('appearance', [], { // NEW
    global: true // NEW
  }); // NEW
  alice.patch({ // NEW
    night: true // NEW
  }); // NEW
  h.signIn('bob'); // NEW
  assert.equal(h.prefs.bucket('appearance', [], { // NEW
    global: true // NEW
  }).read('night', false), false); // NEW
  assert.throws(() => alice.patch({ // NEW
    night: false // NEW
  }), /changed/); // NEW
  h.signIn('alice'); // NEW
  assert.equal(h.prefs.bucket('appearance', [], { // NEW
    global: true // NEW
  }).read('night', false), true); // NEW
}); // NEW
test('unrelated fields have independent writes and active navigation ignores storage events', async t => { // NEW
  // NEW
  const h = fixture(t); // NEW
  await h.w.TrellisPreferences.bootstrap(); // NEW
  const view = h.prefs.bucket('view', ['garden'], { // NEW
    windowLocal: true // NEW
  }); // NEW
  view.patch({ // NEW
    year: 2030 // NEW
  }); // NEW
  h.w.localStorage.setItem(view.key('year'), '2031'); // NEW
  h.w.dispatchEvent(new h.w.StorageEvent('storage', { // NEW
    key: view.key('year') // NEW
  })); // NEW
  assert.equal(view.read('year', 2026), 2030); // NEW
  view.patch({ // NEW
    width: 300 // NEW
  }); // NEW
  assert.equal(h.w.localStorage.getItem(view.key('year')), '2031'); // NEW
}); // NEW
test('year navigation preserves authored XML, visibility flags and native Undo', async t => { // NEW
  // NEW
  const { // NEW
      loadPlantTilerMxGraph // NEW
    } = require('./helpers/plant-tiler-mxgraph-harness.cjs'), // NEW
    h = loadPlantTilerMxGraph(); // NEW
  t.after(h.close); // NEW
  const { // NEW
    window: w, // NEW
    graph, // NEW
    ui // NEW
  } = h; // NEW
  w.Trellis = { // NEW
    users: { // NEW
      getDiagramKey: () => 'document', // NEW
      getCurrentUser: () => ({ // NEW
        portableIdentityId: 'alice' // NEW
      }) // NEW
    } // NEW
  }; // NEW
  ui.currentPage = { // NEW
    getId: () => 'page', // NEW
    root: graph.model.root // NEW
  }; // NEW
  ui.pages = [ui.currentPage]; // NEW
  const attrs = w.mxUtils.createXmlDocument().createElement('object'); // NEW
  attrs.setAttribute('tiler_group', '1'); // NEW
  attrs.setAttribute('season_start_year', '2030'); // NEW
  const planting = graph.insertVertex(h.moduleCell, 'planting', attrs, 0, 0, 100, 100); // NEW
  const view = w.TrellisPreferences.gardenView(ui); // NEW
  view.setFilter((cell, year) => cell === planting && year !== 2030); // NEW
  h.undoManager.clear(); // NEW
  const xml = () => w.mxUtils.getXml(ui.getXmlFileData()), // NEW
    before = xml(); // NEW
  let writes = 0; // NEW
  graph.model.addListener(w.mxEvent.CHANGE, () => writes++); // NEW
  view.setYear(h.moduleCell, 2030); // NEW
  assert.equal(graph.isCellVisible(planting), true); // NEW
  view.setYear(h.moduleCell, 2031); // NEW
  assert.equal(graph.isCellVisible(planting), false); // NEW
  assert.equal(planting.visible, true); // NEW
  assert.equal(xml(), before); // NEW
  assert.equal(writes, 0); // NEW
  assert.equal(h.undoManager.canUndo(), false); // NEW
  await tick(); // NEW
}); // NEW

/** The complete task controller must preserve the authored model across native presentation gestures. */ // NEW
test('task board presentation stays outside XML and native history with shipped mxGraph', async t => { // NEW
  // NEW
  const { // NEW
      loadPlantTilerMxGraph // NEW
    } = require('./helpers/plant-tiler-mxgraph-harness.cjs'), // NEW
    h = loadPlantTilerMxGraph(); // NEW
  t.after(h.close); // NEW
  const { // NEW
    window: w, // NEW
    graph, // NEW
    ui // NEW
  } = h; // NEW
  w.Trellis = { // NEW
    users: { // NEW
      getCurrentUser: () => ({ // NEW
        portableIdentityId: 'alice' // NEW
      }), // NEW
      getDiagramKey: () => 'doc' // NEW
    } // NEW
  }; // NEW
  ui.currentPage = { // NEW
    getId: () => 'page', // NEW
    root: graph.model.root // NEW
  }; // NEW
  ui.pages = [ui.currentPage]; // NEW
  const attrs = values => { // NEW
    const node = w.mxUtils.createXmlDocument().createElement('object'); // NEW
    for (const [k, v] of Object.entries(values)) node.setAttribute(k, v); // NEW
    return node; // NEW
  }; // NEW
  const board = graph.insertVertex(null, 'board', attrs({ // NEW
    board_key: 'KANBAN_BOARD', // NEW
    board_role: 'main', // NEW
    label: 'Tasks' // NEW
  }), 40, 40, 2200, 760); // NEW
  const keys = ['UPCOMING_FUTURE', 'UPCOMING_YEAR', 'UPCOMING_MONTH', 'UPCOMING_WEEK', 'TODO_STAGED', 'WEEK_SUN', 'WEEK_MON', 'WEEK_TUE', 'WEEK_WED', 'WEEK_THU', 'WEEK_FRI', 'WEEK_SAT', 'TODO', 'DOING', 'DONE', 'DONE_WEEK', 'DONE_MONTH', 'DONE_YEAR', 'ARCHIVED']; // NEW
  const lanes = Object.fromEntries(keys.map((key, index) => [key, graph.insertVertex(board, key, attrs({ // NEW
    lane_key: key, // NEW
    status: key, // NEW
    label: key // NEW
  }), index * 220, 28, 220, 680)])); // NEW
  const card = graph.insertVertex(lanes.TODO_STAGED, 'task', attrs({ // NEW
    kanban_card: '1', // NEW
    workflow_state: 'STAGED', // NEW
    title: 'Test', // NEW
    label: 'Test' // NEW
  }), 10, 40, 200, 80); // NEW
  w.eval(fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Task_Manager.js'), 'utf8')); // NEW
  const xml = () => w.mxUtils.getXml(ui.getXmlFileData()), // NEW
    before = xml(); // NEW
  h.undoManager.clear(); // NEW
  let changes = 0; // NEW
  graph.model.addListener(w.mxEvent.CHANGE, () => changes++); // NEW
  const bucket = w.TrellisPreferences.install(ui).bucket('task-view', ['board'], { // NEW
    cell: board, // NEW
    windowLocal: true // NEW
  }); // NEW
  bucket.patch({ // NEW
    task_view_mode: 'WEEK', // NEW
    task_selected_week_start: '2026-11-22' // NEW
  }); // NEW
  graph.__trellisLocalView.refresh(); // NEW
  assert.equal(xml(), before); // NEW
  assert.equal(changes, 0); // NEW
  assert.equal(h.undoManager.canUndo(), false); // NEW
  bucket.patch({ // NEW
    task_view_mode: 'FULL' // NEW
  }); // NEW
  graph.__trellisLocalView.refresh(); // NEW
  const next = graph.getCellGeometry(card).clone(); // NEW
  next.height = 140; // NEW
  next.width += 20; // NEW
  graph.resizeCells([card], [next]); // NEW
  assert.equal(graph.getCellGeometry(card).height, 140); // NEW
  assert.equal(xml(), before); // NEW
  assert.equal(changes, 0); // NEW
  assert.equal(h.undoManager.canUndo(), false); // NEW
  const viewApi = graph.__trellisTaskManager.views; // NEW
  viewApi.patch(board, { // NEW
    task_day_lane_widths_json: JSON.stringify({ // NEW
      widths: { // NEW
        WEEK_MON: 300 // NEW
      } // NEW
    }) // NEW
  }); // NEW
  viewApi.patch(board, { // NEW
    task_day_lane_widths_json: JSON.stringify({ // NEW
      widths: { // NEW
        WEEK_MON: 300, // NEW
        WEEK_TUE: 360 // NEW
      } // NEW
    }) // NEW
  }); // NEW
  const widthFields = bucket.fields().filter(field => field.startsWith('task_day_lane_widths_json:')); // NEW
  assert.equal(widthFields.length, 2); // NEW
  assert.equal(widthFields.some(field => field.endsWith('["widths","WEEK_MON"]')), true); // NEW
  assert.equal(xml(), before); // NEW
  const views = graph.__trellisTaskManager.views; // NEW
  views.patch(board, { // NEW
    task_view_mode: 'WEEK', // NEW
    task_selected_week_start: '2026-11-22' // NEW
  }); // NEW
  w.Trellis.taskCommands.commitCardPatch(card, { // NEW
    workflow_state: 'TODO', // NEW
    assigned_day: '2026-11-25', // NEW
    start: '2026-11-25', // NEW
    end: '2026-11-25' // NEW
  }, { // NEW
    reflow: true // NEW
  }); // NEW
  const scheduled = xml(); // NEW
  h.undoManager.clear(); // NEW
  assert.equal(card.getAttribute('workflow_state'), 'TODO', 'shared workflow survives presentation replay'); // NEW
  assert.equal(graph.__trellisTaskManager.views.read(board).task_selected_week_start, '2026-11-22'); // NEW
  assert.equal(card.parent.id, lanes.WEEK_WED.id); // NEW
  const interval = graph.getCellGeometry(card).clone(); // NEW
  interval.height = 160; // NEW
  graph.resizeCells([card], [interval]); // NEW
  assert.equal(card.getAttribute('schedule_duration_minutes'), '120'); // NEW
  assert.notEqual(xml(), scheduled); // NEW
  assert.equal(h.undoManager.canUndo(), true); // NEW
  h.undoManager.undo(); // NEW
  assert.equal(xml(), scheduled); // NEW
  h.undoManager.clear(); // NEW
  graph.moveCells([card], 20, 0, false, lanes.WEEK_THU); // NEW
  assert.equal(card.getAttribute('assigned_day'), '2026-11-26'); // NEW
  assert.equal(h.undoManager.canUndo(), true); // NEW
  h.undoManager.undo(); // NEW
  assert.equal(xml(), scheduled); // NEW
  const variables = graph.getExportVariables(), // NEW
    exported = new w.mxGraph(w.document.createElement('div')); // NEW
  exported.isSpecialColor = () => false; // NEW
  const document = w.mxUtils.parseXml(scheduled); // NEW
  new w.mxCodec(document).decode(document.documentElement, exported.model); // NEW
  w.TrellisLocalView.applyTaskProjection(exported, variables.__trellisTaskProjection, 'page'); // NEW
  assert.equal(exported.model.getCell('task').parent.id, card.parent.id); // NEW
  { // NEW
    const after = xml(), // NEW
      at = [...after].findIndex((char, index) => char !== scheduled[index]); // NEW
    assert.ok(after === scheduled, 'Export modified authored XML at ' + at + ': ' + after.slice(at - 80, at + 100) + ' versus ' + scheduled.slice(at - 80, at + 100)); // NEW
  } // NEW
  exported.destroy(); // NEW
  views.patch(board, { // NEW
    task_view_mode: 'FULL' // NEW
  }); // NEW
  graph.setEnabled(false); // NEW
  h.undoManager.clear(); // NEW
  const readOnly = xml(), // NEW
    bounds = graph.getCellGeometry(card).clone(); // NEW
  bounds.height = 180; // NEW
  graph.resizeCells([card], [bounds]); // NEW
  assert.equal(xml(), readOnly); // NEW
  assert.equal(graph.getCellGeometry(card).height, 180); // NEW
  assert.equal(h.undoManager.canUndo(), false); // NEW
  graph.setEnabled(true); // NEW
  views.patch(board, { // NEW
    task_view_mode: 'WEEK', // NEW
    task_selected_week_start: '2026-11-22' // NEW
  }); // NEW
  const second = graph.insertVertex(lanes.WEEK_WED, 'second-task', attrs({ // NEW
    kanban_card: '1', // NEW
    workflow_state: 'TODO', // NEW
    assigned_day: '2026-11-25', // NEW
    start: '2026-11-25', // NEW
    end: '2026-11-25', // NEW
    title: 'Second', // NEW
    schedule_duration_minutes: '60' // NEW
  }), 10, 120, 200, 80); // NEW
  graph.__trellisLocalView.refresh(); // NEW
  const orderedXml = xml(); // NEW
  h.undoManager.clear(); // NEW
  graph.moveCells([second], 0, -200, false, null); // NEW
  assert.equal(second.getAttribute('schedule_order'), '0'); // NEW
  assert.equal(card.getAttribute('schedule_order'), '1'); // NEW
  assert.notEqual(xml(), orderedXml); // NEW
  h.undoManager.undo(); // NEW
  assert.equal(xml(), orderedXml); // NEW
  const generatedSource=graph.insertVertex(null,'scheduler-source',attrs({tiler_group:'1',spacing_cm:'40',veg_diameter_cm:'40',label:'Source'}),0,0,100,100), beforeGeneration=xml(); h.undoManager.clear(); // NEW
  graph.model.beginUpdate(); try {w.USL.tasks.applySchedulerTaskReplacement({mode:'replace',targetGroupId:generatedSource.id,tasks:[{title:'Generated task',startISO:'2026-11-25',endISO:'2026-11-25',scheduler_task_key:'join::0'}]},{insideUpdate:true});} finally {graph.model.endUpdate();} // NEW
  assert.equal(h.undoManager.history.length,1,'Task generation joins the caller native transaction'); h.undoManager.undo(); {const after=xml(),at=[...after].findIndex((character,index) => character!==beforeGeneration[index]);assert.ok(after===beforeGeneration,'Generation Undo differs at '+at+': '+after.slice(at-90,at+200)+' versus '+beforeGeneration.slice(at-90,at+200));} // NEW
  const sparse=graph.insertVertex(null,'sparse-board',attrs({board_key:'KANBAN_BOARD',board_role:'secondary',label:'Sparse'}),3000,40,2200,760), privateLane=graph.getChildVertices(sparse)[0], sparseXml=xml(); h.undoManager.clear(); // NEW
  views.patch(sparse,{task_view_mode:'WEEK'}); graph.view.validate(); assert.equal(privateLane.parent,null); assert.equal(graph.model.contains(privateLane),false); assert.equal(graph.view.getState(privateLane)==null,true); assert.equal(xml(),sparseXml); assert.equal(h.undoManager.canUndo(),false); assert.throws(() => views.patch(privateLane,{task_full_lane_height:400}),/current task/); // NEW
  const many=[]; graph.model.beginUpdate(); try { // NEW
    for (let index=0;index<12;index++) many.push(graph.insertVertex(lanes.TODO_STAGED,'paged-'+index,attrs({kanban_card:'1',workflow_state:'STAGED',title:index>9 ? 'Repeat' : 'Task '+index,linkedTo:index>9 ? '["series-source"]' : '',start:'2026-11-'+String(index+1).padStart(2,'0'),schedule_duration_minutes:'35',schedule_start_minute:'480'}),20,60,200,80)); // NEW
  } finally { graph.model.endUpdate(); } // NEW
  views.patch(board,{task_view_mode:'FULL',task_full_lane_height:300}); graph.setSelectionCell(many[8]); // NEW
  const activeBefore=JSON.stringify(views.capture()), selectedBefore=graph.getSelectionCell(), canonicalBefore=xml(); h.undoManager.clear(); // NEW
  assert.equal(graph.getSelectionCell(),selectedBefore,'Saving does not repair selection against a temporary canonical page'); assert.equal(JSON.stringify(views.capture()),activeBefore,'Saving restores the active paging and repeat projection'); // NEW
  const completeDocument=w.mxUtils.parseXml(canonicalBefore), completeModel=new w.mxGraphModel(); new w.mxCodec(completeDocument).decode(completeDocument.documentElement,completeModel); // NEW
  const complete=many.map(task => completeModel.getCell(task.id)); assert.equal(complete.every(task => task && task.visible!==false),true); // NEW
  assert.equal(complete.every(task => task.getAttribute('schedule_duration_minutes')==='35' && task.getAttribute('schedule_start_minute')==='480'),true,'Encoding retains authored schedule facts'); // NEW
  const arranged=complete.slice().sort((left,right) => left.geometry.y-right.geometry.y); assert.equal(arranged.every((task,index) => !index || task.geometry.y>=arranged[index-1].geometry.y+arranged[index-1].geometry.height),true,'All canonical tasks have separate unpaged geometry'); // NEW
  assert.equal(completeModel.getCell('board').getAttribute('task_work_hours_defaults_json')==null,true,'Reading an existing board never authors calculation defaults'); // NEW
  views.patch(many[10],{repeat_expanded:'1'}); views.patch(lanes.TODO_STAGED,{task_page_anchor_card_id:many[0].id}); const afterChoices=xml(), difference=[...afterChoices].findIndex((character,index) => character!==canonicalBefore[index]); // NEW
  assert.ok(afterChoices===canonicalBefore,'Personal disclosure/paging changed canonical XML at '+difference); assert.equal(h.undoManager.canUndo(),false); // NEW
  await tick(); // NEW
}); // NEW

test('active windows retain opening defaults while reopening combines unrelated deliberate writes', async t => { // NEW
  // NEW
  const h = fixture(t); // NEW
  await h.w.TrellisPreferences.bootstrap(); // NEW
  const other = { // NEW
    ...h.ui, // NEW
    editor: { // NEW
      graph: { // NEW
        ...h.ui.editor.graph, // NEW
        getModel: () => ({ // NEW
          getRoot: () => other // NEW
        }) // NEW
      } // NEW
    } // NEW
  }; // NEW
  const first = h.prefs.bucket('task-view', ['board'], { // NEW
      windowLocal: true // NEW
    }), // NEW
    second = h.w.TrellisPreferences.install(other).bucket('task-view', ['board'], { // NEW
      windowLocal: true // NEW
    }); // NEW
  first.patch({ // NEW
    year: 2030, // NEW
    width: 400 // NEW
  }); // NEW
  assert.equal(second.read('year', 2026), 2026); // NEW
  assert.equal(second.read('width', 200), 200); // NEW
  second.patch({ // NEW
    year: 2031, // NEW
    height: 600 // NEW
  }); // NEW
  assert.equal(first.read('year', 2026), 2030); // NEW
  const reopened = { // NEW
      ...other, // NEW
      editor: { // NEW
        graph: { // NEW
          ...h.ui.editor.graph, // NEW
          getModel: () => ({ // NEW
            getRoot: () => reopened // NEW
          }) // NEW
        } // NEW
      } // NEW
    }, // NEW
    restored = h.w.TrellisPreferences.install(reopened).bucket('task-view', ['board'], { // NEW
      windowLocal: true // NEW
    }); // NEW
  assert.equal(restored.read('year', 2026), 2031); // NEW
  assert.equal(restored.read('width', 200), 400); // NEW
  assert.equal(restored.read('height', 200), 600); // NEW
}); // NEW

test('document, page and anonymous roots isolate repeated IDs without filename fallback or identity creation', async t => { // NEW
  // NEW
  const h = fixture(t); // NEW
  await h.w.TrellisPreferences.bootstrap(); // NEW
  let document = 'first', // NEW
    page = 'one', // NEW
    root = {}; // NEW
  h.w.Trellis.users.getDiagramKey = options => { // NEW
    assert.equal(options.create, false); // NEW
    return document; // NEW
  }; // NEW
  h.ui.editor.graph.getModel = () => ({ // NEW
    getRoot: () => root // NEW
  }); // NEW
  h.ui.currentPage.getId = () => page; // NEW
  h.w.eval(source); assert.equal(h.w.TrellisPreferences.install(h.ui),h.prefs,'Repeated resource loading retains the active controller'); // NEW
  const first = h.prefs.bucket('garden-view', ['garden'], { // NEW
    windowLocal: true // NEW
  }); // NEW
  first.patch({ // NEW
    year: 2030 // NEW
  }); // NEW
  page = 'two'; // NEW
  assert.equal(h.prefs.bucket('garden-view', ['garden'], { // NEW
    windowLocal: true // NEW
  }).read('year', 2026), 2026); // NEW
  page = 'one'; // NEW
  document = 'copy'; // NEW
  assert.equal(h.prefs.bucket('garden-view', ['garden'], { // NEW
    windowLocal: true // NEW
  }).read('year', 2026), 2026); // NEW
  assert.throws(() => first.patch({ // NEW
    year: 2031 // NEW
  }), /changed/); // NEW
  document = ''; // NEW
  const anonymous = h.prefs.bucket('garden-view', ['garden'], { // NEW
    windowLocal: true // NEW
  }); // NEW
  const count = h.w.localStorage.length; // NEW
  anonymous.patch({ // NEW
    year: 2040 // NEW
  }); // NEW
  assert.equal(h.w.localStorage.length, count); // NEW
  root = {}; // NEW
  assert.equal(h.prefs.bucket('garden-view', ['garden'], { // NEW
    windowLocal: true // NEW
  }).read('year', 2026), 2026); // NEW
}); // NEW

test('strict Garden drafts remain unapplied after failed persistence and successful fields are not retried', async t => { // NEW
  // NEW
  const h = fixture(t); // NEW
  await h.w.TrellisPreferences.bootstrap(); // NEW
  const bucket = h.prefs.bucket('garden-creation', ['garden']), // NEW
    storage = h.w.Storage.prototype, // NEW
    original = storage.setItem; // NEW
  let writes = []; // NEW
  storage.setItem = function (key, value) { // NEW
    writes.push(key); // NEW
    if (key === bucket.key('length')) throw new Error('injected quota'); // NEW
    original.call(this, key, value); // NEW
  }; // NEW
  assert.throws(() => bucket.patch({ // NEW
    width: 120, // NEW
    length: 300 // NEW
  }, { // NEW
    strict: true // NEW
  }), /could not be saved/); // NEW
  assert.equal(bucket.read('width', 100), 120); // NEW
  assert.equal(bucket.read('length', 200), 200); // NEW
  writes = []; // NEW
  storage.setItem = function (key, value) { // NEW
    writes.push(key); // NEW
    original.call(this, key, value); // NEW
  }; // NEW
  bucket.patch({ // NEW
    width: 120, // NEW
    length: 300 // NEW
  }, { // NEW
    strict: true // NEW
  }); // NEW
  assert.deepEqual(writes, [bucket.key('length')]); // NEW
  storage.setItem = original; // NEW
}); // NEW

test('legacy editor personal fields are ignored while device plugin policy remains authoritative', async t => { // NEW
  // NEW
  const h = fixture(t); // NEW
  await h.w.TrellisPreferences.bootstrap(); // NEW
  h.w.localStorage.setItem('.drawio-config', JSON.stringify({ // NEW
    language: 'fr', // NEW
    darkMode: '1', // NEW
    plugins: ['required-plugin'] // NEW
  })); // NEW
  const values = h.w.TrellisPreferences.editorRead({ // NEW
    language: '', // NEW
    darkMode: 'auto', // NEW
    plugins: [] // NEW
  }); // NEW
  assert.equal(values.language, ''); // NEW
  assert.equal(values.darkMode, 'auto'); // NEW
  assert.deepEqual(Array.from(values.plugins), ['required-plugin']); // NEW
  h.w.TrellisPreferences.editorSave({ // NEW
    ...values, // NEW
    language: 'de' // NEW
  }, values); // NEW
  h.signIn('bob'); // NEW
  assert.equal(h.w.TrellisPreferences.editorRead({ // NEW
    language: '' // NEW
  }).language, ''); // NEW
  h.signIn('alice'); // NEW
  assert.equal(h.w.TrellisPreferences.editorRead({ // NEW
    language: '' // NEW
  }).language, ''); // CHANGE: personal language remains inactive under the fixed application shell.
  h.w.localStorage.setItem('credentials', 'keep'); // NEW
  h.w.localStorage.setItem('operation-recovery', 'keep'); // NEW
  h.w.TrellisPreferences.resetCurrent(); // NEW
  assert.equal(h.w.TrellisPreferences.editorRead({ // NEW
    language: '' // NEW
  }).language, ''); // NEW
  assert.equal(h.w.localStorage.getItem('credentials'), 'keep'); // NEW
  assert.equal(h.w.localStorage.getItem('operation-recovery'), 'keep'); // NEW
  assert.deepEqual(Array.from(h.w.TrellisPreferences.editorRead().plugins), ['required-plugin']); // NEW
}); // NEW

/** Page aids execute inherited action callbacks and the shipped serializer/listener contracts. */ // NEW
test('personal page aids remain usable in read-only projects and do not dirty shared paper setup', t => { // NEW
  // NEW
  const h = require('./helpers/object-details-harness.cjs')(t), // NEW
    { // NEW
      w, // NEW
      ui, // NEW
      graph // NEW
    } = h; // NEW
  Object.setPrototypeOf(ui, w.EditorUi.prototype); // NEW
  ui.getCurrentFile = () => ({ // NEW
    isEditable: () => false // NEW
  }); // NEW
  w.TrellisPreferences.installPageAids(ui); // NEW
  const file = Object.create(w.DrawioFile.prototype); // NEW
  file.ui = ui; // NEW
  file.isEditable = () => true; // NEW
  let dirty = 0; // NEW
  file.fileChanged = () => dirty++; // NEW
  file.installListeners(); // NEW
  const serialize = () => { // NEW
      const node = w.mxUtils.createXmlDocument().createElement('mxGraphModel'); // NEW
      graph.saveViewState(graph.getViewState(), node); // NEW
      return w.mxUtils.getXml(node); // NEW
    }, // NEW
    before = serialize(); // NEW
  h.undo.clear(); // NEW
  graph.setEnabled(false); // NEW
  const { // NEW
      parse // NEW
    } = require('@babel/parser'), // NEW
    traverseModule = require('@babel/traverse'), // NEW
    traverse = traverseModule.default || traverseModule, // NEW
    actions = fs.readFileSync(path.join(__dirname, '../drawio/src/main/webapp/js/grapheditor/Actions.js'), 'utf8'); // NEW
  const callbacks = new Map(); // NEW
  traverse(parse(actions), { // NEW
    noScope: true, // NEW
    CallExpression({ // NEW
      node // NEW
    }) { // NEW
      if (node.callee.property?.name === 'addAction' && ['grid', 'guides', 'tooltips', 'collapseExpand', 'connectionArrows', 'connectionPoints'].includes(node.arguments[0]?.value)) callbacks.set(node.arguments[0].value, node.arguments[1]); // NEW
    } // NEW
  }); // NEW
  for (const callback of callbacks.values()) w.Function('graph', 'ui', 'return (' + actions.slice(callback.start, callback.end) + ')();')(graph, ui); // NEW
  graph.setGridSize(25); // NEW
  assert.equal(serialize(), before); // NEW
  assert.equal(dirty, 0); // NEW
  assert.equal(h.undo.canUndo(), false); // NEW
  const saved = w.TrellisPreferences.install(ui).bucket('page-aids', [], { // NEW
    windowLocal: true // NEW
  }); // NEW
  assert.equal(saved.read('gridSize', 10), 25); // NEW
  ui.fireEvent(new w.mxEventObject('pageFormatChanged')); // NEW
  assert.equal(dirty, 1); // NEW: authored paper changes retain the file's existing save behavior.
}); // NEW

/** Missing subject IDs cannot create durable buckets even with an authenticated document/page. */ // NEW
test('incomplete context subjects never persist empty identifiers', async t => { // NEW
  const h=fixture(t); await h.w.TrellisPreferences.bootstrap(); const count=h.w.localStorage.length; h.prefs.bucket('incomplete',['']).patch({year:2030}); h.prefs.bucket('incomplete',[null]).patch({year:2031}); assert.equal(h.w.localStorage.length,count); // NEW
}); // NEW

/** Unavailable native preference storage uses signed-in defaults while retaining the session fence. */ // NEW
test('unavailable native preferences cannot keep another owner spellcheck state or block the gate', async () => { // NEW
  const vm=require('node:vm'), values=new Map(), session={identityId:'alice',generation:1}; let status=''; const root={localStorage:{get length(){return values.size;},key:index => [...values.keys()][index],getItem:key => values.get(key) ?? null,setItem:(key,value) => values.set(key,value)},addEventListener(){},urlParams:{enableSpellCheck:'1'},location:{reload(){throw new Error('Unexpected reload');}},trellisIdentity:{getSession:async () => session,onStatus(){},devicePreferences:async () => {throw new Error('Injected unavailable storage');}}}; // NEW
  vm.runInNewContext(source,{window:root}); await root.TrellisPreferences.bootstrap(); root.TrellisPreferences.startupRead(); assert.equal((await root.TrellisPreferences.prepareSession({editor:{setStatus:value => {status=value;}}},session)).state,'ready'); await tick(); assert.equal(root.urlParams.enableSpellCheck,'0'); assert.match(status,/Defaults are active/); // NEW
}); // NEW

/** Home and global preferences remain available while project membership is unresolved or disposed. */ // NEW
test('native personal ownership never invokes project membership or global diagram identity', async t => { // NEW
  const h=fixture(t); await h.w.TrellisPreferences.bootstrap(); h.w.Trellis.users.getCurrentUser=() => {throw new Error('Membership is unavailable');}; h.w.Trellis.users.getDiagramKey=() => {throw new Error('Project identity is unavailable');}; // NEW
  const bucket=h.prefs.bucket('appearance',[],{global:true}); bucket.patch({night:true}); assert.equal(bucket.read('night',false),true); assert.equal(h.w.TrellisPreferences.global().context().actor,'alice'); // NEW
}); // NEW

/** Display-unit changes must never rewrite generated bed labels in editable content. */ // NEW
test('personal bed units preserve native XML and history while detached visual exports receive the display label', async t => { // NEW
  const h=require('./helpers/plant-tiler-mxgraph-harness.cjs').loadPlantTilerMxGraph(); t.after(h.close); const {window:w,graph,ui}=h; // NEW
  w.Trellis={users:{getCurrentUser:() => ({portableIdentityId:'alice'}),getDiagramKey:() => 'bed-document'}}; ui.currentPage={getId:() => 'bed-page',root:graph.model.root}; // NEW
  w.eval(fs.readFileSync(path.join(__dirname,'../drawio/src/main/webapp/plugins/garden_planner_plugins/Garden_Beds.js'),'utf8')); // NEW
  const value=w.mxUtils.createXmlDocument().createElement('object'); value.setAttribute('garden_bed','1'); const bed=graph.insertVertex(null,'bed',value,20,20,200,100); // NEW
  w.TrellisGardenBeds.writeBedConditions(bed,{bedType:'raised_bed',bedHeightCm:45.72,userBedName:'East'}); const xml=() => w.mxUtils.getXml(ui.getXmlFileData()), before=xml(); h.undoManager.clear(); let changes=0; graph.model.addListener(w.mxEvent.CHANGE,() => changes++); graph.setEnabled(false); // NEW
  w.TrellisPreferences.install(ui).bucket('display',[],{global:true}).patch({units:'imperial'}); await tick(); // NEW
  assert.equal(graph.convertValueToString(bed),'Raised bed (18 in) - East'); assert.equal(xml(),before); assert.equal(changes,0); assert.equal(h.undoManager.canUndo(),false); // NEW
  const document=w.mxUtils.parseXml(before), exported=new w.mxGraph(w.document.createElement('div')); exported.isSpecialColor=() => false; new w.mxCodec(document).decode(document.documentElement,exported.model); // NEW
  w.TrellisLocalView.applyLabelProjection(exported,graph.getExportVariables().__trellisBedLabels,'bed-page'); assert.equal(exported.model.getCell('bed').getAttribute('label'),'Raised bed (18 in) - East'); assert.equal(xml(),before); exported.destroy(); // NEW
}); // NEW

/** Inherited output can retain unopened pages as compressed text; cleanup must cover that save path. */ // NEW
test('unopened compressed page output excludes retired view state and retains authored dimensions and schedules', t => { // NEW
  const h=require('./helpers/object-details-harness.cjs')(t), {w,graph,ui}=h; // NEW
  const file=w.mxUtils.parseXml('<mxfile><diagram id="active"/><diagram id="unopened"/></mxfile>'), active=file.documentElement.firstChild, unopened=active.nextSibling; // NEW
  const legacy='<mxGraphModel grid="1" gridSize="50" pageWidth="850" pageHeight="1100" pageScale="2"><root><mxCell id="0"/><mxCell id="1" parent="0"/><object id="bed" current_year="2040" unit_system="imperial" default_bed_width_cm="120" physical_width_cm="300" season_start_year="2025"><mxCell vertex="1" parent="1"><mxGeometry width="300" height="90" as="geometry"/></mxCell></object><object id="task" task_view_mode="WEEK" task_seen_created_json="{}" schedule_duration_minutes="95" assigned_day="2026-11-25"><mxCell vertex="1" parent="1"/></object></root></mxGraphModel>'; // NEW
  unopened.textContent=w.Graph.compress(legacy); const original=unopened.textContent; ui.fileNode=file.documentElement; ui.currentPage={node:active,getId:() => 'active',root:graph.model.root}; ui.pages=[ui.currentPage,{node:unopened,getId:() => 'unopened'}]; // NEW
  ui.editor.getGraphXml=() => new w.mxCodec().encode(graph.model); ui.getXmlFileData=w.EditorUi.prototype.getXmlFileData; w.TrellisLocalView.install(ui); // NEW
  for (const uncompressed of [false,true]) { // NEW
    const output=ui.getXmlFileData(true,false,uncompressed), page=Array.from(output.getElementsByTagName('diagram')).find(node => node.getAttribute('id')==='unopened'), text=uncompressed ? w.mxUtils.getXml(page.firstChild) : w.Graph.decompress(page.textContent); // NEW
    assert.doesNotMatch(text,/current_year|unit_system|default_bed_width_cm|task_view_mode|task_seen_created_json|gridSize|grid=/); assert.match(text,/physical_width_cm="300"/); assert.match(text,/season_start_year="2025"/); assert.match(text,/schedule_duration_minutes="95"/); assert.match(text,/pageWidth="850"/); assert.match(text,/pageScale="2"/); assert.equal(unopened.textContent,original,'Encoding does not migrate the source page'); // NEW
  } // NEW
}); // NEW

/** Retired drawing aids cannot return through stored settings, identity switches, or page/document restoration. */ // CHANGE
test('Grid-only drawing rules ignore old aid settings without changing preferences or document state', async t => { // CHANGE
  const h=fixture(t), w=h.w, ui=h.ui; await w.TrellisPreferences.bootstrap(); // CHANGE
  const events={}, emit=(name,fn)=>{(events[name] ||= []).push(fn);}, fire=name=>(events[name]||[]).forEach(fn=>fn()); // CHANGE
  let connecting=false,ruler=true,refreshes=0; // CHANGE
  const graph=ui.editor.graph;graph.graphHandler={guidesEnabled:true};graph.connectionArrowsEnabled=true;graph.connectionHandler={setEnabled(value){connecting=value;},isEnabled:()=>connecting};graph.tooltipHandler={setEnabled(){}};graph.addListener=emit;graph.refresh=()=>refreshes++; // CHANGE
  ui.addListener=emit;ui.editor.addListener=emit;ui.isRulerVisible=()=>ruler;ui.setRulerVisible=value=>{ruler=value;}; // CHANGE
  const cleanup=fs.readFileSync(path.join(__dirname,'../drawio/src/main/webapp/plugins/garden_planner_plugins/Trellis_UI_Cleanup.js'),'utf8');w.eval(cleanup.slice(0,cleanup.indexOf('\nDraw.loadPlugin'))); // CHANGE
  const bucket=()=>h.prefs.bucket('page-aids',[],{windowLocal:true});bucket().patch({gridEnabled:false,gridSize:25,guidesEnabled:true,arrows:true,connect:false}); // CHANGE
  h.prefs.bucket('editor',[],{global:true}).patch({isRulerOn:true});const before=JSON.stringify([...Object.entries(w.localStorage)]); // CHANGE
  w.TrellisPreferences.installPageAids(ui); // CHANGE
  const check=()=>{assert.equal(graph.graphHandler.guidesEnabled,false);assert.equal(graph.connectionArrowsEnabled,false);assert.equal(connecting,true);assert.equal(ruler,false);};check(); // CHANGE
  assert.equal(graph.gridEnabled,false);assert.equal(graph.gridSize,25);assert.equal(w.TrellisPreferences.editorRead().isRulerOn,false);assert.equal(JSON.stringify([...Object.entries(w.localStorage)]),before); // CHANGE
  for(const name of ['pageSelected','fileLoaded']){graph.graphHandler.guidesEnabled=true;graph.connectionArrowsEnabled=true;connecting=false;ruler=true;fire(name);check();} // CHANGE
  h.signIn('bob');await tick();check();assert.equal(graph.gridEnabled,true);assert.equal(graph.gridSize,10);assert.ok(refreshes>=4); // CHANGE
}); // CHANGE
