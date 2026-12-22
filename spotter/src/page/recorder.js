// The recorder: record a call with the microphone (or use a file), put a filter on it, play it, save it.
// The filter is applied to a copy, so any clip can be changed again later from its original recording.
const R = { call: null, was: null, raw: null, media: null, stop: null, busy: false };
const SLIDERS = { speed: 'fxSpeed', pitch: 'fxPitch', tone: 'fxTone', radio: 'fxRadio', static: 'fxStatic', helmet: 'fxHelmet' };
const say = (t, bad) => { $('rcNote').textContent = t; $('rcNote').classList.toggle('bad', !!bad); };

async function decode(bytes) { // any audio file -> one channel of samples
  const b = await ctx.decodeAudioData(bytes.slice().buffer), x = new Float32Array(b.length);
  for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) x[i] += d[i] / b.numberOfChannels; }
  return { x, sr: b.sampleRate };
}
const getFx = () => Object.fromEntries(Object.entries(SLIDERS).map(([k, id]) => [k, Number($(id).value)]));
function setFx(fx) { for (const [k, id] of Object.entries(SLIDERS)) if (k in fx) $(id).value = fx[k]; drawFx(); }
function drawFx() {
  const f = getFx(), pc = v => v ? v + '%' : 'off';
  $('fxSpeedOut').textContent = f.speed ? Math.abs(f.speed) + (f.speed > 0 ? '% faster' : '% slower') : 'as recorded';
  $('fxPitchOut').textContent = f.pitch ? Math.abs(f.pitch) + (f.pitch > 0 ? ' higher' : ' lower') : 'as recorded';
  $('fxToneOut').textContent = f.tone ? Math.abs(f.tone) + (f.tone > 0 ? ' brighter' : ' deeper') : 'as recorded';
  $('fxRadioOut').textContent = pc(f.radio); $('fxStaticOut').textContent = pc(f.static); $('fxHelmetOut').textContent = pc(f.helmet);
  for (const b of $('rcPresets').children) b.setAttribute('aria-pressed', Object.entries(Effects.PRESETS[b.dataset.i].fx).every(([k, v]) => v === f[k]));
}
function drawButtons() {
  const on = !!R.media; $('rcRec').textContent = on ? 'Stop' : R.raw ? 'Record again' : 'Record'; $('rcRec').classList.toggle('on', on);
  for (const id of ['rcPlay', 'rcSave', 'rcNext', 'fxAll']) $(id).disabled = R.busy || on || (id !== 'fxAll' && !R.raw);
  $('rcFile').disabled = R.busy || on; $('rcNext').hidden = !!R.was;
}
async function openRecorder(c, clipName) {
  queue.clear(); hush(); Object.assign(R, { call: c, was: clipName || null, raw: null });
  $('rcTitle').textContent = clipName ? 'Change "' + clipName + '"' : c.name;
  $('rcWhen').textContent = c.when + '.'; $('rcSay').textContent = '"' + c.say + '"'; say(''); setFx(S.draft.fx); drawButtons();
  if (!$('recorder').open) $('recorder').showModal();
  if (clipName) try { const s = await api.source(c.id, clipName); R.raw = await decode(s.data); setFx(s.fx); } catch (_) { say("That clip can't be read.", true); }
  drawButtons();
}
const nextEmpty = after => { const l = S.draft.calls, i = after ? l.findIndex(c => c.id === after.id) : -1; return [...l.slice(i + 1), ...l.slice(0, i + 1)].find(c => c.on && !c.clips.length); };
function hush() { if (R.stop) R.stop(); R.stop = null; }

async function record() {
  if (R.media) { R.media.stop(); return; }
  hush(); ctx.resume();
  let mic;
  try { mic = await navigator.mediaDevices.getUserMedia({ audio: { ...(S.settings.mic ? { deviceId: { ideal: S.settings.mic } } : {}), echoCancellation: false, autoGainControl: false, noiseSuppression: true } }); }
  catch (_) { say("Couldn't use the microphone. Check it's plugged in, and that Windows Settings › Privacy › Microphone allows desktop apps.", true); return; }
  if (!$('recorder').open) { mic.getTracks().forEach(t => t.stop()); return; }
  const media = R.media = new MediaRecorder(mic), parts = [], src = ctx.createMediaStreamSource(mic), an = ctx.createAnalyser(), d = new Float32Array(1024); src.connect(an);
  const meter = setInterval(() => { an.getFloatTimeDomainData(d.length > an.fftSize ? d.subarray(0, an.fftSize) : d); $('rcLevel').style.width = Math.min(100, Math.max(...d.map(Math.abs)) * 140) + '%'; }, 60);
  const limit = setTimeout(() => media.state === 'recording' && media.stop(), 15000);
  media.ondataavailable = e => parts.push(e.data);
  media.onstop = async () => {
    clearInterval(meter); clearTimeout(limit); $('rcLevel').style.width = 0; src.disconnect(); mic.getTracks().forEach(t => t.stop()); R.media = null;
    if (!$('recorder').open) return;
    await working(async () => { await useSound(new Uint8Array(await new Blob(parts).arrayBuffer())); await play(); });
  };
  media.start(); say('Recording. Say it, then press Stop.'); drawButtons();
}
async function useSound(bytes) {
  const { x, sr } = await decode(bytes); let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (peak < 0.01) { R.raw = null; throw new Error('Nothing was heard. Check the microphone on the Setup page.'); }
  R.raw = { x: Effects.trim(x, sr), sr };
}
async function working(fn) {
  if (R.busy) return; R.busy = true; drawButtons();
  try { await fn(); } catch (e) { say(e.name === 'EncodingError' ? "That file can't be read." : e.message, true); } finally { R.busy = false; drawButtons(); }
}
async function play() {
  hush(); ctx.resume();
  const y = Effects.apply(R.raw.x, R.raw.sr, getFx()), b = ctx.createBuffer(1, y.length, R.raw.sr); b.copyToChannel(y, 0);
  say((y.length / R.raw.sr).toFixed(1) + ' seconds' + (R.call.group === 'cars' && y.length / R.raw.sr > 2.5 ? '. Long for a call about a car beside you: the next call will cut it off.' : '')); R.stop = playBuffer(measure(b), () => { R.stop = null; });
}
async function store(id, was, raw, fx) {
  const y = Effects.apply(raw.x, raw.sr, fx);
  return api.saveClip(id, was, Effects.wav(y, raw.sr), Effects.wav(raw.x, raw.sr), fx);
}
async function save(next) {
  const c = R.call, r = await store(c.id, R.was, R.raw, getFx()); cache.clear(); const name = take(r); hush();
  if (R.was) { $('recorder').close(); return; }
  const n = next && nextEmpty(c);
  if (n) { await openRecorder(n); say('Saved ' + c.name + '.'); } else { R.raw = null; say('Saved "' + name + '".' + (next ? ' Every call has a clip now.' : '')); }
}
async function filterAll() {
  const fx = getFx(), list = S.draft.calls.flatMap(c => c.clips.map(n => [c, n])); let done = 0, last = null; const bad = [];
  for (const [c, n] of list) {
    say('Changing clip ' + (done + bad.length + 1) + ' of ' + list.length + '…');
    try { const s = await api.source(c.id, n); last = await store(c.id, n, await decode(s.data), fx); done++; } catch (_) { bad.push(n); }
  }
  cache.clear(); if (last) take(last);
  if (R.was && !S.draft.calls.find(c => c.id === R.call.id).clips.includes(R.was)) R.was = R.was.replace(/\.[^.]+$/, '.wav');
  say(list.length ? 'This filter is on ' + done + ' clips now. You can change it again any time.' + (bad.length ? " These couldn't be read: " + bad.join(', ') + '.' : '') : 'There are no saved clips yet. New recordings will use this filter.');
}

Effects.PRESETS.forEach((p, i) => { const b = el('button', { type: 'button', textContent: p.name }); b.dataset.i = i; b.addEventListener('click', () => { setFx(p.fx); if (R.raw && !R.media) working(play); }); $('rcPresets').append(b); });
for (const id of Object.values(SLIDERS)) { $(id).addEventListener('input', drawFx); $(id).addEventListener('change', () => { if (R.raw && !R.media) working(play); }); }
$('rcRec').addEventListener('click', record);
$('rcFile').addEventListener('click', async () => { const f = await api.pickAudio(); if (f) working(async () => { await useSound(f.data); await play(); }); });
$('rcPlay').addEventListener('click', () => working(play));
$('rcSave').addEventListener('click', () => working(() => save(false)));
$('rcNext').addEventListener('click', () => working(() => save(true)));
$('fxAll').addEventListener('click', () => working(filterAll));
$('rcClose').addEventListener('click', () => $('recorder').close());
$('recorder').addEventListener('close', () => { hush(); if (R.media) R.media.stop(); });
$('recNext').addEventListener('click', () => { const n = nextEmpty(); if (n) openRecorder(n); else note('Every call has a clip.'); });
