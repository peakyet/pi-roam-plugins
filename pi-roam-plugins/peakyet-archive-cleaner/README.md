# Archive cleaner

Deletes archived sessions in one click: a trash button on the coding rail's Archive line that permanently removes every archived session you may delete.

The trash button sits on the coding rail's **Archive** fold line, before its chevron, like the Delete button of an archived
row. Pressing it loads every page of the archive list, then asks once before removing all archived sessions it lists whose
place gives you Move (the same tick that lets you delete a session by hand). Archived projects and other archived places are
left alone; sessions you may not delete stay archived and the confirm says how many. The button shows only while something is
archived, and on a desktop only while the Archive line is hovered or has keyboard focus (a touch screen shows it always).

With Coordinator installed, the coordinator chat’s composer offers **Delete archived Coordinator threads** when its workspace has archived sessions to review and you have Move there. This action is limited to direct thread sessions in that workspace. Both bulk archive controls protect the coordinator’s own chat. When its identity can’t be verified, the bulk action leaves that workspace’s archived sessions alone.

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
