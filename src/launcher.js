// Other apps to start alongside Racing Command Center (Ken): e.g. SimHub, Crew Chief, a stream tool.
// Each is started only if it isn't already running.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

function running(exe) {
  return new Promise(res => {
    if (process.platform !== 'win32') return res(false);
    execFile('tasklist', ['/FI', 'IMAGENAME eq ' + path.basename(exe), '/FO', 'CSV', '/NH'], { windowsHide: true }, (err, out) => {
      res(!err && String(out).toLowerCase().includes(path.basename(exe).toLowerCase()));
    });
  });
}

async function launchAll(list) {
  const out = [];
  for (const raw of list || []) {
    const exe = String(raw || '').trim().replace(/^"|"$/g, '');
    if (!exe) continue;
    if (!fs.existsSync(exe)) { out.push({ exe, ok: false, text: 'not found' }); continue; }
    if (await running(exe)) { out.push({ exe, ok: true, text: 'already running' }); continue; }
    try {
      spawn(exe, [], { cwd: path.dirname(exe), detached: true, stdio: 'ignore' }).unref();
      out.push({ exe, ok: true, text: 'started' });
    } catch (e) { out.push({ exe, ok: false, text: e.message }); }
  }
  return out;
}
module.exports = { launchAll };
