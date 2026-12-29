import assert from "node:assert/strict";
import { it } from "node:test";
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AnswerFoot } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";

const example =
	"Built **the editor** for [offline use](https://example.org) with `source_id`. The palette can be opened from the toolbar or kept in a side panel, and all commands have keyboard shortcuts.";

function Example() {
	const [open, setOpen] = useState(true);
	return (
		<>
			<button type="button" onClick={() => setOpen(false)}>
				Close
			</button>
			{open && (
				<article data-transcript-answer="final">
					<div data-transcript-markdown="">
						<Markdown text={`${example}\n\n\`\`\`\nWarning: Not available.\n\`\`\``} />
					</div>
					<AnswerFoot
						answer={{ key: "one", markdown: example }}
						arrived={false}
						time={null}
						timeNode={null}
						quote={null}
						quoteButton={null}
						copy={null}
						BuiltIn={() => <span>Original footer</span>}
					/>
				</article>
			)}
		</>
	);
}
it("paints across Markdown nodes, preserves the footer, and unregisters on unmount", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<Example />);
	await page.screen.findByText("Original footer");
	const name = "peakyet-reading-lens";
	await waitFor(() => assert.equal(CSS.highlights.get(name)?.size, 1));
	assert.equal(words()[0], "Built the editor for offline use with source_id.");
	assert.equal(page.screen.getByRole("link", { name: "offline use" }).getAttribute("href"), "https://example.org");
	const el = page.screen.getByText("the editor");
	assert.notEqual(getComputedStyle(el, `::highlight(${name})`).backgroundColor, "rgba(0, 0, 0, 0)");
	await page.user.click(page.screen.getByText("Close"));
	await waitFor(() => assert.equal(CSS.highlights.has(name), false));
});

const first = "Built a canvas for offline use.";
const second = "Fixed the export dialog.";
function Row({ id, lead }: { id: string; lead: string }) {
	const text = `${lead} The toolbar is available above the canvas and can be navigated with keyboard shortcuts.`;
	return (
		<div data-row-key={id}>
			<article data-transcript-answer="final">
				<div data-transcript-markdown="">
					<p>{text}</p>
				</div>
				<AnswerFoot
					answer={{ key: id, markdown: text }}
					arrived={false}
					time={null}
					timeNode={null}
					quote={null}
					quoteButton={null}
					copy={null}
					BuiltIn={() => <span>Footer {id}</span>}
				/>
			</article>
		</div>
	);
}
function words() {
	return Array.from(CSS.highlights.get("peakyet-reading-lens") ?? [], (r) => {
		const copy = new Range();
		copy.setStart(r.startContainer, r.startOffset);
		copy.setEnd(r.endContainer, r.endOffset);
		return copy.toString();
	}).sort();
}
it("keeps both highlights after a new reply, row moves and Markdown replacement", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(
		<div>
			<Row id="one" lead={first} />
		</div>,
	);
	await waitFor(() => assert.deepEqual(words(), [first]));
	page.render(
		<div>
			<Row id="one" lead={first} />
			<Row id="two" lead={second} />
		</div>,
	);
	await waitFor(() => assert.deepEqual(words(), [first, second]));
	const row = document.querySelector('[data-row-key="one"]')!;
	const parent = row.parentElement!;
	const next = row.nextSibling;
	row.remove();
	parent.insertBefore(row, next);
	await waitFor(() => assert.deepEqual(words(), [first, second]), { timeout: 1000 });
	// Check the browser's painted highlight over each answer, not just the JS registry.
	if (typeof CSS.highlights.highlightsFromPoint === "function") {
		for (const id of ["one", "two"])
			await waitFor(
				() => {
					const text = document.querySelector(`[data-row-key="${id}"] p`)!.firstChild!;
					const letter = new Range();
					letter.setStart(text, 0);
					letter.setEnd(text, 1);
					const rect = letter.getBoundingClientRect();
					assert.ok(
						CSS.highlights
							.highlightsFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
							.some((result) => result.highlight === CSS.highlights.get("peakyet-reading-lens")),
					);
				},
				{ timeout: 1000 },
			);
	}
	const body = row.querySelector("[data-transcript-markdown]")!;
	body.replaceWith(body.cloneNode(true));
	await waitFor(() => assert.deepEqual(words(), [first, second]), { timeout: 1000 });
	page.render(null);
	await waitFor(() => assert.deepEqual(words(), []));
});
it("shows a takeaway on a table-heavy reply with a short introduction", async () => {
	const page = await componentPage({ as: "owner" });
	const takeaway = "The original answer text is not duplicated in the highlight table.";
	const text = `Yes. There are two different types of storage: temporary development files and permanent highlight storage.

| Location | Purpose |
|---|---|
| Cost logs | Cost calculation test logs |

These are **not required for the plugins to operate** and are not committed to Git.

| Field | Meaning |
|---|---|
| indices | Selected sentence positions, starting from zero |

**${takeaway}**

When you reopen a conversation, Reading Lens reads the saved positions, locates those sentences in the original answer and paints them green again.`;
	page.render(
		<article data-transcript-answer="final">
			<div data-transcript-markdown="">
				<Markdown text={text} />
			</div>
			<AnswerFoot
				answer={{ key: "tables", markdown: text }}
				arrived={false}
				time={null}
				timeNode={null}
				quote={null}
				quoteButton={null}
				copy={null}
				BuiltIn={() => null}
			/>
		</article>,
	);
	await waitFor(() => assert.deepEqual(words(), [takeaway]), { timeout: 1500 });
});

it("does not paint streaming text or fill a five-sentence status reply with marks", async () => {
	const page = await componentPage({ as: "owner" });
	const takeaway = "The helper model is configured separately from the chat model.";
	const text = `I checked the current progress. The implementation is still in progress. Those are separate model settings.

**${takeaway}** I will send an update when the checks finish.`;
	function Status({ final }: { final: boolean }) {
		return (
			<article data-transcript-answer={final ? "final" : "streaming"}>
				<div data-transcript-markdown="">
					<Markdown text={text} />
				</div>
				<AnswerFoot
					answer={{ key: "status", markdown: text }}
					arrived={false}
					time={null}
					timeNode={null}
					quote={null}
					quoteButton={null}
					copy={null}
					BuiltIn={() => <span>Status footer</span>}
				/>
			</article>
		);
	}
	page.render(<Status key="streaming" final={false} />);
	await page.screen.findByText("Status footer");
	assert.deepEqual(words(), []);
	page.render(<Status key="final" final />);
	await waitFor(() => assert.deepEqual(words(), [takeaway]));
});

it("keeps ranges for footer updates but repaints edited Markdown", async () => {
	const page = await componentPage({ as: "owner" });
	const render = () => page.render(<Row id="busy" lead={first} />);
	render();
	await waitFor(() => assert.deepEqual(words(), [first]));
	const range = () => CSS.highlights.get("peakyet-reading-lens")?.values().next().value;
	const original = range();
	render();
	const footer = page.screen.getByText("Footer busy");
	footer.append(" updated");
	await waitFor(() => assert.equal(footer.textContent, "Footer busy updated"));
	assert.equal(range(), original);
	const text = document.querySelector('[data-row-key="busy"] p')!.firstChild as Text;
	text.data = text.data.replace(first, second);
	await waitFor(() => assert.deepEqual(words(), [second]));
});
