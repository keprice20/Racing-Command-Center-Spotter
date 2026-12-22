const { contextBridge, ipcRenderer } = require('electron');
const ask = ch => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('spotter', {
  state: ask('state'), set: ask('set'), editDraft: ask('edit-draft'), setCall: ask('set-call'), addClips: ask('add-clips'), removeClip: ask('remove-clip'),
  newDraft: ask('new-draft'), copyToDraft: ask('copy-to-draft'), pickDraft: ask('pick-draft'), deleteDraft: ask('delete-draft'), publish: ask('publish'),
  addByName: ask('add-by-name'), saveClip: ask('save-clip'), source: ask('source'), pickAudio: ask('pick-audio'),
  use: ask('use'), importSet: ask('import'), removeSet: ask('remove-set'), showSet: ask('show-set'),
  clip: ask('clip'), battle: ask('battle'), openClips: ask('open-clips'), copyPath: ask('copy-path'), checkUpdate: ask('check-update'), installUpdate: ask('install-update'),
  on: (ch, fn) => { if (['call', 'status', 'settings', 'seen'].includes(ch)) ipcRenderer.on(ch, (_e, d) => fn(d)); }
});
