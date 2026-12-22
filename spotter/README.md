# Spotter

Spotter calls for iRacing in your own voice: cars beside you, flags, race, pit road and your car. It's a separate app from
Racing Command Center, with its own installer, settings and tray icon. Neither needs the other.

- **By itself:** start Spotter from the desktop or Start menu.
- **With Racing Command Center:** Settings > App > *Start with Racing Command Center*, add Spotter's path
  (Spotter > *Sound and setup* > *Copy*). If it's already running it's left alone.

## Create, publish, race

1. **Create** page: one slot for every event the Spotter can tell from iRacing's data, each with a suggested line.
   Record it with the microphone or add a file (MP3, WAV, OGG, M4A or FLAC). *Add files by name* matches files
   such as `car left.wav` to their calls. Several clips on one call are picked at random; a call with none is silent.
   Each clip has a filter: a preset (Team radio, Heavy static, Helmet intercom...) plus speed, pitch, tone, radio, static and
   helmet sliders. The unfiltered recording is kept, so a filter can be changed any time, on one clip or all of them.
2. **Publish** locks a copy into one file, `%APPDATA%\Spotter\published\<name> v1.spotter`. The app never writes to a
   published file again: publishing the draft again makes v2.
3. **Race** page: the Spotter runs from the published set you pick. A file that was edited after publishing fails
   its checksum and isn't used. (That catches changes; it isn't a signature against someone forging a file on purpose.)

Volume, microphone, sound device and window settings belong to the PC, not the set. Gaps are said with the Numbers
clips ("gap ahead", "one", "point", "four"), up to 9.9 seconds. Everything runs on the PC; nothing of yours is sent anywhere.
The only thing it goes online for is a newer version.

To build a Spotter app around a published set, put its `.spotter` file in `assets/sets/` and run the installer
build. That app starts with the set already in use.

## No sound?

While iRacing is connected, the Race page shows what the Spotter sees ("on pit road, 104 mph (limit 45 mph)") and the last call it made.
If the calls show up but you hear nothing, press *Setup > Play a test sound* and pick the right device there. "(not recorded)" means the set has no clip for that call.

## What plays when

Calls about cars beside you play at once and cut off anything else. Everything else waits its turn and is
dropped if it gets old. Nothing is said in the garage or on a replay, and no car calls on pit road.
Ctrl+Shift+K mutes and unmutes.

## Updates

The installed app looks for a newer version when it starts and every 4 hours, and downloads it in the background. *Restart and update*
then installs it and opens the Spotter again. It does none of this while iRacing is connected. Drafts, sets and settings are kept.

It reads the `spotter-latest` release, so that has to be downloadable without signing in. A new version needs a higher `version` in
`package.json`; the build stops if it isn't. Copies older than 0.1.2 can't update themselves and need one last installer by hand.

## For development

- `npm install`, `npm start`; `npm run check` (plain Node); `npm run smoke` (starts the app and plays the sample battle).
- `src/calls.js` decides what to call, `src/queue.js` what plays over what, `src/iracing.js` reads iRacing,
  `src/store.js` keeps drafts and published sets, `src/page/` is the window, the player, the recorder and its filters.
- `npm run sim-check` (Windows, iRacing closed): a stand-in for iRacing shares data the way iRacing does, and the Spotter has to connect and read it.
- Installer: run the *Spotter build* workflow. It publishes to the `spotter-latest` release.
