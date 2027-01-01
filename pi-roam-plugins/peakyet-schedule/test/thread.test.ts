import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until, withTicks } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { schedulePlugin } from "../plugin.ts";
import { stage } from "./stage.ts";

type JobRow = { id: string; status: string; result: string; thread: string | null };

it("delivers due threads to the target subagent directly, restores an archived one, and fails a missing one without falling back", async (t) => {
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
	const principal = await owner(server, context);
	const store = await thingsStore(server.host, context);
	const workspace = await store.makeWorkspace(
		{
			kind: SessionWorkspace.name,
			workspace: store.pi,
			name: "Thread delivery",
			input: { model: null },
			by: { kind: "person", person: principal.person },
		},
		context,
	);
	const session = sessionOf(workspace);
	const code = `const listed = await tools.pi__subagents__tools__list({});
if (listed.tools) {
  await tools.pi__subagents__tools__spawn({ name: "reviewer", task: "First task." });
  await tools.schedule__add({ prompt: "Check the build", at: Date.now() + 2500, repeat: "once", thread: "reviewer" });
  return "scheduled";
}
return "first answer";`;
	const provider = await testModelProvider(
		server,
		{
			workspace,
			by: { kind: "person", person: principal.person, name: "Owner" },
			script: [callAnswer("codemode", { code }), "Thread handled."],
		},
		context,
	);
	const access = await server.host.root(async (root) => {
		const access = await root.get(SessionAccess, { session, callerKey: callerKey(principal) });
		return await until(access.answer, (value) => value !== undefined, root);
	}, context);
	assert.ok(access);
	const agentThing = access.agentThing;
	await server.host.root(async (root) => {
		const agent = await root.get(AgentKind.contract, { workspace: session, thing: agentThing });
		try {
			const configure = withTicks(agent, "configure");
			assert.ok(configure);
			await configure.setModel({ model: { provider, model: "faux-1", thinking: "off" } } as never, root);
		} finally {
			agent.release();
		}
	}, context);
	async function subagents(archived: boolean) {
		return server.host.root(async (root) => {
			const agent = await root.get(AgentKind.contract, { workspace: session, thing: agentThing });
			try {
				const list = await until(
					archived ? agent.archivedSubagents : agent.subagents,
					(value) => value !== undefined,
					root,
				);
				assert.ok(list);
				return list.rows;
			} finally {
				agent.release();
			}
		}, context);
	}
	async function setArchived(conversation: ConversationKey, archived: boolean) {
		await server.host.root(async (root) => {
			const agent = await root.get(AgentKind.contract, { workspace: session, thing: agentThing });
			try {
				const archive = withTicks(agent, "archive");
				assert.ok(archive);
				await archive.archiveAgent({ conversation, archived }, root);
			} finally {
				agent.release();
			}
		}, context);
	}
	function insertJob(id: string, prompt: string, at: number, thread: string) {
		using db = new DatabaseSync(join(server.dataDir, "peakyet-schedule.sqlite"));
		db.prepare(
			"INSERT INTO jobs (id, person, session, prompt, at, repeat, status, last, result, thread) VALUES (?, ?, ?, ?, ?, 'once', 'active', 0, '', ?)",
		).run(id, principal.person, session, prompt, at, thread);
	}
	async function waitJob(id: string): Promise<JobRow> {
		const deadline = Date.now() + 20000;
		for (;;) {
			using db = new DatabaseSync(join(server.dataDir, "peakyet-schedule.sqlite"));
			const row = db.prepare("SELECT id, status, result, thread FROM jobs WHERE id = ?").get(id) as
				| JobRow
				| undefined;
			if (row !== undefined && row.result !== "") return row;
			if (Date.now() > deadline) throw new Error(`Job ${id} did not settle: ${JSON.stringify(row)}`);
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
	}
	async function waitPluginAnswers(conversation: ConversationKey, count: number) {
		const deadline = Date.now() + 15000;
		for (;;) {
			const reply = await server.host.root(
				async (root) => (await root.get(SessionControl, { session })).answer({ conversation, entries: 30 }, root),
				context,
			);
			const scheduled = reply.answers.filter(
				(item) => item.author?.kind === "plugin" && item.author.plugin === schedulePlugin.name,
			);
			if (scheduled.length >= count) {
				assert.equal(
					scheduled.every((item) => item.text === "Thread handled."),
					true,
				);
				return;
			}
			if (Date.now() > deadline)
				throw new Error(`Thread ${conversation} had ${scheduled.length} plugin answers: ${JSON.stringify(reply)}`);
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
	}

	await server.host.root(
		async (root) =>
			(await root.get(SessionControl, { session })).send(
				{
					text: "Set up the thread schedule",
					author: { kind: "person", person: principal.person, name: "Owner" },
					requestId: "setup-thread",
					whenBusy: "followUp",
				},
				root,
			),
		context,
	);
	const firstDeadline = Date.now() + 20000;
	let first: JobRow | undefined;
	for (;;) {
		using db = new DatabaseSync(join(server.dataDir, "peakyet-schedule.sqlite"));
		first = db.prepare("SELECT id, status, result, thread FROM jobs WHERE prompt = ?").get("Check the build") as
			| JobRow
			| undefined;
		if (first !== undefined && first.result !== "") break;
		if (Date.now() > firstDeadline) throw new Error(`First task did not settle: ${JSON.stringify(first)}`);
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	assert.equal(first.status, "done");
	assert.equal(first.result, "Sent to thread “reviewer”");
	assert.equal(first.thread, "reviewer");
	const active = await subagents(false);
	const conversation = active.find((row) => row.name === "reviewer")?.conversation;
	assert.ok(conversation);
	await waitPluginAnswers(conversation, 1);

	await setArchived(conversation, true);
	assert.equal(
		(await subagents(true)).some((row) => row.name === "reviewer"),
		true,
	);
	assert.equal(
		(await subagents(false)).some((row) => row.name === "reviewer"),
		false,
	);
	insertJob("restore-job", "Check after archive", Date.now() + 2500, "reviewer");
	const restored = await waitJob("restore-job");
	assert.equal(restored.status, "done");
	assert.equal(restored.result, "Sent to thread “reviewer”");
	assert.equal(restored.thread, "reviewer");
	await waitPluginAnswers(conversation, 2);
	assert.equal(
		(await subagents(false)).some((row) => row.name === "reviewer"),
		true,
	);
	assert.equal(
		(await subagents(true)).some((row) => row.name === "reviewer"),
		false,
	);

	insertJob("ghost-job", "Ghost prompt", Date.now() + 100, "ghost");
	const missing = await waitJob("ghost-job");
	assert.equal(missing.status, "failed");
	assert.match(missing.result, /not a subagent/);
	assert.match(missing.result, /ghost/);
	assert.equal(missing.thread, "ghost");
	const main = await server.host.root(
		async (root) => (await root.get(SessionControl, { session })).answer({ entries: 50 }, root),
		context,
	);
	assert.equal(
		main.answers.some((item) => item.author?.kind === "plugin" && item.author.plugin === schedulePlugin.name),
		false,
	);
});
