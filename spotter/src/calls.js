// Every call the Spotter can make, and the logic that decides when to make one.
// Plain JavaScript with no Electron or iRacing in it, so scripts/check.js can test it.

// Every on-track event the Spotter can tell from iRacing's data: one slot to record each.
// say: a suggested line to record. group: 'cars' calls interrupt anything else that's playing; the rest wait their turn.
const CALLS = [
  { id: 'carLeft', group: 'cars', name: 'Car left', when: 'A car pulls alongside on your left', say: 'Car left' },
  { id: 'carRight', group: 'cars', name: 'Car right', when: 'A car pulls alongside on your right', say: 'Car right' },
  { id: 'threeWide', group: 'cars', name: 'Three wide', when: 'Cars on both sides, you\'re in the middle', say: 'Three wide, you\'re in the middle' },
  { id: 'twoLeft', group: 'cars', name: 'Two left', when: 'Two cars side by side on your left', say: 'Two cars left' },
  { id: 'twoRight', group: 'cars', name: 'Two right', when: 'Two cars side by side on your right', say: 'Two cars right' },
  { id: 'clearLeft', group: 'cars', name: 'Clear left', when: 'Left is clear, still a car on your right', say: 'Clear left, still right' },
  { id: 'clearRight', group: 'cars', name: 'Clear right', when: 'Right is clear, still a car on your left', say: 'Clear right, still left' },
  { id: 'clear', group: 'cars', name: 'Clear', when: 'Nobody beside you any more', say: 'Clear' },
  { id: 'still', group: 'cars', name: 'Still there', when: 'Repeats while a car stays beside you', say: 'Still there' },
  { id: 'getReady', group: 'flags', name: 'Get ready', when: 'The start lights come on', say: 'Get ready' },
  { id: 'green', group: 'flags', name: 'Green flag', when: 'The race starts or restarts', say: 'Green, green, green' },
  { id: 'yellow', group: 'flags', name: 'Yellow flag', when: 'Local yellow', say: 'Yellow flag, watch it' },
  { id: 'caution', group: 'flags', name: 'Full-course caution', when: 'Caution comes out for the whole track', say: 'Caution\'s out, slow it down' },
  { id: 'oneToGreen', group: 'flags', name: 'One to green', when: 'The restart is one lap away', say: 'One to go till green' },
  { id: 'debris', group: 'flags', name: 'Debris', when: 'Debris on the track', say: 'Debris on the track' },
  { id: 'red', group: 'flags', name: 'Red flag', when: 'The session is stopped', say: 'Red flag, red flag' },
  { id: 'blue', group: 'flags', name: 'Blue flag', when: 'A faster car is coming to lap you', say: 'Blue flag, faster car behind' },
  { id: 'white', group: 'flags', name: 'White flag', when: 'Last lap', say: 'White flag, last lap' },
  { id: 'checkered', group: 'flags', name: 'Checkered flag', when: 'The race is over', say: 'Checkered flag, good job' },
  { id: 'furled', group: 'flags', name: 'Black flag warning', when: 'iRacing warns you, slow down or give the time back', say: 'That\'s a warning, give it back' },
  { id: 'black', group: 'flags', name: 'Black flag', when: 'You have a penalty', say: 'Black flag, we\'ve got a penalty' },
  { id: 'repair', group: 'flags', name: 'Meatball flag', when: 'You must pit for repairs', say: 'Meatball flag, bring it in for repairs' },
  { id: 'dq', group: 'flags', name: 'Disqualified', when: 'You\'re out of the race', say: 'We\'re disqualified' },
  { id: 'laps10', group: 'race', name: '10 to go', when: 'The leader starts the 10th lap from the end', say: 'Ten to go' },
  { id: 'laps5', group: 'race', name: '5 to go', when: 'The leader starts the 5th lap from the end', say: 'Five to go' },
  { id: 'laps2', group: 'race', name: '2 to go', when: 'The leader starts the 2nd lap from the end', say: 'Two to go' },
  { id: 'min10', group: 'race', name: '10 minutes left', when: 'Timed races', say: 'Ten minutes to go' },
  { id: 'min5', group: 'race', name: '5 minutes left', when: 'Timed races', say: 'Five minutes to go' },
  { id: 'min2', group: 'race', name: '2 minutes left', when: 'Timed races', say: 'Two minutes to go' },
  { id: 'halfway', group: 'race', name: 'Halfway', when: 'Half the laps or half the time is done', say: 'That\'s halfway' },
  { id: 'leading', group: 'race', name: 'You take the lead', when: 'You move into 1st in your class', say: 'That\'s the lead, you\'re P one' },
  { id: 'gained', group: 'race', name: 'Gained a place', when: 'You move up in your class', say: 'That\'s a position, good job' },
  { id: 'lost', group: 'race', name: 'Lost a place', when: 'You drop back in your class', say: 'Lost one, let\'s get it back' },
  { id: 'bestLap', group: 'race', name: 'Best lap', when: 'You beat your best lap of the session', say: 'That\'s your best lap' },
  { id: 'gapAhead', group: 'race', name: 'Gap ahead', when: 'As you start a lap in a race, then the seconds from the Numbers clips', say: 'Gap ahead' },
  { id: 'gapBehind', group: 'race', name: 'Gap behind', when: 'As you start a lap in a race, then the seconds from the Numbers clips', say: 'Gap behind' },
  { id: 'pitsOpen', group: 'pit', name: 'Pits are open', when: 'Pit road opens under caution', say: 'Pits are open' },
  { id: 'pitsClosed', group: 'pit', name: 'Pits are closed', when: 'Pit road closes', say: 'Pits are closed' },
  { id: 'pitIn', group: 'pit', name: 'Entering pit road', when: 'You cross onto pit road', say: 'Pit road, watch your speed' },
  { id: 'pitFast', group: 'pit', name: 'Too fast on pit road', when: 'You\'re over the pit speed limit', say: 'Too fast, slow it down' },
  { id: 'inBox', group: 'pit', name: 'In your box', when: 'You stop in your pit stall', say: 'Good stop, hold the brakes' },
  { id: 'pitGo', group: 'pit', name: 'Service done', when: 'The crew finishes work on your car', say: 'Go, go, go' },
  { id: 'pitOut', group: 'pit', name: 'Leaving pit road', when: 'You\'re back on the track', say: 'You\'re off pit road, get after it' },
  { id: 'fuel3', group: 'car', name: '3 laps of fuel', when: 'From how much you\'ve been using', say: 'Three laps of fuel left' },
  { id: 'fuel1', group: 'car', name: '1 lap of fuel', when: 'From how much you\'ve been using', say: 'One lap of fuel, pit now' },
  { id: 'hot', group: 'car', name: 'Engine hot', when: 'Water or oil temperature warning', say: 'She\'s running hot' },
  { id: 'oil', group: 'car', name: 'Oil pressure', when: 'Oil pressure warning', say: 'Watch your oil pressure' },
  { id: 'stalled', group: 'car', name: 'Engine stalled', when: 'The engine stops while you\'re on track', say: 'She\'s stalled, fire it back up' },
  { id: 'incident', group: 'car', name: 'Incident', when: 'iRacing gives you incident points', say: 'That\'s an incident, settle down' },
  { id: 'wet', group: 'car', name: 'Track is wet', when: 'iRacing declares the track wet', say: 'Track\'s been declared wet' },
  { id: 'n0', group: 'numbers', name: '0', when: 'Used to say gaps', say: 'Zero' },
  { id: 'n1', group: 'numbers', name: '1', when: 'Used to say gaps', say: 'One' },
  { id: 'n2', group: 'numbers', name: '2', when: 'Used to say gaps', say: 'Two' },
  { id: 'n3', group: 'numbers', name: '3', when: 'Used to say gaps', say: 'Three' },
  { id: 'n4', group: 'numbers', name: '4', when: 'Used to say gaps', say: 'Four' },
  { id: 'n5', group: 'numbers', name: '5', when: 'Used to say gaps', say: 'Five' },
  { id: 'n6', group: 'numbers', name: '6', when: 'Used to say gaps', say: 'Six' },
  { id: 'n7', group: 'numbers', name: '7', when: 'Used to say gaps', say: 'Seven' },
  { id: 'n8', group: 'numbers', name: '8', when: 'Used to say gaps', say: 'Eight' },
  { id: 'n9', group: 'numbers', name: '9', when: 'Used to say gaps', say: 'Nine' },
  { id: 'nPoint', group: 'numbers', name: 'Point', when: 'Used to say gaps, like "one point four"', say: 'Point' }
];
const BY_ID = Object.fromEntries(CALLS.map(c => [c.id, c]));

// iRacing's SessionFlags bits.
const FLAG = { checkered: 0x1, white: 0x2, green: 0x4, yellow: 0x8, red: 0x10, blue: 0x20, debris: 0x40, yellowWaving: 0x100, oneToGreen: 0x200, caution: 0x4000, cautionWaving: 0x8000, black: 0x10000, dq: 0x20000, furled: 0x80000, repair: 0x100000, startReady: 0x20000000, startGo: 0x80000000 };
const FLAG_CALLS = [
  ['red', FLAG.red], ['checkered', FLAG.checkered], ['dq', FLAG.dq], ['black', FLAG.black], ['furled', FLAG.furled], ['getReady', FLAG.startReady], ['debris', FLAG.debris], ['repair', FLAG.repair], ['caution', FLAG.caution | FLAG.cautionWaving],
  ['yellow', FLAG.yellow | FLAG.yellowWaving], ['green', FLAG.green | FLAG.startGo], ['oneToGreen', FLAG.oneToGreen], ['white', FLAG.white], ['blue', FLAG.blue]
];

// CarLeftRight: 0 off, 1 clear, 2 left, 3 right, 4 both, 5 two left, 6 two right.
const SIDES = { 2: 'L', 3: 'R', 4: 'B', 5: 'LL', 6: 'RR' };
const COUNT = { '': 0, L: 1, R: 1, B: 2, LL: 2, RR: 2 };
const ARRIVE_MS = 80;    // a new car must be there this long...
const LEAVE_MS = 350;    // ...and gone this long, so a flicker in iRacing's data doesn't chatter
const FLAG_REPEAT_MS = 8000;
const PLACE_MS = 3000;   // a new position must hold this long before it's called
const ENGINE = [['hot', 0x1 | 0x40], ['oil', 0x4], ['stalled', 0x8]]; // iRacing's EngineWarnings bits

function sideCall(from, to) {
  if (to === from) return null;
  if (to === '') return 'clear';
  if (to === 'B') return 'threeWide';
  if (to === 'LL') return 'twoLeft';
  if (to === 'RR') return 'twoRight';
  if (from === 'B') return to === 'L' ? 'clearRight' : 'clearLeft';
  if ((from === 'LL' && to === 'L') || (from === 'RR' && to === 'R')) return null; // still a car there: nothing new
  return to === 'L' ? 'carLeft' : 'carRight';
}

class CallEngine {
  constructor() { this.reset(); }
  reset() {
    this.side = ''; this.pending = ''; this.pendingAt = 0; this.stillAt = 0;
    this.flags = null; this.flagAt = {}; this.toGo = null; this.time = null; this.myLap = null; this.gapDue = 0; this.session = null;
    this._resetCar();
  }
  // Things compared with a moment ago: forgotten whenever you get out of the car, so nothing is called late.
  _resetCar() { this.last = null; this.place = null; this.placeNew = null; this.placeAt = 0; this.fuelStart = null; this.fuelUse = []; this.fuelSaid = 99; this.fuelPit = false; this.fastAt = 0; this.warnAt = {}; this.half = null; }
  resetSides() { this.side = ''; this.pending = ''; this.pendingAt = 0; }

  // s: what src/iracing.js read() returns.
  // now: ms. Returns [{ id, number? }] in the order to say them; number is the seconds to say after it.
  update(s, now, opt) {
    const out = [];
    if (!s) return out;
    if (s.session !== this.session) { this.reset(); this.session = s.session; }
    // In the garage, spectating or watching a replay: say nothing, and don't catch up afterwards.
    if (!s.active) { this.resetSides(); this.flags = null; this.toGo = null; this.time = null; this.myLap = null; this.gapDue = 0; this._resetCar(); return out; }

    if (s.onPit) this.resetSides();
    else {
      const seen = SIDES[s.clr] || '';
      if (seen === this.side) this.pending = seen;
      else {
        if (seen !== this.pending) { this.pending = seen; this.pendingAt = now; }
        const wait = COUNT[seen] < COUNT[this.side] ? LEAVE_MS : ARRIVE_MS;
        if (now - this.pendingAt >= wait) {
          const id = sideCall(this.side, seen);
          this.side = seen; this.stillAt = now;
          if (id) out.push({ id });
        }
      }
      const every = Math.max(2, Number(opt && opt.stillEverySec) || 4) * 1000;
      if (this.side && this.pending === this.side && now - this.stillAt >= every) { this.stillAt = now; out.push({ id: 'still' }); }
    }

    // Flags: only when one comes out while you're driving, not the ones already out when you get in.
    const fl = s.flags || 0;
    if (this.flags != null) {
      for (const [id, mask] of FLAG_CALLS) {
        if (!(fl & mask) || (this.flags & mask)) continue;
        if (id === 'yellow' && (fl & (FLAG.caution | FLAG.cautionWaving))) continue; // the caution call covers it
        if (this.flagAt[id] && now - this.flagAt[id] < FLAG_REPEAT_MS) continue;
        this.flagAt[id] = now; out.push({ id });
      }
    }
    this.flags = fl;

    if (s.race) {
      const limited = s.lapsTotal > 0 && s.lapsTotal < 10000;
      if (limited && s.leaderLap > 0) {
        const toGo = s.lapsTotal - s.leaderLap + 1;
        if (this.toGo != null && toGo < this.toGo && [10, 5, 2].includes(toGo)) out.push({ id: 'laps' + toGo });
        this.toGo = toGo;
      }
      if (!limited && s.timeLeft > 0 && s.timeLeft < 604000) {
        for (const m of [10, 5, 2]) if (this.time != null && this.time > m * 60 && s.timeLeft <= m * 60 && this.time - s.timeLeft < 5) out.push({ id: 'min' + m });
        this.time = s.timeLeft;
      }
      if (s.myLap > 0) {
        if (this.myLap != null && s.myLap === this.myLap + 1 && s.myLap > 1 && (s.myLap - 1) % Math.max(1, Number(opt && opt.gapEveryLaps) || 1) === 0) this.gapDue = now + 1500;
        this.myLap = s.myLap;
      }
      const done = limited ? (s.leaderLap > 0 ? (s.leaderLap - 1) / s.lapsTotal : null) : s.timeTotal > 0 && s.timeTotal < 604000 && s.timeLeft > 0 ? 1 - s.timeLeft / s.timeTotal : null;
      if (done != null) { if (this.half === false && done >= 0.5) out.push({ id: 'halfway' }); this.half = done >= 0.5; }
      if (this.gapDue && now >= this.gapDue) {
        this.gapDue = 0;
        if (!s.onPit && !this.side) {
          if (s.gapAhead > 0 && s.gapAhead < 9.95) out.push({ id: 'gapAhead', number: s.gapAhead });
          if (s.gapBehind > 0 && s.gapBehind < 9.95) out.push({ id: 'gapBehind', number: s.gapBehind });
        }
      }
    }
    this._car(s, now, out);
    return out;
  }

  // Pit road, places, best laps, fuel and the car itself.
  _car(s, now, out) {
    const p = this.last; this.last = s;
    if (s.racing && !s.onPit && s.place > 0) {
      if (this.place == null) this.place = s.place;
      else if (s.place === this.place) this.placeNew = null;
      else if (s.place !== this.placeNew) { this.placeNew = s.place; this.placeAt = now; }
      else if (now - this.placeAt >= PLACE_MS) { out.push({ id: s.place === 1 ? 'leading' : s.place < this.place ? 'gained' : 'lost' }); this.place = s.place; this.placeNew = null; }
    } else { this.place = s.place > 0 ? s.place : null; this.placeNew = null; } // places lost and won in the pits aren't called
    // Fuel: what each full lap without a stop used, averaged over the last three.
    if (s.onPit) this.fuelPit = true;
    if (p && s.myLap === p.myLap + 1) {
      const used = this.fuelStart - s.fuel;
      if (this.fuelStart != null && !this.fuelPit && used > 0.01) { this.fuelUse.push(used); if (this.fuelUse.length > 3) this.fuelUse.shift(); }
      this.fuelStart = s.fuel; this.fuelPit = s.onPit;
      if (this.fuelUse.length) {
        const left = s.fuel / (this.fuelUse.reduce((a, b) => a + b, 0) / this.fuelUse.length);
        if (left >= 4) this.fuelSaid = 99;
        else if (left < 2 && left >= 1 && this.fuelSaid > 1) { this.fuelSaid = 1; out.push({ id: 'fuel1' }); }
        else if (left >= 3 && this.fuelSaid > 3) { this.fuelSaid = 3; out.push({ id: 'fuel3' }); }
      }
    }
    if (!p) return;
    if (s.pitsOpen !== p.pitsOpen && s.race) out.push({ id: s.pitsOpen ? 'pitsOpen' : 'pitsClosed' });
    if (s.onPit && !p.onPit && s.speed > 5) out.push({ id: 'pitIn' });
    if (!s.onPit && p.onPit && s.speed > 5) out.push({ id: 'pitOut' });
    if (s.onPit && s.pitLimit > 0 && s.speed > s.pitLimit + 0.5) { if (!this.fastFrom) this.fastFrom = now; if (now - this.fastFrom > 300 && now - this.fastAt > 4000) { this.fastAt = now; out.push({ id: 'pitFast' }); } } else this.fastFrom = 0;
    if (s.inBox && !p.inBox) out.push({ id: 'inBox' });
    if (!s.service && p.service && s.inBox) out.push({ id: 'pitGo' });
    if (s.best > 0 && p.best > 0 && s.best < p.best) out.push({ id: 'bestLap' });
    if (s.incidents > p.incidents) out.push({ id: 'incident' });
    if (s.wet && !p.wet) out.push({ id: 'wet' });
    for (const [id, mask] of ENGINE) if ((s.engine & mask) && !(p.engine & mask) && !(id === 'stalled' && s.onPit) && !(now - this.warnAt[id] < 30000)) { this.warnAt[id] = now; out.push({ id }); }
  }
}

// 1.44 -> one, point, four: the Numbers clips that say it.
function numberClips(sec) { const t = Math.round(sec * 10); return ['n' + Math.floor(t / 10), 'nPoint', 'n' + (t % 10)]; }

// Which call a file is for, from its name: "Car left.mp3", "car_left 2.wav" and "carLeft.wav" are all Car left.
function matchName(file) {
  const flat = t => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
  const base = String(file).replace(/\.[^.]+$/, '');
  for (const name of [base, base.replace(/[\s_-]*\(?\d+\)?$/, ''), base.replace(/^\d+[\s_.-]+/, '')]) {
    const f = flat(name); if (!f) continue;
    const c = CALLS.find(x => flat(x.name) === f || flat(x.id) === f) || CALLS.find(x => flat(x.say) === f);
    if (c) return c.id;
  }
  return null;
}

// A made-up battle for the "Play a sample battle" button and the checks: seconds -> what iRacing would report.
const BATTLE = [[0, 1], [0.5, 3], [3, 4], [6.5, 3], [9.5, 1], [12, 2], [14.5, 1]];
const BATTLE_SEC = 17;
function battleAt(sec) {
  let clr = 1;
  for (const [t, v] of BATTLE) if (sec >= t) clr = v;
  return { active: true, onPit: false, clr, flags: sec >= 15.5 ? FLAG.white : 0, race: true, session: 'sample' };
}

module.exports = { CALLS, BY_ID, FLAG, CallEngine, numberClips, matchName, battleAt, BATTLE_SEC };
