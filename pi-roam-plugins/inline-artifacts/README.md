# Inline artifacts

Shows the widgets and documents a session's agent makes right in the conversation, under the turn that made them: the
widget is live and usable in place, the document readable (and editable where the person may edit), with no click to
expand and no pane to open.

## What it does

- **Inline widget and document view.** `InlineArtifact` locates the thing as the reader and embeds its kind's own view
  with `ThingPart`: an HTML widget in its sandboxed frame (`pi.html-widgets.widget`) inside a wrapper with a definite
  block size, a Markdown document (`pi.markdown-documents.document`) inside a bounded reading area with its own scroll.
  The inline copy is the live artifact: newer versions, document edits and the widget's shared state follow in place,
  and using the widget there changes the same shared state as in a pane. Interaction follows the artifact's own
  permissions (a viewer is not offered document editing; a widget's Send follows its own ticks). Anyone who can open
  the session sees the same inline artifacts.
- **The agent chooses what to show.** A worker extension (`HarnessPlugins`) adds the `inline__artifacts__show` tool
  (behind code mode) and a short `inline-artifacts` prompt section. After making widgets or documents, the agent calls
  `show` with the ones the person should see (`{ things: [{ thing, kind }] }`, at most 8); the rest stay reachable as
  mentions and links, and the built-in `open` still opens a pane on demand. The tool validates each id as a widget or
  document the agents may read, writes nothing and answers `{ shown }`.
- **Placement: the show tool's standalone card.** The page facet registers `toolCard(self, SHOW_TOOL, …)` with
  `standalone: true` and `hasResult: () => false`. A done show call is a row of its own in the transcript; its item
  reads the stored arguments and draws one `InlineArtifact` per thing named. The call is part of the transcript, so the
  inline artifacts survive a reload, a later revisit and older saved turns. Showing them opens no pane and navigates
  nowhere; a deleted artifact's old turn shows "This artifact is no longer available." and the rest of the turn stays
  readable.

## Limits of this minimum version

- The row is the show call's row (usually among the turn's run rows, before the answer text), not the answer's footer.
- An inline widget has one default block size (24rem); a taller widget scrolls inside its frame. An inline document is
  bounded to 28rem and scrolls in its own area.
- Showing is only the agent's choice; there is no person-side control to collapse, resize or show the rest.
- Artifacts linked from another session are not shown inline.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` runs the component tests in a page of a real browser: it needs Chrome or Chromium (`CHROMIUM_BIN`
names one it doesn't find by itself).
