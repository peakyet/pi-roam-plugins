// The archive cleaner's trash button inside the coding rail's Archive fold line, in a real page on a real Pi: it asks
// once, deletes every archived session the reader may delete, and leaves the live ones alone.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections, type RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor } from "@testing-library/dom";
import { archiveCleanerPlugin } from "../plugin.ts";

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

it("deletes every archived session after one confirm", async () => {
	const page = await componentPage({ as: "owner" });
	const old = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Old thread",
		input: {},
		by: { kind: "manual" },
	});
	const older = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Older thread",
		input: {},
		by: { kind: "manual" },
	});
	const live = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Live thread",
		input: {},
		by: { kind: "manual" },
	});
	await page.things.setArchived({ parent: page.pi, workspace: old, archived: true });
	await page.things.setArchived({ parent: page.pi, workspace: older, archived: true });
	page.render(<RailHarness root={page.pi} />);
	const button = await page.screen.findByRole("button", { name: "Delete all archived sessions" });
	assert.ok(button.closest("[data-coding-archive-fold]") !== null, "the button sits on the Archive fold line");
	const fold = document.querySelector("[data-coding-archive-fold]");
	assert.equal(fold?.getAttribute("aria-expanded"), "false", "the fold starts closed");
	// Hidden at rest, shown while the Archive fold line is hovered.
	assert.equal(getComputedStyle(button).opacity, "0", "the button is hidden at rest");
	if (fold === null) throw new Error("no Archive fold line");
	await page.user.hover(fold);
	await waitFor(() => assert.equal(getComputedStyle(button).opacity, "1", "hovering the line shows the button"));
	await page.user.click(button);
	// Pressing the trash button doesn't toggle the fold.
	assert.equal(fold?.getAttribute("aria-expanded"), "false", "the fold stays closed");
	await page.screen.findByText("Delete 2 archived sessions?");
	await page.user.click(await page.screen.findByRole("button", { name: "Delete all" }));
	await waitFor(async () => {
		assert.equal(await page.things.workspace(old), undefined, "the first archived session is gone");
		assert.equal(await page.things.workspace(older), undefined, "the second archived session is gone");
	});
	assert.notEqual(await page.things.workspace(live), undefined, "the live session stays");
	assert.notEqual(await page.things.workspace(page.pi), undefined, "the root stays");
	assert.equal(document.querySelector("[data-archive-cleaner-note]"), null, "no message is shown after deleting");
});

it("cleans up a session in a live project but leaves an archived project alone", async () => {
	const page = await componentPage({ as: "owner" });
	const project = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Archived project",
		input: { folder: "/tmp" },
		by: { kind: "manual" },
	});
	const liveProject = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Live project",
		input: { folder: "/tmp" },
		by: { kind: "manual" },
	});
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: liveProject,
		name: "Old thread",
		input: {},
		by: { kind: "manual" },
	});
	await page.things.setArchived({ parent: page.pi, workspace: project, archived: true });
	await page.things.setArchived({ parent: liveProject, workspace: session, archived: true });
	page.render(<RailHarness root={page.pi} />);
	const button = await page.screen.findByRole("button", { name: "Delete all archived sessions" });
	const fold = button.closest("[data-coding-archive-fold]");
	if (fold === null) throw new Error("the button is not on the Archive fold line");
	await page.user.hover(fold);
	await page.user.click(button);
	// Only the session is counted: the archived project is not offered.
	await page.screen.findByText("Delete 1 archived session?");
	await page.user.click(await page.screen.findByRole("button", { name: "Delete all" }));
	await waitFor(async () => assert.equal(await page.things.workspace(session), undefined, "the session is gone"));
	assert.notEqual(await page.things.workspace(project), undefined, "the archived project stays");
});

it("says so when the reader may not delete an archived session", async () => {
	const page = await componentPage({ as: "viewer" });
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.team,
		name: "Old thread",
		input: {},
		by: { kind: "manual" },
	});
	await page.things.setArchived({ parent: page.team, workspace: session, archived: true });
	page.render(<RailHarness root={page.pi} />);
	const button = await page.screen.findByRole("button", { name: "Delete all archived sessions" });
	const fold = button.closest("[data-coding-archive-fold]");
	if (fold === null) throw new Error("the button is not on the Archive fold line");
	await page.user.hover(fold);
	await page.user.click(button);
	await page.screen.findByText("No archived sessions here you may delete.");
	assert.notEqual(await page.things.workspace(session), undefined, "the archived session stays");
});

it("shows no button when nothing is archived", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<RailHarness root={page.pi} />);
	await page.screen.findByText("Archive");
	await page.loaded();
	assert.equal(page.screen.queryByRole("button", { name: "Delete all archived sessions" }), null);
});
