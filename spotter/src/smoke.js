// The automatic check behind "npm run smoke" and the GitHub workflow: starts the real app with a throwaway
// settings folder, records with a pretend microphone, publishes, plays the sample battle and checks what was said.
const fs = require('fs');
const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function tone() { // half a second of 440 Hz as a WAV
  const n = 11025, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin(i * 2 * Math.PI * 440 / 22050)), 44 + i * 2);
  return b;
}

exports.run = async ({ app, win, store, startBattle }) => {
  const out = process.env.SPOTTER_SMOKE_OUT || path.join(app.getPath('userData'), 'out');
  fs.mkdirSync(out, { recursive: true });
  const page = js => win.webContents.executeJavaScript(js), errors = [], check = (ok, text) => { if (!ok) errors.push(text); };
  const picture = async name => { await sleep(300); fs.writeFileSync(path.join(out, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  // Clips for the sample battle, matched to their calls by file name.
  const files = ['car left', 'Car Right', 'three_wide', 'clear left', 'Clear 1', 'white flag'].map(n => path.join(app.getPath('userData'), n + '.wav'));
  for (const f of files) fs.writeFileSync(f, tone());
  check(!store.addByName(files).unknown.length, 'file names were not matched to calls');
  win.show(); await page('window.ready'); await page('refresh()');

  // Record a call with the (pretend) microphone, use a preset, save, change it, then put one filter on everything.
  await page('tab("create"); openRecorder(S.draft.calls.find(c => c.id === "twoLeft"))'); await page('record()'); await sleep(1500); await page('record()');
  for (let i = 0; i < 30 && !await page('!!R.raw && !R.busy'); i++) await sleep(100);
  await page('$("rcPresets").children[1].click()'); await sleep(300);
  await picture('recorder');
  await page('working(() => save(true))');
  check(store.clips('twoLeft').join() === 'Two left.wav' && await page('R.call.id') === 'twoRight', 'recording was not saved: ' + await page('$("rcNote").textContent'));
  check(store.source('twoLeft', 'Two left.wav').fx.radio === 65, 'the filter was not kept with the clip');
  await page('setFx(Effects.PRESETS[2].fx); working(filterAll)');
  check(store.source('carLeft', 'car left.wav').fx.static === 75, 'the filter did not reach every clip');
  await page('$("recorder").close()');

  await page('publish()'); // the page's Publish button; the battle is played from the published set
  const note = await page('$("pubNote").textContent');
  check(store.live().name === 'My spotter v1' && note.startsWith('Published My spotter v1'), 'publish said: ' + note);
  await page('warm()'); await page('window.played.length = 0');
  startBattle('live'); await sleep(19000);
  const played = await page('window.played'), want = ['carRight', 'threeWide', 'clearLeft', 'clear', 'carLeft', 'clear', 'white'];
  check(JSON.stringify(played.map(p => p.id)) === JSON.stringify(want), 'calls were ' + played.map(p => p.id).join(', '));
  check(played.every(p => p.parts.length === 1 && p.parts[0].sec > 0.3), 'a call had no sound');
  for (const t of ['race', 'create', 'setup']) { await page('tab("' + t + '")'); await picture(t); }
  // The "update ready" bar, with a pretend update; it must not offer to restart while iRacing is connected.
  await page('drawStatus({ ...S.status, connected: false, update: { step: "ready", version: "9.9.9" } })');
  check(await page('!$("updateBar").hidden && !$("updateNow").disabled'), 'a ready update was not offered'); await picture('update');
  await page('drawStatus({ ...S.status, connected: true })'); check(await page('$("updateNow").disabled'), 'an update was offered during a race');
  if (process.platform === 'win32') require('./iracing').create(); // iRacing's data module loads inside the app
  const report = { ok: !errors.length, errors, played };
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log('SMOKE ' + JSON.stringify(report));
  app.exit(errors.length ? 1 : 0);
};
