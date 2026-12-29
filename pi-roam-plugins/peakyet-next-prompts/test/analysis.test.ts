import assert from "node:assert/strict";
import { it } from "node:test";
import { assess, cleanText, decode, sentences } from "../analysis.ts";

it("sends bounded prose instead of code, quoted messages, and link destinations", () => {
	const text =
		"Fixed **the editor**. [Safari](https://example.org) still needs testing.\n> A quote\n```js\nconst foo = 123;\n```";
	assert.deepEqual(sentences(text), ["Fixed the editor.", "Safari still needs testing."]);
	assert.ok(sentences("Some text. ".repeat(5000)).length <= 80);
});
it("decodes one valid pair and only selects from original sentences", () => {
	const lines = ["Created a canvas.", "Click to draw.", "No stylus support yet."];
	const suggestions = ["Add stylus support", "Show me the canvas controls"];
	assert.deepEqual(decode(JSON.stringify({ highlights: [0, 2], suggestions }), lines), {
		highlights: [lines[0], lines[2]],
		suggestions,
	});
	assert.equal(decode("no json", lines), undefined);
});
const lines = ["Built the canvas.", "Drag to draw.", "Safari still needs testing."];
it("keeps the good field and good items despite bad indices, duplicates, or unsafe drafts", () => {
	assert.deepEqual(
		decode(
			JSON.stringify({
				highlights: [8, "fake", "2", 0, 0],
				suggestions: ["/quit", "Add SVG export", "Add SVG export", "Run `foo`"],
			}),
			lines,
		),
		{ highlights: [lines[2], lines[0]], suggestions: ["Add SVG export"] },
	);
	const result = assess('{"highlights":[2],"suggestions":["/bad"]}', lines, "stop");
	assert.equal(result.phase, "fallback");
	assert.deepEqual(result.highlights, [lines[2]]);
	assert.match(result.detail, /invalid drafts/u);
	const only = assess('{"highlights":[22],"suggestions":["Add SVG export"]}', lines, "stop");
	assert.equal(only.phase, "ready");
	assert.deepEqual(only.suggestions, ["Add SVG export"]);
	assert.deepEqual(only.highlights, []);
});
it("handles a length stop without fabricating the missing part of a draft", () => {
	const truncated = assess('{"highlights":[0,2],"suggestions":["Half a', lines, "length");
	assert.equal(truncated.phase, "fallback");
	assert.match(truncated.detail, /token limit/u);
	assert.deepEqual(truncated.highlights, [lines[0], lines[2]]);
	assert.deepEqual(truncated.suggestions, []);
	const complete = assess('{"highlights":[0],"suggestions":["Add SVG export"]}', lines, "length");
	assert.equal(complete.phase, "ready");
	assert.deepEqual(complete.suggestions, ["Add SVG export"]);
});
it("reports empty and invalid JSON differently from an intentionally closed task", () => {
	const empty = assess('{"highlights":[],"suggestions":[]}', lines, "stop");
	assert.equal(empty.phase, "ready");
	assert.match(empty.detail, /no follow-up/u);
	assert.match(empty.detail, /local highlighting/u);
	assert.match(assess("", lines, "stop").detail, /no visible output/u);
	assert.match(assess("not json", lines, "stop").detail, /invalid JSON/u);
	const bad = assess("sensitive text", lines, "error");
	assert.equal(bad.phase, "fallback");
	assert.doesNotMatch(bad.detail, /sensitive/u);
});

it("allows slightly longer natural language, but still rejects controls, commands and oversized items", () => {
	const text = "Show how to export the existing diagrams for a class using a phone and a tablet";
	const value = decode(
		JSON.stringify({ highlights: [0], suggestions: ["A".repeat(101), "Run `code`", "/quit", "Do\nthis", text] }),
		lines,
	);
	assert.deepEqual(value?.suggestions, [text]);
});

it("does not accept an unpaintable table row as a highlight", () => {
	const lines = [
		"| indices | Selected sentence positions, starting from zero |",
		"Only positions are stored.",
		"The table is local.",
	];
	assert.deepEqual(decode('{"highlights":[0,1],"suggestions":[]}', lines)?.highlights, [lines[1]]);
});

it("accepts different selection sizes without padding and caps only at five distinct highlights", () => {
	const texts = Array.from({ length: 18 }, (_, i) => `Important fact number ${i}.`);
	for (let count = 0; count <= 5; count++) {
		const ids = [8, 3, 12, 10, 1].slice(0, count);
		const result = decode(JSON.stringify({ highlights: ids, suggestions: [] }), texts);
		assert.deepEqual(
			result?.highlights,
			ids.map((i) => texts[i]),
		);
	}
	const extra = decode('{"highlights":[8,8,40,3,12,10,1,2],"suggestions":["Try one","Try two","Try three"]}', texts);
	assert.deepEqual(
		extra?.highlights,
		[8, 3, 12, 10, 1].map((i) => texts[i]),
	);
	assert.equal(extra?.suggestions?.length, 2);
	const cut = assess('{"highlights":[8,3,12,10,1],"suggestions":["unfinished', texts, "length");
	assert.deepEqual(cut.highlights, extra?.highlights);
	assert.equal(decode('{"highlights":[0,1],"suggestions":[]}', texts.slice(0, 2))?.highlights.length, 1);
});

it("preserves secret masking with and without email candidates, including overlapping matches", () => {
	assert.equal(cleanText("Bearer secret and sk-1234567890abcdef."), "[redacted] and [redacted].");
	assert.equal(
		cleanText("Send **Bearer abc@example.org** to [a@b.com](https://example.org)."),
		"Send [redacted] to [redacted].",
	);
	assert.equal(cleanText("io.project.module.".repeat(500)), "io.project.module.".repeat(500));
});

it("preserves sentence indices across mixed cleanup paths and repeated bounded and whole calls", () => {
	const text = "First.\n![hidden](photo.png) **Use [this link](file.txt).**\n> ignore\n请重试。\nLast.";
	for (const whole of [false, true, false]) {
		assert.deepEqual(sentences(text, whole), ["First.", "Use this link.", "请重试。", "Last."]);
		assert.deepEqual(sentences("No links. Next step.", whole), ["No links.", "Next step."]);
	}
});
