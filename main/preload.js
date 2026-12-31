const { contextBridge, ipcRenderer, webUtils } = require('electron');
const call = ch => async (...a) => { const r = await ipcRenderer.invoke(ch, ...a); if (r.err) throw new Error(r.err); return r.ok; };
const api = {};
for (const [k, ch] of Object.entries({
  boot: 'boot', settings: 'settings', newSession: 'new', openDialog: 'open-dialog', open: 'open', recover: 'recover', discardRecovery: 'discard-recovery',
  saveDialog: 'save-dialog', save: 'save', autosave: 'autosave', close: 'close', showFile: 'show-file', releases: 'releases', recents: 'recents', recentJoined: 'recent-joined', recentPicture: 'recent-picture', recentRemove: 'recent-remove', importDialog: 'import-dialog', importFile: 'import', saveRecording: 'record-save', pasteImage: 'paste-image', paste: 'paste', frames: 'frames',
  saveCopy: 'save-copy', mediaMissing: 'media-missing', mediaSize: 'media-size', mediaRead: 'media-read', mediaWrite: 'media-write', cloud: 'cloud', exportStart: 'export-start', exportFrame: 'export-frame', exportEnd: 'export-end', exportAbort: 'export-abort'
})) api[k] = call(ch);
api.cancelJob = id => ipcRenderer.send('cancel-job', id);
api.pathFor = f => webUtils.getPathForFile(f);
for (const [k, ch] of Object.entries({ onJob: 'job', onClose: 'close-request', onOpenFile: 'open-file', onCloud: 'cloud-state', onRoom: 'cloud-room', onJoin: 'cloud-join', onLost: 'cloud-lost', onNote: 'cloud-note' })) api[k] = fn => ipcRenderer.on(ch, (_e, a) => fn(a));
contextBridge.exposeInMainWorld('native', api);
