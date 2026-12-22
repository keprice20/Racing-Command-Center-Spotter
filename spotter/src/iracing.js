// Reads just what the Spotter needs from iRacing (Windows only). It never writes anything to iRacing,
// and can run at the same time as Racing Command Center: iRacing shares its data with any number of apps.
let IRacingSDK = null; // loaded when first used, so the checks run without iRacing's module
const load = () => { IRacingSDK = IRacingSDK || require('irsdk-node').IRacingSDK; return IRacingSDK; };

// SDK: only the checks pass their own.
function create(SDK = load()) {
  // autoEnableTelemetry would switch on iRacing's recording to disk (.ibt files). Live data doesn't need it.
  const sdk = new SDK({ autoEnableTelemetry: false });
  if (process.platform === 'win32' && sdk._sdk.isMocked) throw new Error("iRacing's data module didn't load");
  let started = false, ver = -1, info = null;
  // Look a variable up before reading it: irsdk-node crashes on one that doesn't exist (Racing Command Center 0.1.22).
  const read = (name) => {
    try { const i = sdk._sdk.getTelemetryVariableIndex(name); if (typeof i !== 'number' || i < 0) return []; const v = sdk.getTelemetryVariable(i); return (v && v.value) || []; } catch (_) { return []; }
  };
  const val = (name) => read(name)[0];

  function readSession() {
    let s = null;
    try { s = sdk.getSessionData(); } catch (_) { s = null; }
    if (!s) { try { s = require('js-yaml').load(String(sdk._sdk.getSessionData()).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replaceAll(': ,', ': 0,'), { json: true }); } catch (_) { s = null; } }
    if (s) info = s;
    return !!s;
  }

  return {
    // True once iRacing is sending data. irsdk-node says "not connected" until some data has been read,
    // so wait for data before asking. With no iRacing this returns at once; at worst it takes about 0.1 s.
    connect() {
      ver = -1; info = null;
      started = sdk.startSDK();
      for (let i = 0; started && i < 6; i++) { sdk.waitForData(16); if (sdk.sessionStatusOK) return true; }
      this.stop();
      return false;
    },
    stop() { try { sdk.stopSDK(); } catch (_) {} started = false; },
    connected() { return started && sdk.sessionStatusOK; },
    read() {
      if (!started || !sdk.waitForData(16)) return null;
      let v; try { v = sdk.getSessionVersionNum(); } catch (_) { v = sdk.currDataVersion; }
      if (v !== ver || !info) { if (readSession()) ver = v; }
      const num = val('SessionNum');
      const list = (info && info.SessionInfo && info.SessionInfo.Sessions) || [];
      const ses = list.find(x => x.SessionNum === num) || {};
      const wi = (info && info.WeekendInfo) || {};
      const race = /race/i.test(String(ses.SessionType || ''));
      const s = {
        active: !!val('IsOnTrack'), // only true with you in the car, so it already leaves out the garage and replays
        metric: val('DisplayUnits') === 1,
        onPit: !!val('OnPitRoad'),
        clr: Number(val('CarLeftRight')) || 0,
        flags: Number(val('SessionFlags')) || 0,
        race, session: [wi.SubSessionID, wi.TrackID, num].join('/'),
        lapsTotal: Number(val('SessionLapsTotal')) || 0,
        timeLeft: Number(val('SessionTimeRemain')) || 0,
        timeTotal: Number(val('SessionTimeTotal')) || 0,
        racing: race && val('SessionState') === 4,
        place: Number(val('PlayerCarClassPosition')) || 0,
        speed: Number(val('Speed')) || 0, pitLimit: metersPerSec(wi.TrackPitSpeedLimit),
        pitsOpen: !!val('PitsOpen'), inBox: !!val('PlayerCarInPitStall'), service: !!val('PitstopActive'),
        best: Number(val('LapBestLapTime')) || 0, fuel: Number(val('FuelLevel')) || 0, engine: Number(val('EngineWarnings')) || 0,
        incidents: Number(val('PlayerCarMyIncidentCount')) || 0, wet: !!val('WeatherDeclaredWet'),
        myLap: Number(val('Lap')) || 0, leaderLap: 0, gapAhead: null, gapBehind: null
      };
      if (race) Object.assign(s, raceOrder({
        me: val('PlayerCarIdx'), lap: read('CarIdxLap'), pct: read('CarIdxLapDistPct'), pos: read('CarIdxPosition'),
        clsPos: read('CarIdxClassPosition'), cls: read('CarIdxClass'), lapTime: val('LapLastLapTime') > 0 ? val('LapLastLapTime') : val('LapBestLapTime')
      }));
      return s;
    }
  };
}

// What the Spotter sees right now, in words, for the Race page. A silent Spotter can be explained from this line.
function seenText(s) {
  if (!s) return 'no data yet';
  if (!s.active) return "you're not in the car, so nothing is called";
  const speed = v => Math.round(v * (s.metric ? 3.6 : 2.23694)) + (s.metric ? ' km/h' : ' mph');
  const side = { 2: 'car left', 3: 'car right', 4: 'cars on both sides', 5: 'two cars left', 6: 'two cars right' }[s.clr];
  return (s.onPit ? 'on pit road' : 'on track') + ', ' + speed(s.speed) + (s.onPit ? (s.pitLimit > 0 ? ' (limit ' + speed(s.pitLimit) + ')' : ' (no limit found)') : ', ' + (side || 'nobody beside you'));
}

const metersPerSec = t => { const n = parseFloat(String(t || '').replace(/[^0-9.]/g, '')); return n > 0 ? n / (/mph/i.test(t) ? 2.23694 : 3.6) : 0; };

// Leader's lap, and the gaps to the cars one place ahead of and behind you in your class
// (distance around the track x your lap time, the same way Racing Command Center works them out).
function raceOrder({ me, lap, pct, pos, clsPos, cls, lapTime }) {
  const out = { leaderLap: 0, gapAhead: null, gapBehind: null };
  const lead = Array.from(pos).findIndex(p => p === 1);
  if (lead >= 0) out.leaderLap = lap[lead] || 0;
  const mine = clsPos[me];
  if (!(mine > 0) || !(lapTime > 0) || !(pct[me] >= 0)) return out;
  const prog = i => (lap[i] || 0) + pct[i];
  for (let i = 0; i < pos.length; i++) {
    if (i === me || cls[i] !== cls[me] || !(pct[i] >= 0)) continue;
    if (clsPos[i] === mine - 1) { const g = (prog(i) - prog(me)) * lapTime; if (g > 0) out.gapAhead = g; }
    if (clsPos[i] === mine + 1) { const g = (prog(me) - prog(i)) * lapTime; if (g > 0) out.gapBehind = g; }
  }
  return out;
}
module.exports = { create, raceOrder, seenText };
