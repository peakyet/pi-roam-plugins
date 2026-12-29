import assert from "node:assert/strict";
import { it } from "node:test";

import { lastAnswer, prose, suggest, valid } from "../prompts.ts";

const words = "Built whiteboard.html, an offline whiteboard. Safari and Firefox were not available to test here.";
const latest = {
	model: [
		{
			role: "assistant",
			stopReason: "stop",
			content: [
				{ type: "thinking", thinking: "ignored" },
				{ type: "text", text: words },
			],
		},
	],
};
it("uses only the latest idle final text", () => {
	assert.equal(lastAnswer({ entries: [latest, { kind: "bookkeeping" }] }), words);
	for (const docs of [{ "pi.live": { run: {} } }, { "pi.live": { runFailure: {} } }, { "pi.inbox": { items: [{}] } }])
		assert.equal(lastAnswer({ entries: [latest], docs }), "");
	for (const after of [
		{ role: "user" },
		{ role: "toolResult" },
		{ role: "assistant", stopReason: "aborted" },
		{ role: "assistant", stopReason: "stop", content: [{ type: "toolCall" }] },
	])
		assert.equal(lastAnswer({ entries: [latest, { model: [after] }] }), "");
	assert.equal(lastAnswer(null), "");
});
it("notices a concrete testing gap and a UI task", () => {
	assert.deepEqual(suggest(words), [
		"Give me a test plan for Safari and Firefox",
		"Import images as a drawing background",
	]);
});
it("uses offered actions, in the language of the answer", () => {
	assert.deepEqual(
		suggest(
			"The first version is ready.\nNext steps:\n- Add image import for reference photos\n- Add a fill bucket for closed shapes",
		),
		["Add image import for reference photos", "Add a fill bucket for closed shapes"],
	);
	assert.deepEqual(suggest("已经完成第一版界面。\n我还可以添加快捷键。"), ["添加快捷键", "添加深色模式切换"]);
});
it("does not promote fenced code, quoted messages or control characters", () => {
	assert.equal(prose("> Next: Add an unsafe script\n```js\n- Run a command\n```\nOnly this."), "Only this.");
	for (const s of ["Hey\u202Ethere", "/compact", "One\nTwo", "x".repeat(77), "Run `foo`"])
		assert.equal(valid(s), false);
	assert.deepEqual(suggest("Done!"), []);
});

it("keeps literal brackets and strips URLs even without Markdown destinations", () => {
	const literal = "[".repeat(4000);
	assert.equal(prose(`${literal} https://example.org`), literal);
	assert.equal(prose("![pic](photo.png) [Read this](file.txt) https://example.org"), "Read this");
	assert.equal(prose("[unfinished](file"), "[unfinished](file");
});
