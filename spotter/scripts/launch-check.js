// Windows only: starts the packed Spotter.exe the way Racing Command Center does (its own launcher code),
// and checks that it starts, keeps running, and isn't started twice.
const path = require('path');
const { execSync } = require('child_process');
const { launchAll } = require('../../src/launcher');
const exe = path.resolve(process.argv[2]);
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const first = (await launchAll([exe]))[0]; await sleep(8000);
  const second = (await launchAll([exe]))[0];
  console.log('first:', first.text, '| second:', second.text);
  try { execSync('taskkill /F /IM Spotter.exe'); } catch (_) {}
  process.exit(first.text === 'started' && second.text === 'already running' ? 0 : 1);
})();
