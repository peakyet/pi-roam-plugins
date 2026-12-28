// The archive cleaner's leftovers button on the coding rail's Archive fold line, in a real page on a real Pi: it finds
// the uploads and scratch folders of sessions that no longer exist, asks once, removes them, and leaves a live
// session's folder alone.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections, type RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor } from "@testing-library/dom";
import { archiveCleanerPlugin } from "../plugin.ts";
import { clearLeftovers, listRoots, placeLeftover } from "./leftovers.component.node.ts";

/** The rail pieces a test draws: the built-in Archive fold and this plugin's section, as the rail draws them. */
function RailHarness({ root }: { readonly root: WorkspaceId }) {
	const sections = useRegistry(CodingRailSections) ?? [];
	const Archive = sections.find((section) => section.part === "pi.coding.archive-section")?.component;
	const Ours = sections.find((section) => section.part === archiveCleanerPlugin.id("section"))?.component;
	const model = undefined as unknown as RailModel;
	return (
		<>
			{Archive !== undefined && <Archive root={root} model={model} />}
			{Ours !== undefined && <Ours root={root} model={model} />}
		</>
	);
}

const GONE = "0190f3a0-0000-7000-8000-000000000011";
const GONE_SCRATCH = "0190f3a0-0000-7000-8000-000000000012";

it("deletes the uploads and scratch folders of deleted sessions, keeping a live one's", async () => {
	const page = await componentPage({ as: "owner" });
	const live = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Live thread",
		input: {},
		by: { kind: "manual" },
	});
	await placeLeftover("uploads", GONE, [
		{ name: "a.png", bytes: 10 },
		{ name: "b.png", bytes: 20 },
	]);
	await placeLeftover("scratch", GONE_SCRATCH, [{ name: "note.txt", bytes: 5 }]);
	await placeLeftover("uploads", live, [{ name: "keep.png", bytes: 7 }]);
	page.render(<RailHarness root={page.pi} />);
	const button = await page.screen.findByRole("button", { name: "Clean up leftovers of deleted sessions" });
	const fold = button.closest("[data-coding-archive-fold]");
	assert.ok(fold !== null, "the eraser sits on the Archive fold line");
	await page.user.hover(fold);
	await page.user.click(button);
	await page.screen.findByText("Delete 2 leftover folders?");
	await page.screen.findByText(
		"Pictures and files of sessions that no longer exist (35 bytes). This can't be undone.",
	);
	await page.user.click(await page.screen.findByRole("button", { name: "Delete leftovers" }));
	await waitFor(async () => {
		const left = await listRoots();
		assert.deepEqual(left.uploads, [live], "the live session's uploads folder stays");
		assert.equal(left.scratch.includes(GONE_SCRATCH), false, "the deleted session's scratch folder is gone");
	});
	await waitFor(() => {
		assert.equal(
			page.screen.queryByRole("button", { name: "Clean up leftovers of deleted sessions" }),
			null,
			"nothing left to clean: no eraser",
		);
	});
	await clearLeftovers();
});

it("shows no eraser when there is nothing left over", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<RailHarness root={page.pi} />);
	await page.screen.findByText("Archive");
	await page.loaded();
	assert.equal(page.screen.queryByRole("button", { name: "Clean up leftovers of deleted sessions" }), null);
});
