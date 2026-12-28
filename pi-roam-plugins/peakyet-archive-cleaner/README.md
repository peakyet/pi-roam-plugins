# Archive cleaner

Deletes archived sessions in one click: a trash button on the coding rail's Archive line that permanently removes every archived session you may delete.

The trash button sits on the coding rail's **Archive** fold line, before its chevron, like the Delete button of an archived
row. Pressing it loads every page of the archive list, then asks once before removing all archived sessions it lists whose
place gives you Move (the same tick that lets you delete a session by hand). Archived projects and other archived places are
left alone; sessions you may not delete stay archived and the confirm says how many. The button shows only while something is
archived, and on a desktop only while the Archive line is hovered or has keyboard focus (a touch screen shows it always).

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```

`npm run test:page` runs the view in a page of a real browser: it needs Chrome or Chromium (`CHROMIUM_BIN` names one it
doesn't find by itself).
