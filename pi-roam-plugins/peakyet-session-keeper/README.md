# Session keeper

Keeps sessions tidy from the coding rail: archive a session in one click, delete every archived session in one go, and
clean up what deleted sessions leave on This device.

## Archive button

Every live session row you may archive (in the tree or in Pinned) gets an **Archive** button at its end, with the
rail's archive box icon, tooltip and accessible name **Archive**. One press archives that session through the Move tick
where it lives, the same check the row's own **Archive** item makes (a session whose place gives you no Move shows no
button, nor does an archived row). If the session is the one open, the page returns to its place, as the rail's own
Archive item does. A refusal shows below the row. On a desktop the button appears with the row's other actions on hover
or keyboard focus; a phone shows it beside the row's time in the drawer, and archiving the open session there closes the
drawer and returns to its place.

The coding plugin has no extension point for a row-end button, so the button is placed at the row's end through a portal,
as the Archive fold line's buttons are.

## Deleting archived sessions

A trash button on the coding rail's **Archive** fold line, before its chevron, permanently removes every archived
session you may delete. Pressing it loads every page of the archive list, then asks once before removing all archived
sessions it lists whose parent workspace has an installed kind and gives you Move (the same tick that lets you delete a
session by hand). Archived projects and other archived places are left alone. Sessions in workspaces left by uninstalled
plugins stay archived for manual review. The confirmation tells you how many sessions will stay archived. The button
shows only while something is archived, and on a desktop only while the Archive line is hovered or has keyboard focus (a
touch screen shows it always).

## Leftovers

Deleting a session removes its worker and its rows, never the folders it left on This device: its uploads folder (pasted
pictures and files, and images written by `generate_images`, in `~/.local/share/pi/uploads/<workspace>`) and its scratch
folder (`~/.local/share/pi/scratch/<session>`). An eraser beside the trash button finds those folders — only folders named
as a workspace id that no workspace has now, changed more than a minute ago, so a session being made or saved is never
taken; archived sessions still have their line, so theirs stay and so do files and links named otherwise.

It shows only while there is something to clean, and only for the Pi's owners. Pressing it asks once, naming how many
folders and how many bytes they hold; the confirm removes them and says how many the machine refused. A folder the machine
refuses stays listed, so the eraser stays too and a second press tries again.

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
