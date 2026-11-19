/** Run Electron's actual response policy and request gate with isolated fixture paths. */ // NEW
const fs = require('node:fs'); // NEW
const path = require('node:path'); // NEW
const vm = require('node:vm'); // NEW
const { fileURLToPath, pathToFileURL } = require('node:url'); // NEW

async function installDesktopRequestPolicy(webRequest, { app, codeDir, fixtureDocument, pluginsDir = path.join(app.getPath('userData'), 'plugins'), assetBroker = { authorize: () => false }, onDecision }) { // NEW
    const mainPath = path.resolve(__dirname, '../../src/main/electron.js'); // NEW
    const source = fs.readFileSync(mainPath, 'utf8'); // NEW
    const ast = require('@babel/parser').parse(source, { sourceType: 'module' }); // NEW
    const hooks = new Map(); // NEW
    require('@babel/traverse').default(ast, { noScope: true, CallExpression({ node }) { // NEW
        if (node.callee.type !== 'MemberExpression' || node.callee.object.property?.name !== 'webRequest') return; // NEW
        if (node.callee.property.name === 'onHeadersReceived') hooks.set('headers', node.arguments[0]); // NEW
        if (node.callee.property.name === 'onBeforeRequest') hooks.set('request', node.arguments[1]); // NEW
    } }); // NEW
    const { assertSharingFileAccess } = await import(pathToFileURL(path.join(path.dirname(mainPath), 'trellis-sharing-files.js')).href); // NEW
    const directoryURL = dir => pathToFileURL(path.join(dir) + path.sep).href.replace(/\/.\:\//, drive => drive.toUpperCase()); // NEW
    const evaluate = (hook, context) => vm.runInNewContext(source.slice(hook.start, hook.end), context); // NEW
    const headers = evaluate(hooks.get('headers'), {}); // NEW
    const filter = evaluate(hooks.get('request'), { app, path, fsProm: fs.promises, fileURLToPath, codeDir, codeUrl: directoryURL(codeDir), pluginsCodeUrl: directoryURL(pluginsDir), isPluginsEnabled: () => true, assertSharingFileAccess, assetBroker }); // NEW
    webRequest.onHeadersReceived(headers); // NEW
    webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, respond) => { // NEW
        // The harness HTML is separate from the shipped scripts. All of its subresources use the production policy. // NEW
        if (fixtureDocument && details.resourceType === 'mainFrame' && details.url === pathToFileURL(fixtureDocument).href) { respond({}); return; } // NEW
        return filter(details, decision => { // NEW
            onDecision?.(details, decision); // NEW
            respond(decision); // NEW
        }); // NEW
    }); // NEW
} // NEW

module.exports = { installDesktopRequestPolicy }; // NEW
