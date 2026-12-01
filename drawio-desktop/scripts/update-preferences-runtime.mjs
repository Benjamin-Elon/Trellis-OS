/** Synchronize preference boundaries into the shipped bundles using stable source anchors. */ // NEW
import fs from 'node:fs/promises'; // NEW
import path from 'node:path'; // NEW
import { fileURLToPath } from 'node:url'; // NEW
import { parse } from '@babel/parser'; // NEW
import traverseModule from '@babel/traverse'; // NEW
import generatorModule from '@babel/generator'; // NEW
const traverse=traverseModule.default || traverseModule, generate=generatorModule.default || generatorModule; // NEW
const directory=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../drawio/src/main/webapp/js'); // NEW
const definitions=new Map(); let settings, foldAction; // NEW
function member(node) { return node?.type==='Identifier' ? node.name : node?.type==='MemberExpression' && !node.computed ? member(node.object)+'.'+node.property.name : ''; } // NEW
const names=new Set(['App.prototype.addRecent','App.prototype.getRecent','App.prototype.resetRecent','App.prototype.restoreLibraries','App.prototype.loadLibraries','App.prototype.setCompactMode','EditorUi.prototype.libraryLoaded','EditorUi.prototype.loadLibrary','EditorUi.prototype.refresh','EditorUi.prototype.setCurrentTheme','EditorUi.prototype.setAndPersistLanguage','Graph.prototype.createViewState','Graph.prototype.saveViewState','DrawioFile.prototype.installListeners']); // CHANGE
const printDefinitions=new Map([['PrintDialog.prototype.create',['diagramly/Editor.js',[4]]],['EditorUi.prototype.showPrintDialog',['diagramly/EditorUi.js',[3]]],['PageSetupDialog.addPageFormatPanel',['grapheditor/Editor.js',[4,5]]]]); // CHANGE: accept the original and extended helper signatures while selecting only final dialog overrides.
for (const key of printDefinitions.keys()) names.add(key); // CHANGE
for (const name of ['diagramly/App.js','diagramly/Pages.js','diagramly/Settings.js','diagramly/EditorUi.js','grapheditor/EditorUi.js','diagramly/DrawioFile.js','grapheditor/Editor.js','grapheditor/Actions.js','diagramly/Editor.js']) { // CHANGE
    const source=await fs.readFile(path.join(directory,name),'utf8'); // NEW
    traverse(parse(source),{ noScope:true, // NEW
        AssignmentExpression({node}) { const key=member(node.left); if (names.has(key) && (!printDefinitions.has(key) || printDefinitions.get(key)[0]===name) || name==='grapheditor/Editor.js' && key==='Editor.prototype.getGraphXml') definitions.set(key,node.right); }, // CHANGE
        VariableDeclarator({node}) { if (node.id.name==='mxSettings') settings=node.init; }, // NEW
        CallExpression({node}) { if (name==='grapheditor/Actions.js' && node.callee.property?.name==='addAction' && node.arguments[0]?.value==='collapseExpand') foldAction=node.arguments[1]; } // NEW
    }); // NEW
} // NEW
const code=node => generate(node,{compact:true,comments:false}).code; // NEW
for (const name of ['app.min.js','integrate.min.js']) { // NEW
    const filename=path.join(directory,name), source=await fs.readFile(filename,'utf8'), edits=[], found=new Set(), printMatches=new Map(), hasFixedShell=source.includes('/* CHANGE: fixed editor shell */'); // CHANGE
    function replace(node,value,key) { found.add(key); const text=code(value); if (code(node)!==text) edits.push({start:node.start,end:node.end,text:text+'/* CHANGE: personal preference ownership */'}); } // NEW
    traverse(parse(source),{ noScope:true, // NEW
        AssignmentExpression(p) { const {node}=p,key=member(node.left); if (definitions.has(key) && (key!=='Editor.prototype.getGraphXml' || node.right.params.length===1) && (!printDefinitions.has(key) || printDefinitions.get(key)[1].includes(node.right.params.length))) { if(printDefinitions.has(key)) printMatches.set(key,(printMatches.get(key)||0)+1); replace(node.right,definitions.get(key),key); p.skip(); } }, // CHANGE: parameter counts distinguish base methods and allow subsequent helper updates.
        VariableDeclarator(p) { // CHANGE
            if (p.node.id.name==='mxSettings') { replace(p.node.init,settings,'mxSettings'); p.skip(); } // NEW
            const init=p.node.init; if (!hasFixedShell && member(init?.callee)==='this.get' && init.arguments[0]?.value==='language' && p.parent.type==='VariableDeclaration') { const variable=p.node.id.name; edits.push({start:p.parent.end,end:p.parent.end,text:';if(window.TrellisPreferences?.editorPolicy){if('+variable+')'+variable+'.isEnabled=()=>false;const theme=this.get("theme");if(theme)theme.isEnabled=()=>false;}/* CHANGE: fixed editor shell */'}); } // CHANGE
        }, // NEW
        CallExpression(p) { // NEW
            const {node}=p,callee=member(node.callee),args=node.arguments; // NEW
            if (node.callee.property?.name==='showLocalStorageDialog' && member(args[1])==='Editor.settingsKey') { edits.push({start:node.start,end:node.end,text:'window.TrellisSettings.open('+code(node.callee.object)+',{tab:"preferences"})'}); p.skip(); return; } // NEW
            if (node.callee.property?.name==='addAction' && args[0]?.value==='collapseExpand') { replace(args[1],foldAction,'foldAction'); p.skip(); return; } // NEW
            if (callee==='localStorage.getItem' && args[0]?.value==='.drawio-config') { edits.push({start:node.start,end:node.end,text:'window.TrellisPreferences.startupRead()'}); p.skip(); } // NEW
            if (callee.startsWith('localStorage.') && args[0]?.type==='StringLiteral' && /^\.(?:last(?:Open|Save|Imp|Exp|Plugin)Dir|trellisRoleImageDir)$/.test(args[0].value)) edits.push({start:args[0].start,end:args[0].end,text:'window.TrellisPreferences.pathKey('+JSON.stringify(args[0].value)+')'}); // NEW
            if (node.callee.property?.name==='addListener' && ['gridSizeChanged','foldingEnabledChanged','gridEnabledChanged','guidesEnabledChanged','tooltipsEnabledChanged','connectionPointsChanged','connectionArrowsChanged'].includes(args[0]?.value) && p.parent.type==='ExpressionStatement' && member(args[1])==='this.changeListener') { edits.push({start:p.parent.start,end:p.parent.end,text:'/* CHANGE: personal aid does not dirty a file */'}); p.skip(); } // NEW
        } // NEW
    }); // NEW
    if (found.size!==definitions.size+2) throw new Error(name+': missing preference runtime anchors: '+[...found]); // NEW
    for (const key of printDefinitions.keys()) if (printMatches.get(key)!==1) throw new Error(name+': ambiguous print runtime anchor: '+key); // CHANGE
    let updated=source; for (const edit of edits.sort((a,b) => b.start-a.start)) updated=updated.slice(0,edit.start)+edit.text+updated.slice(edit.end); // NEW
    // Init's theme-dependent key is minified; replace its specific settings read without touching operator configuration. // NEW
    updated=updated.replace(/localStorage\.getItem\((\w+)\)/g,(match,key,offset) => /sketch-config/.test(updated.slice(Math.max(0,offset-120),offset)) ? 'window.TrellisPreferences.startupRead()' : match); // NEW
    parse(updated); // NEW
    if (updated!==source) { // NEW
        const temporary=filename+'.preferences-'+process.pid; await fs.writeFile(temporary,updated); // NEW
        try { // CHANGE: Windows readers can briefly hold a bundle open while Chromium or antivirus scans it.
            for (let attempt=0;;attempt++) { // CHANGE
                if (await fs.readFile(filename,'utf8')!==source) throw new Error(name+': another edit arrived while synchronizing; retry against the new runtime.'); // CHANGE: recheck concurrent edits on every attempt.
                try { await fs.rename(temporary,filename); break; } catch(error) { if(attempt>=4 || !['EPERM','EBUSY','EACCES'].includes(error.code)) throw error; await new Promise(resolve=>setTimeout(resolve,200*(attempt+1))); } // CHANGE: bounded retry, never truncate or overwrite an updated runtime.
            } // CHANGE
        } finally { await fs.rm(temporary,{force:true}); } // CHANGE: remove only this synchronizer's temporary file, including failed replacements.
    } // NEW
    console.log(name+': preference boundaries synchronized'); // NEW
} // NEW
