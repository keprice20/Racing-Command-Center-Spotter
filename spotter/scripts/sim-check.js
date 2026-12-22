// Windows only, with iRacing closed: the real data module connects to a stand-in for iRacing (fake-iracing.ps1),
// reads it, notices it closing, and connects again when it comes back.
const assert = require('assert');
const path = require('path');
const { spawn } = require('child_process');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fake = secs => new Promise((yes, no) => {
  const p = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'fake-iracing.ps1'), '-Seconds', secs], { stdio: ['ignore', 'pipe', 'inherit'] });
  p.done = new Promise(r => p.on('exit', r));
  p.stdout.on('data', d => { if (String(d).includes('ready')) yes(p); }); p.on('exit', c => no(new Error('the stand-in stopped: ' + c)));
});
(async () => {
  // The mistake in 0.1.2: asking whether iRacing is there before reading any data.
  const { IRacingSDK } = require('irsdk-node');
  const sim = require('../src/iracing').create();
  assert.strictEqual(sim.connect(), false, 'connected with no iRacing');
  for (const round of ['first', 'second']) {
    const p = await fake(6);
    if (round === 'first') { const old = new IRacingSDK(); console.log('started:', old.startSDK(), '| connected before reading:', old.sessionStatusOK); old.stopSDK(); }
    const t = Date.now(); assert.strictEqual(sim.connect(), true, 'did not connect'); console.log(round + ' connection took', Date.now() - t, 'ms');
    let s = null; for (let i = 0; i < 20 && !s; i++) { s = sim.read(); await sleep(20); }
    assert.ok(s, 'no data'); console.log(JSON.stringify(s));
    assert.deepStrictEqual([s.active, s.clr, s.speed, s.race, s.session], [true, 2, 50, true, '77/9/0']);
    for (let i = 0; i < 200 && sim.connected(); i++) await sleep(50);
    assert.strictEqual(sim.connected(), false, 'did not notice iRacing closing'); sim.stop();
    await p.done;
  }
  console.log('sim check passed'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
