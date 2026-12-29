import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, TEST_MODEL_PROVIDER, testHarness, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { AgentSchedule, Manager, Schedule } from "../own.ts";
import { stage } from "./stage.ts";

it("lets the delegated agents manage the owner's tasks, locally or across sessions, only while delegated", async (t) => {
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
	assert.match((await script(list)).text, /must enable Agent access/);
	assert.equal((await ownerAccess(true)).enabled, true);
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
	assert.match((await script(list)).text, /must enable Agent access/);
	await server.host.root(
		async (ctx) => {
			const tasks = await (await ctx.get(Schedule, { session: h.session })).list({}, ctx);
			assert.equal(tasks[0]?.prompt, "Edited owner task");
			const untouched = await (await ctx.get(Schedule, { session: other.session })).list({}, ctx);
			assert.equal(untouched[0]?.prompt, "Other task");
		},
		context,
		{ principal },
	);
	const target = JSON.stringify(other.session);
	const crossList = `return await tools.schedule__list({ target: ${target} });`;
	const setCrossAccess = (enabled: boolean) =>
		server.host.root(async (ctx) => (await ctx.get(Manager, {})).setCrossSessionAccess({ enabled }, ctx), context, {
			principal,
		});
	assert.match((await script(crossList)).text, /enable Cross-session agent access/);
	assert.equal((await setCrossAccess(true)).enabled, true);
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
	assert.equal((await setCrossAccess(false)).enabled, false);
	assert.match((await script(crossList)).text, /enable Cross-session agent access/);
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
	const insert = db.prepare("INSERT INTO jobs VALUES (?, ?, ?, ?, ?, ?, ?, 0, '')");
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
