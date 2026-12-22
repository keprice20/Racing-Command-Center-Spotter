// What plays next. Calls about cars beside you cut in at once and throw away older ones about cars;
// flags, laps and gaps wait for them. Used by the page (as a script) and by scripts/check.js.
(function (root) {
  const MAX_AGE = { flags: 8000, race: 6000, pit: 4000, car: 8000 };
  class CallQueue {
    // start(item, done) begins playing and returns a function that stops it.
    constructor(start, now) { this.start = start; this.now = now || (() => Date.now()); this.cur = null; this.wait = []; }
    push(item) {
      item = { ...item, at: this.now() };
      if (item.group === 'cars') {
        if (this.cur) {
          const c = this.cur; this._stop();
          if (c.item.group === 'flags') this.wait.unshift(c.item); // a flag that was cut off is said again afterwards
        }
        this._play(item);
      } else { this.wait.push(item); if (!this.cur) this._next(); }
    }
    clear() { this.wait = []; if (this.cur) this._stop(); }
    _stop() { const c = this.cur; this.cur = null; if (c.stop) c.stop(); }
    _play(item) {
      const c = { item, stop: null }; this.cur = c;
      const stop = this.start(item, () => { if (this.cur === c) { this.cur = null; this._next(); } });
      c.stop = stop;
    }
    _next() {
      while (!this.cur && this.wait.length) {
        const it = this.wait.shift();
        if (this.now() - it.at <= (MAX_AGE[it.group] || 6000)) this._play(it);
      }
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { CallQueue }; else root.CallQueue = CallQueue;
})(typeof window !== 'undefined' ? window : globalThis);
