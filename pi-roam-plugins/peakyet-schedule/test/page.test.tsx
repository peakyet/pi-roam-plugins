// roam-test: plugins ../node_modules/@earendil-works/pi-roam/src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { it } from "node:test";
import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { ComposerParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { fireEvent, waitFor } from "@testing-library/dom";
import { BoardButton } from "../board.tsx";
import { schedulePlugin } from "../plugin.ts";
import { provider } from "./provider.node.ts";

function Harness({ workspace }: { workspace: WorkspaceId }) {
	const parts = [...(useRegistry(ComposerParts)?.values() ?? [])].map((p) => p.value);
	const found = parts.find((p) => p.part === schedulePlugin.id("open"));
	if (found?.slot !== "controls") return null;
	return <found.component where={{ workspace, session: sessionOf(workspace) }} insert={() => {}} focus={() => {}} />;
}
it("owner manages a scheduled prompt and can grant or revoke agent access", async () => {
	const page = await componentPage({ as: "owner" });
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Scheduled",
		input: {},
		by: { kind: "manual" },
	});
	page.render(<Harness workspace={session} />);
	const click = async (name: string) => page.user.click(await page.screen.findByRole("button", { name }));
	await click("Schedule tasks");
	await page.user.type(await page.screen.findByRole("textbox", { name: "Prompt" }), "Test prompt");
	await click("Schedule prompt");
	await click("Pause");
	await page.screen.findByRole("button", { name: "Resume" });
	const access = (await page.screen.findByRole("checkbox", { name: "Agent access" })) as HTMLInputElement;
	assert.equal(access.checked, false);
	await page.user.click(access);
	await waitFor(() => assert.equal(access.checked, true));
	await click("Close");
	await click("Schedule tasks");
	await waitFor(() => {
		assert.equal(access.disabled, false);
		assert.equal(access.checked, true);
	});
	await page.user.click(access);
	await waitFor(() => assert.equal(access.checked, false));
});

import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { Manager, Schedule } from "../own.ts";
import { deleteScheduleFixtures, seedScheduleHistory } from "./schedule-fixture.node.ts";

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
it("offers scheduling before the first message and saves into a new session", async () => {
	const page = await componentPage({ as: "owner" });
	await provider(page.pi, page.person);
	page.render(<StartComposer place={page.pi} />);
	const click = async (name: string) => page.user.click(await page.screen.findByRole("button", { name }));
	await click("Schedule tasks");
	await chooseModel(page);
	await page.user.type(await page.screen.findByRole("textbox", { name: "Prompt" }), "Later");
	await click("Schedule prompt");
	await page.screen.findByRole("button", { name: "Open scheduled session" });
	await page.screen.findByText("Session model: faux-thinking");
	await page.screen.findByText("Inference effort: High");
	await click("Pause");
	await page.screen.findByRole("button", { name: "Resume" });
});

import { CodingRailSections, type RailModel, RailView } from "@earendil-works/pi-roam/v1/web/coding";

function Rail({ root }: { root: WorkspaceId }) {
	const parts = useRegistry(CodingRailSections);
	const sections = parts?.filter((p) => p.slot === "header") ?? [];
	const model = {
		root,
		sections,
		source: { useFacts: () => ({ kind: "ready", value: { makes: [SessionWorkspace.name] } }) },
		offersAny: () => true,
	} as unknown as RailModel;
	return (
		<div style={{ width: 240 }}>
			<RailView model={model} />
		</div>
	);
}
it("manages an existing task from the rail without an open session", async () => {
	const page = await componentPage({ as: "owner" });
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "My session",
		input: {},
		by: { kind: "manual" },
	});
	page.render(<Harness workspace={session} />);
	const click = async (name: string) => page.user.click(await page.screen.findByRole("button", { name }));
	await click("Schedule tasks");
	await page.user.type(await page.screen.findByRole("textbox", { name: "Prompt" }), "Test board");
	await click("Schedule prompt");
	await page.screen.findByText("Test board");
	await click("Close");
	page.render(<Rail root={page.pi} />);
	await click("Schedules");
	await page.screen.findByText("My session ↗");
	await click("Pause");
	await click("Paused · 1");
	await click("Edit");
	await page.user.type(await page.screen.findByRole("textbox", { name: "Prompt" }), " updated");
	await click("Save changes");
	await page.screen.findByText(/updated/);
	await click("Resume");
	await click("Upcoming · 1");
	await click("Delete");
	await click("Confirm delete");
	await page.screen.findByText(/No schedules yet/);
});
it("opens the board from the start clock and returns to the scheduling form", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<StartComposer place={page.pi} />);
	const click = async (name: string) => page.user.click(await page.screen.findByRole("button", { name }));
	await click("Schedule tasks");
	await click("Schedule manager");
	const field = await page.screen.findByRole("searchbox", { name: "Search prompts" });
	await page.user.type(field, "sample");
	await page.user.keyboard("{Escape}");
	await page.screen.findByRole("button", { name: "Schedule prompt" });
});
it("creates a scheduled task from the manager with the selected model", async () => {
	const page = await componentPage({ as: "owner" });
	const project = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Board project",
		input: { folder: "/tmp" },
		by: { kind: "manual" },
	});
	// This provider is unavailable outside the chosen project. Pi validates the model at session creation.
	await provider(project, page.person);
	page.render(<Rail root={page.pi} />);
	const click = async (name: string) => page.user.click(await page.screen.findByRole("button", { name }));
	await click("Schedules");
	await click("New task");
	const place = await page.screen.findByRole("combobox", { name: "Workspace" });
	await page.screen.findByRole("option", { name: "Board project" });
	fireEvent.change(place, { target: { value: project } });
	await chooseModel(page);
	await page.user.type(await page.screen.findByRole("textbox", { name: "Prompt" }), "From board");
	await click("Schedule prompt");
	await page.screen.findByText("Session model: faux-thinking");
	await page.screen.findByText("Inference effort: High");
	await page.screen.findByText("From board");
	await click("Pause");
	await page.screen.findByRole("button", { name: "Resume" });
});

it("aligns Schedules with Search in the Coding header", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<Rail root={page.pi} />);
	const schedules = await page.screen.findByRole("button", { name: "Schedules" });
	const search = await page.screen.findByText("Search");
	const button = search.closest("button");
	assert.ok(button);
	assert.ok(schedules.closest("[data-coding-rail-actions]"));
	assert.equal(button.nextElementSibling, schedules);
	const a = button.getBoundingClientRect(),
		b = schedules.getBoundingClientRect();
	assert.ok(a.height > 0);
	assert.equal(b.height, a.height);
	assert.equal(b.top, a.bottom);
	assert.equal(
		schedules.querySelector("svg")?.getBoundingClientRect().left,
		button.querySelector("svg")?.getBoundingClientRect().left,
	);
	assert.equal(page.screen.getByText("Schedules").getBoundingClientRect().left, search.getBoundingClientRect().left);
	assert.equal(getComputedStyle(schedules).color, getComputedStyle(button).color);
});
it("keeps the manager within the viewport on desktop and phone", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<Rail root={page.pi} />);
	await page.user.click(await page.screen.findByRole("button", { name: "Schedules" }));
	await page.screen.findByRole("searchbox", { name: "Search prompts" });
	const modal = await page.screen.findByRole("dialog", { name: "Schedule manager" });
	for (const viewport of [
		{ width: 1280, height: 900, phone: false },
		{ width: 390, height: 844, phone: true },
	]) {
		await page.setViewport(viewport);
		const rect = modal.getBoundingClientRect();
		assert.ok(rect.left >= 0 && rect.right <= viewport.width);
		assert.ok(rect.top >= 0 && rect.bottom <= viewport.height);
		assert.ok(modal.scrollWidth <= modal.clientWidth + 1);
		await page.screen.findByRole("button", { name: "New task" });
	}
});
it("limits inference effort to the selected model capabilities", async () => {
	const page = await componentPage({ as: "owner" });
	await provider(page.pi, page.person);
	page.render(<StartComposer place={page.pi} />);
	await page.user.click(await page.screen.findByRole("button", { name: "Schedule tasks" }));
	await chooseModel(page);
	const model = (await page.screen.findByRole("combobox", { name: "Session model" })) as HTMLSelectElement;
	const effort = (await page.screen.findByRole("combobox", { name: "Inference effort" })) as HTMLSelectElement;
	const reasoning = model.value;
	const plain = Array.from(model.options).find((o) => o.textContent?.includes("faux-1"));
	assert.ok(plain);
	fireEvent.change(model, { target: { value: plain.value } });
	assert.equal(effort.disabled, true);
	assert.equal(effort.value, "off");
	await page.screen.findByText(/does not support adjustable inference effort/);
	fireEvent.change(model, { target: { value: reasoning } });
	assert.equal(effort.disabled, false);
	assert.equal(effort.value, "high");
});
it("keeps New task geometry and typography fixed on hover", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<Rail root={page.pi} />);
	await page.user.click(await page.screen.findByRole("button", { name: "Schedules" }));
	const button = await page.screen.findByRole("button", { name: "New task" });
	const snapshot = () => {
		const box = button.getBoundingClientRect(),
			css = getComputedStyle(button);
		return {
			x: box.x,
			y: box.y,
			width: box.width,
			height: box.height,
			padding: css.padding,
			border: css.borderWidth,
			radius: css.borderRadius,
			weight: css.fontWeight,
			size: css.fontSize,
		};
	};
	for (const viewport of [
		{ width: 1280, height: 900, phone: false },
		{ width: 390, height: 844, phone: true },
	]) {
		await page.setViewport(viewport);
		// Disable entrance animation so only the hover state is compared.
		const modal = await page.screen.findByRole("dialog", { name: "Schedule manager" });
		modal.style.animation = "none";
		await page.user.hover(await page.screen.findByRole("button", { name: "Close" }));
		const before = snapshot();
		await page.user.hover(button);
		assert.deepEqual(snapshot(), before);
	}
});

it("owner can enable and revoke cross-session access from the manager", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<BoardButton workspace={page.pi} />);
	await page.user.click(await page.screen.findByRole("button", { name: "Schedule manager" }));
	const checkbox = (await page.screen.findByRole("checkbox", {
		name: "Cross-session agent access",
	})) as HTMLInputElement;
	await waitFor(() => assert.equal(checkbox.disabled, false));
	assert.equal(checkbox.checked, false);
	await page.user.click(checkbox);
	await waitFor(() => assert.equal(checkbox.checked, true));
	await page.user.click(checkbox);
	await waitFor(() => assert.equal(checkbox.checked, false));
});

it("clears completed history in one click, even with a filter, and handles errors", async () => {
	const page = await componentPage({ as: "owner" });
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
		page.render(<BoardButton workspace={page.pi} />);
		await page.user.click(await page.screen.findByRole("button", { name: "Schedule manager" }));
		const clear = (await page.screen.findByRole("button", { name: "Clear completed" })) as HTMLButtonElement;
		await page.screen.findByText("Completed fixture");
		assert.equal(clear.disabled, false);

		page.calls.refuse(Manager, "clearCompleted", new Error("Could not clear fixture."));
		await page.user.click(clear);
		assert.match((await page.screen.findByRole("alert")).textContent ?? "", /Could not clear fixture/);
		assert.ok(page.screen.getByText("Completed fixture"));
		assert.equal(clear.disabled, false);

		await page.user.click(await page.screen.findByRole("button", { name: /^Upcoming/ }));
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
		assert.ok(page.screen.getByRole("button", { name: "Clear history fixture ↗" }));
		assert.ok(page.screen.getByText("Upcoming fixture"));
	} finally {
		await deleteScheduleFixtures(session);
	}
});
