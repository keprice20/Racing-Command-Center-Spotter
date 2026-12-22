# Spotter source

First copied (as version 0.1.1) from the racing-command-center repo, branch claude/project-thread-pd3hjp, commit 51b556d. Keep this folder layout: the workflows expect it.

- `spotter/`: the whole app. Its README explains how it works.
- `.github/workflows/spotter-build.yml`: makes the Windows installer. Run it by hand from the Actions tab. It also starts if a tag like `spotter-v0.1.1` is pushed. It publishes to a release named `spotter-latest`.
- `.github/workflows/spotter-check.yml`: tests on Windows for each pull request. Makes no installer.
- `src/launcher.js`: the one file borrowed from Racing Command Center. Only `spotter/scripts/launch-check.js` uses it, to test starting the Spotter the way that app does. The Spotter itself doesn't need it.

Start: `cd spotter`, `npm ci`, `npm run check`, `npm start`.
