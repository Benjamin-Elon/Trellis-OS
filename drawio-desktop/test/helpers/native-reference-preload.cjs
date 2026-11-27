/** Expose only isolated reference requests; native rendering fixtures keep context isolation enabled. */ // CHANGE
const { contextBridge, ipcRenderer } = require('electron'); // CHANGE
contextBridge.exposeInMainWorld('trellisTestReferenceRequest', (method, payload) => ipcRenderer.invoke('trellis-test-reference', method, payload)); // CHANGE
