// The Spotter's window: the calls and settings you see, and the player that makes every call.
const api = window.spotter, $ = id => document.getElementById(id);
let S = null; // last state from the app
window.played = []; // what has been said (for the sample battle's check)

// ---- Player ----
const ctx = new AudioContext({ latencyHint: 'interactive' });
const master = ctx.createGain(), limiter = ctx.createDynamicsCompressor();
limiter.threshold.value = -6; limiter.ratio.value = 12; limiter.attack.value = 0.002;
master.connect(limiter); limiter.connect(ctx.destination);
const cache = new Map(); // key -> Promise<{ buf, from, gain, sec } | null>

// Where the sound really starts, and how much to turn it up or down so every clip is about as loud.
function measure(buf) {
  const d = buf.getChannelData(0), sr = buf.sampleRate;
  let first = -1, last = 0, sum = 0, n = 0;
  for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > 0.01) { if (first < 0) first = i; last = i; } if (a > 0.02) { sum += a * a; n++; } }
  const from = Math.max(0, (first < 0 ? 0 : first) / sr - 0.01), end = first < 0 ? buf.duration : Math.min(buf.duration, last / sr + 0.05);
  return { buf, from, silent: first < 0, sec: end - from, gain: n ? Math.min(4, Math.max(0.25, 0.16 / Math.sqrt(sum / n))) : 1 };
}
function load(key, fetchBytes) {
  if (!cache.has(key)) cache.set(key, (async () => {
    try { const b = await fetchBytes(); return b ? measure(await ctx.decodeAudioData(b.slice().buffer)) : null; } catch (_) { return null; }
  })().then(r => { if (!r) cache.delete(key); return r; }));
  return cache.get(key);
}
// from: 'live' = the published set in use, 'draft' = what's on the Create page.
const setOf = from => from === 'draft' ? S.draft : S.live;
const clip = (from, id, name) => load('clip/' + from + '/' + (from === 'draft' ? S.draft.id : S.live.key) + '/' + id + '/' + name, () => api.clip(from, id, name));

function playBuffer(a, done) {
  const src = ctx.createBufferSource(), g = ctx.createGain();
  let over = false;
  const end = () => { if (over) return; over = true; clearTimeout(t); try { src.stop(); } catch (_) {} src.disconnect(); g.disconnect(); done(); };
  src.buffer = a.buf; g.gain.value = a.gain; src.connect(g); g.connect(master);
  src.onended = end;
  const t = setTimeout(end, a.sec * 1000 + 250); // in case the sound device disappears mid-call
  src.start(0, a.from, a.sec);
  return () => { over = true; clearTimeout(t); try { src.stop(); } catch (_) {} src.disconnect(); g.disconnect(); };
}
// The clips that make a call: one of its own, then the Numbers clips if it ends with a number.
// null when something it needs hasn't been recorded; the call is then left out rather than half said.
function partsFor(item) {
  const calls = setOf(item.from).calls, pick = id => { const c = calls.find(x => x.id === id); return c && c.on && c.clips.length ? { id, name: c.clips[Math.floor(Math.random() * c.clips.length)] } : null; };
  const parts = [item.clip ? { id: item.id, name: item.clip } : pick(item.id), ...(item.numbers || []).map(pick)];
  return parts.every(Boolean) ? parts : null;
}
function startItem(item, done) {
  let stopped = false, stop = null;
  const log = { id: item.id, parts: [] };
  window.played.push(log); if (window.played.length > 200) window.played.shift();
  (async () => {
    for (const p of item.parts) {
      const a = await clip(item.from, p.id, p.name);
      if (stopped) return;
      if (!a || a.silent) $('last').textContent += a ? ' (the clip is silent)' : " (the clip can't be played)";
      if (!a) continue;
      log.parts.push({ clip: p.name, sec: a.sec });
      await new Promise(res => { stop = playBuffer(a, res); });
      if (stopped) return;
    }
    done();
  })();
  return () => { stopped = true; if (stop) stop(); };
}
const queue = new CallQueue(startItem);
function call(c) {
  const parts = partsFor(c);
  $('last').textContent = 'Last call: ' + setOf(c.from).calls.find(x => x.id === c.id).name + (parts ? '' : ' (not recorded)');
  if (!parts) return;
  if (ctx.state !== 'running') ctx.resume();
  queue.push({ ...c, parts });
}
api.on('seen', t => { $('seen').textContent = 'From iRacing: ' + t + '.'; });
api.on('call', c => { if (S) call(c); });

// Get every call ready, so there's no delay the first time it's needed.
async function warm() {
  const live = S.live, draft = S.draft;
  for (const c of live.calls) if (c.on) for (const n of c.clips) await clip('live', c.id, n);
  for (const c of draft.calls) for (const n of c.clips) { const a = await clip('draft', c.id, n); const el = document.querySelector('.clip[data-key="' + CSS.escape(c.id + '/' + n) + '"]'); if (el) mark(el, a, n, c); }
}
function mark(el, a, name, c) {
  el.classList.toggle('bad', !a);
  el.querySelector('span').textContent = a ? name + ' (' + a.sec.toFixed(1) + ' s)' : name + " (can't be played)";
  el.title = a && c.group === 'cars' && a.sec > 2.5 ? 'Long for a call about a car beside you. The next call will cut it off.' : name;
}

// ---- Page ----
const GROUPS = { cars: 'Cars beside you', flags: 'Flags', race: 'Race', pit: 'Pit road', car: 'Your car', numbers: 'Numbers (for the gaps)' };
function el(tag, props, ...kids) { const e = Object.assign(document.createElement(tag), props || {}); e.append(...kids); return e; }
function drawCalls() {
  const box = $('calls'), had = document.activeElement && document.activeElement.dataset.f; box.textContent = '';
  for (const [g, title] of Object.entries(GROUPS)) {
    box.append(el('h2', { textContent: title }));
    for (const c of S.draft.calls.filter(x => x.group === g)) {
      const on = el('input', { type: 'checkbox', checked: c.on, ariaLabel: c.name + ' on' }); on.dataset.f = c.id + '/on';
      on.addEventListener('change', async () => take(await api.setCall(c.id, { on: on.checked })));
      const words = el('div', { className: 'words', textContent: '"' + c.say + '"' });
      const clips = el('div', { className: 'clips' });
      for (const n of c.clips) {
        const name = el('span', { textContent: n });
        const play = el('button', { textContent: '▶', ariaLabel: 'Play ' + n }), del = el('button', { textContent: '✕', ariaLabel: 'Remove ' + n });
        play.addEventListener('click', () => test(c, n));
        del.addEventListener('click', async () => { cache.clear(); take(await api.removeClip(c.id, n)); });
        const adj = el('button', { textContent: '✎', title: 'Change the filter', ariaLabel: 'Change ' + n }); adj.addEventListener('click', () => openRecorder(c, n));
        const chip = el('div', { className: 'clip' }, play, name, adj, del); chip.dataset.key = c.id + '/' + n; clips.append(chip);
      }
      const rec = el('button', { className: 'rec', textContent: 'Record', ariaLabel: 'Record ' + c.name }); rec.dataset.f = c.id + '/rec';
      rec.addEventListener('click', () => openRecorder(c));
      const add = el('button', { className: 'ghost', textContent: 'Add file', ariaLabel: 'Add a file for ' + c.name }); add.dataset.f = c.id + '/add';
      add.addEventListener('click', async () => take(await api.addClips(c.id)));
      clips.append(rec, add);
      box.append(el('div', { className: 'call' + (c.on ? '' : ' off') }, on, el('div', {}, el('div', { className: 'n', textContent: c.name }), el('div', { className: 'w', textContent: c.when })), words, clips));
    }
  }
  if (had) { const f = box.querySelector('[data-f="' + CSS.escape(had) + '"]'); if (f) f.focus(); }
}
function test(c, name, from) { queue.clear(); call({ from: from || 'draft', id: c.id, group: c.group, clip: name }); }
// Race page: what's in the published set in use. Nothing here can be edited.
function drawLive() {
  const u = $('use'), L = S.live; u.textContent = '';
  for (const p of S.published) { const o = new Option(p.ok ? p.name + (p.at ? '  (' + new Date(p.at).toLocaleDateString() + ')' : '') : p.name + ' (changed after publishing, not usable)', p.key); o.disabled = !p.ok; u.append(o); }
  u.append(new Option(S.published.length ? 'None (silent)' : 'Nothing published yet', '')); u.value = L.key;
  $('problem').hidden = !L.problem; $('problem').textContent = L.problem;
  const mine = L.key.startsWith('mine/'); $('showSet').hidden = $('removeSet').hidden = !mine;
  $('setHint').textContent = L.key ? 'Published sets are locked. To change something, edit a draft on the Create page and publish it as a new version.' : 'The Spotter is silent until you publish a set. Record your calls on the Create page, then press Publish.';
  const box = $('liveCalls'); box.textContent = ''; box.className = 'locked'; if (!L.key) return;
  for (const [g, title] of Object.entries(GROUPS)) {
    box.append(el('h2', { textContent: title }));
    for (const c of L.calls.filter(x => x.group === g)) {
      const says = !c.on ? 'Off' : c.clips.length ? c.clips.join(', ') : 'Not recorded', can = c.on && c.clips.length;
      const t = el('button', { className: 'ghost', textContent: 'Play', ariaLabel: 'Play ' + c.name, disabled: !can }); t.addEventListener('click', () => test(c, null, 'live'));
      box.append(el('div', { className: 'call' + (can ? '' : ' off') }, el('div', {}, el('div', { className: 'n', textContent: c.name }), el('div', { className: 'w', textContent: c.when })), el('div', { textContent: says }), t));
    }
  }
}
function drawDraft() {
  const d = $('draftPick'); d.textContent = ''; for (const x of S.drafts) d.append(new Option(x.name, x.id)); d.value = S.draft.id;
  $('draftName').value = S.draft.name;
  for (const id of ['stillEverySec', 'gapEveryLaps']) $(id).value = S.draft[id];
  const need = S.draft.calls.filter(c => c.on), have = need.filter(c => c.clips.length).length;
  $('progress').textContent = have + ' of ' + need.length + ' calls recorded';
  drawCalls();
}
function drawStatus(s) {
  S.status = s;
  $('status').className = !s.enabled ? 'muted' : s.connected ? 'on' : '';
  $('statusText').textContent = !s.enabled ? 'Muted' : s.connected ? 'Connected to iRacing' : s.problem ? "Can't read iRacing: " + s.problem : 'Waiting for iRacing';
  $('mute').textContent = s.enabled ? 'Mute' : 'Unmute';
  $('battle').textContent = s.battle ? 'Stop the sample' : 'Play a sample battle';
  $('seen').hidden = !s.connected; if (!s.connected) $('seen').textContent = '';
  drawUpdate(s);
}
function drawUpdate(s) {
  const u = s.update, v = 'Version ' + S.version + '. ';
  const text = {
    off: 'Updates work in the installed app.', idle: s.connected ? 'Updates wait until you leave iRacing.' : '', checking: 'Looking for a newer version…', current: 'This is the newest version.',
    downloading: 'Downloading ' + u.version + ' (' + u.percent + '%)', ready: u.version + ' is ready to install.', installing: 'Installing ' + u.version + '…',
    error: "Couldn't get the update. It tries again in a few hours, or press Check now."
  };
  $('updateText').textContent = v + text[u.step];
  $('updateText').title = u.text || '';
  $('updateCheck').disabled = s.connected || !['idle', 'current', 'error'].includes(u.step);
  $('updateBar').hidden = u.step !== 'ready';
  $('updateReady').textContent = 'Spotter ' + u.version + ' is ready.' + (s.connected ? ' You can update after you leave iRacing.' : '');
  $('updateNow').disabled = s.connected;
}
async function drawOutputs() {
  const all = await navigator.mediaDevices.enumerateDevices(), m = $('mic'), mics = all.filter(d => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
  const def = all.find(d => d.kind === 'audiooutput' && d.deviceId === 'default'), usual = def ? def.label.replace(/^Default - /, '') : '';
  m.textContent = ''; m.append(new Option('Windows default', '')); mics.forEach((d, i) => m.append(new Option(d.label || 'Microphone ' + (i + 1), d.deviceId))); m.value = S.settings.mic; if (m.selectedIndex < 0) m.value = '';
  const o = $('output'), list = all.filter(d => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
  o.textContent = ''; o.append(new Option('Windows default' + (usual ? ': ' + usual : ''), ''));
  list.forEach((d, i) => o.append(new Option(d.label || 'Output ' + (i + 1), d.deviceId)));
  if (S.settings.output && !list.some(d => d.deviceId === S.settings.output)) o.append(new Option('Not plugged in (using the default)', S.settings.output));
  o.value = S.settings.output;
  try { await ctx.setSinkId(list.some(d => d.deviceId === S.settings.output) ? S.settings.output : ''); $('outNote').textContent = ''; }
  catch (e) { $('outNote').textContent = "Couldn't use that sound device: " + e.message; }
}
// The sound clock only moves while Windows is really taking sound from us.
async function soundRuns() {
  ctx.resume().catch(() => {});
  const t = ctx.currentTime; for (let i = 0; i < 10; i++) { await new Promise(r => setTimeout(r, 100)); if (ctx.currentTime > t) return true; }
  return false;
}
async function reopen() { try { await ctx.setSinkId({ type: 'none' }); } catch (_) {} await drawOutputs(); }
// Two beeps the same way every call is played, so a silent clip can be told apart from the wrong sound device.
async function testTone() {
  const n = $('outNote'); queue.clear();
  if (!await soundRuns()) { await reopen(); }
  const works = await soundRuns(), sr = ctx.sampleRate, b = ctx.createBuffer(1, sr, sr), d = b.getChannelData(0);
  for (let i = 0; i < sr; i++) d[i] = i % (sr / 2) < sr * 0.35 ? 0.3 * Math.sin(2 * Math.PI * 660 * i / sr) : 0;
  playBuffer(measure(b), () => {});
  n.textContent = S.settings.volume < 0.05 ? 'The Spotter\'s volume is all the way down.' : !works ? 'Windows isn\'t letting the Spotter play sound on this device. Pick another one.'
    : 'Two beeps played on ' + $('output').selectedOptions[0].text + '. If you didn\'t hear them, pick another device, or look for Spotter in Windows\' volume mixer.';
}
function apply() {
  const s = S.settings;
  master.gain.value = s.volume; document.documentElement.dataset.theme = s.theme; document.body.style.zoom = s.textScale;
  for (const id of ['volume', 'theme', 'textScale']) $(id).value = s[id];
  $('openWindow').checked = s.openWindow;
}
function take(r) { S = r.state || r; drawLive(); drawDraft(); drawStatus(S.status); warm(); return r.result; }
async function refresh() { take(await api.state()); }
async function set(patch) { S.settings = await api.set(patch); apply(); }
let at = 'race';
function tab(name) { at = name; for (const t of ['race', 'create', 'setup']) { $('pane-' + t).hidden = t !== name; $('tab-' + t).setAttribute('aria-selected', t === name); } }
const note = t => { $('pubNote').textContent = t; };
async function publish() {
  const b = $('publish'); b.disabled = true;
  try {
    for (const c of S.draft.calls) for (const n of c.clips) if (!await clip('draft', c.id, n)) { note('Not published: "' + n + '" on ' + c.name + " can't be played. Remove it or use another file."); return; }
    note('Publishing…');
    const r = take(await api.publish());
    if (r.error) { note('Not published: ' + r.error); return; }
    note('Published ' + r.name + '. It\'s locked, and the Spotter is using it now.' + (r.silent ? ' ' + r.silent + ' calls have no recording and stay silent.' : ''));
  } catch (e) { note('Not published: ' + e.message); } finally { b.disabled = false; }
}

window.ready = (async () => {
  S = await api.state();
  apply(); take(S); tab('race'); drawOutputs();
  document.querySelectorAll('[role=tab]').forEach(b => b.addEventListener('click', () => tab(b.dataset.tab)));
  $('volume').addEventListener('input', e => { S.settings.volume = master.gain.value = Number(e.target.value); });
  $('volume').addEventListener('change', e => set({ volume: Number(e.target.value) }));
  $('textScale').addEventListener('change', e => set({ textScale: Number(e.target.value) }));
  $('theme').addEventListener('change', e => set({ theme: e.target.value }));
  $('openWindow').addEventListener('change', e => set({ openWindow: e.target.checked }));
  $('output').addEventListener('change', async e => { await set({ output: e.target.value }); await drawOutputs(); const c = S.live.calls.find(x => x.clips.length); if (c) test(c, null, 'live'); });
  $('mic').addEventListener('change', e => set({ mic: e.target.value }));
  $('mute').addEventListener('click', () => set({ enabled: !S.settings.enabled }));
  $('battle').addEventListener('click', () => { ctx.resume(); queue.clear(); api.battle(at === 'create' ? 'draft' : 'live'); });
  $('copyPath').addEventListener('click', async () => { await api.copyPath(); $('copied').textContent = 'Copied'; });
  $('testTone').addEventListener('click', testTone);
  $('updateCheck').addEventListener('click', () => api.checkUpdate());
  $('updateNow').addEventListener('click', () => api.installUpdate());
  // Race page
  $('use').addEventListener('change', async e => take(await api.use(e.target.value)));
  $('copySet').addEventListener('click', async () => { take(await api.copyToDraft(S.live.key)); tab('create'); });
  $('importSet').addEventListener('click', async () => { const r = take(await api.importSet()); if (r) $('setHint').textContent = r.text; });
  $('showSet').addEventListener('click', () => api.showSet(S.live.key));
  $('removeSet').addEventListener('click', async () => take(await api.removeSet(S.live.key)));
  // Create page
  $('draftPick').addEventListener('change', async e => take(await api.pickDraft(e.target.value)));
  $('draftName').addEventListener('change', async e => take(await api.editDraft({ name: e.target.value })));
  $('newDraft').addEventListener('click', async () => take(await api.newDraft()));
  $('deleteDraft').addEventListener('click', async () => take(await api.deleteDraft()));
  for (const id of ['stillEverySec', 'gapEveryLaps']) $(id).addEventListener('change', async e => take(await api.editDraft({ [id]: Number(e.target.value) })));
  $('byName').addEventListener('click', async () => { const r = take(await api.addByName()); if (r) note((r.added.length ? 'Added: ' + r.added.join(', ') + '. ' : '') + (r.unknown.length ? 'No call has these names: ' + r.unknown.join(', ') + '.' : '')); });
  $('openClips').addEventListener('click', () => api.openClips());
  $('publish').addEventListener('click', publish);
  api.on('status', s => { if (!s.enabled && S.status.enabled) queue.clear(); drawStatus(s); });
  api.on('settings', s => { S.settings = s; apply(); });
  navigator.mediaDevices.addEventListener('devicechange', drawOutputs);
  window.addEventListener('focus', refreshClips);
})();
// Clips dropped into the clips folder show up when you come back to the window.
async function refreshClips() { const st = await api.state(), k = x => JSON.stringify(x.draft.calls.map(c => c.clips)); if (k(st) !== k(S)) take(st); }
