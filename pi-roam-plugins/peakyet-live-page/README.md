# Live page

Previews HTML files of the peakyet project with their scripts and sibling files, and sends questions about a selected passage or area to the session's agent.

In the Coordinator app, **Live page** in either composer opens a file picker for that session’s machine. Pick an HTML file inside the same peakyet folder allowed by the File pane. The preview is sandboxed as usual, and **Ask** sends to the exact session whose composer opened it, not the other chat. This does not grant any extra access to files or sessions.

## What it does

- **Live page viewer**: in the File pane's "Show as" menu for `.html`/`.htm` files, shows the file with its scripts running (KaTeX, inline SVG labs, sliders) and the CSS/JS beside it loaded. It works only for files under `/home/chun/work/peakyet`.
- **Reading toolbar**: the thin blue line tracks scroll progress. Use Sections to jump to a heading or the top, −/+ for zoom (80–160%), and the percentage to reset. Zoom applies to the current preview only.
- **Equation magnifier**: click or tap a KaTeX or MathML equation to open it at 200%. Use −/+ (100–400%), then Close or Escape. Formulas inside interactive controls are left alone.
- **Bookmarks and highlights**: press Bookmark on the toolbar, or select text → Highlight. Open Saved to revisit or remove a saved item (×). Up to 100 per lesson. Highlights use the CSS Custom Highlight API; changed text or structure can invalidate a selection.
- **Resume reading**: reopening the preview restores the last scroll position after the page and fonts load. Explicit fragment links take priority. Positions and marks use this browser’s local storage per machine and lesson, not the HTML or the agent. Clearing browser site data removes them.
- **Ask the agent**: inside the preview, select text and press **Ask agent** (or press the **Ask agent** button at the bottom right to pick an area of the page), type a question and send it. The question, the selected passage/section, the file path and a snapshot of the rendered page text go to the session's agent as a message from you.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```

`npm test` exercises the reader and question bridge in a page of a real browser: it needs Chrome or Chromium (`CHROMIUM_BIN` names one it
doesn't find by itself).
