// roam-test: plugins ../node_modules/@earendil-works/pi-roam/src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { it } from "node:test";
import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, useAction, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { useState } from "react";
import { Manager, Schedule } from "../own.ts";
import { provider } from "./provider.node.ts";
import {
	deleteScheduleFixtures,
	deleteThreadTask,
	seedScheduleHistory,
	seedThreadTask,
} from "./schedule-fixture.node.ts";

function NativePage() {
	const Frame = useRegistry(PageRoot);
	return Frame ? <Frame /> : null;
}

const phone = { width: 390, height: 844, phone: true };
const desktop = { width: 1280, height: 900, phone: false };
const codingAt = (pi: WorkspaceId, place?: WorkspaceId) => `/w/${pi}${place ? `/${place}` : ""}?app=${CodingApp}`;
const atSession = () =>
	componentPage({
		as: "owner",
		address: async ({ pi }, things) => {
			const session = await things.makeWorkspace({
				kind: SessionWorkspace.name,
				workspace: pi,
				name: "My session",
				input: {},
				by: { kind: "manual" },
			});
			return codingAt(pi, session);
		},
	});
const atStart = () => componentPage({ as: "owner", address: ({ pi }) => codingAt(pi) });
const click = async (page: ComponentPage, name: string | RegExp) =>
	page.user.click(await page.screen.findByRole("button", { name }));
const fillPrompt = async (page: ComponentPage, value: string) =>
	page.user.type(await page.screen.findByRole("textbox", { name: "Prompt" }), value);
const noDialog = () => assert.equal(document.querySelector("dialog[open], [role=dialog][aria-modal=true]"), null);

function Probe({ workspace }: { workspace: WorkspaceId }) {
	const hold = useHeld(Schedule, { session: sessionOf(workspace) }, []);
	const { run, error } = useAction();
	const [result, setResult] = useState("");
	if (hold.kind !== "ready") return null;
	const api = hold.held.plain;
	return (
		<button
			type="button"
			onClick={async () => {
				const r = await run(async (ctx) => {
					await api.add({ at: Date.now() + 500, prompt: "Say hello", repeat: "once" }, ctx);
					for (let i = 0; i < 40; i++) {
						await new Promise((resolve) => setTimeout(resolve, 250));
						const [job] = await api.list({}, ctx);
						if (job?.result) return job.result;
					}
					return "Timeout";
				});
				if (r.kind === "done") setResult(r.value);
			}}
		>
			{error ?? (result || "Start")}
		</button>
	);
}
it("delivers a due prompt to the session worker", async () => {
	const page = await componentPage({ as: "owner" });
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Delivery",
		input: {},
		by: { kind: "manual" },
	});
	page.render(<Probe workspace={session} />);
	await page.user.click(await page.screen.findByText("Start"));
	await page.screen.findByText("Sent to Pi", {}, { timeout: 12000 });
});
async function chooseModel(page: Awaited<ReturnType<typeof componentPage>>) {
	const option = (await page.screen.findByRole("option", { name: /faux-thinking/ })) as HTMLOptionElement;
	const picker = (await page.screen.findByRole("combobox", { name: "Session model" })) as HTMLSelectElement;
	assert.ok(picker.contains(option));
	assert.notEqual(picker.value, option.value);
	// Native dropdowns will not open if the composer's keepFocus cancels mousedown.
	assert.equal(fireEvent.mouseDown(picker, { cancelable: true, bubbles: true }), true);
	fireEvent.change(picker, { target: { value: option.value } });
	assert.equal(picker.value, option.value);
	const effort = (await page.screen.findByRole("combobox", { name: "Inference effort" })) as HTMLSelectElement;
	assert.equal(effort.disabled, false);
	const high = Array.from(effort.options).find((o) => o.value === "high");
	assert.ok(high);
	assert.equal(fireEvent.mouseDown(effort, { cancelable: true, bubbles: true }), true);
	fireEvent.change(effort, { target: { value: "high" } });
	assert.equal(effort.value, "high");
}
it("opens one native session pane, returns to Chat and restores the Schedule deep link", async () => {
	const page = await atSession();
	page.render(<NativePage />);
	await page.loaded();
	await click(page, "Schedule tasks");
	const view = await page.screen.findByRole("region", { name: "Schedule" });
	await page.screen.findByRole("tab", { name: "Schedule" });
	assert.match(location.pathname, /\/~side\/peakyet\.schedule\.schedule$/);
	const deepLink = location.pathname + location.search;
	noDialog();
	await page.user.click(await page.screen.findByRole("tab", { name: "Chat" }));
	await waitFor(() => assert.doesNotMatch(location.pathname, /~side/));
	await click(page, "Schedule tasks");
	await waitFor(() => assert.equal(location.pathname + location.search, deepLink));
	assert.equal(page.screen.getAllByRole("tab", { name: "Schedule" }).length, 1);
	assert.equal(page.screen.getByRole("region", { name: "Schedule" }), view);

	await page.setViewport(phone);
	await click(page, "New task");
	await fillPrompt(page, "Unsubmitted draft");
	const chat = await page.screen.findByRole("tab", { name: "Chat" });
	chat.focus();
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.equal(page.screen.queryByRole("region", { name: "Schedule" }), null));
	navigate(deepLink);
	await waitFor(() =>
		assert.equal(page.screen.getByRole("tab", { name: "Schedule" }).getAttribute("aria-selected"), "true"),
	);
	assert.equal(page.screen.getAllByRole("tab", { name: "Schedule" }).length, 1);
	const prompt = (await page.screen.findByRole("textbox", { name: "Prompt" })) as HTMLTextAreaElement;
	assert.equal(prompt.value, "Unsubmitted draft");
	await click(page, "Cancel");
	await page.screen.findByText("No tasks in this session yet.");
	noDialog();
});

it("creates, pauses and resumes a session task and sets its agent access", async () => {
	const page = await atSession();
	page.render(<NativePage />);
	await page.loaded();
	await click(page, "Schedule tasks");
	await click(page, "New task");
	const heading = await page.screen.findByRole("heading", { name: "New task in this session" });
	assert.equal(document.activeElement, heading);
	await fillPrompt(page, "Test prompt");
	await click(page, "Schedule prompt");
	await page.screen.findByText("Test prompt");
	await click(page, "Pause");
	await click(page, "Resume");
	const access = (await page.screen.findByRole("checkbox", { name: "Agent access" })) as HTMLInputElement;
	assert.equal(access.checked, false);
	await page.user.click(access);
	await waitFor(() => assert.equal(access.checked, true));
	await click(page, "Refresh");
	await waitFor(() => assert.equal(access.disabled, false));
	assert.equal(access.checked, true);
	await page.user.click(access);
	await waitFor(() => assert.equal(access.checked, false));
	await click(page, "Delete");
	await click(page, "Confirm delete");
	await page.screen.findByText("No tasks in this session yet.");
});

it("opens the full manager from the rail, keeps edits inline and returns to Chat", async () => {
	const page = await atSession();
	page.render(<NativePage />);
	await page.loaded();
	await click(page, "Schedule tasks");
	await click(page, "New task");
	await fillPrompt(page, "Test board");
	await click(page, "Schedule prompt");
	await page.screen.findByText("Test board");
	await click(page, "All schedules");
	assert.match(location.pathname, /\/~side\/peakyet\.schedule\.schedule\/all$/);
	await page.screen.findByRole("searchbox", { name: "Search prompts" });
	await page.screen.findByRole("button", { name: "My session" });
	assert.equal(page.screen.getAllByRole("tab", { name: "Schedule" }).length, 1);
	await click(page, "Schedules");
	await page.screen.findByRole("button", { name: "Back to Chat" });
	assert.equal(page.screen.queryByRole("tab", { name: "Chat" }), null);
	assert.match(location.search, /app=peakyet\.schedule\.manager/);
	await click(page, "Pause");
	await click(page, "Paused · 1");
	await click(page, "Edit");
	const editor = await page.screen.findByRole("region", { name: "Edit task" });
	await page.user.type(within(editor).getByRole("textbox", { name: "Prompt" }), " updated");
	await click(page, "Save changes");
	await page.screen.findByText(/updated/);
	noDialog();
	await click(page, "Resume");
	await click(page, "Upcoming · 1");
	await click(page, "Delete");
	await click(page, "Confirm delete");
	await page.screen.findByText("No schedules yet.");
	await click(page, "Back to Chat");
	await page.screen.findByRole("tab", { name: "Chat" });
	await waitFor(() => assert.match(location.search, /app=pi\.coding\.app/));
});

it("opens the start clock into new-task setup and saves into a new session", async () => {
	const page = await atStart();
	await provider(page.pi, page.person);
	page.render(<NativePage />);
	await page.loaded();
	await click(page, "Schedule tasks");
	await page.screen.findByRole("heading", { name: "New task in a new session" });
	await chooseModel(page);
	await fillPrompt(page, "Later");
	await click(page, "Schedule prompt");
	await page.screen.findByRole("button", { name: "Open scheduled session" });
	await page.screen.findByText("Session model: faux-thinking");
	await page.screen.findByText("Inference effort: High");
	await click(page, "Pause");
	await page.screen.findByRole("button", { name: "Resume" });
	await click(page, "Back to Coding");
	await page.screen.findByRole("button", { name: "Schedule tasks" });
	noDialog();
});

it("creates from the manager with the selected workspace and model, then opens the session", async () => {
	const page = await atStart();
	const project = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Board project",
		input: { folder: "/tmp" },
		by: { kind: "manual" },
	});
	await provider(project, page.person);
	page.render(<NativePage />);
	await page.loaded();
	await click(page, "Schedules");
	await click(page, "New task");
	const place = await page.screen.findByRole("combobox", { name: "Workspace" });
	await page.screen.findByRole("option", { name: "Board project" });
	fireEvent.change(place, { target: { value: project } });
	await chooseModel(page);
	await fillPrompt(page, "From board");
	await click(page, "Schedule prompt");
	await page.screen.findByText("Session model: faux-thinking");
	await page.screen.findByText("Inference effort: High");
	await page.screen.findByText("From board");
	await click(page, "Open scheduled session");
	await page.screen.findByRole("tab", { name: "Chat" });
	await waitFor(() => assert.match(location.pathname, new RegExp(`/${project}/`)));
});

it("keeps the manager and inline form within desktop and narrow phone widths", async () => {
	const page = await atStart();
	await provider(page.pi, page.person);
	page.render(<NativePage />);
	await page.loaded();
	await click(page, "Schedules");
	const view = await page.screen.findByRole("region", { name: "Schedule" });
	await click(page, "New task");
	await page.screen.findByRole("textbox", { name: "Prompt" });
	for (const viewport of [desktop, phone, { ...phone, width: 320 }]) {
		await page.setViewport(viewport);
		await waitFor(() => {
			const rect = view.getBoundingClientRect();
			assert.ok(rect.left >= 0 && rect.right <= viewport.width);
			assert.ok(rect.top >= 0 && rect.bottom <= viewport.height + 1);
			assert.ok(view.scrollWidth <= view.clientWidth + 1);
		});
		await page.screen.findByRole("button", { name: "Clear completed" });
		noDialog();
	}
});

it("limits inference effort to the selected model capabilities", async () => {
	const page = await atStart();
	await provider(page.pi, page.person);
	page.render(<NativePage />);
	await page.loaded();
	await click(page, "Schedule tasks");
	await chooseModel(page);
	const model = (await page.screen.findByRole("combobox", { name: "Session model" })) as HTMLSelectElement;
	const effort = (await page.screen.findByRole("combobox", { name: "Inference effort" })) as HTMLSelectElement;
	const reasoning = model.value;
	const plain = Array.from(model.options).find((option) => option.textContent?.includes("faux-1"));
	assert.ok(plain);
	fireEvent.change(model, { target: { value: plain.value } });
	assert.equal(effort.disabled, true);
	assert.equal(effort.value, "off");
	await page.screen.findByText(/does not support adjustable inference effort/);
	fireEvent.change(model, { target: { value: reasoning } });
	assert.equal(effort.disabled, false);
	assert.equal(effort.value, "high");
});

it("clears completed history even when filtered, and shows operation errors", async () => {
	const page = await atStart();
	const session = sessionOf(
		await page.things.makeWorkspace({
			kind: SessionWorkspace.name,
			workspace: page.pi,
			name: "Clear history fixture",
			input: {},
			by: { kind: "manual" },
		}),
	);
	await seedScheduleHistory(page.person, session);
	try {
		page.render(<NativePage />);
		await page.loaded();
		await click(page, "Schedules");
		const clear = (await page.screen.findByRole("button", { name: "Clear completed" })) as HTMLButtonElement;
		await page.screen.findByText("Completed fixture");
		assert.equal(page.screen.queryByRole("checkbox", { name: "Cross-session agent access" }), null);
		assert.equal(clear.disabled, false);
		page.calls.refuse(Manager, "clearCompleted", new Error("Could not clear fixture."));
		await page.user.click(clear);
		assert.match((await page.screen.findByRole("alert")).textContent ?? "", /Could not clear fixture/);
		assert.ok(page.screen.getByText("Completed fixture"));
		assert.equal(clear.disabled, false);

		await click(page, "Upcoming · 1");
		await page.screen.findByText("Upcoming fixture");
		assert.equal(page.screen.queryByText("Completed fixture"), null);
		const held = page.calls.hold(Manager, "clearCompleted");
		await page.user.click(clear);
		await held.made;
		try {
			await waitFor(() => assert.equal(clear.disabled, true));
			assert.equal(page.screen.queryByRole("alert"), null);
		} finally {
			held.release();
		}
		await page.screen.findByRole("button", { name: "Completed · 0" });
		assert.equal(clear.disabled, true);
		assert.ok(page.screen.getByRole("button", { name: "Clear history fixture" }));
		assert.ok(page.screen.getByText("Upcoming fixture"));
	} finally {
		await deleteScheduleFixtures(session);
	}
});

it("shows a task’s thread target in the manager and keeps it when editing", async () => {
	const page = await atStart();
	const session = sessionOf(
		await page.things.makeWorkspace({
			kind: SessionWorkspace.name,
			workspace: page.pi,
			name: "Thread fixture session",
			input: {},
			by: { kind: "manual" },
		}),
	);
	await seedThreadTask(page.person, session);
	try {
		page.render(<NativePage />);
		await page.loaded();
		await click(page, "Schedules");
		await page.screen.findByText("Thread fixture");
		await page.screen.findByText("Thread: reviewer");
		await click(page, "Edit");
		const editor = await page.screen.findByRole("region", { name: "Edit task" });
		within(editor).getByText("Delivers to thread “reviewer”.");
		await page.user.type(within(editor).getByRole("textbox", { name: "Prompt" }), " updated");
		await click(page, "Save changes");
		await page.screen.findByText("Thread fixture updated");
		await page.screen.findByText("Thread: reviewer");
	} finally {
		await deleteThreadTask(session);
	}
});

it("opens the manager from the phone's Coding drawer and returns without leaving a modal", async () => {
	const page = await componentPage({ as: "owner", viewport: phone, address: ({ pi }) => codingAt(pi) });
	page.render(<NativePage />);
	await page.loaded();
	await click(page, "Projects and sessions");
	await click(page, "Schedules");
	await page.screen.findByRole("searchbox", { name: "Search prompts" });
	noDialog();
	history.back();
	await page.screen.findByRole("button", { name: "Schedule tasks" });
	assert.equal(page.screen.queryByRole("searchbox", { name: "Search prompts" }), null);
	noDialog();
});

it("keeps schedules unavailable to non-owners at a direct manager address", async () => {
	const page = await componentPage({
		as: "editor",
		address: ({ pi, team }) => `/w/${pi}/${team}?app=peakyet.schedule.manager`,
	});
	page.render(<NativePage />);
	await page.screen.findByText("Schedule is available to Pi owners only.");
	assert.equal(page.screen.queryByRole("searchbox", { name: "Search prompts" }), null);
	assert.equal(page.screen.queryByRole("button", { name: "New task" }), null);
});
