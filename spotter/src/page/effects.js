// The sound filters for clips, all done on this PC. Plain functions on samples (Float32Array),
// used by the recorder and by scripts/check.js.
(function (root) {
  // Longer (r > 1) or shorter at the same pitch: overlap short pieces of the sound where they line up best.
  function stretch(x, sr, r) {
    if (Math.abs(r - 1) < 0.002 || x.length < sr * 0.08) return x.slice();
    const N = Math.round(sr * 0.04), H = N >> 1, S = Math.round(sr * 0.012), step = H / r;
    const len = Math.round(x.length * r), y = new Float32Array(len + N), at = i => (i >= 0 && i < x.length ? x[i] : 0);
    for (let i = 0; i < N; i++) y[i] = at(i);
    let prev = 0;
    for (let k = 1; k * H < len; k++) {
      const want = Math.round(k * step), natural = prev + H; // the piece that would follow on perfectly
      let best = 0, score = -Infinity;
      for (let d = -S; d <= S; d += 2) {
        let c = 0, e = 1e-9;
        for (let i = 0; i < H; i += 4) { const b = at(want + d + i); c += at(natural + i) * b; e += b * b; }
        c /= Math.sqrt(e); if (c > score) { score = c; best = d; }
      }
      const from = want + best, o = k * H;
      for (let i = 0; i < H; i++) { const w = i / H; y[o + i] = y[o + i] * (1 - w) + at(from + i) * w; }
      for (let i = H; i < N; i++) y[o + i] = at(from + i);
      prev = from;
    }
    return y.slice(0, len);
  }
  // Slower or faster by a percentage, at the same pitch.
  const speed = (x, sr, pc) => stretch(x, sr, 1 / (1 + Math.max(-50, Math.min(100, pc)) / 100));
  // Higher or lower by semitones at the same speed: stretch, then play it back quicker or slower.
  function pitch(x, sr, semitones) {
    if (Math.abs(semitones) < 0.05 || x.length < sr * 0.08) return x.slice();
    const r = Math.pow(2, semitones / 12), y = stretch(x, sr, r), out = new Float32Array(x.length);
    for (let i = 0; i < out.length; i++) { const p = i * r, a = Math.floor(p), f = p - a; out[i] = (y[a] || 0) * (1 - f) + (y[a + 1] || 0) * f; }
    return out;
  }

  function filter(x, sr, type, freq) {
    const w = 2 * Math.PI * Math.min(freq, sr * 0.45) / sr, c = Math.cos(w), al = Math.sin(w) / 1.414, hp = type === 'high';
    const a0 = 1 + al, b1 = (hp ? -(1 + c) : 1 - c) / a0, b0 = Math.abs(b1) / 2, a1 = -2 * c / a0, a2 = (1 - al) / a0, y = new Float32Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
    return y;
  }
  const rms = x => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, x.length)); };

  function shelf(x, sr, type, freq, db) {
    const A = Math.pow(10, db / 40), w = 2 * Math.PI * freq / sr, c = Math.cos(w), q = Math.sin(w) * Math.SQRT2 * Math.sqrt(A), s = type === 'low' ? 1 : -1;
    const a0 = (A + 1) + s * (A - 1) * c + q, b0 = A * ((A + 1) - s * (A - 1) * c + q) / a0, b1 = s * 2 * A * ((A - 1) - s * (A + 1) * c) / a0, b2 = A * ((A + 1) - s * (A - 1) * c - q) / a0;
    const a1 = -s * 2 * ((A - 1) + s * (A + 1) * c) / a0, a2 = ((A + 1) + s * (A - 1) * c - q) / a0, y = new Float32Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
    return y;
  }
  // tone -100 (deep and warm) .. 100 (bright and thin): bass one way, treble the other.
  const tilt = (x, sr, tone) => tone ? shelf(shelf(x, sr, 'low', 300, -tone * 0.09), sr, 'high', 1800, tone * 0.09) : x.slice();
  // Inside a helmet: very short, dull echoes close behind the voice.
  function helmet(x, sr, amount) {
    if (!(amount > 0)) return x.slice();
    const a = amount / 100, y = new Float32Array(x.length + Math.round(sr * 0.06)), d1 = Math.round(sr * 0.0043), d2 = Math.round(sr * 0.0071); y.set(x);
    let f = 0; for (let i = 0; i < y.length; i++) { const e = (i >= d1 ? y[i - d1] : 0) * 0.5 + (i >= d2 ? y[i - d2] : 0) * 0.35; f += 0.35 * (e - f); y[i] += f * a; }
    return filter(y, sr, 'low', 9000 - 6000 * a);
  }
  // Two-way radio: narrow sound with some grit. static: hiss under the words, and a burst as the button is let go.
  // Nothing is added in front, so the words still start at once.
  function radio(x, sr, amount, hiss) {
    if (!(amount > 0) && !(hiss > 0)) return x.slice();
    const a = Math.min(1, amount / 100), h = Math.min(1, hiss / 100), tail = Math.round(sr * 0.16 * Math.min(1, h * 2)), drive = 1 + 7 * a;
    let y = new Float32Array(x.length + tail); y.set(x);
    const lo = 60 + 390 * a, hi = 9000 - 6300 * a, band = z => (a > 0 ? filter(filter(z, sr, 'high', lo), sr, 'low', hi) : z);
    y = band(y);
    if (a > 0) { const g = 0.18 / (rms(y) || 1); for (let i = 0; i < y.length; i++) y[i] = Math.tanh(y[i] * g * drive) / drive; }
    const level = rms(y.subarray(0, x.length)) || 0.05;
    let seed = 1234567; // the same static every time, so Play and Save sound identical
    const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x40000000 - 1; };
    for (let i = 0; i < y.length; i++) y[i] += noise() * level * h * (i >= x.length ? 1.6 * (1 - (i - x.length) / tail) : 0.55);
    return band(y);
  }
  const NONE = { speed: 0, pitch: 0, tone: 0, radio: 0, static: 0, helmet: 0 };
  // Starting points: pick one, then move any slider. They leave the speed alone, except Clean, which resets everything.
  const PRESETS = [
    { name: 'Clean', fx: { ...NONE } },
    { name: 'Team radio', fx: { pitch: -0.5, tone: 0, radio: 65, static: 20, helmet: 0 } },
    { name: 'Heavy static', fx: { pitch: -0.5, tone: 10, radio: 95, static: 75, helmet: 0 } },
    { name: 'Old scanner', fx: { pitch: 0, tone: 45, radio: 100, static: 40, helmet: 0 } },
    { name: 'Helmet intercom', fx: { pitch: 0, tone: -25, radio: 25, static: 5, helmet: 85 } },
    { name: 'Deep voice', fx: { pitch: -3, tone: -35, radio: 0, static: 0, helmet: 0 } },
    { name: 'Deep radio', fx: { pitch: -3, tone: -25, radio: 55, static: 15, helmet: 0 } },
    { name: 'Higher voice', fx: { pitch: 3, tone: 15, radio: 0, static: 0, helmet: 0 } }
  ];
  // Everything, in order, ending about as loud as it began.
  function apply(x, sr, fx) {
    fx = { ...NONE, ...fx }; x = speed(x, sr, fx.speed);
    const level = rms(x) || 0.05, y = radio(helmet(tilt(pitch(x, sr, fx.pitch), sr, fx.tone), sr, fx.helmet), sr, fx.radio, fx.static);
    const k = level / (rms(y.subarray(0, x.length)) || 1); let peak = 0;
    for (let i = 0; i < y.length; i++) { y[i] *= k; peak = Math.max(peak, Math.abs(y[i])); }
    if (peak > 0.97) for (let i = 0; i < y.length; i++) y[i] *= 0.97 / peak;
    return y;
  }
  // No silence before or after the words, so a call starts the moment it's needed.
  function trim(x, sr) {
    let peak = 0; for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
    const t = Math.max(0.004, peak * 0.06); let a = 0, z = x.length - 1;
    while (a < z && Math.abs(x[a]) < t) a++; while (z > a && Math.abs(x[z]) < t) z--;
    return x.slice(Math.max(0, a - Math.round(sr * 0.03)), Math.min(x.length, z + Math.round(sr * 0.12)));
  }

  function wav(x, sr) { // 16-bit mono WAV file
    const b = new Uint8Array(44 + x.length * 2), v = new DataView(b.buffer), str = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
    str(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, x.length * 2, true);
    for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), true);
    return b;
  }
  const api = { NONE, PRESETS, speed, pitch, apply, trim, wav };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Effects = api;
})(typeof window !== 'undefined' ? window : globalThis);
