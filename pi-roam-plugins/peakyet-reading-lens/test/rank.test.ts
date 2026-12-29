import assert from "node:assert/strict";
import { it } from "node:test";
import { assess, labeled, sentences } from "peakyet-next-prompts/analysis";
import { type Block, choose, selected } from "../rank.ts";
import { savedQuotes } from "../saved-quotes.ts";

const blocks = (...texts: string[]) => texts.map((text) => ({ text }));
const marks = (prose: readonly Block[], quotes?: readonly string[]) =>
	selected(prose, quotes).map(({ block, start, end }) => prose[block].text.slice(start, end));
const bold = (text: string): Block => ({ text, emphasis: [{ start: 0, end: text.length }] });

it("marks the one self-contained fact on a five-sentence status reply, live or reopened", () => {
	const takeaway = "The helper model is configured separately from the chat model.";
	const prose = blocks(
		"I checked the current progress. The implementation is still in progress. Those are separate model settings.",
		`${takeaway} I will send an update when the checks finish.`,
	);
	const markdown = prose.map(({ text }) => text).join("\n\n");
	assert.equal(sentences(markdown).length, 5);
	const response = assess('{"highlights":[0,1,2,3],"suggestions":["/invalid"]}', sentences(markdown), "stop");
	assert.equal(response.phase, "fallback"); // Invalid drafts don't invalidate the model's highlight field.
	assert.equal(response.highlights.length, 4);
	assert.deepEqual(marks(prose, response.highlights), [takeaway]);
	for (const whole of [false, true]) {
		assert.deepEqual(marks(prose, savedQuotes(markdown, { whole, indices: [0, 1, 2, 3, 99] })), [takeaway]);
	}
	assert.deepEqual(marks(prose), []);
});

it("resolves saved IDs in their original bounded or whole-conversation mode", () => {
	const long = `Background ${"long ".repeat(130)}context.`;
	const takeaway = "No rollback.";
	const prose = blocks(long, takeaway, "The import applies to existing workspace files.");
	const markdown = prose.map(({ text }) => text).join("\n\n");
	const bounded = savedQuotes(markdown, { whole: false, indices: [0] });
	const whole = savedQuotes(markdown, { whole: true, indices: [1] });
	assert.deepEqual(bounded, [takeaway]);
	assert.deepEqual(whole, [takeaway]);
	assert.deepEqual(marks(prose, bounded), [takeaway]);
	assert.deepEqual(marks(prose, whole), [takeaway]);
});

it("limits every five-sentence answer to at most one highlight and respects model priority", () => {
	const facts = ["Exports are stored locally.", "The chart updates once per minute."];
	const prose = blocks(
		...facts,
		"The preference is in the second tab.",
		"It appears below the existing controls.",
		"The rest of the interface is unchanged.",
	);
	assert.deepEqual(marks(prose, [...facts].reverse()), [facts[1]]);
});

it("selects the result and a distinct caveat on a longer local reply, not the checklist", () => {
	const first = "Built whiteboard.html for offline use.";
	const warning = "Safari and Firefox were not available to test here.";
	const prose = blocks(
		`${first} It includes pen with stylus pressure, highlighter, eraser, line, rectangle, ellipse, arrow and text tools.`,
		`Chrome was used for testing on desktop and tablet. ${warning} The board opens blank. The controls are arranged across a single toolbar above the canvas.`,
	);
	assert.deepEqual(marks(prose), [first, warning]);
});

it("local position and a few bold words are not reasons to paint; a specific recommendation is", () => {
	const opener = "Yes. Of course, happy to help! This paragraph explains the basic process.";
	const decision = "I recommend using a separate workspace.";
	const lightlyBold = "A few words are emphasized in this ordinary sentence.";
	const prose = [
		...blocks(opener, "I checked it. I fixed it."),
		{ text: lightlyBold, emphasis: [{ start: 0, end: 11 }] },
		...blocks("These are separate model settings.", "More background is available in the workspace documentation."),
	];
	assert.deepEqual(marks(prose), []);
	assert.deepEqual(marks([...prose, { text: decision }]), [decision]);
});

it("leaves single sentences and vacuous short replies alone, but allows a concise standalone blocker", () => {
	for (const texts of [["All done!"], ["No rollback."], ["I created the file."], ["Yes.", "Done!"]]) {
		assert.deepEqual(marks(blocks(...texts)), []);
		assert.deepEqual(marks(blocks(...texts), texts), []);
	}
	const qualified = "Of course, you cannot roll back after migration.";
	const background =
		"The original and migrated folders can both be named freely before the setup starts. The target directory is selected in the first step and defaults to the workspace.";
	assert.deepEqual(marks(blocks(qualified, background)), [qualified]);
	const blocker = "No rollback.";
	const prose = blocks(blocker, "The migration applies to all existing workspace files.");
	assert.deepEqual(marks(prose), [blocker]);
	assert.deepEqual(marks(prose, [blocker]), [blocker]);
	const onlyLong =
		"Verified the entire conversion and attached detailed instructions for reviewing the results and repeating the process from a clean setup.";
	assert.deepEqual(marks(blocks(onlyLong), [onlyLong]), []);
});

it("supports Chinese short blockers and UTF-16 offsets through emoji and inline formatting", () => {
	const result = "✅ 已经修复了页面布局。";
	const warning = "无法回滚。";
	const prose = blocks(
		`${result} 现在可以在桌面和平板电脑上打开这个页面。${warning} 下面的图片是在测试时绘制的。`,
		"屏幕较窄时工具栏会出现在页面底部。图片也展示了页面在不同屏幕宽度下的外观。",
	);
	assert.deepEqual(marks(prose), [result, warning]);
	const button = "Use 🎨 the new   brush to open source_id.";
	const editor = blocks(
		`Built the new editor. ${button} The detail panel can be opened from either side and has room to hold multiple palettes.`,
	);
	assert.deepEqual(marks(editor, ["Use 🎨 the new **brush** to open `source_id`."]), [button]);
	assert.deepEqual(marks(editor, ["Use 🎨 the new brush to open source_id."]), [button]);
});

it("falls back for missing, partial, ambiguous, cross-paragraph and old table quotes", () => {
	const takeaway = "The original answer text is not duplicated in the highlight table.";
	const repeated = "The table is local.";
	const prose = [
		...blocks(
			"Yes. There are two different types of storage: temporary development files and permanent highlight storage.",
			"I checked, and some are still there.",
			repeated,
			repeated,
		),
		bold(takeaway),
		...blocks("Reading Lens uses the same sentence positions when the transcript is opened again."),
	];
	for (const quotes of [
		undefined,
		[],
		["| indices | Selected sentence positions, starting from zero |"],
		["temporary development files"],
		[repeated],
		[`${repeated} ${takeaway}`],
	]) {
		assert.deepEqual(marks(prose, quotes), [takeaway]);
	}
	assert.deepEqual(marks(prose, ["Yes.", "not found"]), []);
});

it("keeps literal inline-code names distinct even when the legacy keys collide", () => {
	const first = "Use host_name here.";
	const second = "Use hostname here.";
	const prose = blocks(first, second, "These configuration examples show how to declare a host for the application.");
	assert.deepEqual(marks(prose, [second]), [second]);
});

function sized(name: string, size: number) {
	return `${name} ${"x".repeat(size - name.length - 1)}.`;
}

it("checks the first mark against the relative cap, including the short-reply exception", () => {
	const atLimit = sized("Fixed", 30);
	assert.deepEqual(marks(blocks(atLimit, sized("A", 25), sized("B", 25), sized("C", 20)), [atLimit]), [atLimit]);
	const justOver = blocks(atLimit, sized("A", 25), sized("B", 25), sized("C", 19));
	assert.deepEqual(marks(justOver, [atLimit]), []);
	assert.deepEqual(choose(justOver), []);
	const short = sized("Fixed", 80);
	assert.deepEqual(marks(blocks(short, sized("A", 120)), [short]), [short]);
	assert.deepEqual(marks(blocks(short, sized("A", 119)), [short]), []);
	const tooWide = sized("Fixed", 81);
	assert.deepEqual(marks(blocks(tooWide, sized("A", 200)), [tooWide]), []);
});

it("skips an oversize sentence rather than clipping it or substituting a local mark", () => {
	const long = sized("Fixed", 261);
	const other = "Verified exports in Safari.";
	const prose = blocks(long, other, ...Array.from({ length: 12 }, (_, i) => sized(`Detail${i}`, 100)));
	assert.deepEqual(marks(prose), [other]);
	assert.deepEqual(marks(prose, [long]), []);
	assert.deepEqual(marks(prose, [long, other]), [other]);
	const allowed = sized("Fixed", 260);
	assert.deepEqual(marks(blocks(allowed, ...prose.slice(1).map(({ text }) => text)), [allowed]), [allowed]);
	const han = `已经修复${"卷".repeat(120)}。`;
	const hanOver = `已经修复${"卷".repeat(121)}。`;
	assert.deepEqual(marks([...prose, { text: han }], [han]), [han]);
	assert.deepEqual(marks([...prose, { text: hanOver }], [hanOver]), []);
});

it("checks cumulative relative and absolute coverage instead of filling the count allowance", () => {
	const first = sized("First", 30);
	const second = sized("Second", 30);
	const medium = blocks(first, second, ...Array.from({ length: 4 }, (_, i) => sized(`Detail${i}`, 15)));
	assert.deepEqual(marks(medium, [second, first]), [second]);
	const dense = ["Ocean", "Telemetry", "Storage", "Colors", "Latitude"].map((name) => sized(name, 72));
	const details = Array.from({ length: 20 }, (_, i) => sized(`Detail${i}`, 60));
	assert.deepEqual(marks(blocks(...dense, ...details), dense), dense);
	const over = [...dense.slice(0, 4), sized("Latitude", 73)];
	assert.deepEqual(marks(blocks(...over, ...details), over), over.slice(0, 4));
});

it("preserves up to five independent takeaways only on a long dense report", () => {
	const facts = [
		"Releases are now signed by the build server.",
		"Firefox rejects the optional permissions request.",
		"Restore the database before reverting the app.",
		"User exports use a separate storage bucket.",
		"The default chart refresh is once every minute.",
	];
	const detail = (size: number) => sized("Background", size);
	for (const [count, size, expected] of [
		[6, 100, 2],
		[11, 100, 2],
		[12, 100, 3],
		[23, 100, 3],
		[24, 25, 3],
		[24, 100, 5],
	]) {
		const prose = blocks(...facts, ...Array.from({ length: count - facts.length }, () => detail(size)));
		const priority = [...facts].reverse();
		assert.deepEqual(marks(prose, priority), facts.slice(facts.length - expected));
	}
	const long = blocks(...facts, ...Array.from({ length: 30 }, () => detail(100)));
	assert.deepEqual(marks(long, [facts[3]]), [facts[3]]);
	assert.deepEqual(marks(long.slice(facts.length)), []);
});

it("suppresses overlapping/near-copy proposals but preserves a separate caveat", () => {
	const first = "Built a searchable index for all archived conversations.";
	const copied = "Built the searchable index for all archived conversations.";
	const warning = "The index cannot include redacted conversations.";
	const prose = blocks(first, copied, warning, ...Array.from({ length: 15 }, () => sized("Background", 90)));
	assert.deepEqual(marks(prose, [first, copied, first, warning]), [first, warning]);
	assert.deepEqual(marks(prose), [first, warning]);
});

it("uses the last Whole record's original IDs for both shared model highlights and offline replay", (t) => {
	const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("Reading Lens must not rerun inference"));
	const takeaway = "The helper model is configured separately from the chat model.";
	const prose = blocks(
		`Background ${"detail ".repeat(100)}ends here.`,
		"The implementation is still in progress.",
		takeaway,
		"The next check covers the user interface.",
		"I will send an update when it finishes.",
	);
	const markdown = prose.map((b) => b.text).join("\n\n");
	const lines = sentences(markdown, true);
	// The long context-only line stays in the current record, regardless of prior Q&A framing.
	assert.equal(labeled(lines[0]!, 0)[0], null);
	assert.deepEqual(labeled(lines[2]!, 2), [2, takeaway]);
	const hit = assess('{"highlights":[2],"suggestions":[]}', lines, "stop");
	assert.equal(hit.phase, "ready");
	const indices = hit.highlights.map((q) => lines.indexOf(q));
	assert.deepEqual(indices, [2]);
	assert.deepEqual(marks(prose, hit.highlights), [takeaway]);
	assert.deepEqual(marks(prose, savedQuotes(markdown, { whole: true, indices })), [takeaway]);
	assert.equal(fetch.mock.callCount(), 0);
});
