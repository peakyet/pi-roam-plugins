import assert from "node:assert/strict";
import { it } from "node:test";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import {
	Composer,
	type ComposerButtonProps,
	composerPart,
	TranscriptDock,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { Choices } from "../web.tsx";

function Fixture(props: ComposerButtonProps) {
	return <Choices {...props} answer="I fixed the rendering bug today." />;
}
const example = defineFacet((_host, self) => {
	composerPart(self, { slot: "below", part: "peakyet.test.example", component: Fixture });
});
it("inserts into the real composer, focuses the draft and never submits it", async () => {
	const page = await componentPage({ as: "editor", facets: [{ name: "peakyet.test", facet: example }] });
	let sends = 0;
	page.render(
		<TranscriptDock>
			<Composer
				draft="chip-example"
				where={{ workspace: page.team }}
				send={async () => {
					sends++;
				}}
				slots={["below"]}
			/>
		</TranscriptDock>,
	);
	const text = "Add a regression test for this fix";
	const button = await page.screen.findByRole("button", { name: text });
	assert.equal(document.querySelectorAll("[data-next-prompts] button").length, 2);
	const row = document.querySelector("[data-next-prompts]");
	const panel = document.querySelector("[data-composer]");
	assert.ok(row && panel);
	assert.equal(row.nextElementSibling, panel);
	assert.ok(row.getBoundingClientRect().height > 0);
	assert.ok(
		row.getBoundingClientRect().bottom < panel.getBoundingClientRect().top,
		"suggestions sit above the prompt box",
	);
	assert.equal(document.querySelector("[data-composer-below]")?.getBoundingClientRect().height, 0);
	await page.user.click(button);
	await waitFor(() => assert.equal(document.querySelector("[contenteditable=true]")?.textContent?.trim(), text));
	assert.ok(document.activeElement?.matches("[contenteditable=true]"));
	assert.equal(document.querySelector("[data-next-prompts]"), null);
	assert.equal(sends, 0);
});

it("prefers the shared DeepSeek result and shows its source", async () => {
	const facet = defineFacet((_host, self) => {
		composerPart(self, {
			slot: "below",
			part: "peakyet.test.model",
			component: (props) => (
				<Choices
					{...props}
					answer="I fixed the rendering bug today."
					insight={{
						entry: 4,
						key: "a:42",
						conversation: "1" as ConversationKey,
						phase: "ready",
						source: "DeepSeek V4.1 Flash · ~$0.0038 · 4% cached",
						highlights: [],
						suggestions: ["Compare the frames before and after", "Check the Safari rendering path"],
					}}
				/>
			),
		});
	});
	const page = await componentPage({ as: "editor", facets: [{ name: "peakyet.test", facet }] });
	page.render(
		<TranscriptDock>
			<Composer
				draft="model-example"
				where={{ workspace: page.team }}
				send={async () => {
					throw new Error("no send");
				}}
				slots={["below"]}
			/>
		</TranscriptDock>,
	);
	const button = await page.screen.findByRole("button", { name: "Check the Safari rendering path" });
	assert.equal(button.title, "DeepSeek V4.1 Flash · ~$0.0038 · 4% cached");
	assert.equal(page.screen.queryByText("Add a regression test for this fix"), null);
});
it("labels a local draft with the actual helper failure instead of hiding it", async () => {
	const facet = defineFacet((_host, self) => {
		composerPart(self, {
			slot: "below",
			part: "peakyet.test.fallback",
			component: (props) => (
				<Choices
					{...props}
					answer="I fixed the rendering bug today."
					insight={{
						entry: 4,
						key: "a:42",
						conversation: "1" as ConversationKey,
						phase: "fallback",
						source: "token limit reached",
						highlights: ["I fixed the rendering bug today."],
						suggestions: [],
					}}
				/>
			),
		});
	});
	const page = await componentPage({ as: "editor", facets: [{ name: "peakyet.test", facet }] });
	page.render(
		<TranscriptDock>
			<Composer
				draft="fallback-example"
				where={{ workspace: page.team }}
				send={async () => {
					throw new Error("no send");
				}}
				slots={["below"]}
			/>
		</TranscriptDock>,
	);
	const button = await page.screen.findByRole("button", { name: "Add a regression test for this fix" });
	assert.equal(button.title, "Local suggestion · token limit reached");
});
