// One-time, explicitly scoped local-data cleanup. No application code is changed.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const profile = path.resolve(process.env.APPDATA, 'draw.io');
const documents = path.resolve(process.env.USERPROFILE, 'Documents', 'Trellis');
const manifestFile = path.join(__dirname, 'local-garden-cleanup-manifest.json');
const exists = filename => fs.existsSync(filename);
const inside = (filename, root) => { const relative = path.relative(root, filename); return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative)); };
const json = filename => JSON.parse(fs.readFileSync(filename, 'utf8'));
const hash = filename => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
function files(root) {
  if (!exists(root)) return [];
  const stat = fs.lstatSync(root);
  if (stat.isSymbolicLink()) throw new Error('Refusing reparse point: ' + root);
  return stat.isDirectory() ? fs.readdirSync(root).flatMap(name => files(path.join(root, name))) : [root];
}
function assertTarget(filename) {
  const resolved = path.resolve(filename);
  if (![profile, documents].some(root => resolved !== root && inside(resolved, root))) throw new Error('Target outside managed roots: ' + resolved);
  let current = resolved;
  while (current !== path.dirname(current)) {
    if (exists(current) && fs.lstatSync(current).isSymbolicLink()) throw new Error('Refusing linked ancestor: ' + current);
    current = path.dirname(current);
  }
  files(resolved); // Reject linked descendants before any recursive removal.
  return resolved;
}
function buildManifest() {
  const remove = new Set(), preserve = new Set(), registries = [], configs = [], standalone = new Set(), managedPaths = new Set(), identifiers = new Set(); // CHANGE: target project-scoped browser caches too.
  const add = filename => { if (exists(filename)) remove.add(assertTarget(filename)); };
  const keep = filename => { for (const file of files(filename)) preserve.add(file); };
  keep(path.join(profile, 'config.json'));
  const identityBase = path.join(profile, 'trellis-identities');
  for (const item of fs.readdirSync(identityBase, { withFileTypes: true })) {
    if (!item.isDirectory()) { keep(path.join(identityBase, item.name)); continue; }
    const root = path.join(identityBase, item.name), metadata = path.join(root, 'metadata');
    keep(path.join(root, 'device.json'));
    for (const name of ['events', 'reference-city', 'member-preferences', 'member-device-endpoints']) keep(path.join(metadata, name));
    for (const name of fs.readdirSync(root)) {
      if (/^(community-|local-gardens$|local-joins$|library-cleanup-)/.test(name)) add(path.join(root, name));
    }
    for (const name of fs.readdirSync(metadata)) {
      if (/^(catalog$|downloads$|project-|community-|csa$|member-messages$|member-group-index$)/.test(name)) add(path.join(metadata, name));
    }
    add(path.join(documents, 'Garden Library', item.name));
    inspectTransport(path.join(root, 'transport'), 'trellis-identity-' + item.name);
  }
  inspectTransport(path.join(profile, 'trellis-sharing'), null);
  for (const name of ['garden-file-trash', 'member-messages']) add(path.join(profile, name));
  const localRoot = path.join(documents, 'Local Garden Projects');
  if (exists(localRoot)) for (const name of fs.readdirSync(localRoot)) if (/\.drawio$/i.test(name)) add(path.join(localRoot, name));
  function inspectTransport(root, identityFolder) {
    if (!exists(root)) return;
    for (const name of ['api-key', 'signing-key.json', 'community-exchange.json', 'identity-sync.json']) keep(path.join(root, name));
    const registryFile = path.join(root, 'canvases.json');
    if (exists(registryFile)) {
      const records = json(registryFile); if (!Array.isArray(records)) throw new Error('Invalid registry: ' + registryFile);
      for (const record of records) {
        for (const key of ['diagramId', 'shareId']) if (record[key]) identifiers.add(record[key]); // CHANGE
        if (record.diagramPath) managedPaths.add(path.resolve(record.diagramPath));
        if (record.folderPath && inside(path.resolve(record.folderPath), documents)) add(record.folderPath);
        else if (record.diagramPath && exists(record.diagramPath)) standalone.add(path.resolve(record.diagramPath));
      }
      registries.push(registryFile);
    }
    for (const name of fs.readdirSync(root)) {
      if (['api-key', 'signing-key.json', 'community-exchange.json', 'identity-sync.json', 'canvases.json', 'syncthing'].includes(name)) continue;
      if (/^(accepted-positions$|community-|drafts-|exchange-|object-views$|peer-submissions$|pending-proposals$|project-|recovery$|metadata-channels\.json$|syncthing\.log)/.test(name)) add(path.join(root, name));
    }
    const sync = path.join(root, 'syncthing');
    if (!exists(sync)) return;
    for (const name of ['cert.pem', 'key.pem', 'https-cert.pem', 'https-key.pem']) keep(path.join(sync, name));
    const config = path.join(sync, 'config.xml');
    if (exists(config)) configs.push({ file: config, identityFolder });
    for (const name of fs.readdirSync(sync)) if (/^(index-|\.syncthing\.tmp\.|config\.xml\.v)/.test(name)) add(path.join(sync, name));
  }
  // Catalog paths may name external standalone files; retain and fingerprint them.
  for (const file of files(path.join(identityBase))) {
    if (!file.endsWith('.json') || !file.includes(path.sep + 'catalog' + path.sep)) continue;
    const entry = json(file)?.payload?.entry;
    for (const key of ['diagramId', 'shareId']) if (entry?.[key]) identifiers.add(entry[key]); // CHANGE
    for (const key of ['path', 'diagramPath', 'localPath']) if (typeof entry?.[key] === 'string' && path.isAbsolute(entry[key]) && exists(entry[key]) && !inside(path.resolve(entry[key]), documents)) standalone.add(path.resolve(entry[key]));
  }
  for (const filename of standalone) keep(filename);
  const targets = [...remove].filter(filename => ![...remove].some(other => other !== filename && inside(filename, other)));
  for (const filename of preserve) if (targets.some(target => inside(filename, target))) throw new Error('Preserved file overlaps deletion: ' + filename);
  return { profile, documents, createdAt: new Date().toISOString(), targets, registries, configs, identifiers: [...identifiers], managedPaths: [...managedPaths], preserved: [...preserve].map(file => ({ file, hash: hash(file) })), standalone: [...standalone], bytes: targets.flatMap(files).reduce((sum, file) => sum + fs.statSync(file).size, 0) }; // CHANGE
}
function verify(manifest) {
  const missingOrChanged = manifest.preserved.filter(entry => !exists(entry.file) || hash(entry.file) !== entry.hash).map(entry => entry.file);
  const residualFiles = manifest.targets.filter(exists).flatMap(files);
  const registryCounts = manifest.registries.map(file => ({ file, count: exists(file) ? json(file).length : 0 }));
  const folders = manifest.configs.map(({ file, identityFolder }) => { const xml = new DOMParser().parseFromString(fs.readFileSync(file, 'utf8'), 'text/xml'); return { file, unexpected: Array.from(xml.getElementsByTagName('folder')).map(node => node.getAttribute('id')).filter(id => id !== identityFolder) }; }); // CHANGE: xmldom NodeList is array-like, not iterable.
  const result = { missingOrChanged, residualFiles, registryCounts, folders };
  console.log(JSON.stringify(result, null, 2));
  if (missingOrChanged.length || residualFiles.length || registryCounts.some(item => item.count) || folders.some(item => item.unexpected.length)) process.exitCode = 1;
}
const mode = process.argv[2];
if (mode === 'audit') {
  const manifest = buildManifest(); fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify({ targets: manifest.targets, registryFiles: manifest.registries, preservedFiles: manifest.preserved.length, externalFiles: manifest.standalone.length, bytes: manifest.bytes }, null, 2));
} else if (mode === 'clear') {
  const manifest = json(manifestFile);
  for (const filename of manifest.targets) assertTarget(filename);
  for (const filename of [...manifest.registries, ...manifest.configs.map(entry => entry.file)]) assertTarget(filename); // CHANGE: validate mutation paths as well as removals.
  for (const entry of manifest.preserved) if (hash(entry.file) !== entry.hash) throw new Error('Preserved input changed; audit again: ' + entry.file);
  for (const filename of manifest.targets) fs.rmSync(filename, { recursive: true, force: true });
  for (const filename of manifest.registries) fs.writeFileSync(filename, '[]');
  for (const { file, identityFolder } of manifest.configs) {
    const xml = new DOMParser().parseFromString(fs.readFileSync(file, 'utf8'), 'text/xml');
    for (const node of Array.from(xml.getElementsByTagName('folder'))) if (node.getAttribute('id') !== identityFolder) node.parentNode.removeChild(node); // CHANGE
    fs.writeFileSync(file, new XMLSerializer().serializeToString(xml));
  }
  verify(manifest);
} else if (mode === 'verify') verify(json(manifestFile));
else throw new Error('Use audit, clear, or verify.');
