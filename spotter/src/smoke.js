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

exports.run = async ({ app, win, store, startBattle, lookForSim }) => {
  const out = process.env.SPOTTER_SMOKE_OUT || path.join(app.getPath('userData'), 'out');
  fs.mkdirSync(out, { recursive: true });
  const page = js => win.webContents.executeJavaScript(js), errors = [], check = (ok, text) => { if (!ok) errors.push(text); };
  const picture = async name => { await sleep(300); fs.writeFileSync(path.join(out, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  // Clips for the sample battle, matched to their calls by file name.
  const files = ['car left', 'Car Right', 'three_wide', 'clear left', 'Clear 1', 'white flag', 'entering pit road', 'too fast on pit road', 'leaving pit road'].map(n => path.join(app.getPath('userData'), n + '.wav'));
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
  await page('testTone()'); check(/^Two beeps played on /.test(await page('$("outNote").textContent')), 'test sound: ' + await page('$("outNote").textContent'));
  check(await page('measure(ctx.createBuffer(1, 4800, 48000)).silent') === true && await page('clip("live", "carLeft", "car left.wav").then(a => a.silent)') === false, 'silent clips are not told apart');
  for (const t of ['race', 'create', 'setup']) { await page('tab("' + t + '")'); await picture(t); }
  // The "update ready" bar, with a pretend update; it must not offer to restart while iRacing is connected.
  await page('drawStatus({ ...S.status, connected: false, update: { step: "ready", version: "9.9.9" } })');
  check(await page('!$("updateBar").hidden && !$("updateNow").disabled'), 'a ready update was not offered'); await picture('update');
  await page('drawStatus({ ...S.status, connected: true })'); check(await page('$("updateNow").disabled'), 'an update was offered during a race');
  // With the stand-in for iRacing (scripts/fake-iracing.ps1): from iRacing's data to sound, through the whole app.
  let driven = null;
  if (process.env.SPOTTER_FAKE) {
    await page('refresh()'); await page('window.played.length = 0'); // refresh: the update check above only pretended to be connected
    const fake = require('child_process').spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', process.env.SPOTTER_FAKE, '-Seconds', '12', '-Pit'], { stdio: 'ignore' });
    let on = false; for (let i = 0; i < 100 && !on; i++) { await sleep(100); lookForSim(); on = await page('S.status.connected'); }
    check(on, 'did not connect to the stand-in for iRacing');
    await page('tab("race")'); const seen = []; for (let i = 0; i < 22; i++) { await sleep(500); seen.push(await page('$("seen").textContent')); if (/pit road/.test(seen[i]) && !seen.shot) { seen.shot = true; await picture('pitroad'); } }
    driven = await page('window.played');
    check(driven.map(p => p.id).join() === 'carLeft,clear,pitIn,pitFast,pitOut', 'on the road the calls were ' + driven.map(p => p.id).join(', '));
    check(driven.every(p => p.parts.length === 1 && p.parts[0].sec > 0.3), 'a call on the road had no sound');
    check(seen.includes('From iRacing: on pit road, 144 km/h (limit 72 km/h).'), 'the Race page showed: ' + [...new Set(seen)].join(' | '));
    fake.kill();
  }
  if (process.platform === 'win32') require('./iracing').create(); // iRacing's data module loads inside the app
  const report = { ok: !errors.length, errors, played, driven };
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  console.log('SMOKE ' + JSON.stringify(report));
  app.exit(errors.length ? 1 : 0);
};
