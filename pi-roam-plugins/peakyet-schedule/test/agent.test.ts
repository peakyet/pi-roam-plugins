import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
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
