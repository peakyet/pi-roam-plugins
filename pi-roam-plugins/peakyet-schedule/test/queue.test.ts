import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { DeliveryError, Queue, type Scope } from "../queue.ts";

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
	const insert = q.db.prepare(
		"INSERT INTO jobs (id, person, session, prompt, at, repeat, status, last, result) VALUES (?, ?, ?, ?, ?, ?, ?, 0, '')",
	);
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
it("opens databases with or without a legacy cross-session grant without changing it", (t) => {
	const dir = mkdtempSync(join(tmpdir(), "schedule-legacy-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	for (const enabled of [false, true]) {
		const file = join(dir, String(enabled));
		const original = new Queue(file);
		try {
			original.db.exec(
				"CREATE TABLE cross_session_access (singleton INTEGER PRIMARY KEY, person TEXT NOT NULL) STRICT",
			);
			if (enabled) original.db.prepare("INSERT INTO cross_session_access VALUES (1, ?)").run(scope.person);
			original.add(scope, draft, 0);
			original.grantAgentAccess(scope);
		} finally {
			original.db.close();
		}
		const reopened = new Queue(file);
		try {
			assert.equal(
				reopened.db.prepare("SELECT person FROM cross_session_access").get()?.person,
				enabled ? scope.person : undefined,
			);
			assert.equal(reopened.agentOwner(scope.session), scope.person);
			assert.equal(reopened.list(scope)[0]?.prompt, draft.prompt);
		} finally {
			reopened.db.close();
		}
	}
});

it("stores and edits thread targets without changing main-agent tasks", (t) => {
	const q = new Queue(":memory:");
	t.after(() => q.db.close());
	const [main] = q.add(scope, draft, 0);
	assert.ok(main);
	assert.equal("thread" in main, false);
	assert.throws(() => q.add(scope, { ...draft, thread: "   " }, 0), /subagent/);
	assert.throws(() => q.add(scope, { ...draft, thread: "main" }, 0), /main agent/);
	q.add(scope, { ...draft, at: 200, prompt: "Thread", thread: "reviewer" }, 0);
	const before = q.list(scope).find((task) => task.thread === "reviewer");
	assert.ok(before);
	q.edit(scope, before.id, before, { prompt: "Kept", at: 300, repeat: "once" }, 0);
	let edited = q.list(scope).find((task) => task.id === before.id);
	assert.ok(edited);
	assert.equal(edited.thread, "reviewer");
	assert.equal(edited.prompt, "Kept");
	assert.throws(() => q.edit(scope, before.id, before, { prompt: "Stale", at: 400, repeat: "once" }, 0));
	q.edit(scope, before.id, edited, { prompt: "Changed", at: 400, repeat: "once", thread: "builder" }, 0);
	edited = q.list(scope).find((task) => task.id === before.id);
	assert.ok(edited);
	assert.equal(edited.thread, "builder");
	q.edit(scope, before.id, edited, { prompt: "Main", at: 500, repeat: "once", thread: null }, 0);
	edited = q.list(scope).find((task) => task.id === before.id);
	assert.ok(edited);
	assert.equal("thread" in edited, false);
	const cards = q.board(scope.person);
	assert.equal("thread" in cards.find((card) => card.at === 500)!, false);
	q.add(scope, { ...draft, at: 600, prompt: "Board thread", thread: "reviewer" }, 0);
	assert.equal(q.board(scope.person).find((card) => card.at === 600)?.thread, "reviewer");
});
it("migrates old task tables and records thread delivery outcomes", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "schedule-old-"));
	const file = join(dir, "queue.sqlite");
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const old = new DatabaseSync(file);
	old.exec(
		"CREATE TABLE jobs(id TEXT PRIMARY KEY,person TEXT,session TEXT,prompt TEXT,at INTEGER,repeat TEXT,status TEXT,last INTEGER,result TEXT) STRICT",
	);
	old.prepare(
		"INSERT INTO jobs (id,person,session,prompt,at,repeat,status,last,result) VALUES ('old',?,?,?,?,?, 'active',0,'')",
	).run(scope.person, scope.session, "Legacy", 100, "once");
	old.close();
	const q = new Queue(file);
	t.after(() => q.db.close());
	const [legacy] = q.list(scope);
	assert.ok(legacy);
	assert.equal("thread" in legacy, false);
	await q.tick(150, async (job) => {
		assert.equal(job.thread, null);
	});
	assert.equal(q.list(scope).find((task) => task.id === "old")?.result, "Sent to Pi");
	q.add(scope, { ...draft, at: 200, prompt: "Thread prompt", thread: "reviewer" }, 0);
	await q.tick(250, async (job) => `Sent to thread “${job.thread}”`);
	const done = q.list(scope).find((task) => task.prompt === "Thread prompt");
	assert.ok(done);
	assert.equal(done.status, "done");
	assert.equal(done.thread, "reviewer");
	assert.equal(done.result, "Sent to thread “reviewer”");
	q.add(scope, { ...draft, at: 300, prompt: "Missing", thread: "ghost" }, 0);
	await q.tick(350, async (job) => {
		throw new DeliveryError(`Thread “${job.thread}” is not a subagent of this session.`);
	});
	const failed = q.list(scope).find((task) => task.prompt === "Missing");
	assert.ok(failed);
	assert.equal(failed.status, "failed");
	assert.equal(failed.thread, "ghost");
	assert.match(failed.result, /ghost/);
	q.add(scope, { ...draft, at: 400, repeat: "hourly", prompt: "Repeat", thread: "reviewer" }, 0);
	await q.tick(450, async (job) => `Sent to thread “${job.thread}”`);
	const repeated = q.list(scope).find((task) => task.prompt === "Repeat");
	assert.ok(repeated);
	assert.equal(repeated.status, "active");
	assert.equal(repeated.thread, "reviewer");
	assert.equal(repeated.at, 400 + 3600000);
});
