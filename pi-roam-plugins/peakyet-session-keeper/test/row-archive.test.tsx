// The Archive button on a live session row of the real coding rail, in a real page on a real Pi: it archives the
// session in one click (or one key), leaves the rail and its place alone, shows a refusal below the row, and isn't
// drawn where the reader may not move the session or on an archived row.
import assert from "node:assert/strict";
import { it } from "node:test";
import { Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor, within } from "@testing-library/dom";

/** The page's own frame, as the page entry draws it (the coding app and its rail at the address). */
function NativePage() {
	const Frame = useRegistry(PageRoot);
	return Frame ? <Frame /> : null;
}

const codingAt = (pi: WorkspaceId, place?: WorkspaceId) =>
	`/w/${pi}${place === undefined ? "" : `/${place}`}?app=${CodingApp}`;

const by = { kind: "manual" } as const;

/** The live row's item and its Archive button, once the plugin's portal has put it there. */
async function rowArchive(session: WorkspaceId) {
	const link = await waitFor(() => {
		const element = document.querySelector<HTMLElement>(`[data-coding-row='${session}']`);
		assert.ok(element, "the live session row is drawn");
		return element;
	});
	const item = link.closest<HTMLElement>("[data-coding-item-of='session']");
	assert.ok(item, "the row has its session item");
	const button = await waitFor(() => within(item).getByRole<HTMLButtonElement>("button", { name: "Archive" }));
	return { link, item, button };
}

it("archives a live session from its row in one click, without opening the row", async () => {
	let session!: WorkspaceId;
	const page = await componentPage({
		as: "owner",
		address: async ({ pi }, things) => {
			session = await things.makeWorkspace({
				kind: SessionWorkspace.name,
				workspace: pi,
				name: "Old thread",
				input: {},
				by,
			});
			return codingAt(pi);
		},
	});
	page.render(<NativePage />);
	await page.loaded();
	const { link, item, button } = await rowArchive(session);
	const line = link.parentElement;
	assert.ok(line, "the row has its line");
	assert.equal(button.getAttribute("aria-label"), "Archive");
	assert.equal(button.dataset.sessionKeeperArchive, session);
	// The button sits at the row's end and shares the row actions' reveal on a desktop.
	const reveal = button.parentElement;
	assert.ok(reveal !== null && line.contains(reveal), "the button sits in the row's end");
	assert.equal(getComputedStyle(reveal).opacity, "0", "hidden at rest like the row's actions");
	await page.user.hover(line);
	await waitFor(() => assert.equal(getComputedStyle(reveal).opacity, "1", "hovering the row shows it"));
	await page.user.click(button);
	await waitFor(async () => {
		const row = await page.things.workspace(session);
		assert.ok(row !== undefined && row.archivedAt !== 0, "the session is archived");
	});
	await waitFor(() => assert.equal(document.querySelector(`[data-coding-row='${session}']`), null));
	assert.equal(page.moves.length, 0, "the press didn't open or leave the row");
	assert.equal(location.pathname + location.search, codingAt(page.pi));
	// An archived row never shows Archive again.
	const fold = document.querySelector<HTMLElement>("[data-coding-archive-fold]");
	assert.ok(fold);
	await page.user.click(fold);
	const archived = await waitFor(() => {
		const element = document.querySelector<HTMLElement>(`[data-coding-archived-row='${session}']`);
		assert.ok(element, "the archived row is listed");
		return element;
	});
	assert.equal(within(archived).queryByRole("button", { name: "Archive" }), null);
	assert.equal(document.querySelector(`[data-session-keeper-archive='${session}']`), null);
	assert.ok(item.isConnected === false || within(item).queryByRole("button", { name: "Archive" }) === null);
});

it("archives the focused session row with Enter and hands focus on in the rail", async () => {
	let session!: WorkspaceId;
	const page = await componentPage({
		as: "owner",
		address: async ({ pi }, things) => {
			session = await things.makeWorkspace({
				kind: SessionWorkspace.name,
				workspace: pi,
				name: "Keyboard thread",
				input: {},
				by,
			});
			return codingAt(pi);
		},
	});
	page.render(<NativePage />);
	await page.loaded();
	const { button } = await rowArchive(session);
	button.focus();
	assert.equal(document.activeElement, button);
	await page.user.keyboard("{Enter}");
	await waitFor(async () => {
		const row = await page.things.workspace(session);
		assert.ok(row !== undefined && row.archivedAt !== 0, "the session is archived from the keyboard");
	});
	await waitFor(() => assert.notEqual(document.activeElement, document.body, "focus stays in the rail"));
});

it("shows no Archive button on a session the reader may not move", async () => {
	let session!: WorkspaceId;
	const page = await componentPage({
		as: "participant",
		address: async ({ pi, team }, things) => {
			session = await things.makeWorkspace({
				kind: SessionWorkspace.name,
				workspace: team,
				name: "Team thread",
				input: {},
				by,
			});
			return codingAt(pi, team);
		},
	});
	page.render(<NativePage />);
	await page.loaded();
	const link = await waitFor(() => {
		const element = document.querySelector<HTMLElement>(`[data-coding-row='${session}']`);
		assert.ok(element, "the participant sees the session row");
		return element;
	});
	const item = link.closest<HTMLElement>("[data-coding-item-of='session']");
	assert.ok(item);
	await page.loaded();
	assert.equal(within(item).queryByRole("button", { name: "Archive" }), null);
	assert.equal(document.querySelector(`[data-session-keeper-archive='${session}']`), null);
});

const phone = { width: 390, height: 844, phone: true };

it("archives a pinned session from its row in the Pinned section", async () => {
	let session!: WorkspaceId;
	const page = await componentPage({
		as: "owner",
		address: async ({ pi }, things) => {
			session = await things.makeWorkspace({
				kind: SessionWorkspace.name,
				workspace: pi,
				name: "Pinned thread",
				input: {},
				by,
			});
			return codingAt(pi);
		},
	});
	page.render(<NativePage />);
	await page.loaded();
	const live = await waitFor(() => {
		const element = document.querySelector<HTMLElement>(`[data-coding-row='${session}']`);
		assert.ok(element, "the live row is drawn");
		return element;
	});
	await page.user.click(live, "right");
	await page.user.click(await page.screen.findByRole("menuitem", { name: "Pin" }));
	const item = await waitFor(() => {
		const element = document.querySelector<HTMLElement>(`[data-coding-pinned-item='${session}']`);
		assert.ok(element, "the pinned row is drawn");
		return element;
	});
	const button = await waitFor(() => within(item).getByRole<HTMLButtonElement>("button", { name: "Archive" }));
	const link = item.querySelector<HTMLElement>("[data-coding-row]");
	assert.ok(link?.parentElement);
	await page.user.hover(link.parentElement);
	await page.user.click(button);
	await waitFor(async () => {
		const row = await page.things.workspace(session);
		assert.ok(row !== undefined && row.archivedAt !== 0, "the pinned session is archived");
	});
});

it("returns to the session's place when the open session is archived from its row", async () => {
	let session!: WorkspaceId;
	const page = await componentPage({
		as: "owner",
		address: async ({ pi }, things) => {
			session = await things.makeWorkspace({
				kind: SessionWorkspace.name,
				workspace: pi,
				name: "Open thread",
				input: {},
				by,
			});
			return codingAt(pi, session);
		},
	});
	page.render(<NativePage />);
	await page.loaded();
	const { link, button } = await rowArchive(session);
	const line = link.parentElement;
	assert.ok(line);
	await page.user.hover(line);
	await page.user.click(button);
	await waitFor(async () => {
		const row = await page.things.workspace(session);
		assert.ok(row !== undefined && row.archivedAt !== 0, "the session is archived");
	});
	await waitFor(() => assert.equal(location.pathname, `/w/${page.pi}`));
});

it("shows the Archive button on a session row in the phone drawer and archives it", async () => {
	let session!: WorkspaceId;
	const page = await componentPage({
		as: "owner",
		viewport: phone,
		address: async ({ pi }, things) => {
			session = await things.makeWorkspace({
				kind: SessionWorkspace.name,
				workspace: pi,
				name: "Phone thread",
				input: {},
				by,
			});
			return codingAt(pi);
		},
	});
	page.render(<NativePage />);
	await page.loaded();
	await page.user.click(await page.screen.findByRole("button", { name: "Projects and sessions" }));
	const { button, item } = await rowArchive(session);
	assert.equal(
		button.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
		true,
		"a phone shows the button without hovering",
	);
	assert.ok(item.contains(button), "the button sits in the row's cell beside its time");
	await page.user.click(button);
	await waitFor(async () => {
		const row = await page.things.workspace(session);
		assert.ok(row !== undefined && row.archivedAt !== 0, "the phone row's button archives the session");
	});
});

it("archives the open session from the phone drawer and leaves it for its place", async () => {
	let session!: WorkspaceId;
	const page = await componentPage({
		as: "owner",
		viewport: phone,
		address: async ({ pi }, things) => {
			session = await things.makeWorkspace({
				kind: SessionWorkspace.name,
				workspace: pi,
				name: "Open phone thread",
				input: {},
				by,
			});
			return codingAt(pi, session);
		},
	});
	page.render(<NativePage />);
	await page.loaded();
	await page.user.click(await page.screen.findByRole("button", { name: "Projects and sessions" }));
	const { button } = await rowArchive(session);
	await page.user.click(button);
	await waitFor(async () => {
		const row = await page.things.workspace(session);
		assert.ok(row !== undefined && row.archivedAt !== 0, "the open session is archived");
	});
	await waitFor(() => assert.equal(location.pathname, `/w/${page.pi}`));
	await waitFor(() => assert.equal(document.querySelector("[data-coding-drawer]"), null));
});

it("shows a refusal below the row and leaves the session live", async () => {
	let session!: WorkspaceId;
	const page = await componentPage({
		as: "owner",
		address: async ({ pi }, things) => {
			session = await things.makeWorkspace({
				kind: SessionWorkspace.name,
				workspace: pi,
				name: "Refused thread",
				input: {},
				by,
			});
			return codingAt(pi);
		},
	});
	page.render(<NativePage />);
	await page.loaded();
	const { link, button } = await rowArchive(session);
	const line = link.parentElement;
	assert.ok(line);
	page.calls.refuse(Workspace, "archiveWorkspace", new Error("Archiving is refused for this test"));
	await page.user.hover(line);
	await page.user.click(button);
	await waitFor(() => assert.ok(button.isConnected, "the row stays after a refusal"));
	await page.screen.findByText("Archiving is refused for this test");
	const row = await page.things.workspace(session);
	assert.equal(row?.archivedAt, 0, "the session stays live");
});
