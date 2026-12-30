import assert from "node:assert/strict";
import { it } from "node:test";
import type { KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { archiveJobs } from "../archive-jobs.ts";

const installedKind = "example.installed.place" as KindName;
const removedKind = "example.removed.place" as KindName;
const registered = { [installedKind]: {} };
const parent = "registered-parent" as WorkspaceId;
const orphan = "unregistered-parent" as WorkspaceId;
const readOnly = "read-only-parent" as WorkspaceId;
const workspace = "eligible-session" as WorkspaceId;
const move = { removeWorkspace: () => {} };
const rows = [
	{ workspace, parent },
	{ workspace: "session-to-keep" as WorkspaceId, parent: orphan },
	{ workspace: "read-only-session" as WorkspaceId, parent: readOnly },
];
const parents = [parent, orphan, readOnly];
const ready = (kind: KindName, permission?: typeof move) =>
	({ kind: "ready", held: { data: { info: { kind } }, can: { move: permission } } }) as const;
const holds = [ready(installedKind, move), ready(removedKind, move), ready(installedKind)];

it("keeps and counts archived sessions under an unregistered parent even with Move access", () => {
	assert.deepEqual(archiveJobs(rows, parents, holds, registered), {
		jobs: [{ workspace, move }],
		blocked: 2,
	});
});

it("leaves all archived sessions alone if the installed kinds cannot be checked", () => {
	assert.deepEqual(archiveJobs(rows, parents, holds, undefined), { jobs: [], blocked: 3 });
});
