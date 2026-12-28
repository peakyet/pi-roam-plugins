// The leftovers of deleted sessions on a machine's file system (`leftovers.ts`), on a real environment of a temporary
// folder: which folders count, what a scan counts of them, and what a clean removes and leaves alone.
import assert from "node:assert/strict";
import { chmod, lstat, mkdir, mkdtemp, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { cleanLeftovers, GRACE_MS, scanLeftovers } from "../leftovers.ts";

/** A workspace id as a folder name, canonical lowercase: what a leftover is named by. */
const GONE = "0190f3a0-0000-7000-8000-000000000001";
const GONE_SCRATCH = "0190f3a0-0000-7000-8000-000000000002";
const LIVE = "0190f3a0-0000-7000-8000-000000000003";
const FRESH = "0190f3a0-0000-7000-8000-000000000004";
const PLAIN = "0190f3a0-0000-7000-8000-000000000005";
const TARGET = "0190f3a0-0000-7000-8000-000000000006";

let folder: string;
let env: NodeExecutionEnv;
let roots: { uploads: string; scratch: string };
let now: number;

beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "archive-cleaner-leftovers-"));
	env = new NodeExecutionEnv({ cwd: "/" });
	roots = { uploads: join(folder, "uploads"), scratch: join(folder, "scratch") };
	now = Date.now();
});

afterEach(async () => {
	await chmod(roots.uploads, 0o700).catch(() => {});
	await rm(folder, { recursive: true, force: true });
});

/** Folder `...path` with `files` (name → bytes), its mtime `ago` ms before `now` (none: now, as a folder written just now). */
async function place(path: string, files: Record<string, number>, ago?: number): Promise<void> {
	await mkdir(path, { recursive: true });
	for (const [name, bytes] of Object.entries(files)) await writeFile(join(path, name), Buffer.alloc(bytes));
	if (ago !== undefined) {
		const at = new Date(now - ago);
		await utimes(path, at, at);
	}
}

/** The real leftovers of a Pi where only `LIVE`'s workspace exists now. */
const live = (id: string) => id === LIVE;

it("scans only folders named as a workspace id that no workspace has now", async () => {
	// Gone: two files, one of them in a folder inside.
	await place(join(roots.uploads, GONE, "inner"), { "b.png": 20 }, GRACE_MS + 1000);
	await writeFile(join(roots.uploads, GONE, "a.png"), Buffer.alloc(10));
	await utimes(join(roots.uploads, GONE), new Date(now - GRACE_MS - 1000), new Date(now - GRACE_MS - 1000));
	// Gone too, in the scratch root.
	await place(join(roots.scratch, GONE_SCRATCH), { "note.txt": 5 }, GRACE_MS + 1000);
	// Live: kept, its line exists.
	await place(join(roots.uploads, LIVE), { "keep.png": 7 }, GRACE_MS + 1000);
	// Not a workspace id: none of this plugin's.
	await place(join(roots.uploads, "mine"), { "mine.png": 3 }, GRACE_MS + 1000);
	// A file named as a workspace id: not a folder.
	await writeFile(join(roots.uploads, PLAIN), Buffer.alloc(4));
	// A symbolic link named as a workspace id: never followed nor removed.
	await place(join(folder, TARGET), { "outside.bin": 9 }, GRACE_MS + 1000);
	await symlink(join(folder, TARGET), join(roots.uploads, GONE_SCRATCH));
	// Gone, but changed just now: within the grace period it waits for the next scan.
	await place(join(roots.uploads, FRESH), { "new.png": 2 });

	const found = await scanLeftovers(env, roots, live, BACKGROUND_CONTEXT, now);
	assert.deepEqual(found.folders, [
		{ kind: "uploads", id: GONE, files: 2, bytes: 30 },
		{ kind: "scratch", id: GONE_SCRATCH, files: 1, bytes: 5 },
	]);
	assert.equal(found.files, 3);
	assert.equal(found.bytes, 35);
	// The grace passed: the fresh one counts too.
	const later = await scanLeftovers(env, roots, live, BACKGROUND_CONTEXT, now + GRACE_MS + 1000);
	assert.equal(
		later.folders.some((entry) => entry.id === FRESH),
		true,
	);
});

it("removes the leftovers and keeps every other folder, link and file", async () => {
	await place(join(roots.uploads, GONE), { "a.png": 10, "b.png": 20 }, GRACE_MS + 1000);
	await place(join(roots.scratch, GONE_SCRATCH), { "note.txt": 5 }, GRACE_MS + 1000);
	await place(join(roots.uploads, LIVE), { "keep.png": 7 }, GRACE_MS + 1000);
	await place(join(roots.uploads, "mine"), { "mine.png": 3 }, GRACE_MS + 1000);
	await place(join(folder, TARGET), { "outside.bin": 9 }, GRACE_MS + 1000);
	await symlink(join(folder, TARGET), join(roots.uploads, FRESH));
	await writeFile(join(roots.uploads, PLAIN), Buffer.alloc(2));

	const cleaned = await cleanLeftovers(env, roots, live, BACKGROUND_CONTEXT, now);
	assert.deepEqual(cleaned.failed, []);
	assert.deepEqual(cleaned.folders, [
		{ kind: "uploads", id: GONE, files: 2, bytes: 30 },
		{ kind: "scratch", id: GONE_SCRATCH, files: 1, bytes: 5 },
	]);
	assert.equal(cleaned.files, 3);
	assert.equal(cleaned.bytes, 35);
	await assert.rejects(stat(join(roots.uploads, GONE)), { code: "ENOENT" });
	await assert.rejects(stat(join(roots.scratch, GONE_SCRATCH)), { code: "ENOENT" });
	// All that was not a leftover is still there, the link's target with it.
	assert.equal((await stat(join(roots.uploads, LIVE, "keep.png"))).size, 7);
	assert.equal((await stat(join(roots.uploads, "mine", "mine.png"))).size, 3);
	assert.equal((await stat(join(roots.uploads, PLAIN))).size, 2);
	assert.equal((await stat(join(folder, TARGET, "outside.bin"))).size, 9);
	assert.equal((await lstat(join(roots.uploads, FRESH))).isSymbolicLink(), true);
	// Nothing is left to clean now.
	assert.deepEqual((await scanLeftovers(env, roots, live, BACKGROUND_CONTEXT, now)).folders, []);
});

it("finds nothing where neither root was ever made", async () => {
	assert.deepEqual(await scanLeftovers(env, roots, live, BACKGROUND_CONTEXT, now), {
		folders: [],
		files: 0,
		bytes: 0,
	});
	assert.deepEqual(await cleanLeftovers(env, roots, live, BACKGROUND_CONTEXT, now), {
		folders: [],
		files: 0,
		bytes: 0,
		failed: [],
	});
});

it("reports a folder the machine won't remove, and keeps counting it as a leftover", async () => {
	await place(join(roots.uploads, GONE), { "a.png": 10 }, GRACE_MS + 1000);
	// No write on the root: the folder inside can't be taken away.
	await chmod(roots.uploads, 0o500);
	const cleaned = await cleanLeftovers(env, roots, live, BACKGROUND_CONTEXT, now);
	assert.equal(cleaned.folders.length, 0);
	assert.equal(cleaned.failed.length, 1);
	assert.equal(cleaned.failed[0]?.kind, "uploads");
	assert.equal(cleaned.failed[0]?.id, GONE);
	assert.notEqual(cleaned.failed[0]?.why, "");
	await chmod(roots.uploads, 0o700);
	const found = await scanLeftovers(env, roots, live, BACKGROUND_CONTEXT, now);
	assert.deepEqual(
		found.folders.map((entry) => entry.id),
		[GONE],
	);
});
