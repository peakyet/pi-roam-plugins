// The show tool and prompt section of the inline artifacts plugin on a session's worker (`testHarness`, a real worker
// on a faux model): a script calls show for a widget and a document the agents may read, show answers { shown },
// unknown ids and a thing of the wrong kind are refused naming the id, and the prompt section tells the model to use
// show instead of the built-in open.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import {
	builtInPlugin,
	ids,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { SHOW_TOOL } from "../own.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
// The built-in widget and document plugins' worker facets, so the agent's make tools are there too.
const PLUGINS = [ROOT, builtInPlugin("html-widgets"), builtInPlugin("markdown-documents")];

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: PLUGINS }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** Sends "Show them." and answers the agent's script `code` (its codemode tool call). */
async function script(code: string) {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	return h.ask("Show them.", context);
}

/** The JSON object a script's codemode result carries. */
function jsonOf(text: string): unknown {
	return JSON.parse(text.slice(text.indexOf("{")));
}

it("shows a widget and a document the agents may read, answering { shown }, and tells the model to use it", async () => {
	const code =
		`const { widget } = await tools.pi__html_widgets__widget__make({ name: "Beat", ` +
		`html: "<!doctype html><p>Beat</p>" }); ` +
		'const { document } = await tools.pi__markdown_documents__document__make({ name: "Notes", markdown: "# Notes" }); ' +
		`return await tools.${SHOW_TOOL}({ things: [{ thing: widget, kind: "widget" }, ` +
		'{ thing: document, kind: "document" }] });';
	assert.equal((await script(code)).status, "done");
	const result = h.results().at(-1);
	assert.ok(result !== undefined, "the script's result is in the model's transcript");
	assert.equal(result.isError, false, result.text);
	assert.deepEqual(jsonOf(result.text), { shown: 2 });
	const section = h.sections().get("inline-artifacts");
	assert.ok(section !== undefined, "the inline-artifacts section is in the prompt");
	assert.match(section, new RegExp(SHOW_TOOL), "the section names the show tool");
	assert.match(section, /pi__things__workspace__open/, "the section says not to use the built-in open");
});

it("refuses a thing of the wrong kind and an unknown id, naming the id", async () => {
	const made = await script(
		'const { document } = await tools.pi__markdown_documents__document__make({ name: "Notes", markdown: "x" }); ' +
			"return { document };",
	);
	assert.equal(made.status, "done");
	const { document } = jsonOf(h.results().at(-1)!.text) as { document: string };

	// A document id passed as a widget: the widget kind refuses it, naming the id.
	const wrongKind = await script(
		`return await tools.${SHOW_TOOL}({ things: [{ thing: ${JSON.stringify(document)}, kind: "widget" }] });`,
	);
	assert.equal(wrongKind.status, "done");
	const refusedWrong = h.results().at(-1)!;
	assert.equal(refusedWrong.isError, true, refusedWrong.text);
	assert.ok(refusedWrong.text.includes(document), `names the document's id: ${refusedWrong.text}`);

	// An id no thing has: refused, naming it.
	const missing = ids.thing("01900000-0000-7000-8000-000000000000", WidgetKind);
	const unknown = await script(
		`return await tools.${SHOW_TOOL}({ things: [{ thing: ${JSON.stringify(missing)}, kind: "widget" }] });`,
	);
	assert.equal(unknown.status, "done");
	const refusedUnknown = h.results().at(-1)!;
	assert.equal(refusedUnknown.isError, true, refusedUnknown.text);
	assert.ok(refusedUnknown.text.includes(missing), `names the missing id: ${refusedUnknown.text}`);
});
