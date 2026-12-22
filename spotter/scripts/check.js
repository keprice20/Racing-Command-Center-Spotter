// Quick tests with plain Node: which calls are made and when, what plays over what, and clip files.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CallEngine, FLAG, numberClips, matchName, battleAt, BATTLE_SEC, CALLS } = require('../src/calls');
const { CallQueue } = require('../src/queue');
const { Store } = require('../src/store');
const { raceOrder, create, seenText } = require('../src/iracing');
let n = 0; const test = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const base = { active: true, onPit: false, clr: 1, flags: 0, race: true, session: 'a', lapsTotal: 20, leaderLap: 1, myLap: 1, timeLeft: 604800 };
// Feed [seconds, changes] steps at 20 a second; returns the ids called.
function run(steps, secs, opt, eng = new CallEngine()) {
  const got = []; let s = { ...base }, i = 0;
  for (let t = 0; t <= secs * 1000; t += 50) { while (i < steps.length && steps[i][0] * 1000 <= t) s = { ...s, ...steps[i++][1] }; got.push(...eng.update(s, t + 1e6, opt).filter(c => c.id !== 'still' || (opt && opt.still))); }
  return got.map(c => c.id);
}
test('left, three wide, back to left, clear', () => assert.deepStrictEqual(run([[1, { clr: 2 }], [3, { clr: 4 }], [5, { clr: 2 }], [7, { clr: 1 }]], 9), ['carLeft', 'threeWide', 'clearRight', 'clear']));
test('two left thinning to one says nothing until clear', () => assert.deepStrictEqual(run([[1, { clr: 5 }], [3, { clr: 2 }], [5, { clr: 1 }]], 7), ['twoLeft', 'clear']));
test('a flicker makes no extra calls', () => assert.deepStrictEqual(run([[1, { clr: 3 }], [2, { clr: 1 }], [2.15, { clr: 3 }], [3, { clr: 4 }], [3.05, { clr: 3 }]], 5), ['carRight']));
test('still there repeats', () => assert.deepStrictEqual(run([[1, { clr: 2 }]], 10, { still: true, stillEverySec: 4 }), ['carLeft', 'still', 'still']));
test('silent in the pits, on replay and in the garage', () => { assert.deepStrictEqual(run([[1, { clr: 2, onPit: true }]], 4), []); assert.deepStrictEqual(run([[1, { clr: 2, active: false, flags: FLAG.yellow }]], 4), []); });
test('flags already out when you get in are not called', () => assert.deepStrictEqual(run([[0, { flags: FLAG.green }], [2, { flags: FLAG.green | FLAG.blue }]], 4), ['blue']));
test('caution covers yellow; start light and green are one call', () => { assert.deepStrictEqual(run([[1, { flags: FLAG.yellow | FLAG.caution }]], 3), ['caution']); assert.deepStrictEqual(run([[1, { flags: FLAG.startGo }], [2, { flags: FLAG.green }], [3, { flags: 0 }]], 5), ['green']); });
test('negative (signed) flag values from iRacing work', () => assert.deepStrictEqual(run([[1, { flags: FLAG.startGo | 0 }]], 2), ['green']));
test('laps to go', () => assert.deepStrictEqual(run([[1, { leaderLap: 10 }], [2, { leaderLap: 11 }], [3, { leaderLap: 16 }], [4, { leaderLap: 19 }], [5, { leaderLap: 20 }]], 6), ['laps10', 'halfway', 'laps5', 'laps2']));
test('minutes to go only in timed races', () => { const st = [[0, { lapsTotal: 32767, timeLeft: 601 }], [1, { timeLeft: 599.9 }], [2, { timeLeft: 599 }]]; assert.deepStrictEqual(run(st, 3), ['min10']); st[0][1].lapsTotal = 20; assert.deepStrictEqual(run(st, 3), []); });
test('gaps after the line, not while someone is beside you', () => {
  const g = { gapAhead: 1.44, gapBehind: 2 };
  assert.deepStrictEqual(run([[0, g], [1, { myLap: 2 }]], 4), ['gapAhead', 'gapBehind']);
  assert.deepStrictEqual(run([[0, g], [1, { myLap: 2, clr: 2 }]], 4), ['carLeft']);
  assert.deepStrictEqual(run([[0, g], [1, { myLap: 2 }], [5, { myLap: 3 }]], 8, { gapEveryLaps: 2 }), ['gapAhead', 'gapBehind']);
});
test('gap numbers use the Numbers clips', () => assert.deepStrictEqual([1.44, 1.96, 0.31, 9.94].map(numberClips), [['n1', 'nPoint', 'n4'], ['n2', 'nPoint', 'n0'], ['n0', 'nPoint', 'n3'], ['n9', 'nPoint', 'n9']]));
test('files find their call by name', () => assert.deepStrictEqual(['car left.wav', 'Car_Left 2.mp3', '03 - Three Wide.wav', 'clear (1).wav', '10 to go.wav', 'laps5.wav', '5.wav', 'Point.wav', 'Green green green.wav', 'my song.mp3'].map(matchName), ['carLeft', 'carLeft', 'threeWide', 'clear', 'laps10', 'laps5', 'n5', 'nPoint', 'green', null]));
test('pit road', () => {
  const pit = { onPit: true, speed: 30, pitLimit: 26 };
  assert.deepStrictEqual(run([[0, { speed: 60 }], [1, pit], [3, { speed: 25 }], [5, { speed: 0, inBox: true, service: true }], [9, { service: false }], [10, { inBox: false, speed: 20 }], [12, { onPit: false }]], 14), ['pitIn', 'pitFast', 'inBox', 'pitGo', 'pitOut']);
  assert.deepStrictEqual(run([[0, { speed: 60, pitsOpen: true }], [1, { pitsOpen: false }], [2, { pitsOpen: true }]], 3), ['pitsClosed', 'pitsOpen']);
});
test('places, once they have held', () => assert.deepStrictEqual(run([[0, { racing: true, place: 3 }], [2, { place: 2 }], [3, { place: 3 }], [6, { place: 2 }], [12, { place: 1 }], [18, { place: 4 }]], 24), ['gained', 'leading', 'lost']));
test('fuel left is worked out from what each lap used', () => assert.deepStrictEqual(run([[0, { fuel: 20 }], ...[1, 2, 3, 4, 5, 6, 7].map(i => [i, { myLap: 1 + i, fuel: 20 - 2.7 * i }])], 9), ['fuel3', 'fuel1']));
test('best lap, incidents, engine, wet, halfway', () => {
  assert.deepStrictEqual(run([[0, { best: 0, incidents: 0, engine: 0 }], [1, { best: 90 }], [2, { best: 89 }], [3, { incidents: 2 }], [4, { engine: 0x40 }], [5, { wet: true }], [6, { engine: 0x18 }]], 8), ['bestLap', 'incident', 'hot', 'wet', 'stalled']);
  assert.deepStrictEqual(run([[0, { leaderLap: 10 }], [1, { leaderLap: 11 }]], 3), ['laps10', 'halfway']);
});
test('gaps use your class only', () => {
  const r = raceOrder({ me: 1, lap: [6, 5, 5, 5], pct: [0.1, 0.5, 0.52, 0.48], pos: [1, 3, 2, 4], clsPos: [1, 2, 1, 3], cls: [9, 7, 7, 7], lapTime: 100 });
  assert.strictEqual(r.leaderLap, 6); assert.ok(Math.abs(r.gapAhead - 2) < 1e-6 && Math.abs(r.gapBehind - 2) < 1e-6);
});
test('connects to iRacing, which only counts as connected once data has been read', () => {
  // Behaves like irsdk-node: there is a stand-in for real iRacing in sim-check.js (Windows).
  const fake = (sim, readsNeeded) => class { constructor() { this._sdk = {}; this.reads = 0; } startSDK() { return sim; } stopSDK() { this.reads = 0; } waitForData() { return ++this.reads > readsNeeded; } get sessionStatusOK() { return sim && this.reads >= readsNeeded; } };
  const s = create(fake(true, 2)); assert.strictEqual(s.connect(), true); assert.strictEqual(s.connected(), true);
  assert.strictEqual(create(fake(false, 1)).connect(), false); // iRacing isn't there
  const quiet = create(fake(true, 1e9)); assert.strictEqual(quiet.connect(), false); assert.strictEqual(quiet.connected(), false); // open, but no session
});
test('says in words what it sees from iRacing', () => {
  assert.strictEqual(seenText({ active: false }), "you're not in the car, so nothing is called");
  assert.strictEqual(seenText({ active: true, onPit: true, speed: 46.5, pitLimit: 20.1168 }), 'on pit road, 104 mph (limit 45 mph)');
  assert.strictEqual(seenText({ active: true, clr: 2, speed: 50, metric: true }), 'on track, 180 km/h, car left');
});
test('sample battle', () => { const e = new CallEngine(), got = []; for (let t = 0; t < BATTLE_SEC; t += 0.05) got.push(...e.update(battleAt(t), 1e6 + t * 1000).map(c => c.id)); assert.deepStrictEqual(got, ['carRight', 'threeWide', 'clearLeft', 'clear', 'carLeft', 'clear', 'white']); });
test('a car call cuts in, a cut-off flag is repeated, old news is dropped', () => {
  let now = 0; const log = []; let done;
  const q = new CallQueue((it, d) => { log.push(it.id); done = d; return () => log.push('stop ' + it.id); }, () => now);
  q.push({ id: 'blue', group: 'flags' }); q.push({ id: 'gapAhead', group: 'race' }); q.push({ id: 'carLeft', group: 'cars' }); q.push({ id: 'clear', group: 'cars' });
  now = 7000; done(); done();
  assert.deepStrictEqual(log, ['blue', 'stop blue', 'carLeft', 'stop carLeft', 'clear', 'blue']);
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'spotter-'));
test('clips are copied, never overwritten, and only audio', () => {
  const dir = tmp(), f = path.join(dir, 'left.MP3'); fs.writeFileSync(f, 'x');
  const s = new Store(path.join(dir, 'data'));
  s.addClip('carLeft', f); s.addClip('carLeft', f); assert.deepStrictEqual(s.clips('carLeft'), ['left 2.MP3', 'left.MP3']);
  assert.strictEqual(s.addClip('carLeft', path.join(dir, 'x.exe')), null); assert.strictEqual(s.clipPath('carLeft', '../../draft.json'), null);
  s.removeClip('carLeft', 'left.MP3'); assert.ok(fs.existsSync(f)); assert.strictEqual(s.clips('carLeft').length, 1);
  s.setCall('blue', { on: false });
  assert.strictEqual(new Store(path.join(dir, 'data')).draft().calls.blue.on, false);
  fs.rmSync(dir, { recursive: true });
});
test('a clip can be changed again from its recording', () => {
  const dir = tmp(), f = path.join(dir, 'left.mp3'); fs.writeFileSync(f, 'mp3'); const s = new Store(path.join(dir, 'data')), B = Buffer.from, fx = { speed: 10, pitch: -2, tone: 0, radio: 60, static: 10, helmet: 0 };
  s.addClip('carLeft', f); assert.strictEqual(String(s.source('carLeft', 'left.mp3').data), 'mp3');
  assert.strictEqual(s.saveClip('carLeft', 'left.mp3', B('filtered'), B('raw'), fx), 'left.wav'); assert.deepStrictEqual(s.clips('carLeft'), ['left.wav']);
  assert.strictEqual(String(s.source('carLeft', 'left.wav').data), 'raw'); assert.deepStrictEqual(s.source('carLeft', 'left.wav').fx, fx); assert.deepStrictEqual(s.draft().fx, fx);
  s.saveClip('carLeft', 'left.wav', B('again'), B('raw'), fx); s.saveClip('carLeft', null, B('new'), B('raw2'), fx); assert.deepStrictEqual(s.clips('carLeft'), ['Car left.wav', 'left.wav']);
  assert.deepStrictEqual(s.addByName([f, path.join(dir, 'left.mp3')]).unknown.length, 2);
  fs.rmSync(dir, { recursive: true });
});
test('publishing locks a set', () => {
  const dir = tmp(), data = path.join(dir, 'data'), f = path.join(dir, 'left.wav'); fs.writeFileSync(f, 'one');
  const s = new Store(data); assert.strictEqual(s.live().key, ''); assert.throws(() => s.publish(), /at least one clip/);
  s.editDraft({ name: 'Bill: "fast"', stillEverySec: 6 }); s.addClip('carLeft', f); s.setCall('blue', { on: false });
  const v1 = s.publish(), file = s.publishedFile(v1.key), before = fs.readFileSync(file, 'utf8');
  assert.strictEqual(v1.name, 'Bill fast v1'); assert.strictEqual(v1.silent, CALLS.length - 2); assert.strictEqual(s.live().stillEverySec, 6); assert.strictEqual(String(s.liveClip('carLeft', 'left.wav')), 'one');
  // Changing the draft, or publishing again, leaves v1 exactly as it was.
  s.removeClip('carLeft', 'left.wav'); s.addClip('clear', f); s.editDraft({ stillEverySec: 3 });
  assert.strictEqual(s.live().stillEverySec, 6); assert.strictEqual(String(s.liveClip('carLeft', 'left.wav')), 'one');
  assert.strictEqual(s.publish().name, 'Bill fast v2'); assert.strictEqual(fs.readFileSync(file, 'utf8'), before); assert.strictEqual(fs.statSync(file).mode & 0o222, 0);
  s.copyToDraft(v1.key); assert.deepStrictEqual(s.clips('carLeft'), ['left.wav']); assert.strictEqual(s.draft().calls.blue.on, false);
  // Another PC can add the file; one that was edited is refused, and never raced with.
  const other = new Store(path.join(dir, 'other')); assert.ok(other.importSet(file).ok); assert.ok(other.importSet(file).ok); assert.strictEqual(other.published().length, 1);
  const changed = before.replace('Bill fast', 'Bill slow'), bad = path.join(dir, 'bad.spotter'); assert.notStrictEqual(changed, before); fs.writeFileSync(bad, changed); assert.strictEqual(other.importSet(bad).ok, false);
  s.set({ use: v1.key }); fs.chmodSync(file, 0o666); fs.writeFileSync(file, changed); fs.utimesSync(file, 1, 1);
  assert.strictEqual(s.live().key, ''); assert.ok(s.live().problem);
  // A set that ships inside the app is used from the first start.
  const sets = path.join(dir, 'sets'); fs.mkdirSync(sets); fs.writeFileSync(path.join(sets, 'a.spotter'), before);
  const packed = new Store(path.join(dir, 'packed'), sets); assert.strictEqual(packed.live().name, 'Bill fast v1');
  packed.set({ use: '' }); assert.strictEqual(new Store(path.join(dir, 'packed'), sets).live().key, '');
  fs.rmSync(dir, { recursive: true });
});
const FX = require('../src/page/effects');
test('pitch moves the note, not the length; radio thins it out; every preset is usable', () => {
  const sr = 24000, tone = (...f) => Float32Array.from({ length: sr }, (_, i) => f.reduce((a, h) => a + 0.2 * Math.sin(2 * Math.PI * h * i / sr), 0));
  const power = (x, f) => { let a = 0, b = 0; for (let i = 4000; i < sr - 4000; i++) { a += x[i] * Math.cos(2 * Math.PI * f * i / sr); b += x[i] * Math.sin(2 * Math.PI * f * i / sr); } return Math.hypot(a, b); };
  for (const st of [-6, -3, 3, 6]) { const y = FX.pitch(tone(200), sr, st), want = 200 * 2 ** (st / 12); assert.strictEqual(y.length, sr); assert.ok(power(y, want) > 5 * power(y, 200), 'pitch ' + st); }
  for (const pc of [-40, 60]) { const y = FX.speed(tone(200), sr, pc), z = new Float32Array(sr * 2); z.set(y); assert.ok(Math.abs(y.length / sr - 100 / (100 + pc)) < 0.01, 'speed ' + pc); for (const f of [120, 320]) assert.ok(power(z, 200) > 5 * power(z, f), 'speed kept the pitch'); }
  const src = tone(100, 1000), thin = FX.apply(src, sr, { radio: 80 }); assert.ok(power(thin, 1000) > 8 * power(thin, 100));
  const wide = tone(100, 4000), tilt = t => { const y = FX.apply(wide, sr, { tone: t }); return power(y, 100) / power(y, 4000); };
  assert.ok(tilt(-100) > 5 && tilt(-50) > 2 && tilt(50) < 0.5 && tilt(100) < 0.2, 'tone goes both ways');
  const rms = x => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
  for (const p of FX.PRESETS) { const y = FX.apply(src, sr, p.fx); assert.ok(y.every(v => Math.abs(v) <= 1), p.name); assert.ok(Math.abs(rms(y.subarray(0, sr)) / rms(src) - 1) < 0.15, p.name + ' loudness'); }
  const quiet = new Float32Array(sr * 3); quiet.set(tone(300), sr); assert.ok(Math.abs(FX.trim(quiet, sr).length / sr - 1.15) < 0.05);
});
test('every call has words and a unique id', () => { assert.strictEqual(new Set(CALLS.map(c => c.id)).size, CALLS.length); assert.ok(CALLS.every(c => c.say && c.name && c.when)); });
// Updates: nothing happens while racing, and a new version waits for the button.
(async () => {
  const { Updater } = require('../src/updater');
  let racing = false, installed = 0, finish; const steps = [], token = () => ({ cancelled: false, cancel() { this.cancelled = true; finish.no(new Error('cancelled')); } });
  const auto = { on() {}, checkForUpdates: async () => ({ isUpdateAvailable: true, updateInfo: { version: '9.9.9' } }), downloadUpdate: () => new Promise((yes, no) => { finish = { yes, no }; }), quitAndInstall: () => installed++ };
  const u = new Updater({ auto, busy: () => racing, newToken: token, changed: s => steps.push(s.step) }), wait = () => new Promise(r => setTimeout(r, 5));
  racing = true; await u.check(); assert.deepStrictEqual(steps, []);
  racing = false; u.check(); await wait(); assert.strictEqual(u.status.step, 'downloading');
  racing = true; u.racing(true); await wait(); assert.strictEqual(u.status.step, 'idle');
  racing = false; u.racing(false); await wait(); finish.yes(); await wait(); assert.deepStrictEqual(u.status, { step: 'ready', version: '9.9.9' });
  racing = true; assert.strictEqual(u.install(), false); assert.strictEqual(installed, 0);
  racing = false; assert.strictEqual(u.install(), true); assert.strictEqual(installed, 1);
  auto.checkForUpdates = async () => { throw new Error('offline'); };
  const v = new Updater({ auto, busy: () => false, newToken: token, changed() {} }); await v.check(); assert.deepStrictEqual(v.status, { step: 'error', text: 'offline' });
  n++; console.log('ok  updates wait for the race to end and for the button');
  console.log(n + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });
