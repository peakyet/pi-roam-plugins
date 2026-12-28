import assert from "node:assert/strict";
import { it } from "node:test";
import { choose, selected } from "../rank.ts";

function marked(...texts: string[]) {
	return choose(texts.map((text) => ({ text }))).map(({ block, start, end }) => texts[block]?.slice(start, end));
}
it("selects the result and the exception, not the long checklist", () => {
	const first = "Built whiteboard.html, a single-file offline whiteboard you can open by double-clicking it.";
	const warning = "Safari and Firefox were not available to test here.";
	assert.deepEqual(
		marked(
			`${first} It includes pen with stylus pressure, highlighter, eraser, line, rectangle, ellipse, arrow and text tools; custom colors, sizes and filled shapes.`,
			`Verified in Chrome 159 on desktop, tablet, phone portrait and landscape (243 checks), covering mouse and touch. ${warning} The board opens blank.`,
		),
		[first, warning],
	);
});
it("skips a greeting and picks a recommendation", () => {
	assert.deepEqual(
		marked("Of course, happy to help! I recommend using a separate workspace. These are the details."),
		["I recommend using a separate workspace."],
	);
});
it("avoids painting an entire short reply", () => {
	assert.deepEqual(marked("All done!"), []);
	assert.deepEqual(marked("I created the file."), []);
});
it("supports Chinese text and Unicode offsets", () => {
	assert.deepEqual(
		marked(
			"✅ 已经修复了页面布局。现在可以在桌面和平板电脑上打开这个页面。注意：还不能离线使用。下面的图片是在测试时绘制的。",
		),
		["✅ 已经修复了页面布局。", "注意：还不能离线使用。"],
	);
});

it("maps AI choices over inline formatting and Unicode; falls back locally when the model returns no quotes", () => {
	const text = "Built the new editor. Try 🎨 the new   brush.";
	const blocks = [{ text }];
	const range = selected(blocks, ["Try 🎨 the new brush."])[0];
	assert.ok(range);
	assert.equal(text.slice(range.start, range.end), "Try 🎨 the new   brush.");
	assert.deepEqual(selected(blocks, []), choose(blocks));
	assert.equal(selected(blocks, []).length, 1);
	assert.deepEqual(selected(blocks, ["unmatched"]), choose(blocks));
});
