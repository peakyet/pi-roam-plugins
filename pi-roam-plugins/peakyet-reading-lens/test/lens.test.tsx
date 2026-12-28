import assert from "node:assert/strict";
import { it } from "node:test";
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AnswerFoot } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";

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
						<Markdown
							text={
								"Built **the editor** for offline use. It supports several formats and responds to touch.\n\n```\nWarning: Not available.\n```"
							}
						/>
					</div>
					<AnswerFoot
						answer={{
							key: "one",
							markdown:
								"Built **the editor** for offline use. It supports several formats and responds to touch.",
						}}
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
	assert.equal(String([...(CSS.highlights.get(name) ?? [])][0]), "Built the editor for offline use.");
	const el = page.screen.getByText("the editor");
	assert.notEqual(getComputedStyle(el, `::highlight(${name})`).backgroundColor, "rgba(0, 0, 0, 0)");
	await page.user.click(page.screen.getByText("Close"));
	await waitFor(() => assert.equal(CSS.highlights.has(name), false));
});
