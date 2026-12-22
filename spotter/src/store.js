// The Spotter's files, in its own app-data folder (%APPDATA%\Spotter):
//   spotter.json          this PC's settings (volume, sound device, which set is in use...)
//   drafts\<id>\          a set being made on the Create page: draft.json + clips\<call>\ audio files,
//                         and raw\<call>\ the recordings as they were before any filter, with the filter used
//   published\*.spotter   published sets. One locked file each: clips and settings, plus a checksum.
// The Spotter only ever races with a published set (with none, it stays silent).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { CALLS, BY_ID, matchName } = require('./calls');
const { NONE } = require('./page/effects');

const DEFAULTS = { enabled: true, volume: 0.9, output: '', mic: '', openWindow: true, theme: 'dark', textScale: 1.5, use: '', draft: '' };
const CONTENT = { stillEverySec: 4, gapEveryLaps: 1 }; // settings that belong to a set
const AUDIO = ['.mp3', '.wav', '.ogg', '.m4a', '.flac'];
const EXT = '.spotter';
const sha = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } };
const safeName = s => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 60);
const isAudio = f => AUDIO.includes(path.extname(f).toLowerCase());

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 2)); fs.renameSync(file + '.tmp', file);
}
const cleanFx = f => Object.fromEntries(Object.keys(NONE).map(k => [k, f && Number.isFinite(f[k]) ? Math.max(-100, Math.min(100, f[k])) : NONE[k]]));
// Fill in anything missing, drop anything unknown.
function cleanContent(d) {
  const out = { name: safeName(d && d.name) || 'My spotter', calls: {} };
  for (const k of Object.keys(CONTENT)) out[k] = d && typeof d[k] === typeof CONTENT[k] ? d[k] : CONTENT[k];
  for (const c of CALLS) { const s = (d && d.calls && d.calls[c.id]) || {}; out.calls[c.id] = { on: s.on !== false }; }
  out.fx = cleanFx(d && d.fx); // the filter last used, so the next recording matches
  return out;
}

class Store {
  // bundled: folder of published sets that ship inside the app (assets/sets).
  constructor(dir, bundled) {
    this.file = path.join(dir, 'spotter.json'); this.draftDir = path.join(dir, 'drafts'); this.pubDir = path.join(dir, 'published'); this.bundled = bundled || null;
    this.settings = { ...DEFAULTS, ...(readJson(this.file) || {}) };
    this.cache = new Map();
    if (!this.drafts().length) this.newDraft('My spotter');
    if (!this.drafts().some(d => d.id === this.settings.draft)) this.set({ draft: this.drafts()[0].id });
    // A set that ships inside the app is used from the first start.
    if (!fs.existsSync(this.file) || this.settings.use === '') { const b = this.published().find(p => p.builtIn && p.ok); if (b && !this.settings.pickedPlain) this.set({ use: b.key }); }
  }
  set(patch) {
    for (const k of Object.keys(patch || {})) if (k in DEFAULTS) this.settings[k] = patch[k];
    if ('use' in (patch || {})) this.settings.pickedPlain = patch.use === '';
    writeJson(this.file, this.settings);
  }

  // ---- Drafts ----
  _draft(id) { return /^[a-z0-9]+$/.test(id || '') ? path.join(this.draftDir, id) : null; }
  drafts() {
    let ids = []; try { ids = fs.readdirSync(this.draftDir); } catch (_) {}
    return ids.map(id => ({ id, d: readJson(path.join(this.draftDir, id, 'draft.json')) })).filter(x => x.d).map(x => ({ id: x.id, name: cleanContent(x.d).name })).sort((a, b) => a.name.localeCompare(b.name));
  }
  newDraft(name, from) {
    const id = Date.now().toString(36) + crypto.randomBytes(3).toString('hex'), names = this.drafts().map(d => d.name);
    let base = safeName(name) || 'My spotter', use = base;
    for (let n = 2; names.includes(use); n++) use = base + ' ' + n;
    writeJson(path.join(this.draftDir, id, 'draft.json'), cleanContent({ ...(from || {}), name: use }));
    this.set({ draft: id });
    return id;
  }
  draft(id = this.settings.draft) { const d = this._draft(id); return cleanContent(d && readJson(path.join(d, 'draft.json'))); }
  editDraft(patch) {
    const id = this.settings.draft, d = this.draft(id);
    if (typeof patch.name === 'string' && safeName(patch.name)) d.name = safeName(patch.name);
    for (const k of Object.keys(CONTENT)) if (typeof patch[k] === typeof CONTENT[k]) d[k] = patch[k];
    if (patch.fx) d.fx = cleanFx(patch.fx);
    writeJson(path.join(this._draft(id), 'draft.json'), d);
  }
  setCall(call, patch) {
    if (!BY_ID[call]) return;
    const id = this.settings.draft, d = this.draft(id);
    if (typeof patch.on === 'boolean') d.calls[call].on = patch.on;
    writeJson(path.join(this._draft(id), 'draft.json'), cleanContent(d));
  }
  // The clips are simply the audio files in the draft's clips\<call> folder, so dropping files there works too.
  clipDir(id = this.settings.draft) { return path.join(this._draft(id), 'clips'); }
  clips(call, id) { if (!BY_ID[call]) return []; try { return fs.readdirSync(path.join(this.clipDir(id), call)).filter(isAudio).sort(); } catch (_) { return []; } }
  clipPath(call, name, id) { return this.clips(call, id).includes(name) ? path.join(this.clipDir(id), call, name) : null; }
  // Copies the file in, so moving or deleting the original doesn't matter. Never replaces another clip.
  addClip(call, from) { return BY_ID[call] && isAudio(from) ? this._putClip(call, path.basename(from), fs.readFileSync(from)) : null; }
  // Adds files named after calls ("car left.wav") to those calls. Returns what went where.
  addByName(files) {
    const added = [], unknown = [];
    for (const f of files) { const id = matchName(path.basename(f)); if (id && this.addClip(id, f)) added.push(BY_ID[id].name); else unknown.push(path.basename(f)); }
    return { added, unknown };
  }
  // The recording behind a clip and the filter on it, so it can be changed again without losing quality.
  _raw(call, name) { return path.join(this._draft(this.settings.draft), 'raw', call, name); }
  source(call, name) {
    const f = this.clipPath(call, name); if (!f) return null;
    const raw = this._raw(call, name), fx = readJson(raw + '.json');
    return fx && fs.existsSync(raw) ? { data: fs.readFileSync(raw), fx: cleanFx(fx) } : { data: fs.readFileSync(f), fx: { ...NONE } };
  }
  // was: the clip being changed (it's replaced); otherwise a new one is added.
  saveClip(call, was, data, raw, fx) {
    if (!BY_ID[call]) return null;
    let name;
    if (was && this.clipPath(call, was)) {
      name = path.basename(was, path.extname(was)) + '.wav';
      if (name === was) fs.writeFileSync(this.clipPath(call, was), data); else { name = this._putClip(call, name, data); this.removeClip(call, was); }
    } else name = this._putClip(call, BY_ID[call].name + '.wav', data);
    const r = this._raw(call, name); fs.mkdirSync(path.dirname(r), { recursive: true });
    fs.writeFileSync(r, raw); writeJson(r + '.json', cleanFx(fx));
    this.editDraft({ fx });
    return name;
  }
  _putClip(call, file, data) {
    const ext = path.extname(file), base = safeName(path.basename(file, ext)) || 'clip', dir = path.join(this.clipDir(), call);
    fs.mkdirSync(dir, { recursive: true });
    let name = base + ext;
    for (let n = 2; fs.existsSync(path.join(dir, name)); n++) name = base + ' ' + n + ext;
    fs.writeFileSync(path.join(dir, name), data);
    return name;
  }
  removeClip(call, name) { const p = this.clipPath(call, name); if (!p) return; fs.unlinkSync(p); for (const e of ['', '.json']) fs.rmSync(this._raw(call, name) + e, { force: true }); }
  draftFolder(id = this.settings.draft) { return this._draft(id); }

  // ---- Published sets ----
  _load(file) {
    let st; try { st = fs.statSync(file); } catch (_) { return null; }
    const stamp = st.mtimeMs + '/' + st.size, had = this.cache.get(file);
    if (had && had.stamp === stamp) return had.set;
    let set = null;
    const w = readJson(file);
    if (w && w.spotterSet === 1 && typeof w.content === 'string' && sha(w.content) === w.sha256) { try { set = JSON.parse(w.content); } catch (_) {} }
    this.cache.set(file, { stamp, set });
    return set;
  }
  _files() {
    const list = (dir, builtIn) => { try { return fs.readdirSync(dir).filter(f => f.endsWith(EXT)).map(f => ({ key: (builtIn ? 'app/' : 'mine/') + f, file: path.join(dir, f), builtIn })); } catch (_) { return []; } };
    return [...list(this.pubDir, false), ...(this.bundled ? list(this.bundled, true) : [])];
  }
  published() {
    return this._files().map(f => { const s = this._load(f.file); return { key: f.key, builtIn: f.builtIn, ok: !!s, name: s ? s.name + ' v' + s.version : path.basename(f.file, EXT), at: s ? s.publishedAt : '' }; })
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }
  publishedFile(key) { const f = this._files().find(x => x.key === key); return f ? f.file : null; }
  // Locks the draft as it is now into a new file. An existing published file is never written to: the next one is v2, v3...
  publish() {
    const d = this.draft(), content = { ...d, calls: {} };
    for (const c of CALLS) content.calls[c.id] = { ...d.calls[c.id], clips: this.clips(c.id).map(n => ({ name: n, data: fs.readFileSync(this.clipPath(c.id, n)).toString('base64') })) };
    if (!CALLS.some(c => content.calls[c.id].clips.length)) throw new Error('Record or add at least one clip first.');
    fs.mkdirSync(this.pubDir, { recursive: true });
    const same = this._files().map(f => this._load(f.file)).filter(s => s && s.name === d.name);
    let version = Math.max(0, ...same.map(s => s.version)) + 1, file;
    while (fs.existsSync(file = path.join(this.pubDir, d.name + ' v' + version + EXT))) version++;
    Object.assign(content, { version, publishedAt: new Date().toISOString() });
    const text = JSON.stringify(content);
    fs.writeFileSync(file, JSON.stringify({ spotterSet: 1, sha256: sha(text), content: text }), { flag: 'wx' });
    fs.chmodSync(file, 0o444); // marks it read-only in Windows
    const key = 'mine/' + path.basename(file);
    this.set({ use: key });
    return { key, name: d.name + ' v' + version, silent: CALLS.filter(c => d.calls[c.id].on && !content.calls[c.id].clips.length).length };
  }
  importSet(from) {
    const s = this._load(from);
    if (!s) return { ok: false, text: 'That file isn\'t a published set, or it was changed after publishing.' };
    fs.mkdirSync(this.pubDir, { recursive: true });
    const name = safeName(s.name) + ' v' + s.version;
    const twin = this._files().find(f => { const x = this._load(f.file); return x && x.name === s.name && x.version === s.version; });
    if (twin) {
      const same = readJson(twin.file).sha256 === readJson(from).sha256;
      return { ok: same, key: same ? twin.key : null, text: same ? name + ' is already here.' : 'There\'s already a different ' + name + ' here. Remove that one first.' };
    }
    const to = path.join(this.pubDir, name + EXT);
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL); fs.chmodSync(to, 0o444);
    return { ok: true, key: 'mine/' + path.basename(to), text: 'Added ' + name + '.' };
  }
  // A new draft with a published set's clips and settings. The published set stays as it is.
  copyToDraft(key) {
    const s = key ? this._load(this.publishedFile(key) || '') : null;
    this.newDraft(s ? s.name : 'My spotter', s);
    if (s) for (const c of CALLS) for (const k of ((s.calls[c.id] || {}).clips || [])) if (isAudio(k.name)) this._putClip(c.id, k.name, Buffer.from(k.data, 'base64'));
  }
  // What the Spotter races with: the published set in use, or nothing at all.
  live() {
    const s = this.settings.use ? this._load(this.publishedFile(this.settings.use) || '') : null;
    if (!s) return { ...cleanContent({ name: 'Nothing published' }), key: '', problem: this.settings.use ? 'The set you were using is missing or was changed after publishing, so the Spotter is silent. Pick another one.' : '' };
    const out = { ...cleanContent(s), name: s.name + ' v' + s.version, key: this.settings.use, problem: '' };
    for (const c of CALLS) out.calls[c.id].clips = ((s.calls[c.id] || {}).clips || []);
    return out;
  }
  liveClip(call, name) { const c = ((this.live().calls[call] || {}).clips || []).find(x => x.name === name); return c ? Buffer.from(c.data, 'base64') : null; }
}
module.exports = { Store, AUDIO, EXT };
