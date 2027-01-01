# Pi Roam plugins

A set of plugins for Pi Roam, built for the peakyet project. Each folder under `pi-roam-plugins/` is a plugin of its own, with its own `plugin.json`, dependencies and tests.

## Plugins

| Folder | Plugin | What it does |
| --- | --- | --- |
| `peakyet-session-keeper` | `peakyet.session-keeper` — Session keeper | Archives sessions in one click from the coding rail, deletes archived sessions in one go, and cleans up what deleted sessions leave on This device (their uploads and scratch folders). |
| `peakyet-live-page` | `peakyet.live-page` — Live page | Previews HTML files of the peakyet project with their scripts and sibling files running, with a reading toolbar, equation magnifier, bookmarks and highlights; sends questions about a selected passage or area to the session's agent. |
| `peakyet-schedule` | `peakyet.schedule` — Schedule | Sends one-time or repeating prompts to a session’s main agent from a server-side queue. |

See each folder's `README.md` for details and its `CHANGELOG.md` for changes.

## Layout

```
pi-roam-plugins/
  peakyet-session-keeper/
  peakyet-live-page/
  peakyet-schedule/
```

## Install

Add a plugin's folder (or the repository) as a plugin source in Pi Roam — on the Plugins page, or through `pi.json` — then switch it on under **Plugins**. After editing a plugin's source, press **Apply** on the Plugins page.

## Privacy and cost

Session keeper and Live page make no network requests. Schedule submits prompts to the session agent, with normal model charges and tool access.

## Develop

Each plugin is developed and tested on its own, from its own folder:

```sh
npm ci --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm test` runs the Node tests; `npm run test:page` runs the browser tests, which need Chrome or Chromium (`CHROMIUM_BIN` names one it does not find by itself). `npm run check` runs the type check, Biome and `pi-roam plugin check`.

These plugins target Pi Roam 1.12.
