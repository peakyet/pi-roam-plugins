# Pi Roam plugins

A set of plugins for Pi Roam, built for the peakyet project. Each folder under `pi-roam-plugins/` is a plugin of its own, with its own `plugin.json`, dependencies and tests.

## Plugins

| Folder | Plugin | What it does |
| --- | --- | --- |
| `peakyet-archive-cleaner` | `peakyet.archive-cleaner` — Archive cleaner | Deletes archived sessions in one click, and cleans up what deleted sessions leave on This device (their uploads and scratch folders). |
| `peakyet-live-page` | `peakyet.live-page` — Live page | Previews HTML files of the peakyet project with their scripts and sibling files running, with a reading toolbar, equation magnifier, bookmarks and highlights; sends questions about a selected passage or area to the session's agent. |
| `peakyet-next-prompts` | `peakyet.next-prompts` — Next Prompts | Suggests two editable follow-up drafts above the prompt box after an answer. The model, the Q&A history window (up to Whole conversation) and the shared helper are chosen in **Your settings → Conversation helper**. |
| `peakyet-reading-lens` | `peakyet.reading-lens` — Reading Lens | Marks key outcomes, recommendations and limitations in completed Pi answers with a translucent green highlighter. |
| `peakyet-schedule` | `peakyet.schedule` — Schedule | Sends one-time or repeating prompts to a session’s main agent from a server-side queue. |

See each folder's `README.md` for details and its `CHANGELOG.md` for changes.

## Layout

```
pi-roam-plugins/
  peakyet-archive-cleaner/
  peakyet-live-page/
  peakyet-next-prompts/
  peakyet-reading-lens/
  peakyet-schedule/
```

`peakyet-reading-lens` imports the contract package of `peakyet-next-prompts`, so keep those two folders alongside each other. Next Prompts and Reading Lens share one analysis call and one set of settings (`Conversation helper`).

## Install

Add a plugin's folder (or the repository) as a plugin source in Pi Roam — on the Plugins page, or through `pi.json` — then switch it on under **Plugins**. After editing a plugin's source, press **Apply** on the Plugins page.

## Privacy and cost

Archive cleaner and Live page make no network requests. Schedule submits prompts to the session agent, with normal model charges and tool access. Next Prompts and Reading Lens share a helper model call when an answer finishes: the latest question and answer text (and, depending on the chosen history window, earlier Q&A pairs) are sent to the selected model provider and count toward the session's spending. To turn paid calls off, choose **Local rules only** in **Your settings → Conversation helper**; both plugins then work from local English/Chinese rules alone.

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

For a browser regression run against a real Coordinator 0.2.x package, install Reading Lens’s dev dependencies as above, then run this from the repository root. The runner uses a disposable Pi and an isolated preview directory; it does not install anything into your Pi.

```sh
COORDINATOR_DIR=/path/to/coordinator/package CHROMIUM_BIN=/path/to/chromium \
  node pi-roam-plugins/.test-fixtures/coordinator/run.ts
```

These plugins target Pi Roam 1.12; the helper's use of the worker definition protocol should be rechecked after upgrading Pi Roam.
