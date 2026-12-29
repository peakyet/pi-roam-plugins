import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import {
	type ConversationKey,
	conversationId,
	INPUT_ENTRY,
	type InputAuthor,
} from "@earendil-works/pi-roam/v1/harness";
import type { Cursor, EntryId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { Holding } from "@earendil-works/pi-roam/v1/worker/harness";
import { payload, previous, question } from "../history.ts";
import { person } from "../personal.ts";
import { PROJECT_HISTORY, projectAnswer, projectCompletion } from "../project-turn.ts";

const session = "test-session";
const project = "test-project";
const main = "1" as ConversationKey;
const thread = "30" as ConversationKey;
const here = conversationId(main);
const author = { kind: "subagent", conversation: thread, name: "Build", outcome: "answered" } as const;
const settings = { main, conversations: new Map([[thread, { name: "Build" }]]) };
const projectRow = {
	thing: project,
	kind: "benv.projects.project",
	workspace: session,
	depth: 0,
	ref: { state: { value: { kind: "live" } }, granted: new Set(["read"]) },
};
function holding(...rows: (typeof projectRow)[]) {
	return { things: new Map([["benv.projects.project", rows]]) } as unknown as Pick<Holding, "things">;
}
function input(from: InputAuthor = author, cid = here, kind: string = INPUT_ENTRY): EntryRecord {
	return {
		conversationId: cid,
		kind,
		data: { author: from },
		model: [
			{
				role: "user",
				content: [
					{ type: "text", text: "Sender" },
					{ type: "text", text: "Raw report payload" },
				],
			},
		],
	} as unknown as EntryRecord;
}
function reply(cid = here, stopReason = "stop"): EntryRecord {
	return {
		conversationId: cid,
		kind: "pi.assistant",
		model: [
			{
				role: "assistant",
				stopReason,
				timestamp: 42,
				content: [
					{ type: "thinking", thinking: "Hidden reasoning" },
					{ type: "text", text: "**The test passed.**\n\n> Verbatim thread quotation\n\nFollow up on the docs." },
				],
			},
		],
	} as unknown as EntryRecord;
}

it("automatically recognizes answered reports only in a verified project’s main chat", () => {
	const held = holding(projectRow);
	const accepts = (entry: EntryRecord, scope = session, projects = held) =>
		projectCompletion(entry, here, scope, settings, projects);
	assert.equal(accepts(input()), true);
	assert.equal(accepts(input(), "another-session", holding({ ...projectRow, workspace: "another-session" })), true);
	assert.equal(accepts(input(), "different-session"), false);
	assert.equal(accepts(input(), session, holding()), false);
	assert.equal(projectCompletion(input(), here, session, settings, undefined), false);
	assert.equal(accepts(input(), session, holding({ ...projectRow, depth: 1 })), false);
	assert.equal(accepts(input(), session, holding({ ...projectRow, kind: "pi.coding.project" })), false);
	const revoked = { ...projectRow, ref: { ...projectRow.ref, state: { value: { kind: "denied" } } } };
	assert.equal(accepts(input(), session, holding(projectRow, { ...revoked, thing: "0" })), false);
	assert.equal(
		accepts(input(), session, holding({ ...projectRow, ref: { ...projectRow.ref, granted: new Set() } })),
		false,
	);
	assert.equal(accepts(input({ ...author, outcome: "failed" })), false);
	assert.equal(accepts(input({ ...author, outcome: "stopped" })), false);
	assert.equal(accepts(input({ ...author, conversation: main })), false);
	assert.equal(accepts(input({ ...author, conversation: "31" as ConversationKey })), false);
	assert.equal(accepts(input(author, conversationId(thread))), false);
	assert.equal(
		projectCompletion(input(author, conversationId(thread)), conversationId(thread), session, settings, held),
		false,
	);
	assert.equal(accepts(input(author, here, "pi.user")), false);
	assert.equal(accepts(input({ kind: "conversation", conversation: thread, name: "Build" })), false);
	assert.equal(accepts(input({ kind: "agent", session: session as never, name: "Build" })), false);
	const schedule = input({ kind: "plugin", plugin: "peakyet.schedule" as never, name: "Build" });
	assert.equal(accepts(schedule), false);
	assert.equal(question(schedule), "Raw report payload", "the existing Schedule path is separate");
	assert.equal(accepts(input({ kind: "plugin", plugin: "benv.projects" as never, name: "Build" })), false);
	assert.equal(accepts(input({ kind: "person", person: person as never, name: "Owner" })), false);
});

it("prepares only the cleaned main answer, with no report, thread text, or prior Q&A on the wire", async () => {
	const report = input();
	const first = 250 as EntryId;
	const last = 265 as EntryId;
	let scans = 0;
	const api = {
		conversationId: here,
		entry: async (id: EntryId) => {
			assert.equal(id, last);
			return reply();
		},
		entries: async (query: object) => {
			assert.deepEqual(query, { minEntryId: 251, maxEntryId: 264, order: "ascending" });
			scans++;
			return { items: [{ ...reply(), kind: "pi.tool-result", model: undefined }] };
		},
	};
	const eligible = () => projectCompletion(report, here, session, settings, holding(projectRow));
	const final = await projectAnswer(api, first, last, eligible, BACKGROUND_CONTEXT);
	assert.deepEqual(final, { timestamp: 42, lines: ["The test passed.", "Follow up on the docs."] });
	const history = await previous(api, first, PROJECT_HISTORY, BACKGROUND_CONTEXT);
	assert.equal(scans, 1, "never read earlier conversation history");
	assert.deepEqual(JSON.parse(payload(PROJECT_HISTORY, history, { q: "", a: final!.lines })), {
		a: [
			[0, "The test passed."],
			[1, "Follow up on the docs."],
		],
	});
});

it("fails closed for coalesced or incomplete runs and nonfinal or out-of-chat replies", async () => {
	const first = 250 as EntryId;
	const last = 265 as EntryId;
	const run = (items: EntryRecord[], answer = reply(), next?: Cursor) =>
		projectAnswer(
			{ conversationId: here, entry: async () => answer, entries: async () => ({ items, next }) },
			first,
			last,
			() => true,
			BACKGROUND_CONTEXT,
		);
	assert.equal(await run([input({ kind: "person", person: person as never, name: "Owner" })]), undefined);
	assert.equal(await run([input()]), undefined, "a second report is also a mixed run");
	assert.equal(await run([input(author, here, "pi.user")]), undefined);
	assert.equal(await run([{ ...reply(), model: [...reply().model!, ...input().model!] }]), undefined);
	assert.equal(await run([{ ...reply(), kind: "pi.compaction" }]), undefined);
	assert.equal(await run([reply(conversationId(thread))]), undefined);
	assert.equal(await run([], reply(), { more: true }), undefined);
	assert.equal(await run([], reply(here, "length")), undefined);
	assert.equal(await run([], reply(conversationId(thread))), undefined);
	const skipped = await projectAnswer(
		{
			conversationId: here,
			entry: async () => assert.fail("should not read the reply"),
			entries: async () => assert.fail("should not scan the run"),
		},
		first,
		last,
		() => false,
		BACKGROUND_CONTEXT,
	);
	assert.equal(skipped, undefined);
});

it("skips the reply if access changes during the isolation scan", async () => {
	let allowed = true;
	const result = await projectAnswer(
		{
			conversationId: here,
			entry: async () => assert.fail("should not read the reply after access changed"),
			entries: async () => {
				allowed = false;
				return { items: [] };
			},
		},
		250 as EntryId,
		265 as EntryId,
		() => allowed,
		BACKGROUND_CONTEXT,
	);
	assert.equal(result, undefined);
});
