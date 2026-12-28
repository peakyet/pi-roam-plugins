// What the archive cleaner's own facets share: the leftovers of deleted sessions on This device (`Leftovers`), for the
// Pi's owners only. A leftover is a session's folder in a machine's uploads or scratch folder whose workspace no longer
// exists: deleting a session removes its worker and its rows, never those two folders (`plugins/files/attachments.ts`
// and `plugins/environments/keeper.ts` put them there and nothing removes them).

import { arr, int, method, obj, oneOf, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { archiveCleanerPlugin } from "./plugin.ts";

/** Where a leftover folder sits: in the machine's uploads folder (`uploads`), or its scratch root (`scratch`). */
export const LeftoverKind = oneOf("uploads", "scratch");

/** Where a leftover folder sits (see `LeftoverKind`). */
export type LeftoverKind = Static<typeof LeftoverKind>;

/** One leftover folder: its kind, the workspace id it is named by, and what it holds. */
export const LeftoverFolder = obj({
	kind: LeftoverKind,
	/** The id the folder is named by (a workspace's id, a canonical lowercase UUID). */
	id: str({ min: 1, max: 64 }),
	/** The files it holds, at any depth (a symbolic link is counted as nothing and never followed). */
	files: int({ min: 0 }),
	/** Their bytes. */
	bytes: int({ min: 0 }),
});

/** One leftover folder (see `LeftoverFolder`). */
export type LeftoverFolder = Static<typeof LeftoverFolder>;

/** What a scan found: each leftover folder, and their files and bytes together. */
export const LeftoverScan = obj({
	folders: arr(LeftoverFolder),
	files: int({ min: 0 }),
	bytes: int({ min: 0 }),
});

/** What a scan found (see `LeftoverScan`). */
export type LeftoverScan = Static<typeof LeftoverScan>;

/** A leftover folder a clean could not remove: which, and why in the machine's words. */
export const LeftoverFailure = obj({
	kind: LeftoverKind,
	id: str({ min: 1, max: 64 }),
	why: str(),
});

/** A leftover folder a clean could not remove (see `LeftoverFailure`). */
export type LeftoverFailure = Static<typeof LeftoverFailure>;

/** What a clean removed, and what it couldn't. */
export const LeftoverClean = obj({
	folders: arr(LeftoverFolder),
	files: int({ min: 0 }),
	bytes: int({ min: 0 }),
	failed: arr(LeftoverFailure),
});

/** What a clean removed (see `LeftoverClean`). */
export type LeftoverClean = Static<typeof LeftoverClean>;

/**
 * The leftovers of deleted sessions on This device, for the Pi's owners only (`admitOwner`): `scan` lists them,
 * `clean` removes them. Only This device's own folders are read or touched, and only folders named as a workspace id
 * that no workspace has now (an archived session still has its line, so its folders stay).
 */
export const Leftovers = archiveCleanerPlugin.remote("leftovers", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** The leftover folders now, with the files and bytes each holds (read from This device at the call). */
		scan: method(obj({}), LeftoverScan),
		/** Removes every leftover folder now; answers what it removed and each failure with the machine's reason. */
		clean: method(obj({}), LeftoverClean),
	},
});
