import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT, type PluginName, type SessionId } from "@earendil-works/pi-roam/v1";
import {
	type ConversationKey,
	conversationId,
	INPUT_ENTRY,
	type InputAuthor,
} from "@earendil-works/pi-roam/v1/harness";
import type { Cursor, EntryId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { Holding } from "@earendil-works/pi-roam/v1/worker/harness";
import { answeredReport, COORDINATOR_KIND, coordinatorAnswer, isCoordinatorChat } from "../coordinator-turn.ts";
import { payload, previous, question } from "../history.ts";
import { person } from "../personal.ts";
import { ANSWER_ONLY } from "../settings.ts";

const session = "test-session" as SessionId;
const thread = "thread" as SessionId;
const here = conversationId("1" as ConversationKey);
const otherChat = conversationId("30" as ConversationKey);
const author = { kind: "plugin", plugin: "badlogic.coordinator" as PluginName, name: "Build" } as const;
const row = {
	kind: COORDINATOR_KIND,
	depth: 1,
	ref: { session: { value: session }, state: { value: { kind: "live" } }, granted: new Set(["read"]) },
};
function holding(...rows: (typeof row)[]) {
	return {
		things: new Map([[COORDINATOR_KIND, rows]]),
	} as unknown as Pick<Holding, "things">;
}
function input(
	from: InputAuthor = author,
	cid = here,
	kind: string = "badlogic.coordinator.report",
	data: unknown = { thread, outcome: "answered" },
): EntryRecord {
	return {
		conversationId: cid,
		kind,
		data: kind === INPUT_ENTRY ? { author: from } : { harness: "drawn", author: from, drawn: data },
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

it("checks the immediate parent’s live, readable Coordinator and its recorded own session", () => {
	assert.equal(isCoordinatorChat(holding(row), session), true);
	assert.equal(isCoordinatorChat(holding(row), thread), false);
	assert.equal(isCoordinatorChat(undefined, session), false);
	assert.equal(isCoordinatorChat(holding(), session), false);
	assert.equal(isCoordinatorChat(holding({ ...row, depth: 2 }), session), false);
	assert.equal(
		isCoordinatorChat(holding({ ...row, ref: { ...row.ref, state: { value: { kind: "loading" } } } }), session),
		false,
	);
	assert.equal(isCoordinatorChat(holding({ ...row, ref: { ...row.ref, granted: new Set() } }), session), false);
});

it("recognizes only successful, trusted drawn reports in the current conversation", () => {
	const accepts = (entry: EntryRecord) => answeredReport(entry, here);
	assert.equal(accepts(input()), true);
	for (const outcome of ["failed", "stopped", "missed", null]) {
		assert.equal(accepts(input(author, here, undefined, { thread, outcome })), false);
	}
	assert.equal(accepts(input(author, here, undefined, { outcome: "answered" })), false);
	assert.equal(accepts(input(author, here, undefined, null)), false);
	assert.equal(accepts(input(author, otherChat)), false);
	assert.equal(accepts(input(author, here, INPUT_ENTRY)), false, "room-available notices use ordinary input entries");
	assert.equal(
		accepts({ ...input(), data: { author, drawn: { thread, outcome: "answered" } } } as EntryRecord),
		false,
	);
	assert.equal(accepts(input({ kind: "person", person: person as never, name: "Owner" })), false);
	const schedule = input(
		{ kind: "plugin", plugin: "peakyet.schedule" as PluginName, name: "Schedule" },
		here,
		INPUT_ENTRY,
	);
	assert.equal(accepts(schedule), false);
	assert.equal(question(schedule), "Raw report payload", "the existing Schedule path is separate");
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
	const eligible = () => answeredReport(report, here) && isCoordinatorChat(holding(row), session);
	const final = await coordinatorAnswer(api, first, last, eligible, BACKGROUND_CONTEXT);
	assert.deepEqual(final, { timestamp: 42, lines: ["The test passed.", "Follow up on the docs."] });
	const history = await previous(api, first, ANSWER_ONLY, BACKGROUND_CONTEXT);
	assert.equal(scans, 1, "never read earlier conversation history");
	assert.deepEqual(JSON.parse(payload(ANSWER_ONLY, history, { q: "", a: final!.lines })), {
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
		coordinatorAnswer(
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
	assert.equal(await run([reply(otherChat)]), undefined);
	assert.equal(await run([], reply(), { more: true }), undefined);
	assert.equal(await run([], reply(here, "length")), undefined);
	assert.equal(await run([], reply(otherChat)), undefined);
	const skipped = await coordinatorAnswer(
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
	const result = await coordinatorAnswer(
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
