import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationId, EntryId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { fitCurrent, payload, previous, question } from "../history.ts";
import { sourceLabel } from "../inference.ts";
import { person } from "../personal.ts";
import { ALL, defaults, target } from "../settings.ts";

const conversationId = 1 as ConversationId;
function input(text: string, who = person) {
	return {
		conversationId,
		kind: INPUT_ENTRY,
		data: { author: { kind: "person", person: who }, chat: { messages: 1 }, mentions: [{ blocks: 1 }] },
		model: [
			{
				role: "user",
				content: ["hidden sender", "chat digest", text, "expanded attachment"].map((text) => ({
					type: "text",
					text,
				})),
			},
		],
	} as unknown as EntryRecord;
}
function answer(text: string) {
	return {
		conversationId,
		kind: "pi.assistant",
		model: [
			{
				role: "assistant",
				stopReason: "stop",
				content: [
					{ type: "thinking", thinking: "private" },
					{ type: "text", text },
				],
			},
		],
	} as unknown as EntryRecord;
}
it("extracts personal questions, ignoring envelopes, chat and expanded files", () => {
	assert.equal(question(input("Add a grid.")), "Add a grid.");
	assert.equal(question(input("No", "someone-else")), undefined);
});
it("accepts Schedule by plugin ID for current and previous turns, not by display name", async () => {
	const job = (plugin: string) =>
		({
			...input("Check the build."),
			data: {
				chat: { messages: 1 },
				mentions: [{ blocks: 1 }],
				author: { kind: "plugin", plugin, name: "Schedule" },
			},
		}) as EntryRecord;
	const scheduled = job("peakyet.schedule");
	assert.equal(question(scheduled), "Check the build.");
	assert.equal(question(job("other.schedule")), undefined);
	const items = [answer("Build passed."), scheduled, answer("Started."), input("Start it.")];
	const api = { conversationId, entries: async () => ({ items }) };
	for (const limit of [2, ALL]) {
		assert.deepEqual(await previous(api, 10 as EntryId, limit, BACKGROUND_CONTEXT), [
			{ q: "Start it.", a: ["Started."] },
			{ q: "Check the build.", a: ["Build passed."] },
		]);
	}
});
it("loads chronological Q&A and stops at a different sender", async () => {
	const items = [
		answer("Added a grid."),
		input("Add a grid."),
		answer("Saved the drawing."),
		input("Save it."),
		answer("Other reply."),
		input("Other text.", "else"),
		answer("Older."),
		input("Older"),
	];
	const api = { conversationId, entries: async () => ({ items, next: undefined }) };
	assert.deepEqual(await previous(api, 100 as EntryId, 8, BACKGROUND_CONTEXT), [
		{ q: "Save it.", a: ["Saved the drawing."] },
		{ q: "Add a grid.", a: ["Added a grid."] },
	]);
	assert.equal((await previous(api, 100 as EntryId, 0, BACKGROUND_CONTEXT)).length, 0);
});
it("reuses identical prefixes when appending short turns, bounds history, and supports answer only", () => {
	const pair = { q: "Give me a map", a: ["Here is the map."] };
	const next = { q: "Show traffic", a: ["Added traffic."] };
	assert.ok(payload(2, [pair], next).startsWith(`${payload(2, [], pair)}\n`));
	assert.equal(payload(2, [pair, pair, pair], next).split("\n").length, 3);
	assert.equal(payload(0, [pair], next), JSON.stringify({ q: next.q, a: [[0, next.a[0]]] }));
	assert.equal(payload(-1, [pair], next), JSON.stringify({ a: [[0, next.a[0]]] }));
});
it("switches independently of chat and reports cache reads, not writes", () => {
	assert.equal(target(defaults.model, null)?.id, "deepseek-flash");
	assert.equal(target({ provider: "abc", id: "provider-model" }, null)?.id, "provider-model");
	assert.equal(target("local", null), undefined);
	const chat = { provider: "example", model: "chosen" } as ModelChoice;
	assert.deepEqual(target("conversation", chat), { provider: "example", id: "chosen" });
	assert.match(sourceLabel("Flash", { input: 100, cacheWrite: 100, cacheRead: 800 }), /80% cached/u);
});
it("whole mode reads past 256 entries, ignores compaction summaries and does not shorten old pairs", async () => {
	const long = "question ".repeat(140).trim();
	const list = [
		answer("Recent answer."),
		input("Latest question?"),
		{ conversationId, kind: "pi.compaction", head: 1 } as EntryRecord,
		...Array.from({ length: 270 }, () => ({ conversationId }) as EntryRecord),
		answer("Long response. ".repeat(240)),
		input(long),
	];
	let index = 0;
	const api = {
		conversationId,
		entries: async () => {
			const items = list.slice(index, index + 32);
			index += 32;
			return { items, ...(index < list.length ? { next: "more" as never } : {}) };
		},
	};
	const pairs = await previous(api, 400 as EntryId, ALL, BACKGROUND_CONTEXT);
	assert.equal(pairs.length, 2);
	assert.equal(pairs[0]?.q, long);
	assert.equal(pairs[0]?.a.length, 240);
	const prev = payload(ALL, pairs.slice(0, 1), pairs[1]!);
	assert.ok(payload(ALL, pairs, { q: "New", a: ["New reply"] }).startsWith(`${prev}\n`));
});
it("whole mode keeps newest complete pairs first when the input budget is tight", async () => {
	const items = [answer("Recent."), input("Recent?"), answer("Old.".repeat(100)), input("Old?")];
	const budget = { remaining: 65, trimmed: false };
	const pairs = await previous(
		{ conversationId, entries: async () => ({ items }) },
		5 as EntryId,
		ALL,
		BACKGROUND_CONTEXT,
		budget,
	);
	assert.deepEqual(pairs, [{ q: "Recent?", a: ["Recent."] }]);
	assert.equal(budget.trimmed, true);
});

it("fits very long current exchanges without splitting the reply indices", () => {
	const turn = { q: "短问题", a: ["OK.", "A little more.", "x".repeat(4400)] };
	const budget = fitCurrent(turn, 4096, "helper");
	assert.equal(budget.trimmed, true);
	assert.deepEqual(turn.a, ["OK.", "A little more."]);
	assert.ok(budget.remaining >= 0);
});

it("keeps table rows as context and makes the following prose ID explicit", () => {
	const pair = {
		q: "How do you store highlights?",
		a: ["Yes.", "| indices | Sentence positions |", "Only the sentence numbers are saved."],
	};
	assert.deepEqual(JSON.parse(payload(ALL, [], pair)).a, [
		[null, pair.a[0]],
		[null, pair.a[1]],
		[2, pair.a[2]],
	]);
});
