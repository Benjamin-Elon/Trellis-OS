/** No identity keys, filesystem, shell, project service, or general-purpose IPC enters this renderer. */ // NEW
const { contextBridge, ipcRenderer } = require('electron'); // NEW
const raw = process.argv.find(value => value.startsWith('--field-context=')); // NEW
const context = JSON.parse(Buffer.from(raw.slice('--field-context='.length), 'base64').toString('utf8')); // NEW
contextBridge.exposeInMainWorld('trellisFieldWorker', { context, job: () => ipcRenderer.invoke('field-job'), finish: value => ipcRenderer.invoke('field-result', value) }); // NEW
