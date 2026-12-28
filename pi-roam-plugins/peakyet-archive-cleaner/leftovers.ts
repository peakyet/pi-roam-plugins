// The leftovers of deleted sessions on a machine: the folders sessions leave in Pi's uploads folder and scratch root.
// A session's pictures and files land in `<machine uploads>/<workspace>` (a composer's upload, `generate_images`), its
// scratch folder is `<machine scratch>/<session>`; deleting the session removes its worker and its rows, never those
// folders. So a leftover is a folder of either root named as a workspace id (a canonical lowercase UUID) that no
// workspace has now, changed more than `GRACE_MS` ago (a folder changed just now may be a session being made or written
// at this moment, and waits for the next scan). Archived sessions still have their line: theirs stay. Files, symbolic
// links and folders of any other name are not this plugin's to remove, and are left alone.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { LeftoverClean, LeftoverFailure, LeftoverFolder, LeftoverKind, LeftoverScan } from "./own.ts";

/** How long a folder must have gone unchanged before it counts as a leftover (a make or a write under way is spared). */
export const GRACE_MS = 60_000;

/** The two folders leftovers live in on a machine: `MachineHost.uploads` and `scratchRootOf`'s. */
export type LeftoverRoots = { readonly uploads: string; readonly scratch: string };

/** Whether a workspace with this id exists now (archived ones still do); only such a workspace keeps its folders. */
export type LiveWorkspace = (id: string) => boolean | Promise<boolean>;

/** A folder a scan or a clean found: which kind, the id it is named by, its full path on the machine. */
type Candidate = { readonly kind: LeftoverKind; readonly id: string; readonly path: string };

/** A workspace's id as a folder name is: a canonical lowercase UUID. */
const WORKSPACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** How deep a walk counts a folder's files: a session's folder holds files and a folder or two inside it. */
const DEPTH_MAX = 16;

/**
 * The leftover folders on `env` now, each with the files and bytes it holds, and their totals. `now` is the time the
 * grace period is measured from (the caller's, so a test can place it); a root that isn't there holds none.
 */
export async function scanLeftovers(
	env: ExecutionEnv,
	roots: LeftoverRoots,
	live: LiveWorkspace,
	context: Context,
	now = Date.now(),
): Promise<LeftoverScan> {
	const found = await candidatesIn(env, roots, live, context, now);
	const folders: LeftoverFolder[] = [];
	let files = 0;
	let bytes = 0;
	for (const candidate of found) {
		const held = await measure(env, candidate.path, context, 0);
		folders.push({ kind: candidate.kind, id: candidate.id, files: held.files, bytes: held.bytes });
		files += held.files;
		bytes += held.bytes;
	}
	return { folders, files, bytes };
}

/**
 * Removes every leftover folder on `env` now (`scanLeftovers`'s), answering what it removed and each folder it couldn't,
 * with the machine's reason. A folder gone meanwhile (`force`) is no failure; a leftover once removed stays gone and
 * nothing of a live workspace or of a name that isn't a workspace id is touched.
 */
export async function cleanLeftovers(
	env: ExecutionEnv,
	roots: LeftoverRoots,
	live: LiveWorkspace,
	context: Context,
	now = Date.now(),
): Promise<LeftoverClean> {
	const found = await candidatesIn(env, roots, live, context, now);
	const folders: LeftoverFolder[] = [];
	const failed: LeftoverFailure[] = [];
	let files = 0;
	let bytes = 0;
	for (const candidate of found) {
		// Measured before the removal: nothing of it is left to count afterwards.
		const held = await measure(env, candidate.path, context, 0);
		const removed = await env.remove(candidate.path, { recursive: true, force: true }, context);
		if (!removed.ok) {
			failed.push({ kind: candidate.kind, id: candidate.id, why: removed.error.message });
			continue;
		}
		folders.push({ kind: candidate.kind, id: candidate.id, files: held.files, bytes: held.bytes });
		files += held.files;
		bytes += held.bytes;
	}
	return { folders, files, bytes, failed };
}

/** Every leftover candidate in both roots, uploads first, each root in the machine's order. */
async function candidatesIn(
	env: ExecutionEnv,
	roots: LeftoverRoots,
	live: LiveWorkspace,
	context: Context,
	now: number,
): Promise<Candidate[]> {
	const found: Candidate[] = [];
	found.push(...(await leftoversIn(env, "uploads", roots.uploads, live, context, now)));
	found.push(...(await leftoversIn(env, "scratch", roots.scratch, live, context, now)));
	return found;
}

/** The leftover folders in `root` (see the file's head for what counts). A root that isn't there has none. */
async function leftoversIn(
	env: ExecutionEnv,
	kind: LeftoverKind,
	root: string,
	live: LiveWorkspace,
	context: Context,
	now: number,
): Promise<Candidate[]> {
	const listed = await env.listDir(root, context);
	if (!listed.ok) {
		// No root yet: the machine never attached or started a session here, so nothing is left over.
		if (listed.error.code === "not_found") return [];
		throw new Error(`the ${kind} folder ${root} can't be read: ${listed.error.message}`);
	}
	const found: Candidate[] = [];
	for (const entry of listed.value) {
		// Only real folders named as a workspace id: a file, a symbolic link (never followed) or a folder named otherwise
		// is none of this plugin's, and is left alone.
		if (entry.kind !== "directory") continue;
		if (!WORKSPACE_ID.test(entry.name)) continue;
		if (await live(entry.name)) continue;
		if (entry.mtimeMs > now - GRACE_MS) continue;
		found.push({ kind, id: entry.name, path: entry.path });
	}
	return found;
}

/** The files and bytes below `path`: files counted, folders walked (to a depth), symbolic links neither counted nor followed. */
async function measure(
	env: ExecutionEnv,
	path: string,
	context: Context,
	depth: number,
): Promise<{ files: number; bytes: number }> {
	if (depth > DEPTH_MAX) return { files: 0, bytes: 0 };
	const listed = await env.listDir(path, context);
	// A folder that can't be listed still goes whole when removed: it counts as holding nothing it could tell of.
	if (!listed.ok) return { files: 0, bytes: 0 };
	let files = 0;
	let bytes = 0;
	for (const entry of listed.value) {
		if (entry.kind === "file") {
			files += 1;
			bytes += entry.size;
		} else if (entry.kind === "directory") {
			const inside = await measure(env, entry.path, context, depth + 1);
			files += inside.files;
			bytes += inside.bytes;
		}
	}
	return { files, bytes };
}
