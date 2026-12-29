import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { Queue, type Scope } from "../queue.ts";

const scope = { session: "s", person: "p" } as Scope;
const draft = { prompt: "Hello", at: 100, repeat: "once" } as const;
it("survives restart and claims once, even with concurrent ticks", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "schedule-"));
	const file = join(dir, "queue.sqlite");
	let q = new Queue(file);
	t.after(() => {
		q.db.close();
		rmSync(dir, { recursive: true });
	});
	q.add(scope, draft, 0);
	q.grantAgentAccess(scope);
	q.db.close();
	q = new Queue(file);
	assert.equal(q.agentOwner(scope.session), scope.person);
	let sent = 0;
	const send = async () => {
		sent++;
	};
	await q.tick(99, send);
	assert.equal(sent, 0);
	await Promise.all([q.tick(100, send), q.tick(100, send)]);
	await q.tick(101, send);
	assert.equal(sent, 1);
	assert.equal(q.list(scope)[0]?.status, "done");
});
it("coalesces missed intervals and keeps the original phase", async (t) => {
	const q = new Queue(":memory:");
	t.after(() => q.db.close());
	q.add(scope, { ...draft, repeat: "hourly" }, 0);
	await q.tick(3600000 * 12 + 300, async () => {});
	assert.equal(q.list(scope)[0]?.at, 3600000 * 13 + 100);
});
it("isolates owners, pauses, resumes and stops on failure", async (t) => {
	const q = new Queue(":memory:");
	t.after(() => q.db.close());
	const id = q.add(scope, draft, 0)[0]?.id;
	assert.ok(id);
	assert.throws(() => q.change({ ...scope, person: "other" } as Scope, id, "delete", 10));
	q.change(scope, id, "pause", 20);
	await q.tick(200, async () => {});
	assert.equal(q.list(scope)[0]?.status, "paused");
	q.change(scope, id, "resume", 300);
	await q.tick(301, async () => {
		throw Error("denied");
	});
	assert.equal(q.list(scope)[0]?.status, "failed");
	assert.equal(q.change(scope, id, "delete", 400).length, 0);
});
it("manager lists only the owner across sessions, rejects stale edits and preserves pauses", (t) => {
	const q = new Queue(":memory:");
	t.after(() => q.db.close());
	const other = { ...scope, person: "someone" } as Scope;
	q.add(scope, draft, 0);
	q.add({ ...scope, session: "elsewhere" } as Scope, draft, 0);
	q.add(other, draft, 0);
	assert.equal(q.board(scope.person).length, 2);
	assert.equal(q.board(other.person).length, 1);
	const [first] = q.list(scope);
	assert.ok(first);
	q.change(scope, first.id, "pause", 10);
	assert.throws(() => q.edit(scope, first.id, first, draft, 11));
	const [paused] = q.list(scope);
	assert.ok(paused);
	assert.throws(() => q.edit(other, paused.id, paused, draft, 12));
	q.edit(scope, paused.id, paused, { prompt: "Later", at: 500, repeat: "daily" }, 12);
	assert.deepEqual(
		q.list(scope)[0],
		Object.assign(Object.create(null), { ...paused, prompt: "Later", at: 500, repeat: "daily" }),
	);
});
it("clears only completed entries of the calling owner across sessions", async (t) => {
	const q = new Queue(":memory:");
	t.after(() => q.db.close());
	const otherSession = { ...scope, session: "elsewhere" } as Scope;
	const otherOwner = { ...scope, person: "someone" } as Scope;
	const insert = q.db.prepare("INSERT INTO jobs VALUES (?, ?, ?, ?, ?, ?, ?, 0, '')");
	const seed = (id: string, who: Scope, status: string, repeat = "once") =>
		insert.run(id, who.person, who.session, id, draft.at, repeat, status);
	seed("done-a", scope, "done");
	seed("done-b", otherSession, "done");
	seed("another-owners-done", otherOwner, "done");
	seed("active", scope, "active");
	seed("paused", scope, "paused");
	seed("failed", scope, "failed");
	seed("repeat", otherSession, "active", "daily");
	seed("sending", otherSession, "sending");
	const ids = () => q.clearCompleted(scope.person).map(({ id }) => id);
	assert.deepEqual(ids(), ["active", "failed", "paused", "repeat", "sending"]);
	assert.deepEqual(ids(), ["active", "failed", "paused", "repeat", "sending"]);
	assert.deepEqual(
		q.list(otherOwner).map(({ id }) => id),
		["another-owners-done"],
	);
});
