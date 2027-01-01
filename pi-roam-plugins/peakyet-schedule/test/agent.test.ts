import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	sessionOf,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	builtInPlugin,
	owner,
	TEST_MODEL_PROVIDER,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { discoverWorkerSchedules, withWorkerSchedule } from "../authority.ts";
import { AgentSchedule, Manager, Schedule, type Task } from "../own.ts";
import { Queue } from "../queue.ts";
import { stage } from "./stage.ts";

it("authorizes by Pi’s current source and target access, not a stored Schedule grant", async (t) => {
	const { cwd, close } = stage();
	const server = await testServer({ plugins: [cwd, TEST_MODEL_PROVIDER] }, context).catch((error: unknown) => {
		close();
		throw error;
	});
	const harnesses: Awaited<ReturnType<typeof testHarness>>[] = [];
	t.after(async () => {
		try {
			await Promise.all(harnesses.map((h) => h.close(context)));
		} finally {
			try {
				await server.close(context);
			} finally {
				close();
			}
		}
	});
	const h = await testHarness(server, { plugins: [cwd] }, context);
	harnesses.push(h);
	const other = await testHarness(server, { plugins: [cwd] }, context);
	harnesses.push(other);
	const principal = await owner(server, context);
	const ownerAccess = (enabled: boolean) =>
		server.host.root(
			async (ctx) => (await ctx.get(Schedule, { session: h.session })).setAgentAccess({ enabled }, ctx),
			context,
			{ principal },
		);
	const at = Date.now() + 60 * 60 * 1000;
	const list = "return await tools.schedule__list({});";
	async function script(code: string) {
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("Done.")]),
		]);
		assert.equal((await h.ask("Manage this session's schedule.", context)).status, "done");
		const result = h.results().at(-1);
		assert.ok(result);
		return result;
	}
	assert.equal((await script(list)).isError, false);
	const store = await thingsStore(server.host, context);
	const guest = await store.createPerson({ name: "Guest", madeBy: { kind: "manual" } }, context);
	const by = { kind: "person", person: principal.person } as const;
	const guestParty = { kind: "person", person: guest } as const;
	const sourceShare = { workspace: h.session, party: guestParty };

	await assert.rejects(
		other.host.root(async (ctx) => (await ctx.get(AgentSchedule, { session: h.session })).list({}, ctx), context),
		/only this session's worker/,
	);
	await server.host.root(
		async (ctx) => {
			await (await ctx.get(Schedule, { session: h.session })).add({ prompt: "Owner task", at, repeat: "once" }, ctx);
			await (await ctx.get(Schedule, { session: other.session })).add(
				{ prompt: "Other task", at, repeat: "once" },
				ctx,
			);
		},
		context,
		{ principal },
	);
	const target = JSON.stringify(other.session);
	const crossList = `return await tools.schedule__list({ target: ${target} });`;
	const discover = "return await tools.schedule__sessions({});";
	const cross = await script(`
		const { sessions } = await tools.schedule__sessions({});
		const target = ${target};
		const { tasks: [before] } = await tools.schedule__list({ target });
		const { tasks } = await tools.schedule__edit({ target, before, draft: { prompt: "Edited across sessions", at: ${at}, repeat: "daily" } });
		return { found: sessions.includes(target), before: before.prompt, after: tasks[0].prompt };
	`);
	assert.equal(cross.isError, false, cross.text);
	assert.deepEqual(JSON.parse(cross.text.slice(cross.text.indexOf("{"))), {
		found: true,
		before: "Other task",
		after: "Edited across sessions",
	});

	// Even a real session created for another account is not the owner's source.
	const guestSession = sessionOf(
		await store.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				workspace: store.pi,
				name: "Guest session",
				input: { shared: false },
				by: guestParty,
			},
			context,
		),
	);
	const guestWorker = await server.client({ kind: "worker", session: guestSession }, context);
	await assert.rejects(
		guestWorker.root(
			async (ctx) => (await ctx.get(AgentSchedule, { session: guestSession })).list({ target: other.session }, ctx),
			context,
		),
		/machine owner’s unshared sessions/,
	);

	// A role inherited from Global and one for another session's agents are
	// both Pi sharing, even without a direct human share on the source.
	await store.setRole({ workspace: store.pi, party: guestParty, role: "viewer", source: by, by }, context);
	assert.match((await script(crossList)).text, /machine owner’s unshared sessions/);
	await store.unsetRole({ workspace: store.pi, party: guestParty }, context);
	const foreignWorker = { workspace: h.session, party: { kind: "agent", session: other.session } } as const;
	await store.setRole({ ...foreignWorker, role: "viewer", source: by, by }, context);
	assert.match((await script(crossList)).text, /machine owner’s unshared sessions/);
	await store.unsetRole(foreignWorker, context);

	// A role on the agent thing alone is enough to disqualify a source.
	const agentThing = await server.host.root(async (ctx) => {
		const access = await ctx.get(SessionAccess, { session: h.session, callerKey: callerKey(principal) });
		return (await until(access.answer, () => true, ctx))?.agentThing;
	}, context);
	assert.ok(agentThing);
	await store.setRole({ ...sourceShare, thing: agentThing, role: "participant", source: by, by }, context);
	assert.match((await script(crossList)).text, /machine owner’s unshared sessions/);
	await store.unsetRole({ ...sourceShare, thing: agentThing }, context);

	// A 0.7.x database may still hold the old globally enabled grant. It gives
	// a shared source no cross-session access even when it names this owner.
	using db = new DatabaseSync(join(server.dataDir, "peakyet-schedule.sqlite"));
	db.exec("CREATE TABLE cross_session_access (singleton INTEGER PRIMARY KEY, person TEXT NOT NULL) STRICT");
	db.prepare("INSERT INTO cross_session_access VALUES (1, ?)").run(principal.person);

	// A shared source cannot discover, read or write cross-session tasks. The
	// separate local grant remains usable only for tasks in this same session.
	await store.setRole({ ...sourceShare, role: "viewer", source: by, by }, context);
	assert.match((await script(discover)).text, /machine owner’s unshared sessions/);
	assert.match((await script(crossList)).text, /machine owner’s unshared sessions/);
	assert.match(
		(
			await script(
				`return await tools.schedule__add({ target: ${target}, at: ${at}, repeat: "once", prompt: "denied" });`,
			)
		).text,
		/machine owner’s unshared sessions/,
	);
	assert.match((await script(list)).text, /enable local Agent access/);
	assert.equal((await ownerAccess(true)).enabled, true);
	const result = await script(`
		const { tasks: [owner] } = await tools.schedule__list({});
		const { tasks: paused } = await tools.schedule__pause({ id: owner.id });
		await tools.schedule__edit({ before: paused[0], draft: { prompt: "Edited owner task", at: ${at}, repeat: "daily" } });
		const { tasks: resumed } = await tools.schedule__resume({ id: owner.id });
		const { tasks: added } = await tools.schedule__add({ prompt: "Agent task", at: ${at + 1000}, repeat: "once" });
		const { tasks: remaining } = await tools.schedule__delete({ id: added[1].id });
		return { paused: paused[0].status, resumed: resumed[0].status, prompts: remaining.map(task => task.prompt) };
	`);
	assert.equal(result.isError, false, result.text);
	assert.deepEqual(JSON.parse(result.text.slice(result.text.indexOf("{"))), {
		paused: "paused",
		resumed: "active",
		prompts: ["Edited owner task"],
	});
	assert.equal((await ownerAccess(false)).enabled, false);
	assert.match((await script(list)).text, /enable local Agent access/);
	await server.host.root(
		async (ctx) => {
			const tasks = await (await ctx.get(Schedule, { session: h.session })).list({}, ctx);
			assert.equal(tasks[0]?.prompt, "Edited owner task");
			const untouched = await (await ctx.get(Schedule, { session: other.session })).list({}, ctx);
			assert.equal(untouched[0]?.prompt, "Edited across sessions");
		},
		context,
		{ principal },
	);
	await store.unsetRole(sourceShare, context);
	assert.match((await script(crossList)).text, /Edited across sessions/);

	await store.setArchived({ parent: store.pi, workspace: other.session, archived: true }, context);
	assert.match((await script(crossList)).text, /cannot send to the target session/);
	assert.doesNotMatch((await script(discover)).text, new RegExp(other.session));

	// A stale grant naming another person cannot change whose records get read.
	db.prepare("UPDATE cross_session_access SET person=? WHERE singleton=1").run(guest);
	assert.equal((await script(list)).isError, false);
	assert.match((await script(list)).text, /Edited owner task/);
	await store.setOwner({ person: guest, owner: true }, context);
	assert.match((await script(discover)).text, /machine owner’s unshared sessions/);
	assert.equal(db.prepare("SELECT person FROM cross_session_access WHERE singleton=1").get()?.person, guest);
});

it("decides prepared worker ACLs only at queue use and after the whole discovery join", async (t) => {
	const { cwd, close } = stage();
	const server = await testServer({ plugins: [cwd, TEST_MODEL_PROVIDER] }, context).catch((error: unknown) => {
		close();
		throw error;
	});
	const queue = new Queue(":memory:");
	t.after(async () => {
		try {
			await server.close(context);
		} finally {
			queue.db.close();
			close();
		}
	});
	const { person } = await owner(server, context);
	const by = { kind: "person", person } as const;
	const store = await thingsStore(server.host, context);
	const make = async (name: string) =>
		sessionOf(
			await store.makeWorkspace(
				{
					kind: SessionWorkspace.name,
					workspace: store.pi,
					name,
					input: {},
					by,
				},
				context,
			),
		);
	const source = await make("Race source");
	const first = await make("Prepared target");
	const last = await make("Held target");
	const guest = await store.createPerson({ name: "Race guest", madeBy: { kind: "manual" } }, context);
	const share = { workspace: source, party: { kind: "person", person: guest } } as const;
	const grant = { person, session: source };
	const draft = { prompt: "Fixture only", repeat: "once", at: 100 } as const;
	const lookup = () => queue;
	const put = (q: Queue, scope: typeof grant) => q.add(scope, draft, 0);

	await t.test("a source share after target preparation blocks the write", async () => {
		const entered = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const writing = server.host.root(
			(root) =>
				withWorkerSchedule(source, first, root, lookup, put, async () => {
					entered.resolve();
					await resume.promise;
				}),
			context,
		);
		const denied = assert.rejects(writing, /machine owner’s unshared sessions/);
		try {
			await entered.promise;
			await store.setRole({ ...share, role: "viewer", source: by, by }, context);
		} finally {
			resume.resolve();
		}
		try {
			await denied;
			assert.deepEqual(queue.list({ person, session: first }), []);
		} finally {
			await store.unsetRole(share, context);
		}
	});

	await t.test("a source share while resolving a thread blocks the write", async () => {
		const entered = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const writing = server.host.root(
			(root) =>
				withWorkerSchedule(source, first, root, lookup, put, undefined, async () => {
					entered.resolve();
					await resume.promise;
				}),
			context,
		);
		const denied = assert.rejects(writing, /machine owner’s unshared sessions/);
		try {
			await entered.promise;
			await store.setRole({ ...share, role: "viewer", source: by, by }, context);
		} finally {
			resume.resolve();
		}
		try {
			await denied;
			assert.deepEqual(queue.list({ person, session: first }), []);
		} finally {
			await store.unsetRole(share, context);
		}
	});

	await t.test("discovery rechecks an already-prepared target after its other target resolves", async () => {
		put(queue, { person, session: first });
		put(queue, { person, session: last });
		const firstPrepared = Promise.withResolvers<void>();
		const lastPrepared = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const discovering = server.host.root(
			(root) =>
				discoverWorkerSchedules(source, root, lookup, async (_kind, { session }) => {
					if (session === first) firstPrepared.resolve();
					if (session === last) {
						lastPrepared.resolve();
						await resume.promise;
					}
				}),
			context,
		);
		try {
			try {
				await Promise.all([firstPrepared.promise, lastPrepared.promise]);
				await store.setArchived({ parent: store.pi, workspace: first, archived: true }, context);
			} finally {
				resume.resolve();
			}
			assert.deepEqual(await discovering, { sessions: [last] });
		} finally {
			await store.setArchived({ parent: store.pi, workspace: first, archived: false }, context);
		}
	});

	await t.test("discovery denies the whole result when its source becomes shared during the join", async () => {
		const entered = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const discovering = server.host.root(
			(root) =>
				discoverWorkerSchedules(source, root, lookup, async (_kind, { session }) => {
					if (session === last) {
						entered.resolve();
						await resume.promise;
					}
				}),
			context,
		);
		const denied = assert.rejects(discovering, /machine owner’s unshared sessions/);
		try {
			try {
				await entered.promise;
				await store.setRole({ ...share, role: "viewer", source: by, by }, context);
			} finally {
				resume.resolve();
			}
			await denied;
		} finally {
			await store.unsetRole(share, context);
		}
	});

	async function cancelWrite(target: typeof source, phase: "target" | "local") {
		const entered = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const finished = Promise.withResolvers<void>();
		const cancel = new AbortController();
		const before = queue.list({ person, session: target });
		const writing = server.host.root(
			async (root) => {
				try {
					return await withWorkerSchedule(source, target, root, lookup, put, async (kind) => {
						assert.equal(kind, phase);
						entered.resolve();
						await resume.promise;
					});
				} finally {
					finished.resolve();
				}
			},
			withAbortSignal(cancel.signal, context),
		);
		const denied = assert.rejects(writing, { name: "AbortError" });
		await entered.promise;
		cancel.abort();
		resume.resolve();
		// Chord rejects the outer call on abort, even while its handler is still running.
		await Promise.all([denied, finished.promise]);
		assert.deepEqual(queue.list({ person, session: target }), before);
	}

	await t.test("cancellation alone prevents a prepared cross-session write", () => cancelWrite(first, "target"));

	await t.test("same-session fallback respects cancellation and grant revocation", async () => {
		await store.setRole({ ...share, role: "viewer", source: by, by }, context);
		queue.grantAgentAccess(grant);
		try {
			await cancelWrite(source, "local");
			const entered = Promise.withResolvers<void>();
			const resume = Promise.withResolvers<void>();
			const writing = server.host.root(
				(root) =>
					withWorkerSchedule(source, source, root, lookup, put, async (kind) => {
						assert.equal(kind, "local");
						entered.resolve();
						await resume.promise;
					}),
				context,
			);
			const denied = assert.rejects(writing, /enable local Agent access/);
			await entered.promise;
			queue.revokeAgentAccess(grant);
			resume.resolve();
			await denied;
			assert.deepEqual(queue.list(grant), []);
		} finally {
			await store.unsetRole(share, context);
		}
	});
});

it("only admitted owners clear their own completed history", async (t) => {
	const { cwd, close } = stage();
	const server = await testServer({ plugins: [cwd, TEST_MODEL_PROVIDER] }, context).catch((error: unknown) => {
		close();
		throw error;
	});
	const harnesses: Awaited<ReturnType<typeof testHarness>>[] = [];
	t.after(async () => {
		try {
			await Promise.all(harnesses.map((h) => h.close(context)));
		} finally {
			try {
				await server.close(context);
			} finally {
				close();
			}
		}
	});
	const h = await testHarness(server, { plugins: [cwd] }, context);
	harnesses.push(h);
	const principal = await owner(server, context);
	const at = Date.now() + 60 * 60 * 1000;
	const other = await (await thingsStore(server.host, context)).makeWorkspace(
		{
			kind: SessionWorkspace.name,
			workspace: (await thingsStore(server.host, context)).pi,
			name: "Another session",
			input: {},
			by: { kind: "person", person: principal.person },
		},
		context,
	);
	// Cleanup is only exposed to admitted Manager principals. Seed task history
	// directly in the test fixture; do not fire jobs or use a model for this.
	using db = new DatabaseSync(join(server.dataDir, "peakyet-schedule.sqlite"));
	const store = await thingsStore(server.host, context);
	const guest = await store.createPerson({ name: "Second owner", madeBy: { kind: "manual" } }, context);
	await store.setOwner({ person: guest, owner: true }, context);
	const second: PiRoamPrincipal = { kind: "person", person: guest, name: "Guest" };
	const insert = db.prepare(
		"INSERT INTO jobs (id, person, session, prompt, at, repeat, status, last, result) VALUES (?, ?, ?, ?, ?, ?, ?, 0, '')",
	);
	insert.run("done-1", principal.person, h.session, "Finished", at, "once", "done");
	insert.run("done-2", principal.person, other, "Finished elsewhere", at, "once", "done");
	insert.run("done-guest", guest, h.session, "Guest history", at, "once", "done");
	insert.run("keep", principal.person, h.session, "Keep fixture", at, "daily", "active");
	await assert.rejects(
		h.host.root((ctx) => ctx.get(Manager, {}), context),
		/owner.s only/,
	);
	const board = await server.host.root(async (ctx) => (await ctx.get(Manager, {})).clearCompleted({}, ctx), context, {
		principal,
	});
	assert.deepEqual(board.map((card) => card.prompt).sort(), ["Keep fixture"]);
	const guestBoard = await server.host.root(async (ctx) => (await ctx.get(Manager, {})).list({}, ctx), context, {
		principal: second,
	});
	assert.equal(guestBoard[0]?.id, "done-guest");
	await store.setOwner({ person: guest, owner: false }, context);
	await assert.rejects(
		server.host.root((ctx) => ctx.get(Manager, {}), context, { principal: second }),
		/owner.s only/,
	);
});

it("accepts thread targets in agent schedules, validates them, and edits them explicitly", async (t) => {
	const { cwd, close } = stage();
	const server = await testServer({ plugins: [cwd, TEST_MODEL_PROVIDER] }, context).catch((error: unknown) => {
		close();
		throw error;
	});
	t.after(async () => {
		try {
			await server.close(context);
		} finally {
			close();
		}
	});
	const h = await testHarness(
		server,
		{ plugins: [cwd, builtInPlugin("subagents")], settings: "agent thing" },
		context,
	);
	t.after(async () => {
		await h.close(context);
	});
	type Step = Parameters<typeof h.respond>[0][number];
	async function script(code: string, extra: readonly Step[] = []) {
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			...extra,
			fauxAssistantMessage([fauxText("Done.")]),
		]);
		assert.equal((await h.ask("Manage the thread schedule.", context)).status, "done");
		const result = h.results().at(-1);
		assert.ok(result);
		return result;
	}
	function output<T>(result: { text: string }): T {
		return JSON.parse(result.text.slice(result.text.indexOf("{"))) as T;
	}
	const spawned = output<{
		spawned: { text?: string };
		agents: { name: string; conversation: string }[];
	}>(
		await script(
			`const spawned = await tools.pi__subagents__tools__spawn({ name: "reviewer", task: "Say ready.", wait: true });
			 const listed = await tools.pi__subagents__tools__list({});
			 return { spawned, agents: listed.agents };`,
			[fauxAssistantMessage([fauxText("Ready.")])],
		),
	);
	assert.equal(spawned.spawned.text, "Ready.");
	assert.equal(spawned.agents.find((agent) => agent.name === "reviewer")?.conversation !== undefined, true);

	const added = output<{ added: Task; listed: Task[] }>(
		await script(
			`const { tasks } = await tools.schedule__add({ prompt: "Thread task", at: Date.now() + 3600000, repeat: "daily", thread: "reviewer" });
			 const added = tasks.find((task) => task.prompt === "Thread task");
			 const { tasks: listed } = await tools.schedule__list({});
			 return { added, listed };`,
		),
	);
	assert.equal(added.added.thread, "reviewer");
	assert.equal(added.listed.find((task) => task.id === added.added.id)?.thread, "reviewer");

	const edited = output<{ kept: Task; cleared: Task; retargeted: Task }>(
		await script(
			`const { tasks } = await tools.schedule__list({});
			 const before = tasks.find((task) => task.prompt === "Thread task");
			 const { tasks: keptTasks } = await tools.schedule__edit({ before, draft: { prompt: "Kept", at: before.at, repeat: before.repeat } });
			 const kept = keptTasks.find((task) => task.id === before.id);
			 const { tasks: clearedTasks } = await tools.schedule__edit({ before: kept, draft: { prompt: "Cleared", at: kept.at, repeat: kept.repeat, thread: null } });
			 const cleared = clearedTasks.find((task) => task.id === before.id);
			 const { tasks: retargetedTasks } = await tools.schedule__edit({ before: cleared, draft: { prompt: "Retargeted", at: cleared.at, repeat: cleared.repeat, thread: "reviewer" } });
			 const retargeted = retargetedTasks.find((task) => task.id === before.id);
			 return { kept, cleared, retargeted };`,
		),
	);
	assert.equal(edited.kept.thread, "reviewer");
	assert.equal(edited.cleared.thread, undefined);
	assert.equal(edited.retargeted.thread, "reviewer");

	assert.match(
		(
			await script(
				`return await tools.schedule__add({ prompt: "No thread", at: Date.now() + 3600000, repeat: "once", thread: "ghost" });`,
			)
		).text,
		/no subagent named/,
	);
	assert.match(
		(
			await script(
				`const { tasks } = await tools.schedule__list({});
				 const before = tasks.find((task) => task.id === ${JSON.stringify(edited.retargeted.id)});
				 return await tools.schedule__edit({ before, draft: { prompt: "Bad", at: before.at, repeat: before.repeat, thread: "ghost" } });`,
			)
		).text,
		/no subagent named/,
	);
	const remaining = output<{ tasks: Task[] }>(
		await script(`const { tasks } = await tools.schedule__list({}); return { tasks };`),
	);
	assert.equal(remaining.tasks.find((task) => task.id === edited.retargeted.id)?.prompt, "Retargeted");
	assert.equal(
		remaining.tasks.some((task) => task.prompt === "No thread" || task.prompt === "Bad"),
		false,
	);
});
