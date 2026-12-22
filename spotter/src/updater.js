// Keeps the Spotter up to date from its download page on GitHub (the address is in package.json, build > publish).
// A new version downloads in the background and is installed only when you press the button, so it never interrupts a race:
// nothing is checked, downloaded or installed while iRacing is connected.
const EVERY = 4 * 3600 * 1000;

class Updater {
  // auto: electron-updater's autoUpdater. busy(): true while racing. changed(status): called on every change.
  constructor({ auto, busy, changed, newToken }) {
    Object.assign(this, { auto, busy, changed, newToken });
    this.status = { step: 'idle' }; this.running = false; this.token = null;
    auto.autoDownload = false; auto.autoInstallOnAppQuit = false; auto.disableDifferentialDownload = true; auto.disableWebInstaller = true;
    auto.on('error', e => { if (this.status.step === 'installing') this._to({ step: 'error', text: e.message }); });
    auto.on('download-progress', p => { if (this.status.step === 'downloading') this._to({ ...this.status, percent: Math.floor(p.percent) }); });
  }
  _to(status) { if (JSON.stringify(status) === JSON.stringify(this.status)) return; this.status = status; this.changed(status); }
  start() { this.check(); this.timer = setInterval(() => this.check(), EVERY); }
  async check() {
    if (this.running || this.busy() || this.status.step === 'ready' || this.status.step === 'installing') return this.status;
    this.running = true;
    try {
      this._to({ step: 'checking' });
      const r = await this.auto.checkForUpdates();
      if (!r || !r.isUpdateAvailable) this._to({ step: 'current' });
      else if (this.busy()) this._to({ step: 'idle' });
      else {
        const version = r.updateInfo.version;
        this.token = this.newToken();
        this._to({ step: 'downloading', version, percent: 0 });
        await this.auto.downloadUpdate(this.token);
        this._to({ step: 'ready', version });
      }
    } catch (e) {
      this._to(this.token && this.token.cancelled ? { step: 'idle' } : { step: 'error', text: String((e && e.message) || e).split('\n')[0] });
    } finally { this.running = false; this.token = null; }
    return this.status;
  }
  // iRacing connected: stop a download that's under way. Disconnected: look again.
  racing(on) { if (on) { if (this.token) this.token.cancel(); } else this.check(); }
  // Closes the Spotter, installs, and opens it again.
  install() {
    if (this.status.step !== 'ready' || this.busy()) return false;
    this._to({ ...this.status, step: 'installing' });
    this.auto.quitAndInstall(false, true);
    return true;
  }
}
module.exports = { Updater };
