const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, nativeImage, dialog, shell, clipboard } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CALLS, BY_ID, CallEngine, numberClips, battleAt, BATTLE_SEC } = require('./calls');
const { Store, AUDIO, EXT } = require('./store');
const { Updater } = require('./updater');
const { seenText } = require('./iracing');

const SMOKE = process.argv.includes('--smoke'); // automatic check: plays the sample battle, writes a report, quits
const MUTE_HOTKEY = 'CommandOrControl+Shift+K';
const ICON = path.join(__dirname, '..', 'assets', 'icon.png');
if (SMOKE) app.commandLine.appendSwitch('use-fake-device-for-media-stream');
if (SMOKE) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'spotter-smoke-')));

let crashShown = false;
function reportCrash(err) {
  const text = new Date().toISOString() + ' (version ' + app.getVersion() + '): ' + ((err && err.stack) || err) + '\n';
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), text); } catch (_) {}
  console.error(text);
  if (SMOKE) return app.exit(1);
  if (!crashShown) { crashShown = true; dialog.showErrorBox('Spotter hit a problem', String((err && err.message) || err) + '\n\nDetails are in crash.log in %APPDATA%\\Spotter.'); }
}
process.on('uncaughtException', reportCrash);
process.on('unhandledRejection', reportCrash);

let store, tray, win = null, quitting = false;
let sim = null, connected = false, problem = ''; // problem: why iRacing can't be read, shown in the window
const engine = new CallEngine();
let updater = null; // only in the installed app
let live = null; // the set the Spotter races with
let battle = null; // { engine, start, from } while the sample battle plays; from: 'live' (the set in use) or 'draft' (Create page)

const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

// ---- iRacing ----
function lookForSim() {
  if (connected || process.platform !== 'win32') return;
  let now = '';
  try {
    if (!sim) sim = require('./iracing').create();
    if (sim.connect()) setConnected(true);
  } catch (e) { now = String((e && e.message) || e).split('\n')[0]; console.error(e); }
  if (now !== problem) { problem = now; send('status', status()); }
}
function setConnected(on) {
  if (on === connected) return;
  connected = on; engine.reset(); send('status', status()); rebuildTray();
  if (updater) updater.racing(on);
}
let quietSince = 0, seenAt = 0;
function tick() {
  const now = Date.now();
  if (battle) {
    const sec = (now - battle.start) / 1000;
    if (sec > BATTLE_SEC) { battle = null; send('status', status()); }
    else make(battle.engine.update(battleAt(sec), now, battle.set), battle.set, battle.from);
  }
  if (!connected) return;
  if (!sim.connected()) { sim.stop(); return setConnected(false); }
  const s = sim.read();
  // iRacing closed without saying so: after 10 s with no data, go back to looking for it.
  if (!s) { quietSince = quietSince || now; if (now - quietSince > 10000) { quietSince = 0; sim.stop(); setConnected(false); } return; }
  quietSince = 0;
  if (now - seenAt >= 500) { seenAt = now; send('seen', seenText(s)); }
  const calls = engine.update(s, now, live);
  if (!battle && store.settings.enabled) make(calls, live, 'live');
}
// Hand the calls that are switched on to the page, which plays them.
function make(calls, set, from) {
  for (const c of calls) if (set.calls[c.id].on) send('call', { from, id: c.id, group: BY_ID[c.id].group, numbers: c.number == null ? null : numberClips(c.number) });
}

// ---- Window and tray ----
function status() { return { connected, problem, battle: !!battle, enabled: store.settings.enabled, update: updater ? updater.status : { step: 'off' } }; }
// A set as the page needs it: every call with its clip names (the audio is fetched separately).
function forPage(set, clips) {
  return { name: set.name, fx: set.fx, stillEverySec: set.stillEverySec, gapEveryLaps: set.gapEveryLaps, calls: CALLS.map(c => ({ ...c, ...set.calls[c.id], clips: clips(c.id) })) };
}
function state() {
  live = store.live();
  return {
    version: app.getVersion(), settings: store.settings, status: status(),
    live: { ...forPage(live, id => (live.calls[id].clips || []).map(c => c.name)), key: live.key, problem: live.problem },
    published: store.published(), drafts: store.drafts(), draft: { ...forPage(store.draft(), id => store.clips(id)), id: store.settings.draft }
  };
}
function createWindow() {
  const k = store.settings.textScale;
  win = new BrowserWindow({
    show: false, width: Math.round(860 * k), height: Math.round(660 * k), minWidth: 640, minHeight: 480, title: 'Spotter ' + app.getVersion(), icon: ICON, autoHideMenuBar: true,
    backgroundColor: store.settings.theme === 'light' ? '#f5f7fb' : '#0b0d10',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
  });
  const wa = require('electron').screen.getPrimaryDisplay().workArea, b = win.getBounds();
  if (b.width > wa.width || b.height > wa.height) { win.setSize(Math.min(b.width, wa.width), Math.min(b.height, wa.height)); win.center(); }
  win.loadFile(path.join(__dirname, 'page', 'spotter.html'));
  win.on('page-title-updated', e => e.preventDefault());
  // This window plays the calls, so closing it only hides it. Quit from the tray icon.
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.webContents.on('render-process-gone', () => { if (!quitting) setTimeout(() => win.reload(), 500); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
}
function showWindow() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function setEnabled(on) { store.set({ enabled: on }); send('settings', store.settings); send('status', status()); rebuildTray(); }
function rebuildTray() {
  if (!tray) return;
  tray.setToolTip('Spotter ' + app.getVersion() + (store.settings.enabled ? (connected ? ' (connected to iRacing)' : ' (waiting for iRacing)') : ' (muted)'));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Spotter', click: showWindow },
    { label: store.settings.enabled ? 'Mute (Ctrl+Shift+K)' : 'Unmute (Ctrl+Shift+K)', click: () => setEnabled(!store.settings.enabled) },
    ...(updater && updater.status.step === 'ready' ? [{ label: 'Restart and update to ' + updater.status.version, enabled: !connected, click: () => updater.install() }] : []),
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]));
}

function startUpdater() {
  if (!app.isPackaged || process.platform !== 'win32') return;
  const { autoUpdater, CancellationToken } = require('electron-updater');
  updater = new Updater({ auto: autoUpdater, busy: () => connected, newToken: () => new CancellationToken(), changed: () => { send('status', status()); rebuildTray(); } });
  updater.start();
}

// ---- Page requests ----
function startBattle(from) { battle = { engine: new CallEngine(), start: Date.now(), from, set: from === 'draft' ? store.draft() : store.live() }; }
const bytes = f => new Uint8Array(fs.readFileSync(f));
function handlers() {
  ipcMain.handle('state', state);
  ipcMain.handle('set', (_e, patch) => { store.set(patch); send('status', status()); rebuildTray(); return store.settings; });
  const h = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => { const r = await fn(...a); return { state: state(), result: r }; });
  // Create page: everything here changes the draft only.
  h('edit-draft', patch => store.editDraft(patch));
  h('set-call', (id, patch) => store.setCall(id, patch));
  h('new-draft', () => { store.newDraft('My spotter'); });
  h('copy-to-draft', key => store.copyToDraft(key));
  h('pick-draft', id => { if (store.drafts().some(d => d.id === id)) store.set({ draft: id }); });
  h('delete-draft', async () => {
    const name = store.draft().name;
    const r = await dialog.showMessageBox(win, { type: 'question', message: 'Delete the draft "' + name + '"?', detail: 'Its clips go to the Recycle Bin. Sets you already published stay.', buttons: ['Delete draft', 'Cancel'], defaultId: 1, cancelId: 1 });
    if (r.response !== 0) return;
    await shell.trashItem(store.draftFolder());
    const left = store.drafts(); if (left.length) store.set({ draft: left[0].id }); else store.newDraft('My spotter');
  });
  h('add-clips', async id => {
    if (!BY_ID[id]) return;
    const r = await dialog.showOpenDialog(win, { title: 'Clips for "' + BY_ID[id].name + '"', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Audio', extensions: AUDIO.map(x => x.slice(1)) }] });
    if (!r.canceled) for (const f of r.filePaths) store.addClip(id, f);
  });
  h('remove-clip', (id, name) => store.removeClip(id, name));
  h('publish', () => { try { return store.publish(); } catch (e) { return { error: e.message }; } });
  h('add-by-name', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Files named after the calls, like "car left.wav"', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Audio', extensions: AUDIO.map(x => x.slice(1)) }] });
    return r.canceled ? null : store.addByName(r.filePaths);
  });
  // Recorder: the clip as it will play, the recording behind it, and the filter used.
  h('save-clip', (id, was, data, raw, fx) => store.saveClip(id, was, Buffer.from(data), Buffer.from(raw), fx));
  ipcMain.handle('source', (_e, id, name) => { const r = store.source(id, name); return r && { data: new Uint8Array(r.data), fx: r.fx }; });
  ipcMain.handle('pick-audio', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a clip', properties: ['openFile'], filters: [{ name: 'Audio', extensions: AUDIO.map(x => x.slice(1)) }] });
    return r.canceled ? null : { name: path.basename(r.filePaths[0]), data: bytes(r.filePaths[0]) };
  });
  // Race page: choosing between published sets.
  h('use', key => { if (key === '' || store.published().some(p => p.key === key && p.ok)) store.set({ use: key }); });
  h('import', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Add a published set', properties: ['openFile'], filters: [{ name: 'Spotter set', extensions: [EXT.slice(1)] }] });
    if (r.canceled) return null;
    const res = store.importSet(r.filePaths[0]); if (res.ok) store.set({ use: res.key });
    return res;
  });
  h('remove-set', async key => {
    const p = store.published().find(x => x.key === key && !x.builtIn); if (!p) return;
    const r = await dialog.showMessageBox(win, { type: 'question', message: 'Remove ' + p.name + '?', detail: 'It goes to the Recycle Bin.', buttons: ['Remove', 'Cancel'], defaultId: 1, cancelId: 1 });
    if (r.response !== 0) return;
    const f = store.publishedFile(key); fs.chmodSync(f, 0o666); await shell.trashItem(f);
    if (store.settings.use === key) store.set({ use: '' });
  });
  ipcMain.handle('show-set', (_e, key) => { const f = store.publishedFile(key); if (f) shell.showItemInFolder(f); });
  ipcMain.handle('clip', (_e, from, id, name) => { if (from === 'live') { const b = store.liveClip(id, name); return b ? new Uint8Array(b) : null; } const f = store.clipPath(id, name); return f ? bytes(f) : null; });
  ipcMain.handle('battle', (_e, from) => { if (battle) battle = null; else startBattle(from); send('status', status()); return !!battle; });
  ipcMain.handle('open-clips', () => { for (const c of CALLS) fs.mkdirSync(path.join(store.clipDir(), c.id), { recursive: true }); return shell.openPath(store.clipDir()); });
  ipcMain.handle('check-update', () => { if (updater) updater.check(); });
  ipcMain.handle('install-update', () => !!updater && updater.install());
  ipcMain.handle('copy-path', () => clipboard.writeText(process.execPath));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); if (sim && connected) sim.stop(); });
  app.on('window-all-closed', () => {});
  app.whenReady().then(async () => {
    store = new Store(app.getPath('userData'), path.join(__dirname, '..', 'assets', 'sets'));
    live = store.live();
    handlers();
    createWindow();
    const icon = nativeImage.createFromPath(ICON);
    tray = new Tray(icon.resize({ width: 16, height: 16 }));
    tray.on('click', showWindow);
    rebuildTray();
    globalShortcut.register(MUTE_HOTKEY, () => setEnabled(!store.settings.enabled));
    if (SMOKE) return require('./smoke').run({ app, win, store, startBattle, lookForSim, tick: setInterval(tick, 50) });
    lookForSim();
    startUpdater();
    setInterval(tick, 50);
    setInterval(lookForSim, 3000);
    // Already racing (e.g. started by Racing Command Center with the session): stay on the taskbar, off the game.
    if (store.settings.openWindow) { if (connected) win.minimize(); else win.showInactive(); }
  });
}
