import assert from "node:assert/strict";
import { it } from "node:test";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import {
	Composer,
	type ComposerButtonProps,
	composerPart,
	TranscriptDock,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { Choices } from "../web.tsx";

function Fixture(props: ComposerButtonProps) {
	return <Choices {...props} answer="I fixed the rendering bug today." />;
}
const example = defineFacet((_host, self) => {
	composerPart(self, { slot: "below", part: "peakyet.test.example", component: Fixture });
});
it("right-click cancels the menu, focuses an editable draft and never submits it", async () => {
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
	let menu: Event | undefined;
	document.addEventListener(
		"contextmenu",
		(event) => {
			menu = event;
		},
		{ capture: true, once: true },
	);
	await page.user.click(button, "right");
	assert.equal(menu?.defaultPrevented, true);
	await waitFor(() => assert.equal(document.querySelector("[contenteditable=true]")?.textContent?.trim(), text));
	assert.ok(document.activeElement?.matches("[contenteditable=true]"));
	assert.equal(document.querySelector("[data-next-prompts]"), null);
	await page.user.keyboard(" before release");
	assert.equal(document.querySelector("[contenteditable=true]")?.textContent?.trim(), `${text} before release`);
	assert.equal(sends, 0);
});

it("keeps keyboard activation in edit mode rather than quick sending", async () => {
	const page = await componentPage({ as: "editor", facets: [{ name: "peakyet.test", facet: example }] });
	let sends = 0;
	page.render(
		<TranscriptDock>
			<Composer
				draft="keyboard-example"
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
	button.focus();
	await page.user.keyboard(" ");
	await waitFor(() => assert.equal(document.querySelector("[contenteditable=true]")?.textContent?.trim(), text));
	assert.ok(document.activeElement?.matches("[contenteditable=true]"));
	assert.equal(sends, 0);
});

it("left-click sends only once from the chip's own composer and leaves other drafts alone", async () => {
	const page = await componentPage({ as: "editor", facets: [{ name: "peakyet.test", facet: example }] });
	const sends: unknown[] = [];
	const otherSends: unknown[] = [];
	let finish!: () => void;
	const waiting = new Promise<void>((resolve) => {
		finish = resolve;
	});
	page.render(
		<>
			<TranscriptDock>
				<section aria-label="First conversation">
					<Composer
						draft="first-conversation"
						where={{ workspace: page.team, session: ids.session(page.team), conversation: ids.conversation("1") }}
						send={async (parts) => {
							otherSends.push(parts);
						}}
						slots={["below"]}
					/>
				</section>
			</TranscriptDock>
			<TranscriptDock>
				<section aria-label="Second conversation">
					<Composer
						draft="second-conversation"
						where={{ workspace: page.team, session: ids.session(page.team), conversation: ids.conversation("2") }}
						send={async (parts, how) => {
							sends.push({ parts, how });
							await waiting;
						}}
						slots={["below"]}
					/>
				</section>
			</TranscriptDock>
		</>,
	);
	try {
		const first = await page.screen.findByRole("region", { name: "First conversation" });
		const second = await page.screen.findByRole("region", { name: "Second conversation" });
		const editable = await waitFor(() => {
			const field = first.querySelector("[contenteditable=true]");
			assert.ok(field);
			return field;
		});
		await page.user.type(editable, "Keep this unrelated draft");
		assert.equal(fireEvent.contextMenu(editable, { button: 2 }), true);
		const text = "Add a regression test for this fix";
		const findChip = () => within(second).findByRole("button", { name: text });
		await page.user.click(await findChip());
		await waitFor(() => assert.deepEqual(sends, [{ parts: [text], how: { whenBusy: "steer", to: "agent" } }]));
		// The fixture intentionally keeps the old answer visible while its send is unresolved.
		await page.user.click(await findChip());
		assert.equal(sends.length, 1);
		assert.deepEqual(otherSends, []);
		assert.equal(editable.textContent?.trim(), "Keep this unrelated draft");
		assert.equal(second.querySelector("[contenteditable=true]")?.textContent?.trim(), "");
	} finally {
		finish();
	}
});

it("returns a refused quick send to the editable draft", async () => {
	const page = await componentPage({ as: "editor", facets: [{ name: "peakyet.test", facet: example }] });
	page.render(
		<TranscriptDock>
			<Composer
				draft="refused-example"
				where={{ workspace: page.team }}
				send={async () => {
					throw new Error("Fixture refuses suggestion");
				}}
				slots={["below"]}
			/>
		</TranscriptDock>,
	);
	const text = "Add a regression test for this fix";
	await page.user.click(await page.screen.findByRole("button", { name: text }));
	await page.screen.findByText("Fixture refuses suggestion");
	assert.equal(document.querySelector("[contenteditable=true]")?.textContent?.trim(), text);
	assert.equal(page.screen.queryByRole("button", { name: text }), null);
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
	assert.equal(button.title, "DeepSeek V4.1 Flash · ~$0.0038 · 4% cached\nClick to send · Right-click to edit");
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
	assert.equal(button.title, "Local suggestion · token limit reached\nClick to send · Right-click to edit");
});
