// The inline artifacts plugin on a real page: InlineArtifact draws the built-in widget and document views in place
// (zero clicks), shows an unavailable note for a deleted artifact, offers editing only as the document's permissions
// allow, follows a newer widget version and a document edit live, and the show tool's standalone card draws one
// InlineArtifact per thing its stored arguments name without opening a pane; it fits a phone width and works with the
// keyboard and accessible names.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, withTicks } from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useMessageText, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type ItemCall, type ToolCall, ToolCards } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { SHOW_TOOL } from "../own.ts";
import { InlineArtifact } from "../web.tsx";

const phone = { width: 390, height: 844, phone: true };

it("draws a widget and a document in place, with no click to expand", async () => {
	const page = await componentPage({ as: "editor" });
	const widget = await page.make(WidgetKind, {
		name: "Drum machine",
		input: { html: "<!doctype html><html><body><button id='play'>Play</button></body></html>" },
	});
	const doc = await page.make(DocumentKind, {
		name: "Notes",
		input: { markdown: "# Notes\n\nRead this in place." },
	});
	page.render(
		<>
			<InlineArtifact workspace={page.team} thing={widget} />
			<InlineArtifact workspace={page.team} thing={doc} />
		</>,
	);
	const widgetRegion = await page.screen.findByRole("region", { name: "Drum machine" });
	assert.equal(widgetRegion.getAttribute("data-inline-artifact"), "widget");
	await waitFor(() => assert.ok(widgetRegion.querySelector("[data-html-widgets-view]") !== null, "the widget view"));
	const frame = await waitFor(() => {
		const el = widgetRegion.querySelector("iframe[data-html-widgets-frame]");
		assert.ok(el !== null, "the widget's sandboxed frame is drawn");
		return el;
	});
	assert.equal(frame.getAttribute("sandbox"), "allow-scripts allow-modals");
	assert.ok(frame.getAttribute("src") !== null, "the frame has its one-time address");

	const documentRegion = await page.screen.findByRole("region", { name: "Notes" });
	assert.equal(documentRegion.getAttribute("data-inline-artifact"), "document");
	await waitFor(() => {
		assert.ok(documentRegion.querySelector("[data-markdown-documents-view]") !== null, "the document view is drawn");
		assert.match(documentRegion.textContent ?? "", /Read this in place\./, "the document text is readable in place");
	});
	await page.loaded();
});

it("shows a short unavailable note for a deleted artifact, keeping the rest readable", async () => {
	const page = await componentPage({ as: "editor" });
	const gone = await page.make(WidgetKind, {
		name: "Gone",
		input: { html: "<!doctype html><p>Bye</p>" },
	});
	await page.things.remove({ workspace: page.team, thing: gone });
	const doc = await page.make(DocumentKind, {
		name: "Notes",
		input: { markdown: "Still readable." },
	});
	page.render(
		<>
			<InlineArtifact workspace={page.team} thing={gone} />
			<p>Turn text stays.</p>
			<InlineArtifact workspace={page.team} thing={doc} />
		</>,
	);
	await page.screen.findByText("This artifact is no longer available.");
	await page.screen.findByText("Turn text stays.");
	await page.screen.findByText("Still readable.");
	await page.loaded();
});

it("follows a newer widget version and a document edit without reload", async () => {
	const page = await componentPage({ as: "editor" });
	const widget = await page.make(WidgetKind, {
		name: "Drum machine",
		input: { html: "<!doctype html><p>First version</p>" },
	});
	const doc = await page.make(DocumentKind, {
		name: "Notes",
		input: { markdown: "First text." },
	});
	page.render(
		<>
			<InlineArtifact workspace={page.team} thing={widget} />
			<InlineArtifact workspace={page.team} thing={doc} />
		</>,
	);
	const widgetRegion = await page.screen.findByRole("region", { name: "Drum machine" });
	await waitFor(() =>
		assert.equal(widgetRegion.querySelector("[data-html-widgets-view]")?.getAttribute("data-html-widgets-view"), "1"),
	);
	await page.screen.findByText("First text.");

	const widgetRef = await page.host.get(WidgetKind.contract, { workspace: page.team, thing: widget }, context);
	const documentRef = await page.host.get(DocumentKind.contract, { workspace: page.team, thing: doc }, context);
	try {
		await withTicks(widgetRef, "write")!.writeVersion({ html: "<!doctype html><p>Second version</p>" }, context);
		await withTicks(documentRef, "write")!.writeText({ markdown: "# New title\n\nSecond text." }, context);
	} finally {
		widgetRef.release();
		documentRef.release();
	}
	await waitFor(() =>
		assert.equal(widgetRegion.querySelector("[data-html-widgets-view]")?.getAttribute("data-html-widgets-view"), "2"),
	);
	await page.screen.findByText("Second text.");
	assert.ok(page.screen.queryByText("First text.") === null, "the old document text is gone");
	await page.loaded();
});

it("offers editing only while the reader may write the document", async () => {
	const page = await componentPage({ as: "editor" });
	const doc = await page.make(DocumentKind, {
		name: "Notes",
		input: { markdown: "Shared notes." },
	});
	page.render(<InlineArtifact workspace={page.team} thing={doc} />);
	await page.screen.findByText("Shared notes.");
	const region = await page.screen.findByRole("region", { name: "Notes" });
	await waitFor(() =>
		assert.ok(region.querySelector("[data-markdown-documents-edit]") !== null, "an editor may edit"),
	);
	await page.setRole("viewer");
	await waitFor(() =>
		assert.ok(region.querySelector("[data-markdown-documents-edit]") === null, "a viewer is not offered editing"),
	);
	await page.screen.findByText("Shared notes.");
	await page.loaded();
});

it("registers the show tool's standalone card, drawing the artifacts its stored arguments name", async () => {
	const page = await componentPage({ as: "editor" });
	const widget = await page.make(WidgetKind, {
		name: "Drum machine",
		input: { html: "<!doctype html><p>Beat</p>" },
	});
	const doc = await page.make(DocumentKind, {
		name: "Notes",
		input: { markdown: "Read here." },
	});
	const call: ItemCall = {
		name: SHOW_TOOL,
		args: {
			kind: "object",
			value: {
				things: [
					{ thing: widget, kind: "widget" },
					{ thing: doc, kind: "document" },
				],
			},
		},
		status: "done",
		session: page.team as unknown as SessionId,
	};
	const toolCall: ToolCall = { ...call, toolCall: "t1", output: "", images: [], diagnostics: [] };
	page.render(<CardProbe call={call} toolCall={toolCall} />);
	const widgetRegion = await page.screen.findByRole("region", { name: "Drum machine" });
	assert.equal(widgetRegion.getAttribute("data-inline-artifact"), "widget");
	await page.screen.findByRole("region", { name: "Notes" });
	await page.screen.findByText("Read here.");
	const probe = document.querySelector("[data-probe]");
	assert.ok(probe !== null, "the card is registered");
	assert.equal(probe.getAttribute("data-standalone"), "true");
	assert.equal(probe.getAttribute("data-has-result"), "false");
	assert.equal(probe.getAttribute("data-label"), "Shown");
	assert.equal(probe.getAttribute("data-extra"), "2 in the conversation");
	assert.equal(probe.getAttribute("data-running"), "Showing");
	// No pane opens by itself: the page did not navigate.
	assert.deepEqual(page.moves, []);
	await page.loaded();
});

it("announces the artifacts, works with the keyboard and fits a phone width", async () => {
	const page = await componentPage({ as: "editor", viewport: phone });
	const widget = await page.make(WidgetKind, {
		name: "Beat",
		input: { html: "<!doctype html><button>Play</button>" },
	});
	const doc = await page.make(DocumentKind, {
		name: "Notes",
		input: { markdown: "# Notes\n\nRead me." },
	});
	page.render(
		<>
			<InlineArtifact workspace={page.team} thing={widget} />
			<InlineArtifact workspace={page.team} thing={doc} />
		</>,
	);
	const widgetRegion = await page.screen.findByRole("region", { name: "Beat" });
	const documentRegion = await page.screen.findByRole("region", { name: "Notes" });
	await page.screen.findByText("Read me.");
	for (const region of [widgetRegion, documentRegion]) {
		const rect = region.getBoundingClientRect();
		assert.ok(rect.width > 0 && rect.width <= window.innerWidth + 0.5, `fits the phone width: ${rect.width}`);
	}
	assert.ok(widgetRegion.getBoundingClientRect().height > 0, "the widget area has a definite height");
	const frame = await waitFor(() => {
		const el = widgetRegion.querySelector("iframe[data-html-widgets-frame]");
		assert.ok(el !== null, "the widget frame is drawn");
		return el;
	});
	assert.equal(frame.getAttribute("title"), "The widget");
	const edit = await waitFor(() => {
		const el = documentRegion.querySelector("[data-markdown-documents-edit]");
		assert.ok(el instanceof HTMLElement, "Edit is offered to a writer");
		return el;
	});
	edit.focus();
	assert.equal(document.activeElement, edit, "Edit is reachable with the keyboard");
	await page.user.keyboard("{Enter}");
	await waitFor(() =>
		assert.ok(documentRegion.querySelector("[data-markdown-documents-editing]") !== null, "Edit opened"),
	);
	await page.loaded();
});

/** Draws the registered show tool card's item for `call`, and its words on a probe element. */
function CardProbe({ call, toolCall }: { readonly call: ItemCall; readonly toolCall: ToolCall }) {
	const text = useMessageText();
	const cards = useRegistry(ToolCards);
	const card = cards?.get(SHOW_TOOL)?.value.card;
	if (card === undefined) return <p data-no-card="">No card</p>;
	const Item = card.item;
	const label = card.describe?.(call);
	const running = card.running?.(call);
	return (
		<>
			<span
				data-probe=""
				data-standalone={String(card.standalone)}
				data-has-result={String(card.hasResult?.(toolCall))}
				data-label={label === undefined ? "" : text(label.verb)}
				data-extra={label?.extra === undefined ? "" : text(label.extra)}
				data-running={running === undefined ? "" : text(running.verb)}
			/>
			{Item === undefined ? null : <Item call={call} />}
		</>
	);
}
